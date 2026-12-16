import {and,eq,gt,isNull,lte} from "drizzle-orm";
import {getDb} from "../db";
import {adminSessions,presentationAccess} from "../db/schema";
import type {Env} from "./env";

const ADMIN="administrador";
const COOKIE="__Host-webmap_admin";
const ADMIN_TTL=12*60*60*1000;
const PRESENTATION_TTL=8*60*60*1000;
const randomToken=(bytes=32)=>Array.from(crypto.getRandomValues(new Uint8Array(bytes)),v=>v.toString(16).padStart(2,"0")).join("");
async function hash(token:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
}
function same(a:string,b:string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function readCookie(request:Request){
 const val=request.headers.get("Cookie")?.split(";").map(v=>v.trim()).find(v=>v.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);
 return val&&/^[a-f0-9]{64}$/.test(val)?val:null;
}
const cookie=(value:string,expiresAt:number)=>COOKIE+"="+value+"; Path=/; Max-Age="+Math.max(0,Math.floor((expiresAt-Date.now())/1000))+"; Secure; HttpOnly; SameSite=Lax";
function json(data:unknown,status=200,sessionCookie?:string){
 return Response.json(data,{status,headers:{"Cache-Control":"no-store",...(sessionCookie?{"Set-Cookie":sessionCookie}:{})}});
}
const fail=(message:string,status=400)=>json({error:message},status);
export async function getOperator(request:Request,env:Env){
 const session=readCookie(request);
 if(!session)return null;
 const db=getDb(env),sessionHash=await hash(session),now=Date.now();
 const [admin]=await db.select().from(adminSessions).where(and(eq(adminSessions.sessionHash,sessionHash),gt(adminSessions.expiresAt,now))).limit(1);
 if(admin&&env.ADMIN_PASSWORD&&env.ADMIN_PASSWORD.length>=16&&same(admin.passwordTag,await hash("admin-session:"+env.ADMIN_PASSWORD)))return {userId:ADMIN,displayName:"Administrador",mode:"account" as const};
 const [grant]=await db.select().from(presentationAccess).where(and(eq(presentationAccess.sessionHash,sessionHash),gt(presentationAccess.expiresAt,now))).limit(1);
 return grant?.owner===ADMIN?{userId:ADMIN,displayName:"Modo apresentação",mode:"presentation" as const}:null;
}
export async function handleAccess(request:Request,env:Env){
 if(request.method==="GET"){
  try{const user=await getOperator(request,env);return json({user:user?.displayName??null,mode:user?.mode??null});}
  catch{return fail("Banco ainda não inicializado. Execute as migrações D1.",503)}
 }
 if(request.method!=="POST")return fail("Método inválido",405);
 if(request.headers.get("origin")!==new URL(request.url).origin)return fail("Origem inválida.",403);
 try{
  const body=await request.json() as {action?:string;code?:unknown};
  const db=getDb(env),now=Date.now();
  const session=readCookie(request);
  if(body.action==="login"){
   if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<16)return fail("O administrador precisa configurar ADMIN_PASSWORD no ambiente da aplicação (mínimo de 16 caracteres).",503);
   const key=await hash("login:"+String(request.headers.get("CF-Connecting-IP")??"local"));
   const win=Math.floor(now/600000)*600000;
   const row=await env.DB.prepare("INSERT INTO login_attempts(key,count,window_start) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start=? THEN count+1 ELSE 1 END, window_start=? RETURNING count").bind(key,win,win,win).first<{count:number}>();
   if(!row||row.count>8)return fail("Muitas tentativas. Tente novamente em alguns minutos.",429);
   const password=typeof body.code==="string"&&body.code.length<=256?body.code:"";
   const correct=same(await hash(password),await hash(env.ADMIN_PASSWORD));
   if(!correct)return fail("Senha incorreta.",401);
   const newToken=randomToken(),expiresAt=now+ADMIN_TTL;
   await db.delete(adminSessions).where(lte(adminSessions.expiresAt,now));
   await db.insert(adminSessions).values({sessionHash:await hash(newToken),expiresAt,passwordTag:await hash("admin-session:"+env.ADMIN_PASSWORD)});
   return json({ok:true},200,cookie(newToken,expiresAt));
  }
  if(body.action==="issue"||body.action==="revoke"){
   const operator=await getOperator(request,env);
   if(operator?.mode!=="account")return fail("Somente o administrador pode emitir ou revogar códigos.",403);
   if(body.action==="revoke"){
    await db.delete(presentationAccess).where(eq(presentationAccess.owner,ADMIN));return json({ok:true});
   }
   await db.delete(presentationAccess).where(and(eq(presentationAccess.owner,ADMIN),lte(presentationAccess.expiresAt,now)));
   const code=randomToken(16),expiresAt=now+PRESENTATION_TTL;
   await db.insert(presentationAccess).values({codeHash:await hash(code),owner:ADMIN,expiresAt});
   return json({code,expiresAt});
  }
  if(body.action==="redeem"){
   const code=typeof body.code==="string"?body.code.trim().toLowerCase():"";
   if(!/^[a-f0-9]{32}$/.test(code))return fail("Código inválido, utilizado ou expirado.",401);
   const newToken=randomToken();
   const [grant]=await db.update(presentationAccess).set({sessionHash:await hash(newToken)}).where(and(eq(presentationAccess.owner,ADMIN),eq(presentationAccess.codeHash,await hash(code)),isNull(presentationAccess.sessionHash),gt(presentationAccess.expiresAt,now))).returning({expiresAt:presentationAccess.expiresAt});
   if(!grant)return fail("Código inválido, utilizado ou expirado.",401);
   return json({ok:true},200,cookie(newToken,grant.expiresAt));
  }
  if(body.action==="logout"){
   if(session){
    const sessionHash=await hash(session);
    await db.delete(adminSessions).where(eq(adminSessions.sessionHash,sessionHash));
    await db.delete(presentationAccess).where(eq(presentationAccess.sessionHash,sessionHash));
   }
   return json({ok:true},200,cookie("",0));
  }
  return fail("Operação inválida");
 }catch(e){console.error("Falha no acesso",e);return fail("Não foi possível processar o acesso. Confirme a configuração do banco.",500);}
}
