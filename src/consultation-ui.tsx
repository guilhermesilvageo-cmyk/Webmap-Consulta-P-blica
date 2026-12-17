import {useState} from "react";
import {post} from "./client-api";
import type {Consultation,Participant} from "./types";
import {hasParticipantIdentity} from "./participant-identity";
export const formatDate=(date:string)=>date.split("-").reverse().join("/");
export function ConsultationManager({mapId,consultations,selected,onSelect,onChange,onShare,onSimulate,onToggle,onDelete,actionBusy}:{mapId:string;consultations:Consultation[];selected:string;onSelect:(id:string)=>void;onChange:()=>Promise<void>;onShare:(id:string)=>void;onSimulate:(id:string)=>void;onToggle:(c:Consultation)=>Promise<void>;onDelete:(c:Consultation)=>Promise<boolean>;actionBusy:boolean}){
 const [editing,setEditing]=useState<string|null>(null),[name,setName]=useState(""),[municipality,setMunicipality]=useState(""),[eventDate,setEventDate]=useState(""),[allowAnonymous,setAllowAnonymous]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
 function start(c?:Consultation){setEditing(c?.id??"new");setName(c?.name??"");setMunicipality(c?.municipality??"");setAllowAnonymous(c?!!c.allowAnonymous:true);const d=new Date();setEventDate(c?.eventDate??[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"));setError("");}
 async function save(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");try{const {consultation}=await post<{consultation:Consultation}>(editing==="new"?"create-consultation":"update-consultation",{mapId,id:editing,name,municipality,eventDate,allowAnonymous:allowAnonymous?1:0});await onChange();onSelect(consultation.id);setEditing(null)}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function remove(c:Consultation){setError("");if(await onDelete(c)&&editing===c.id)setEditing(null)}
 return <section className="consultation-section">
  <div className="sectionhead"><h3>Consultas públicas</h3><span className="count">{consultations.length}</span></div>
  <button className="primary wide" onClick={()=>start()} disabled={busy}>＋ Nova consulta</button>
  {editing&&<form className="consultation-form" onSubmit={save}>
   <h3>{editing==="new"?"Nova consulta pública":"Editar consulta pública"}</h3>
   <label>Nome da consulta<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Ex.: Consulta 1"/></label>
   <label>Município<input required maxLength={120} value={municipality} onChange={e=>setMunicipality(e.target.value)} placeholder="Município / UF"/></label>
   <label>Data<input required type="date" value={eventDate} onChange={e=>setEventDate(e.target.value)}/></label><label className="checkboxline"><input type="checkbox" checked={allowAnonymous} onChange={e=>setAllowAnonymous(e.target.checked)}/> Permitir participação sem identificação</label>
   <div className="consult-actions"><button className="secondary" type="button" disabled={busy} onClick={()=>setEditing(null)}>Cancelar</button><button className="primary" disabled={busy}>{busy?"Salvando…":"Salvar consulta"}</button></div>
  </form>}
  {error&&<div className="notice error" role="alert">{error}</div>}
  {!consultations.length&&<p className="muted">Crie uma consulta para gerar o link e QR Code de participação.</p>}
  {consultations.map(c=><article className={"consultation-card"+(selected===c.id?" current":"")} key={c.id}>
   <button className="consultation-select" onClick={()=>onSelect(c.id)}><strong>{c.name}</strong><small>{c.municipality} · {formatDate(c.eventDate)}</small></button>
   <span className={"status "+(c.active?"open":"closed")}>{c.active?"Aberta":"Encerrada"}</span>
   <p className="muted">{c.pointCount??0} contribuições · {c.participantCount??0} participantes{c.testPointCount? " · "+c.testPointCount+" em simulação":""}</p><small>{c.allowAnonymous?"Identificação opcional":"Identificação obrigatória"}</small>
   <div className="consult-actions"><button className="secondary" onClick={()=>onShare(c.id)}>QR Code</button><button className="secondary" onClick={()=>start(c)}>Editar</button><button className="secondary" onClick={()=>onSimulate(c.id)}>Simular participante</button><button className="textbutton" disabled={busy||actionBusy} onClick={()=>onToggle(c)}>{c.active?"Encerrar":"Reabrir"}</button><button className="danger-button" disabled={busy||actionBusy} onClick={()=>remove(c)} aria-label={"Excluir consulta "+c.name}>Excluir</button></div>
  </article>)}
 </section>
}
export function ParticipantIdentity({mapId,consultationId,participant,active,allowAnonymous,simulation,onChange}:{mapId:string;consultationId:string;participant:Participant|null;active:boolean;allowAnonymous:boolean;simulation:string;onChange:(p:Participant|null)=>void}){
 const [name,setName]=useState(""),[organization,setOrganization]=useState(""),[individual,setIndividual]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const joined=!!participant&&(allowAnonymous||hasParticipantIdentity(participant));
 async function join(anonymous:boolean){setBusy(true);setError("");try{const r=await post<{participant:Participant}>("participant-join",{mapId,consultationId,simulation,anonymous,individual,name:anonymous?"":name,organization:anonymous?"":organization});onChange(r.participant)}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 if(joined)return <section className="identity-summary"><span>{participant?.name||participant?.organization||"Participação anônima"}</span></section>;
 if(!active)return null;
 return <section className="identity-panel">
  <h3>Participar da consulta</h3>
  <form className="consultation-form" onSubmit={e=>{e.preventDefault();join(false)}}>
   <label className="checkboxline"><input type="checkbox" checked={individual} onChange={e=>setIndividual(e.target.checked)}/> Participação individual</label>
   <label>Nome{!individual?" (opcional)":""}<input value={name} onChange={e=>setName(e.target.value)} maxLength={150} required={individual} autoComplete="name"/></label>
   <label>Organização<input value={organization} onChange={e=>setOrganization(e.target.value)} maxLength={180} required autoComplete="organization"/></label>
   <button className="primary wide" disabled={busy}>Participar</button>
   {allowAnonymous&&<button type="button" className="secondary wide" disabled={busy} onClick={()=>join(true)}>Não quero me identificar</button>}
   {error&&<div className="notice error" role="alert">{error}</div>}
  </form>
 </section>
}
