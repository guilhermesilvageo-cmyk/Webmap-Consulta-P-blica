import { GET,POST } from "./webmaps";
import { handleAccess } from "./auth";
import type { Env } from "./env";
export default {
 async fetch(request:Request,env:Env):Promise<Response>{
   const url=new URL(request.url);
   if(url.pathname==="/api/presentation")return handleAccess(request,env);
   if(url.pathname==="/api/webmaps"){
     if(request.method==="GET")return GET(request,env);
     if(request.method==="POST")return POST(request,env);
     return new Response("Método inválido",{status:405});
   }
   if(url.pathname.startsWith("/api/"))return Response.json({error:"Não encontrado"},{status:404});
   return env.ASSETS.fetch(request);
 }
} satisfies ExportedHandler<Env>;
