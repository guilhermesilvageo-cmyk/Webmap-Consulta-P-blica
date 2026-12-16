"use client";
import {useMemo,useState} from "react";
import {repeatSpacingMeters} from "./label-repetition";
import type {Layer} from "./types";
import {fieldInfo,normalizeStyle,uniqueClasses,graduatedClasses,geometryType,type Mode,type StyleConfig,type LabelStyle} from "./layer-style";

export function effectiveStyle(layer:Layer):StyleConfig {
 const style=normalizeStyle(layer.styleJson||{});
 if(!layer.styleJson||layer.styleJson==="{}")style.outline=layer.color;
 return style;
}
function valueText(v:unknown){if(v===null||v===undefined)return "—";return typeof v==="object"?JSON.stringify(v):String(v)}
export default function LayerProperties({layer,features,close,onSave}:{layer:Layer;features:any[];close:()=>void;onSave:(changes:Record<string,any>)=>Promise<boolean>}){
 const fields=useMemo(()=>fieldInfo(features),[features]),numerics=fields.filter(f=>f.numeric);
 const types=useMemo(()=>new Set(features.map(f=>geometryType(f.geometry))),[features]);
 const [style,setStyle]=useState(()=>effectiveStyle(layer)),[name,setName]=useState(layer.name),[color,setColor]=useState(layer.color),[opacity,setOpacity]=useState(layer.opacity),[weight,setWeight]=useState(layer.weight),[tab,setTab]=useState<"symbology"|"labels"|"attributes">("symbology"),[err,setErr]=useState(""),[limited,setLimited]=useState(false),[saving,setSaving]=useState(false),[search,setSearch]=useState("");
 const [page,setPage]=useState(0);
 const [rows,filteredCount]=useMemo(()=>{
  const query=search.trim().toLocaleLowerCase("pt-BR");
  const result=query?features.filter(f=>Object.values(f?.properties||{}).some(v=>valueText(v).toLocaleLowerCase("pt-BR").includes(query))):features;
  return [result.slice(page*50,page*50+50),result.length] as const;
 },[features,search,page]);
 const labelUpdate=(changes:Partial<LabelStyle>)=>setStyle(s=>({...s,labels:{...s.labels,...changes}}));
 const styleUpdate=(changes:Partial<StyleConfig>)=>setStyle(s=>({...s,...changes}));
 function changeMode(mode:Mode){
  const eligible=mode==="graduated"?numerics:fields;
  setStyle(s=>({...s,mode,field:eligible.some(f=>f.name===s.field)?s.field:eligible[0]?.name||"",classes:[]}));
  setErr("");setLimited(false);
 }
 function classify(){
  if(!style.field){setErr("Selecione um campo da tabela de atributos.");return}
  if(style.mode==="unique"){const r=uniqueClasses(features,style.field);styleUpdate({classes:r.classes});setLimited(r.limited);}
  else if(style.mode==="graduated"){const c=graduatedClasses(features,style.field,style.classCount,style.method);styleUpdate({classes:c});setLimited(false);if(!c.length){setErr("O campo não contém valores numéricos válidos.");return}}
  setErr("");
 }
 function updateClass(index:number,change:Record<string,any>){setStyle(s=>({...s,classes:s.classes.map((c,i)=>i===index?{...c,...change}:c)}))}
 async function save(){
  if(!name.trim()){setErr("Informe um nome para a camada.");return}
  if(style.mode!=="single"&&(!style.field||!style.classes.length)){setErr("Clique em Classificar para gerar as classes antes de salvar.");setTab("symbology");return}
  if(style.labels.enabled&&style.labels.repeatEnabled&&(!Number.isFinite(style.labels.repeatDistance)||style.labels.repeatDistance<.01||style.labels.repeatDistance>100000)){setErr("Informe uma distância válida para a repetição de rótulos.");setTab("labels");return}
  if(style.labels.enabled&&!style.labels.field){setErr("Selecione o campo de rotulagem.");setTab("labels");return}
  setSaving(true);setErr("");
  try{const ok=await onSave({name,color,opacity,weight,style});if(ok)close();else setErr("Não foi possível salvar as propriedades.");}catch(e:any){setErr(e.message||"Não foi possível salvar.")}finally{setSaving(false)}
 }
 const mayBeLine=types.has("line")||types.has("mixed"),mayBePoint=types.has("point")||types.has("mixed"),mayBeArea=types.has("polygon")||types.has("mixed");
 return <div className="modal-backdrop" onClick={()=>!saving&&close()}><section className="modal layer-properties" role="dialog" aria-modal="true" aria-label={"Propriedades de "+layer.name} onClick={e=>e.stopPropagation()}>
  <div className="modalhead"><div><h2>Propriedades da camada</h2><p>{layer.name} · {features.length.toLocaleString("pt-BR")} feições</p></div><button className="iconbutton" aria-label="Fechar" onClick={close}>×</button></div>
  <div className="prop-tabs" role="tablist">{[["symbology","Simbologia"],["labels","Rótulos"],["attributes","Atributos"]].map(([k,v])=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?"selected":""} onClick={()=>{setTab(k as any);setErr("")}}>{v}</button>)}</div>
  <div className="prop-content">
   {tab==="symbology"&&<>
    <label>Nome da camada<input maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>Tipo de simbologia<select value={style.mode} onChange={e=>changeMode(e.target.value as Mode)}><option value="single">Símbolo único</option><option value="unique" disabled={!fields.length}>Valores únicos (categorizada)</option><option value="graduated" disabled={!numerics.length}>Graduada (campo numérico)</option></select></label>
    {style.mode!=="single"&&<div className="classify-box">
     <label>Campo de classificação<select value={style.field} onChange={e=>{styleUpdate({field:e.target.value,classes:[]});setLimited(false)}}><option value="">Selecione um campo</option>{(style.mode==="graduated"?numerics:fields).map(f=><option value={f.name} key={f.name}>{f.name}</option>)}</select></label>
     {style.mode==="graduated"&&<div className="prop-grid"><label>Método<select value={style.method} onChange={e=>styleUpdate({method:e.target.value as "equal"|"quantile",classes:[]})}><option value="equal">Intervalos iguais</option><option value="quantile">Quantis</option></select></label><label>Número de classes<select value={style.classCount} onChange={e=>styleUpdate({classCount:Number(e.target.value),classes:[]})}>{[2,3,4,5,6,7,8,9,10].map(n=><option key={n}>{n}</option>)}</select></label></div>}
     <button className="secondary wide" onClick={classify}>Classificar valores</button>
     {limited&&<p className="muted">Mais de 100 valores distintos: os mais frequentes foram classificados. Os demais usam a cor padrão.</p>}
     {style.classes.length>0&&<><div className="class-row class-header"><span>Cor</span><span>Rótulo da legenda</span><span>Feições</span></div><div className="class-list">{style.classes.map((c,i)=><div className="class-row" key={c.key}><input type="color" value={c.color} aria-label={"Cor de "+c.label} onChange={e=>updateClass(i,{color:e.target.value})}/><input value={c.label} aria-label={"Nome da classe "+(i+1)} onChange={e=>updateClass(i,{label:e.target.value})}/><span>{c.count??"—"}</span></div>)}</div></>}
    </div>}
    <div className="prop-grid">
     <label>{style.mode==="single"?(mayBeLine&&!mayBeArea&&!mayBePoint?"Cor da linha":"Cor do símbolo"):"Cor dos demais valores"}<div className="color-control"><input type="color" value={color} onChange={e=>setColor(e.target.value)}/><span>{color.toUpperCase()}</span></div></label>
     {(mayBeArea||mayBePoint)&&<label>Cor do contorno<div className="color-control"><input type="color" value={style.outline} onChange={e=>styleUpdate({outline:e.target.value})}/><span>{style.outline.toUpperCase()}</span></div></label>}
     <label>Opacidade <span className="value-label">{Math.round(opacity*100)}%</span><input type="range" min="0" max="1" step=".05" value={opacity} onChange={e=>setOpacity(Number(e.target.value))}/></label>
     <label>Espessura <span className="value-label">{weight} px</span><input type="range" min="1" max="12" step="1" value={weight} onChange={e=>setWeight(Number(e.target.value))}/></label>
     {mayBePoint&&<label>Raio do ponto <span className="value-label">{style.pointSize} px</span><input type="range" min="1" max="20" step="1" value={style.pointSize} onChange={e=>styleUpdate({pointSize:Number(e.target.value)})}/></label>}
     <label>Traçado<select value={style.dash} onChange={e=>styleUpdate({dash:e.target.value as StyleConfig["dash"]})}><option value="solid">Contínuo</option><option value="dash">Tracejado</option><option value="dot">Pontilhado</option></select></label>
    </div>
    {fields.length===0&&<div className="notice">Esta camada não contém campos de atributos. Para shapefile, verifique se o ZIP também inclui o arquivo .dbf.</div>}
   </>}
   {tab==="labels"&&<>
    <label className="check-row"><input type="checkbox" checked={style.labels.enabled} disabled={!fields.length} onChange={e=>labelUpdate({enabled:e.target.checked,field:style.labels.field||fields[0]?.name||""})}/> Exibir rótulos</label>
    {!fields.length?<div className="notice">Não há campos na tabela de atributos para rotular.</div>:style.labels.enabled&&<>
     <label>Campo de rotulagem<select value={style.labels.field} onChange={e=>labelUpdate({field:e.target.value})}><option value="">Selecione um campo</option>{fields.map(f=><option value={f.name} key={f.name}>{f.name}</option>)}</select></label>
     <div className="label-demo"><span style={{color:style.labels.color,fontSize:style.labels.size,fontWeight:style.labels.bold?700:400,paintOrder:"stroke fill",WebkitTextStroke:`${style.labels.haloWidth*2}px ${style.labels.halo}`}}>{features.find(f=>f?.properties?.[style.labels.field]!=null)?.properties?.[style.labels.field]?.toString().slice(0,65)||"Exemplo de rótulo"}</span></div>
     <div className="prop-grid">
      <label>Tamanho da fonte <span className="value-label">{style.labels.size} px</span><input type="range" min="8" max="24" step="1" value={style.labels.size} onChange={e=>labelUpdate({size:Number(e.target.value)})}/></label>
      <label>Zoom mínimo <span className="value-label">{style.labels.minZoom}</span><input type="range" min="1" max="20" value={style.labels.minZoom} onChange={e=>labelUpdate({minZoom:Number(e.target.value)})}/></label>
      <label>Cor do texto<div className="color-control"><input type="color" value={style.labels.color} onChange={e=>labelUpdate({color:e.target.value})}/><span>{style.labels.color.toUpperCase()}</span></div></label>
      <label>Cor do halo<div className="color-control"><input type="color" value={style.labels.halo} onChange={e=>labelUpdate({halo:e.target.value})}/><span>{style.labels.halo.toUpperCase()}</span></div></label>
      <label>Espessura do halo <span className="value-label">{style.labels.haloWidth} px</span><input type="range" min="0" max="4" step=".5" value={style.labels.haloWidth} onChange={e=>labelUpdate({haloWidth:Number(e.target.value)})}/></label>
      <label>Posicionamento<select value={style.labels.placement} onChange={e=>labelUpdate({placement:e.target.value as LabelStyle["placement"]})}><option value="auto">Automático</option><option value="center">Centralizado</option><option value="above">Acima da feição</option></select></label>
     </div>
     <label className="check-row"><input type="checkbox" checked={style.labels.bold} onChange={e=>labelUpdate({bold:e.target.checked})}/> Negrito</label>
     <label className="check-row"><input type="checkbox" checked={style.labels.avoidOverlap} onChange={e=>labelUpdate({avoidOverlap:e.target.checked})}/> Evitar sobreposição de rótulos</label>
     <div className="repeat-label-box">
      <h3>Repetição de nomes iguais</h3>
      <label className="check-row"><input type="checkbox" checked={style.labels.repeatEnabled} onChange={e=>labelUpdate({repeatEnabled:e.target.checked})}/> Controlar repetição de rótulos por distância</label>
      {style.labels.repeatEnabled&&<>
       <div className="repeat-label-grid"><label>Até quantos rótulos<input type="number" min="1" max="100" step="1" value={style.labels.repeatCount} onChange={e=>labelUpdate({repeatCount:Math.max(1,Math.min(100,Number(e.target.value)||1))})}/></label><label>A cada<input type="number" min=".01" max="100000" step="any" value={style.labels.repeatDistance} onChange={e=>labelUpdate({repeatDistance:e.target.value===""?0:Number(e.target.value)})}/></label><label>Unidade<select value={style.labels.repeatUnit} onChange={e=>labelUpdate({repeatUnit:e.target.value as "m"|"km"})}><option value="m">Metros (m)</option><option value="km">Quilômetros (km)</option></select></label></div>
       <p className="muted">Distância mínima entre rótulos de mesmo nome: {(repeatSpacingMeters(style.labels)||0).toLocaleString("pt-BR",{maximumFractionDigits:2})} m. Nomes repetidos em trechos distintos também são considerados. A prevenção de sobreposição pode reduzir a quantidade visível.</p>
      </>}
     </div>
    </>}
   </>}
   {tab==="attributes"&&<>
    <div className="attrs-tools"><label>Pesquisar atributos<input value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder="Pesquisar valor…"/></label><span>{filteredCount.toLocaleString("pt-BR")} registros</span></div>
    {fields.length?<><div className="attribute-table"><table><thead><tr><th>#</th>{fields.map(f=><th key={f.name}>{f.name}<small>{f.numeric?"Numérico":"Texto"}</small></th>)}</tr></thead><tbody>{rows.map((f,i)=><tr key={i}><td>{page*50+i+1}</td>{fields.map(field=><td key={field.name} title={valueText(f?.properties?.[field.name])}>{valueText(f?.properties?.[field.name]).slice(0,150)}</td>)}</tr>)}</tbody></table></div><div className="attrs-pages"><button className="secondary" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>Página {page+1} de {Math.max(1,Math.ceil(filteredCount/50))}</span><button className="secondary" disabled={(page+1)*50>=filteredCount} onClick={()=>setPage(p=>p+1)}>Próxima</button></div></>:<div className="notice">Nenhum atributo disponível.</div>}
   </>}
  </div>
  {err&&<div className="notice error">{err}</div>}
  <div className="modal-actions"><button className="secondary" disabled={saving} onClick={close}>Cancelar</button><button className="primary" disabled={saving} onClick={save}>{saving?"Salvando…":"Aplicar propriedades"}</button></div>
 </section></div>
}
