import {and,eq} from "drizzle-orm";
import {getDb} from "../db";
import {consultations,participants} from "../db/schema";
import type {Env} from "./env";
export const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function boundedText(v:unknown,max:number){return typeof v==="string"?v.trim().slice(0,max):""}
export function validDate(v:unknown):v is string{
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 try{return new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v}catch{return false}
}
export async function getConsultation(env:Env,mapId:string,consultationId:string){
 if(!uuid(consultationId))return null;
 return (await getDb(env).select().from(consultations).where(and(eq(consultations.id,consultationId),eq(consultations.mapId,mapId))).limit(1))[0]??null;
}
const cookieName=(consultationId:string,simulation="")=>"__Host-webmap_participant_"+consultationId+(simulation?"_"+simulation:"");
export async function tokenHash(token:string){
 const data=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
 return Array.from(new Uint8Array(data),v=>v.toString(16).padStart(2,"0")).join("");
}
export function generateCode(){
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join("");
}
export function participantCookie(consultationId:string,token:string,simulation=""){
 return cookieName(consultationId,simulation)+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+(token?60*60*24*30:0);
}
export function readCode(request:Request,consultationId:string,simulation=""){
 const prefix=cookieName(consultationId,simulation)+"=";
 const v=request.headers.get("Cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(prefix))?.slice(prefix.length);
 return v&&/^[a-f0-9]{32}$/.test(v)?v:null;
}
export async function findParticipant(env:Env,consultationId:string,code:string){
 if(!/^[a-f0-9]{32}$/.test(code))return null;
 return (await getDb(env).select().from(participants).where(and(eq(participants.consultationId,consultationId),eq(participants.tokenHash,await tokenHash(code)))).limit(1))[0]??null;
}
export async function readParticipant(request:Request,env:Env,consultationId:string,simulation=""){
 const code=readCode(request,consultationId,simulation);
 const p=code?await findParticipant(env,consultationId,code):null;
 return p&&!!p.isTest===!!simulation?p:null;
}
export function safeParticipant(p:typeof participants.$inferSelect){return {id:p.id,name:p.name,organization:p.organization}}
