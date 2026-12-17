import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import Dashboard from "./dashboard";
import WebMap from "./webmap";
import "./globals.css";
type Session={user:string|null;mode:"account"|"presentation"|null};
function App(){
 const [session,setSession]=useState<Session|null>(null),[error,setError]=useState("");
 const route=window.location.pathname.split("/").filter(Boolean);
 const publicMap=route[0]==="mapa"&&(route.length===2||(route.length===4&&route[2]==="consulta"));
 useEffect(()=>{
  if(publicMap)return;
  fetch("/api/presentation",{cache:"no-store"}).then(async response=>{
   const body=await response.json() as Session & {error?:string};if(!response.ok)throw new Error(body.error||"Erro no acesso");
   setSession(body as Session);
  }).catch(e=>setError(e.message));
 },[publicMap]);
 if(publicMap)return <WebMap mapId={route[1]} admin={false} publicConsultationId={route.length===4?route[3]:""}/>;
 if(error)return <main className="empty"><h1>Aplicação indisponível</h1><p>{error}</p><button className="primary" onClick={()=>location.reload()}>Tentar novamente</button></main>;
 if(!session)return <main className="empty"><h2>Carregando WebMap…</h2></main>;
 if(route[0]==="editor"&&route.length===2){
  if(!session.user)return <main className="empty"><h2>Acesso administrativo necessário</h2><p>Entre na área administrativa para editar projetos.</p><a className="button primary" href="/">Entrar</a></main>;
  return <WebMap mapId={route[1]} admin={true}/>;
 }
 return <Dashboard user={session.user} mode={session.mode}/>;
}
createRoot(document.getElementById("root")!).render(<App/>);
