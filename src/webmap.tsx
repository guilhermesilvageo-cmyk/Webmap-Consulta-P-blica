"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {api,post} from "./client-api";
import {categories,categoryInfo} from "./categories";
import type {Project,Layer,Point} from "./types";
import {importGeometry} from "./import-geometry";
import {matrixFromQRCode,svgForMatrix,pngForMatrix,type QRMatrix} from "./qr-export";
import LayerProperties,{effectiveStyle} from "./layer-properties";
import {pathStyle} from "./layer-style";
import {renderMapLabels} from "./map-labels";
import {moveLayer,layerPaneName,layerPaneLevel} from "./layer-order";

declare global {interface Window{L:any;QRCode:any;QRErrorCorrectLevel:any}}
const scripts:Record<string,Promise<void>>={};
function loadScript(url:string){
 if(!scripts[url])scripts[url]=new Promise<void>((resolve,reject)=>{const s=document.createElement("script");s.src=url;s.onload=()=>resolve();s.onerror=()=>reject(new Error("Não foi possível carregar um componente do mapa."));document.head.appendChild(s);});
 return scripts[url];
}
const basemaps:Record<string,{url:string;attribution:string;maxZoom:number}>={
 street:{url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:19},
 light:{url:"https://tile.openstreetmap.org/{z}/{x}/{y}.png",attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:19},
 satellite:{url:"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",attribution:"Esri, Maxar, Earthstar Geographics, GIS User Community",maxZoom:19}
};
function popup(properties:Record<string,any>|null|undefined,title:string){
 const box=document.createElement("div"),head=document.createElement("strong");head.textContent=title;box.appendChild(head);
 if(properties)for(const [k,v] of Object.entries(properties).slice(0,20)){if(v==null)continue;const row=document.createElement("div");row.style.marginTop="5px";row.textContent=k+": "+(typeof v==="object"?JSON.stringify(v):String(v)).slice(0,200);box.appendChild(row)}
 return box;
}
function download(content:string|Blob,mime:string,name:string){
 const u=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type:mime}));const a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
}
function saveName(name:string){return name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9_-]+/g,"_").replace(/^_+|_+$/g,"")||"webmap"}
function QR({url,filename}:{url:string;filename:string}){
 const [matrix,setMatrix]=useState<QRMatrix|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{let alive=true;setMatrix(null);setError("");loadScript("/vendor/qr.js").then(()=>{const qr=new window.QRCode(-1,window.QRErrorCorrectLevel.M);qr.addData(url);qr.make();if(alive)setMatrix(matrixFromQRCode(qr))}).catch(()=>{if(alive)setError("Não foi possível gerar o QR Code.")});return ()=>{alive=false}},[url]);
 async function savePng(){if(!matrix)return;setBusy(true);setError("");try{download(await pngForMatrix(matrix),"image/png",filename+".png")}catch(e:any){setError(e.message||"Erro ao exportar PNG.")}finally{setBusy(false)}}
 return <div className="qr-export">
 {matrix?<svg id="share-qr" xmlns="http://www.w3.org/2000/svg" className="qr" viewBox={`0 0 ${matrix.n} ${matrix.n}`} shapeRendering="crispEdges" role="img" aria-label="QR Code do WebMap"><rect width={matrix.n} height={matrix.n} fill="white"/><path d={matrix.d} fill="#000"/></svg>:<div className="qrplaceholder">{error||"Gerando QR Code…"}</div>}
 <div className="qr-downloads">
 <button type="button" className="secondary" disabled={!matrix||busy} onClick={savePng}>{busy?"Exportando…":"Baixar PNG"}</button>
 <button type="button" className="secondary" disabled={!matrix} onClick={()=>matrix&&download(svgForMatrix(matrix),"image/svg+xml",filename+".svg")}>Baixar SVG</button>
 </div>
 <p className="muted">PNG de alta resolução (mín. 1.600 px) ou SVG vetorial para inserir no layout do mapa. Mantenha a margem branca do código na impressão.</p>
 {error&&matrix&&<div className="notice error">{error}</div>}
 </div>;
}
export default function WebMap({mapId,admin}:{mapId:string;admin:boolean}){
 const [project,setProject]=useState<Project|null>(null),[layers,setLayers]=useState<Layer[]>([]),[points,setPoints]=useState<Point[]>([]),[error,setError]=useState(""),[fatal,setFatal]=useState(""),[toast,setToast]=useState(""),[ready,setReady]=useState(false),[tab,setTab]=useState<"layers"|"points">("layers"),[adding,setAdding]=useState(false),[draft,setDraft]=useState<{lat:number;lng:number}|null>(null),[category,setCategory]=useState(""),[busy,setBusy]=useState(false),[modal,setModal]=useState<"share"|"upload"|"settings"|null>(null),[hidden,setHidden]=useState<Record<string,boolean>>({}),[localBase,setLocalBase]=useState<string|null>(null),[filter,setFilter]=useState(""),[showPoints,setShowPoints]=useState(true),[uploadType,setUploadType]=useState("file"),[file,setFile]=useState<File|null>(null),[layerName,setLayerName]=useState(""),[wmsUrl,setWmsUrl]=useState(""),[wmsLayer,setWmsLayer]=useState(""),[editName,setEditName]=useState(""),[editDesc,setEditDesc]=useState(""),[layerError,setLayerError]=useState<string[]>([]);
 const [reorderBusy,setReorderBusy]=useState(false),[dragId,setDragId]=useState<string|null>(null),[dropTarget,setDropTarget]=useState<{id:string;side:"before"|"after"}|null>(null);
 const reordering=useRef(false);
 const [properties,setProperties]=useState<{layer:Layer;features:any[]}|null>(null),[styleLoading,setStyleLoading]=useState("");
 const labelGroup=useRef<any>(null),refreshLabelsRef=useRef<()=>void>(()=>{});
 const container=useRef<HTMLDivElement>(null),map=useRef<any>(null),layerObjects=useRef<Record<string,any>>({}),layerData=useRef<Record<string,any>>({}),pointGroup=useRef<any>(null),draftMarker=useRef<any>(null),base=useRef<any>(null),addingRef=useRef(false),activeRef=useRef(false),publicProjectRef=useRef<Project|null>(null),timer=useRef<any>(null),mounted=useRef(true);
 const filtered=useMemo(()=>filter?points.filter(p=>p.category===filter):points,[points,filter]);
 function notify(message:string){setToast(message);clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(""),4200)}
 function fail(error:any){setError(error?.message||"Erro inesperado.");}
 async function fetchProject(){const r=await api<{project:Project;layers:Layer[]}>("project",{map:mapId});if(mounted.current){setProject(r.project);setLayers(prev=>JSON.stringify(prev)===JSON.stringify(r.layers)?prev:r.layers);publicProjectRef.current=r.project;}return r;}
 async function fetchPoints(){const r=await api<{points:Point[]}>("points",{map:mapId});if(mounted.current)setPoints(r.points);}
 useEffect(()=>{
  mounted.current=true;let alive=true;
  fetchProject().catch(e=>{if(alive)setFatal(e.message)});fetchPoints().catch(()=>{});
  const poll=setInterval(()=>{fetchPoints().catch(()=>{});if(!admin)fetchProject().catch(()=>{});},5000);
  return ()=>{alive=false;mounted.current=false;clearInterval(poll);clearTimeout(timer.current)};
 },[mapId,admin]);
 useEffect(()=>{addingRef.current=adding;activeRef.current=!!project?.active;if(container.current)container.current.classList.toggle("drawing",adding)},[adding,project?.active]);
 useEffect(()=>{if(draft && window.innerWidth<=720)setTimeout(()=>document.querySelector(".draft-form")?.scrollIntoView({behavior:"smooth",block:"center"}),100);},[draft]);
 useEffect(()=>{if(adding && window.innerWidth<=720)document.querySelector(".maparea")?.scrollIntoView({behavior:"smooth",block:"start"});},[adding]);
 const projectLoaded=!!project;
 useEffect(()=>{
  if(!projectLoaded||!container.current)return;
  let alive=true;
  loadScript("/vendor/leaflet/leaflet.js").then(()=>{
   if(!alive||!container.current||map.current)return;
   const L=window.L,p=publicProjectRef.current!;const m=L.map(container.current,{zoomControl:false,preferCanvas:true}).setView([p.lat,p.lng],p.zoom);map.current=m;
   L.control.zoom({position:"topright"}).addTo(m);L.control.scale({position:"bottomleft",imperial:false}).addTo(m);
   m.on("click",(e:any)=>{if(addingRef.current&&activeRef.current){setDraft({lat:e.latlng.lat,lng:((e.latlng.lng+180)%360+360)%360-180});setAdding(false);setCategory("");setError("")}});
   m.createPane("referenceStack").style.zIndex="410";
   m.createPane("labelsPane").style.zIndex="625";m.getPane("labelsPane").style.pointerEvents="none";
   m.createPane("contributionPane").style.zIndex="650";
   pointGroup.current=L.layerGroup().addTo(m);labelGroup.current=L.layerGroup().addTo(m);
   m.on("moveend zoomend",()=>refreshLabelsRef.current());
   setReady(true);setTimeout(()=>m.invalidateSize(),100);
  }).catch(e=>setFatal(e.message));
  return ()=>{alive=false;if(map.current){map.current.remove();map.current=null;layerObjects.current={};base.current=null;pointGroup.current=null;labelGroup.current=null;draftMarker.current=null;refreshLabelsRef.current=()=>{}}setReady(false)};
 },[projectLoaded,mapId]);
 useEffect(()=>{
  if(!ready||!map.current||!project)return;
  const b=basemaps[localBase||project.basemap]||basemaps.street;
  if(base.current)base.current.remove();base.current=window.L.tileLayer(b.url,{attribution:b.attribution,maxZoom:b.maxZoom,className:(localBase||project.basemap)==="light"?"basemap-light":""}).addTo(map.current);base.current.bringToBack();
 },[ready,project?.basemap,localBase]);
 useEffect(()=>{
  if(!ready||!map.current)return;let alive=true;const L=window.L,m=map.current;
  const ids=new Set(layers.map(l=>l.id));
  for(const id of Object.keys(layerObjects.current))if(!ids.has(id)){layerObjects.current[id].remove();delete layerObjects.current[id];delete layerData.current[id];}
  async function render(){
   const err:string[]=[];
   for(const [index,l] of layers.entries()){
    let obj=layerObjects.current[l.id];
    const paneName=layerPaneName(l.id);
    const pane=m.getPane(paneName)||m.createPane(paneName,m.getPane("referenceStack"));
    pane.style.zIndex=String(layerPaneLevel(index,layers.length));
    try{
     if(!obj){
      if(l.kind==="wms")obj=L.tileLayer.wms(l.url,{layers:l.serviceLayer,format:"image/png",transparent:true,opacity:l.opacity,version:"1.1.1",pane:paneName});
      else{
       const data=layerData.current[l.id]||await api<any>("layer",{map:mapId,id:l.id});
       layerData.current[l.id]=data;if(!alive)return;
       const appearance=effectiveStyle(l);
       obj=L.geoJSON(data,{pane:paneName,style:(f:any)=>pathStyle(appearance,f,l.color,l.opacity,l.weight),pointToLayer:(f:any,latlng:any)=>L.circleMarker(latlng,{...pathStyle(appearance,f,l.color,l.opacity,l.weight),pane:paneName}),onEachFeature:(f:any,layer:any)=>layer.bindPopup(()=>popup(f.properties,l.name))});
      }
      if(!alive)return;layerObjects.current[l.id]=obj;
     }
     if(l.kind==="wms")obj.setOpacity(l.opacity);else{const appearance=effectiveStyle(l);obj.setStyle((f:any)=>pathStyle(appearance,f,l.color,l.opacity,l.weight));const resize=(child:any)=>{if(child.setRadius)child.setRadius(appearance.pointSize);else if(child.eachLayer)child.eachLayer(resize)};obj.eachLayer(resize);}
     const visible=admin?!!l.visible:(hidden[l.id]??!!l.visible);
     if(visible&&!m.hasLayer(obj))obj.addTo(m);else if(!visible&&m.hasLayer(obj))obj.remove();
    }catch{err.push(l.name)}
   }
   if(alive){
    setLayerError(err);
    refreshLabelsRef.current=()=>{
     if(!labelGroup.current||!map.current)return;
     renderMapLabels(L,m,labelGroup.current,layers.filter(l=>l.kind==="vector"&&(admin?!!l.visible:(hidden[l.id]??!!l.visible))&&layerObjects.current[l.id]&&m.hasLayer(layerObjects.current[l.id])).map(l=>({object:layerObjects.current[l.id],style:effectiveStyle(l)})));
    };
    refreshLabelsRef.current();
   }
  }
  render();return ()=>{alive=false};
 },[ready,layers,hidden,mapId]);
 useEffect(()=>{
  if(!ready||!pointGroup.current)return;const L=window.L,g=pointGroup.current;g.clearLayers();
  if(showPoints)for(const p of filtered){const c=categoryInfo(p.category);const marker=L.circleMarker([p.lat,p.lng],{pane:"contributionPane",radius:7,color:"#fff",weight:2,fillColor:c?.color||"#136c68",fillOpacity:1});marker.bindPopup(()=>popup({Latitude:p.lat.toFixed(6),Longitude:p.lng.toFixed(6)},c?.label||p.category));g.addLayer(marker);}
  if(draftMarker.current)draftMarker.current.bringToFront();
 },[ready,filtered,showPoints]);
 useEffect(()=>{
  if(!ready||!map.current)return;
  if(draftMarker.current){draftMarker.current.remove();draftMarker.current=null}
  if(draft){draftMarker.current=window.L.circleMarker([draft.lat,draft.lng],{pane:"contributionPane",radius:11,color:"#fff",weight:3,fillColor:"#152b30",fillOpacity:1}).addTo(map.current);}
 },[ready,draft]);
 function begin(){if(!project?.active){notify("A coleta está encerrada.");return}setAdding(true);setDraft(null);setCategory("");setError("");setTab("points")}
 function cancel(){setAdding(false);setDraft(null);setCategory("");setError("")}
 async function savePoint(){if(!draft||!category)return;setBusy(true);setError("");try{const {point}=await post<{point:Point}>("add-point",{mapId,...draft,category});setPoints(prev=>[point,...prev.filter(p=>p.id!==point.id)]);cancel();notify("Contribuição registrada!")}catch(e){fail(e)}finally{setBusy(false)}}
 async function updateProject(changes:Record<string,any>){try{const {project:p}=await post<{project:Project}>("update",{mapId,...changes});setProject(p);publicProjectRef.current=p;return true}catch(e){fail(e);return false}}
 async function saveView(){if(!map.current)return;const c=map.current.getCenter();if(await updateProject({lat:c.lat,lng:((c.lng+180)%360+360)%360-180,zoom:map.current.getZoom()}))notify("Vista inicial salva.")}
 async function updateLayer(l:Layer,change:Record<string,any>){try{const {layer}=await post<{layer:Layer}>("update-layer",{mapId,id:l.id,...change});setLayers(prev=>prev.map(x=>x.id===l.id?layer:x));return true;}catch(e){fail(e);return false;}}
 async function reorderLayer(source:string,target:string,side:"before"|"after"){
  if(!admin||reordering.current)return;
  const next=moveLayer(layers,source,target,side);if(next===layers)return;
  const old=layers;reordering.current=true;setReorderBusy(true);setError("");setLayers(next);
  try{const r=await post<{layers:Layer[]}>("reorder-layers",{mapId,order:next.map(l=>l.id)});setLayers(r.layers);notify("Ordem das camadas salva.");}
  catch(e){setLayers(old);fail(e);fetchProject().catch(()=>{});}
  finally{reordering.current=false;setReorderBusy(false);}
 }
 function endDrag(){setDragId(null);setDropTarget(null)}
 function dragOverLayer(e:React.DragEvent<HTMLDivElement>,id:string){
  if(!admin||!dragId||dragId===id||reorderBusy)return;
  e.preventDefault();e.dataTransfer.dropEffect="move";
  const rect=e.currentTarget.getBoundingClientRect();const side=e.clientY<rect.top+rect.height/2?"before":"after";
  setDropTarget(prev=>prev?.id===id&&prev.side===side?prev:{id,side});
 }
 function dropLayer(e:React.DragEvent<HTMLDivElement>,id:string){
  if(!admin||reorderBusy)return;e.preventDefault();const source=e.dataTransfer.getData("text/plain")||dragId;
  const rect=e.currentTarget.getBoundingClientRect(),side=e.clientY<rect.top+rect.height/2?"before":"after";
  if(source)reorderLayer(source,id,side);endDrag();
 }
 async function openProperties(l:Layer){
  setStyleLoading(l.id);setError("");
  try{const data=layerData.current[l.id]||await api<any>("layer",{map:mapId,id:l.id});layerData.current[l.id]=data;setProperties({layer:l,features:data.features||[]});}
  catch(e){fail(e)}finally{setStyleLoading("")}
 }
 async function deleteLayer(l:Layer){if(!confirm("Excluir a camada "+l.name+"?"))return;try{await post("delete-layer",{mapId,id:l.id});setLayers(prev=>prev.filter(x=>x.id!==l.id));notify("Camada removida.")}catch(e){fail(e)}}
 async function deletePoint(p:Point){if(!confirm("Excluir esta contribuição?"))return;try{await post("delete-point",{mapId,id:p.id});setPoints(prev=>prev.filter(x=>x.id!==p.id));notify("Contribuição excluída.")}catch(e){fail(e)}}
 async function upload(e:React.FormEvent){
  e.preventDefault();setBusy(true);setError("");
  try{
   let payload:any={mapId,name:layerName.trim(),kind:uploadType==="wms"?"wms":"vector",color:["#247d94","#7c6fb9","#c27836","#4c8c56"][layers.length%4]};
   if(uploadType==="file"){if(!file)throw new Error("Selecione um arquivo geográfico.");const geojson=await importGeometry(file);if(!geojson.features.length)throw new Error("A camada não contém feições.");payload.geojson=geojson;payload.name=payload.name||file.name.replace(/\.[^.]+$/,"");}
   else{payload.url=wmsUrl;payload.serviceLayer=wmsLayer;}
   const {layer}=await post<{layer:Layer}>("add-layer",payload);setLayers(prev=>[layer,...prev]);setModal(null);notify("Camada adicionada.");
  }catch(e){fail(e)}finally{setBusy(false)}
 }
 async function fitLayer(l:Layer){const o=layerObjects.current[l.id];if(o?.getBounds&&o.getBounds().isValid())map.current.fitBounds(o.getBounds(),{padding:[35,35],maxZoom:17});else notify("A extensão não está disponível para esta camada.")}
 function exportPoints(format:string){
  const name=saveName(project?.name||"webmap"),records=points;
  if(format==="geojson"){const g={type:"FeatureCollection",features:records.map(p=>({type:"Feature",geometry:{type:"Point",coordinates:[p.lng,p.lat]},properties:{id:p.id,uso_id:p.category,uso:categoryInfo(p.category)?.label||p.category,data_utc:p.createdAt,projeto:mapId}}))};download(JSON.stringify(g,null,2),"application/geo+json",name+"_contribuicoes.geojson")}
  else{const esc=(s:any)=>'"'+String(s??"").replace(/"/g,'""')+'"';const csv=["id;longitude;latitude;uso_id;uso;data_utc",...records.map(p=>[p.id,p.lng,p.lat,p.category,categoryInfo(p.category)?.label||p.category,p.createdAt].map(esc).join(";"))].join("\r\n");download("\uFEFF"+csv,"text/csv;charset=utf-8",name+"_contribuicoes.csv")}
  notify("Arquivo exportado.");
 }
 function openModal(v:"share"|"upload"|"settings"){setError("");setModal(v);if(v==="upload"){setFile(null);setLayerName("");setWmsUrl("");setWmsLayer("");setUploadType("file")}if(v==="settings"){setEditName(project?.name||"");setEditDesc(project?.description||"")}}
 async function copyLink(){try{await navigator.clipboard.writeText(publicUrl);notify("Link copiado!")}catch{const el=document.querySelector<HTMLInputElement>("#share-url");el?.select();try{document.execCommand("copy");notify("Link copiado!")}catch{notify("Selecione e copie o endereço.")}}}
 const publicUrl=typeof window!=="undefined"?window.location.origin+"/mapa/"+mapId:"";
 if(fatal)return <main className="empty full-empty"><img src="/favicon.svg" width="64" height="64" alt=""/><h1>WebMap indisponível</h1><p>{fatal}</p><a href="/" className="button secondary">Página inicial</a></main>;
 if(!project)return <main className="empty full-empty"><img src="/favicon.svg" width="50" height="50" alt=""/><h2>Carregando WebMap…</h2></main>;
 return <div className="workspace">
  <header className="topbar mapbar"><div className="mapbrand">{admin&&<a className="backbutton" href="/" aria-label="Meus WebMaps" title="Meus WebMaps">‹</a>}<img src="/favicon.svg" width="34" height="34" alt=""/><div><strong>{project.name}</strong><small>{admin?"Editor do WebMap":"Mapeamento participativo"}</small></div></div><div className="toolbar">
    {admin?<><button className="secondary settings-button" onClick={()=>openModal("settings")}>⚙ <span>Configurar</span></button><button className="primary" onClick={()=>openModal("share")}>▦ <span>Compartilhar</span></button></>:<span className={project.active?"status open":"status closed"}>{project.active?"Coleta aberta":"Coleta encerrada"}</span>}
  </div></header>
  <div className="workarea">
   <aside className="sidebar">
    {admin?<><div className="sidebar-top"><div className="statusline"><span className={project.active?"status open":"status closed"}>{project.active?"Coleta aberta":"Coleta encerrada"}</span><button className="textbutton" onClick={async()=>{if(await updateProject({active:project.active?0:1}))notify(project.active?"Coleta encerrada.":"Coleta reaberta.")}}>{project.active?"Encerrar":"Reabrir"}</button></div><div className="stats"><div><strong>{layers.length}</strong><span>Camadas</span></div><div><strong>{points.length}</strong><span>Contribuições</span></div></div></div><div className="tabs"><button className={tab==="layers"?"selected":""} onClick={()=>setTab("layers")}>Camadas</button><button className={tab==="points"?"selected":""} onClick={()=>setTab("points")}>Pontos</button></div></>:<div className="participant-intro"><h2>Onde deve ser usado o recurso hídrico?</h2>{project.description&&<p>{project.description}</p>}<p>Indique um local no mapa e selecione a finalidade de uso pretendida.</p>{!project.active&&<div className="notice">Esta coleta está encerrada.</div>}</div>}
    <div className="sidecontent">
      {((admin&&tab==="points")||!admin)&&<section className="contribute">
        {draft?<div className="draft-form"><h3>Qual é o uso pretendido?</h3><p className="coordinates">{draft.lat.toFixed(5)}°, {draft.lng.toFixed(5)}°</p><label>Categoria obrigatória<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Selecione uma categoria</option>{categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>{category&&<p className="category-detail">{categoryInfo(category)?.detail}</p>}{error&&!modal&&<div className="notice error">{error}</div>}<button className="primary wide" disabled={!category||busy} onClick={savePoint}>{busy?"Salvando…":"Confirmar contribuição"}</button><button className="secondary wide" disabled={busy} onClick={cancel}>Cancelar</button></div>:adding?<div className="instruction"><strong>Selecione o local no mapa</strong><p>Clique ou toque na localização desejada.</p><button className="secondary wide" onClick={cancel}>Cancelar</button></div>:<button className="primary wide addpoint" disabled={!project.active||!ready} onClick={begin}>＋ Adicionar ponto</button>}
        <div className="sectionhead"><h3>Contribuições</h3><span className="count">{points.length}</span></div>
        <div className="legend-list">{categories.filter(c=>points.some(p=>p.category===c.id)||!admin).map(c=><button key={c.id} className={"legend-item "+(filter===c.id?"legend-active":"")} onClick={()=>setFilter(filter===c.id?"":c.id)} title={c.detail}><span className="dot" style={{background:c.color}}/><span>{c.label}</span><b>{points.filter(p=>p.category===c.id).length}</b></button>)}</div>
        {filter&&<button className="textbutton" onClick={()=>setFilter("")}>Limpar filtro</button>}
        <label className="checkboxline"><input type="checkbox" checked={showPoints} onChange={e=>setShowPoints(e.target.checked)}/> Mostrar pontos no mapa</label>
        {admin&&<><div className="exportrow"><button className="secondary" onClick={()=>exportPoints("geojson")}>↓ GeoJSON</button><button className="secondary" onClick={()=>exportPoints("csv")}>↓ CSV</button></div><div className="point-list">{filtered.length?filtered.map(p=><div className="pointrow" key={p.id}><button className="pointfocus" onClick={()=>map.current?.setView([p.lat,p.lng],Math.max(map.current.getZoom(),15))}><span className="dot" style={{background:categoryInfo(p.category)?.color}}/><div><strong>{categoryInfo(p.category)?.label}</strong><small>{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</small></div></button><button className="iconbutton danger" title="Excluir contribuição" aria-label="Excluir contribuição" onClick={()=>deletePoint(p)}>×</button></div>):<p className="muted">Nenhuma contribuição cadastrada.</p>}</div></>}
      </section>}
      {((admin&&tab==="layers")||!admin)&&<section className="layerssection">
       <div className="sectionhead"><h3>Camadas do mapa</h3><span className="count">{layers.length}</span></div>
       {admin&&<button className="secondary wide" onClick={()=>openModal("upload")} disabled={reorderBusy}>＋ Adicionar camada</button>}
       {admin&&layers.length>1&&<p className="layer-order-hint">Arraste para ordenar. As camadas no topo são desenhadas por cima.</p>}
       {!layers.length?<div className="layer-empty">{admin?"Adicione seus arquivos geográficos ou um serviço WMS.":"O administrador ainda não adicionou camadas."}</div>:layers.map((l,index)=>{const appearance=effectiveStyle(l),symbolized=appearance.mode!=="single"&&appearance.classes.length>0;return <div className={"layercard"+(dragId===l.id?" layer-dragging":"")+(dropTarget?.id===l.id?" layer-drop-"+dropTarget.side:"")} key={l.id} onDragOver={e=>dragOverLayer(e,l.id)} onDrop={e=>dropLayer(e,l.id)}>
        <div className="layerline">{admin&&<span className={"layer-grip"+(reorderBusy?" grip-disabled":"")} draggable={!reorderBusy&&layers.length>1} title="Arraste para mudar a ordem da camada" aria-label={"Arrastar camada "+l.name} onDragStart={e=>{if(reorderBusy||layers.length<2){e.preventDefault();return;}e.dataTransfer.setData("text/plain",l.id);e.dataTransfer.effectAllowed="move";setDragId(l.id)}} onDragEnd={endDrag}>⠿</span>}<input aria-label={"Mostrar camada "+l.name} type="checkbox" checked={admin?!!l.visible:(hidden[l.id]??!!l.visible)} onChange={e=>admin?updateLayer(l,{visible:e.target.checked?1:0}):setHidden(prev=>({...prev,[l.id]:e.target.checked}))}/><span className="layerswatch" style={{background:symbolized?`linear-gradient(135deg,${appearance.classes[0].color} 49%,${appearance.classes[appearance.classes.length-1].color} 51%)`:l.color}}/><div><strong>{l.name}</strong><small>{l.kind==="wms"?"Serviço WMS":l.featureCount+" feições"}{appearance.labels.enabled?" · Rótulos ativos":""}{layerError.includes(l.name)?" · Falha de carregamento":""}</small></div>{admin&&<div className="layer-order-controls"><button type="button" disabled={index===0||reorderBusy} title="Mover para cima" aria-label={"Mover "+l.name+" para cima"} onClick={()=>reorderLayer(l.id,layers[index-1].id,"before")}>↑</button><button type="button" disabled={index===layers.length-1||reorderBusy} title="Mover para baixo" aria-label={"Mover "+l.name+" para baixo"} onClick={()=>reorderLayer(l.id,layers[index+1].id,"after")}>↓</button></div>}{admin&&<button onClick={()=>deleteLayer(l)} className="iconbutton danger" title="Remover camada" aria-label="Remover camada" disabled={reorderBusy}>×</button>}</div>
        {symbolized&&<details className="style-legend" open={appearance.classes.length<=8}><summary>Legenda · {appearance.field}</summary><div>{appearance.classes.map(c=><div className="style-legend-row" key={c.key}><span style={{background:c.color}}/><span>{c.label}</span></div>)}<div className="style-legend-row"><span style={{background:l.color}}/><span>Demais valores</span></div></div></details>}
        {admin&&(l.kind==="wms"?<div className="layer-settings"><label>Opacidade <input aria-label="Opacidade" type="range" min="0" max="1" step=".05" value={l.opacity} onChange={e=>setLayers(prev=>prev.map(x=>x.id===l.id?{...x,opacity:Number(e.target.value)}:x))} onPointerUp={e=>updateLayer(l,{opacity:Number(e.currentTarget.value)})} onKeyUp={e=>updateLayer(l,{opacity:Number(e.currentTarget.value)})}/></label></div>:<div className="layer-actions"><button className="secondary" onClick={()=>openProperties(l)} disabled={styleLoading===l.id}>{styleLoading===l.id?"Carregando…":"Propriedades"}</button><button className="textbutton" onClick={()=>fitLayer(l)}>Zoom</button></div>)}
       </div>})}
       <div className="sectionhead"><h3>Mapa base</h3></div><div className="basechoices">{Object.entries({street:"Ruas",light:"Claro",satellite:"Satélite"}).map(([k,v])=><button key={k} className={(localBase||project.basemap)===k?"basechoice chosen":"basechoice"} onClick={()=>admin?updateProject({basemap:k}):setLocalBase(k)}><span className={"basethumb "+k}/>{v}</button>)}</div>
       {admin&&<button className="secondary wide saveview" onClick={saveView}>Salvar vista inicial</button>}
      </section>}
    </div>
    <div className="sidebar-footer">{admin?<a href={"/mapa/"+mapId} target="_blank" rel="noreferrer" className="textbutton">Visualizar como participante ↗</a>:<small>Usos agrupados a partir do art. 4º da Resolução CONAMA 357/2005.</small>}</div>
   </aside>
   <section className="maparea"><div ref={container} className="leaflet-container-host" aria-label="Mapa interativo"/>
    {adding&&<div className="mapbanner">Toque no mapa para marcar o local.</div>}
    {draft&&<div className="mapbanner">Local marcado. Selecione a categoria.</div>}
    {!ready&&<div className="mapbanner">Carregando mapa…</div>}
    <div className="mapbottom"><button className="map-control" title="Voltar à vista inicial" onClick={()=>map.current?.setView([project.lat,project.lng],project.zoom)}>⌂</button><button className="map-control" title="Mostrar todos os pontos" onClick={()=>{if(points.length)map.current?.fitBounds(points.map(p=>[p.lat,p.lng]),{padding:[30,30],maxZoom:16});else notify("Ainda não há pontos.")}}>◎</button></div>
    {!admin&&!adding&&!draft&&project.active&&<button className="map-mobile-add primary" onClick={begin}>＋ Adicionar ponto</button>}
    <div className="livebox"><span className="live-dot"/>{points.length} {points.length===1?"contribuição":"contribuições"}</div>
   </section>
  </div>
  {toast&&<div className="toast" role="status">{toast}</div>}
  {error&&!modal&&!draft&&<div className="toast toast-error" role="alert">{error}<button onClick={()=>setError("")} className="iconbutton">×</button></div>}
  {properties&&<LayerProperties layer={properties.layer} features={properties.features} close={()=>setProperties(null)} onSave={async changes=>{const ok=await updateLayer(properties.layer,changes);if(ok)notify("Propriedades da camada salvas.");return ok}}/>}
  {modal&&<div className="modal-backdrop" onClick={()=>!busy&&setModal(null)}><div className="modal" onClick={e=>e.stopPropagation()}><div className="modalhead"><h2>{modal==="share"?"Compartilhar WebMap":modal==="upload"?"Adicionar camada":"Configurar WebMap"}</h2><button className="iconbutton" aria-label="Fechar" onClick={()=>setModal(null)}>×</button></div>
   {modal==="share"&&<><p>O participante poderá visualizar as camadas e adicionar pontos categorizados, sem acesso ao editor.</p><QR url={publicUrl} filename={saveName(project.name)+"_qrcode"}/><label>Endereço do participante<input id="share-url" readOnly value={publicUrl} onFocus={e=>e.target.select()}/></label><div className="modal-actions"><button className="primary" onClick={copyLink}>Copiar link</button></div><a className="textbutton" href={publicUrl} target="_blank" rel="noreferrer">Abrir página do participante ↗</a></>}
   {modal==="upload"&&<form onSubmit={upload}><div className="switcher"><button type="button" className={uploadType==="file"?"chosen":""} onClick={()=>setUploadType("file")}>Arquivo geográfico</button><button type="button" className={uploadType==="wms"?"chosen":""} onClick={()=>setUploadType("wms")}>Serviço WMS</button></div><label>Nome da camada<input value={layerName} onChange={e=>setLayerName(e.target.value)} placeholder="Ex.: Hidrografia" required={uploadType==="wms"}/></label>{uploadType==="file"?<><label className="filedrop"><span>↑ Selecionar arquivo</span><input type="file" accept=".geojson,.json,.kml,.kmz,.zip" required onChange={e=>{const f=e.target.files?.[0]||null;setFile(f);if(f&&!layerName)setLayerName(f.name.replace(/\.[^.]+$/,""))}}/><small>{file?file.name:"GeoJSON, KML, KMZ ou shapefile ZIP · até 15 MB"}</small></label><p className="muted">Use WGS 84/SIRGAS 2000 geográfico ou UTM reconhecível no .prj. Para GeoJSON, use longitude/latitude.</p></>:<><label>URL do WMS (HTTPS)<input type="url" required placeholder="https://servidor/geoserver/wms" value={wmsUrl} onChange={e=>setWmsUrl(e.target.value)}/></label><label>Nome técnico da camada<input required placeholder="workspace:camada" value={wmsLayer} onChange={e=>setWmsLayer(e.target.value)}/></label></>}{error&&<div className="notice error">{error}</div>}<div className="modal-actions"><button type="button" className="secondary" onClick={()=>setModal(null)}>Cancelar</button><button className="primary" disabled={busy}>{busy?"Importando…":"Adicionar"}</button></div></form>}
   {modal==="settings"&&<form onSubmit={async e=>{e.preventDefault();setBusy(true);if(await updateProject({name:editName,description:editDesc})){setModal(null);notify("Configurações salvas.")}setBusy(false)}}><label>Nome do WebMap<input required value={editName} maxLength={100} onChange={e=>setEditName(e.target.value)}/></label><label>Descrição<textarea value={editDesc} maxLength={500} onChange={e=>setEditDesc(e.target.value)}/></label><p className="muted">A coleta pode ser encerrada ou reaberta a qualquer momento no painel lateral.</p>{error&&<div className="notice error">{error}</div>}<div className="modal-actions"><button type="button" className="danger-button" onClick={async()=>{if(!confirm("Excluir permanentemente este WebMap e todas as suas contribuições?"))return;try{await post("delete-project",{mapId});window.location.href="/"}catch(e){fail(e)}}}>Excluir WebMap</button><button className="primary" disabled={busy}>Salvar alterações</button></div></form>}
  </div></div>}
 </div>
}
