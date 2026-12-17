import {useState} from "react";
import {post} from "./client-api";
import type {Consultation,Participant} from "./types";
export const formatDate=(date:string)=>date.split("-").reverse().join("/");
export function ConsultationManager({mapId,consultations,selected,onSelect,onChange,onShare}:{mapId:string;consultations:Consultation[];selected:string;onSelect:(id:string)=>void;onChange:()=>Promise<void>;onShare:(id:string)=>void}){
 const [editing,setEditing]=useState<string|null>(null),[name,setName]=useState(""),[municipality,setMunicipality]=useState(""),[eventDate,setEventDate]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 function start(c?:Consultation){setEditing(c?.id??"new");setName(c?.name??"");setMunicipality(c?.municipality??"");const d=new Date();setEventDate(c?.eventDate??[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"));setError("");}
 async function save(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");try{const {consultation}=await post<{consultation:Consultation}>(editing==="new"?"create-consultation":"update-consultation",{mapId,id:editing,name,municipality,eventDate});await onChange();onSelect(consultation.id);setEditing(null)}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function toggle(c:Consultation){setBusy(true);setError("");try{await post("update-consultation",{mapId,id:c.id,name:c.name,municipality:c.municipality,eventDate:c.eventDate,active:c.active?0:1});await onChange()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 return <section className="consultation-section">
  <div className="sectionhead"><h3>Consultas públicas</h3><span className="count">{consultations.length}</span></div>
  <button className="primary wide" onClick={()=>start()} disabled={busy}>＋ Nova consulta</button>
  {editing&&<form className="consultation-form" onSubmit={save}>
   <h3>{editing==="new"?"Nova consulta pública":"Editar consulta pública"}</h3>
   <label>Nome da consulta<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Ex.: Consulta 1"/></label>
   <label>Município<input required maxLength={120} value={municipality} onChange={e=>setMunicipality(e.target.value)} placeholder="Município / UF"/></label>
   <label>Data<input required type="date" value={eventDate} onChange={e=>setEventDate(e.target.value)}/></label>
   <div className="consult-actions"><button className="secondary" type="button" disabled={busy} onClick={()=>setEditing(null)}>Cancelar</button><button className="primary" disabled={busy}>{busy?"Salvando…":"Salvar consulta"}</button></div>
  </form>}
  {error&&<div className="notice error" role="alert">{error}</div>}
  {!consultations.length&&<p className="muted">Crie uma consulta para gerar o link e QR Code de participação.</p>}
  {consultations.map(c=><article className={"consultation-card"+(selected===c.id?" current":"")} key={c.id}>
   <button className="consultation-select" onClick={()=>onSelect(c.id)}><strong>{c.name}</strong><small>{c.municipality} · {formatDate(c.eventDate)}</small></button>
   <span className={"status "+(c.active?"open":"closed")}>{c.active?"Aberta":"Encerrada"}</span>
   <p className="muted">{c.pointCount??0} contribuições · {c.participantCount??0} participantes</p>
   <div className="consult-actions"><button className="secondary" onClick={()=>onShare(c.id)}>QR Code</button><button className="secondary" onClick={()=>start(c)}>Editar</button><button className="textbutton" disabled={busy} onClick={()=>toggle(c)}>{c.active?"Encerrar":"Reabrir"}</button></div>
  </article>)}
 </section>
}
export function ParticipantIdentity({mapId,consultationId,participant,active,onChange}:{mapId:string;consultationId:string;participant:Participant|null;active:boolean;onChange:(p:Participant|null)=>void}){
 const [recover,setRecover]=useState(false),[name,setName]=useState(""),[organization,setOrganization]=useState(""),[individual,setIndividual]=useState(false),[code,setCode]=useState(""),[recoveryCode,setRecoveryCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[copied,setCopied]=useState(false);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");try{const r=await post<{participant:Participant;recoveryCode?:string}>(recover?"participant-recover":"participant-register",{mapId,consultationId,name,organization:individual?"Participação individual":organization,code});setRecoveryCode(r.recoveryCode??"");setCode("");onChange(r.participant)}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 async function logout(){if(!confirm("Sair da identificação? Para recuperar os teus pontos, guarda o código pessoal."))return;setBusy(true);try{await post("participant-logout",{mapId,consultationId});setRecoveryCode("");setCopied(false);onChange(null)}catch(e:any){setError(e.message)}finally{setBusy(false)}}
 const formatted=recoveryCode.match(/.{1,8}/g)?.join("-")??"";
 if(participant)return <section className="identity-panel"><div className="sectionhead"><h3>Identificação</h3><button className="textbutton" onClick={logout} disabled={busy}>Sair</button></div><strong>{participant.name}</strong><small>{participant.organization}</small><small className="muted">ID: {participant.id}</small>
  {recoveryCode&&<div className="recovery-panel"><strong>Guarde o teu código pessoal</strong><p>Ele permite recuperar e editar os teus pontos em outro aparelho. Não compartilhes este código.</p><input aria-label="Código pessoal" readOnly value={formatted} onFocus={e=>e.target.select()}/><button className="secondary wide" onClick={async()=>{try{await navigator.clipboard.writeText(formatted);setCopied(true)}catch{setError("Selecione e copie o código.")}}}>{copied?"Copiado":"Copiar código"}</button><button className="textbutton" onClick={()=>setRecoveryCode("")}>Já guardei o código</button></div>}
  {error&&<div className="notice error">{error}</div>}
 </section>;
 return <section className="identity-panel"><h3>{recover?"Recuperar participação":"Identifique-se para contribuir"}</h3>
  {!active&&!recover?<><p className="muted">Consulta encerrada. Podes recuperar a identificação para visualizar os teus pontos.</p><button className="secondary wide" onClick={()=>setRecover(true)}>Recuperar participação</button></>:<form className="consultation-form" onSubmit={submit}>
   {recover?<label>Código pessoal<input value={code} onChange={e=>setCode(e.target.value)} required autoComplete="off" placeholder="Código gerado no cadastro"/></label>:<><label>Nome completo<input value={name} onChange={e=>setName(e.target.value)} maxLength={150} required autoComplete="name"/></label><label>Órgão ou instituição<input value={organization} onChange={e=>setOrganization(e.target.value)} maxLength={180} required={!individual} disabled={individual}/></label><label className="checkboxline"><input type="checkbox" checked={individual} onChange={e=>setIndividual(e.target.checked)}/> Estou participando individualmente</label><p className="muted">Nome e órgão são registrados para identificar suas contribuições e ficam disponíveis à administração da consulta. Os demais participantes veem os pontos, mas não seus dados de identificação.</p></>}
   {error&&<div className="notice error" role="alert">{error}</div>}
   <button className="primary wide" disabled={busy}>{busy?"Aguarde…":recover?"Recuperar meus pontos":"Iniciar participação"}</button>
   <button type="button" className="textbutton" onClick={()=>{setRecover(!recover);setError("")}}>{recover?"Voltar":"Já tenho um código pessoal"}</button>
  </form>}
 </section>
}
