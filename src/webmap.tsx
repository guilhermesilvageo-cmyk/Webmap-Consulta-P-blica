"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {api,post} from "./client-api";
import {categories,categoryInfo} from "./categories";
import type {Project,Layer,Point,Consultation,Participant} from "./types";
import {exportRecords,serializeResults,type ResultsFormat} from "./results-export";
import {ConsultationManager,ParticipantIdentity,formatDate} from "./consultation-ui";
import {hasParticipantIdentity} from "./participant-identity";
import {isTargetLayer,prepareTarget,targetWithinDistance,validTargetDistance,MAX_TARGET_DISTANCE_M,TARGET_UNAVAILABLE,targetTooFar,type PreparedTarget} from "./target-distance";
import {isPolygonLayer,prepareStudyArea,studyAreaCovers,OUTSIDE_STUDY_AREA,STUDY_AREA_UNAVAILABLE,type StudyArea} from "./study-area";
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
export default function WebMap({mapId,admin,publicConsultationId=""}:{mapId:string;admin:boolean;publicConsultationId?:string}){
 const [project,setProject]=useState<Project|null>(null),[layers,setLayers]=useState<Layer[]>([]),[points,setPoints]=useState<Point[]>([]),[error,setError]=useState(""),[fatal,setFatal]=useState(""),[toast,setToast]=useState(""),[ready,setReady]=useState(false),[tab,setTab]=useState<"layers"|"points"|"consultations"|"config">("consultations"),[adding,setAdding]=useState(false),[draft,setDraft]=useState<{lat:number;lng:number}|null>(null),[category,setCategory]=useState(""),[busy,setBusy]=useState(false),[modal,setModal]=useState<"share"|"upload"|"settings"|null>(null),[hidden,setHidden]=useState<Record<string,boolean>>({}),[localBase,setLocalBase]=useState<string|null>(null),[filter,setFilter]=useState(""),[showPoints,setShowPoints]=useState(true),[uploadType,setUploadType]=useState("file"),[file,setFile]=useState<File|null>(null),[layerName,setLayerName]=useState(""),[wmsUrl,setWmsUrl]=useState(""),[wmsLayer,setWmsLayer]=useState(""),[editName,setEditName]=useState(""),[editDesc,setEditDesc]=useState(""),[layerError,setLayerError]=useState<string[]>([]);
 const [consultations,setConsultations]=useState<Consultation[]>([]),[selectedConsultation,setSelectedConsultation]=useState(""),[publicConsultation,setPublicConsultation]=useState<Consultation|null>(null),[participant,setParticipant]=useState<Participant|null>(null),[editingPoint,setEditingPoint]=useState<Point|null>(null),[shareConsultation,setShareConsultation]=useState("");
 const simulation=admin?"":new URLSearchParams(window.location.search).get("simular")||"";
 const [includeTests,setIncludeTests]=useState(false);
 const [exportBusy,setExportBusy]=useState<ResultsFormat|null>(null);
 const [consultationBusy,setConsultationBusy]=useState(false);
 const [polygonLayerIds,setPolygonLayerIds]=useState<string[]>([]),[areaBusy,setAreaBusy]=useState(false);
 const areaCache=useRef<{id:string;area:StudyArea}|null>(null);
 const targetCache=useRef<{id:string;target:PreparedTarget}|null>(null);
 const [targetLayerIds,setTargetLayerIds]=useState<string[]>([]),[targetDraftLayerId,setTargetDraftLayerId]=useState(""),[targetDraftDistance,setTargetDraftDistance]=useState(""),[targetBusy,setTargetBusy]=useState(false);
 useEffect(()=>{setTargetDraftLayerId(project?.targetLayerId||"");setTargetDraftDistance(project?.targetDistanceM==null?"":String(project.targetDistanceM));},[project?.targetLayerId,project?.targetDistanceM]);
 const selected=admin?consultations.find(c=>c.id===selectedConsultation):publicConsultation;
 const active=!!selected?.active;
 const joined=!!participant&&(!!publicConsultation?.allowAnonymous||hasParticipantIdentity(participant));
 const canContribute=active&&(admin||joined);
 const visiblePoints=useMemo(()=>{const visible=admin&&!includeTests?points.filter(p=>!p.isTest):points;return admin&&selectedConsultation?visible.filter(p=>selectedConsultation==="legacy"?!p.consultationId:p.consultationId===selectedConsultation):visible;},[points,admin,selectedConsultation,includeTests]);
 const ownPoints=useMemo(()=>visiblePoints.filter(p=>p.mine),[visiblePoints]);
 const [reorderBusy,setReorderBusy]=useState(false),[dragId,setDragId]=useState<string|null>(null),[dropTarget,setDropTarget]=useState<{id:string;side:"before"|"after"}|null>(null);
 const reordering=useRef(false);
 const [properties,setProperties]=useState<{layer:Layer;features:any[]}|null>(null),[styleLoading,setStyleLoading]=useState("");
 const labelGroup=useRef<any>(null),refreshLabelsRef=useRef<()=>void>(()=>{});
 const container=useRef<HTMLDivElement>(null),map=useRef<any>(null),layerObjects=useRef<Record<string,any>>({}),layerData=useRef<Record<string,any>>({}),pointGroup=useRef<any>(null),draftMarker=useRef<any>(null),base=useRef<any>(null),addingRef=useRef(false),activeRef=useRef(false),publicProjectRef=useRef<Project|null>(null),timer=useRef<any>(null),mounted=useRef(true);
 const filtered=useMemo(()=>admin&&filter?visiblePoints.filter(p=>p.category===filter):visiblePoints,[visiblePoints,filter,admin]);
 function spatialError(lat:number,lng:number){
  if(admin)return "";
  const p=publicProjectRef.current,id=p?.studyAreaLayerId;
  if(id){
   if(areaCache.current?.id!==id){
    const data=layerData.current[id],area=data?prepareStudyArea(data):null;
    if(!area)return STUDY_AREA_UNAVAILABLE;
    areaCache.current={id,area};
   }
   if(!studyAreaCovers(areaCache.current.area,lng,lat))return OUTSIDE_STUDY_AREA;
  }
  const targetId=p?.targetLayerId;
  if(targetId){
   if(!validTargetDistance(p?.targetDistanceM))return TARGET_UNAVAILABLE;
   if(targetCache.current?.id!==targetId){
    const data=layerData.current[targetId],target=data?prepareTarget(data):null;
    if(!target)return TARGET_UNAVAILABLE;
    targetCache.current={id:targetId,target};
   }
   if(!targetWithinDistance(targetCache.current.target,lng,lat,p.targetDistanceM))return targetTooFar(p.targetDistanceM);
  }
  return "";
 }
 function notify(message:string){setToast(message);clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(""),4200)}
 function fail(error:any){setError(error?.message||"Erro inesperado.");}
 async function fetchProject(){const r=await api<{project:Project;layers:Layer[]}>("project",{map:mapId});if(mounted.current){setProject(r.project);setLayers(prev=>JSON.stringify(prev)===JSON.stringify(r.layers)?prev:r.layers);publicProjectRef.current=r.project;}return r;}
 async function fetchPoints(){const r=await api<{points:Point[]}>("points",{map:mapId,view:admin?"admin":"participant",...(publicConsultationId?{consultation:publicConsultationId}:{}),...(simulation?{simulation}:{})});if(mounted.current)setPoints(r.points);}
 async function fetchConsultations(){const r=await api<{consultations:Consultation[]}>("consultations",{map:mapId});if(mounted.current)setConsultations(r.consultations);}
 async function fetchPublicConsultation(){if(!publicConsultationId)return;const r=await api<{consultation:Consultation;participant:Participant|null}>("consultation",{map:mapId,consultation:publicConsultationId,...(simulation?{simulation}:{})});if(mounted.current){setPublicConsultation(r.consultation);setParticipant(r.participant);}}
 function selectConsultation(id:string){setSelectedConsultation(id);setFilter("");cancel();}
 async function toggleConsultation(c:Consultation){
  setConsultationBusy(true);setError("");
  try{
   const {consultation:updated}=await post<{consultation:Consultation}>("set-consultation-status",{mapId,id:c.id,active:c.active?0:1});
   setConsultations(prev=>prev.map(item=>item.id===c.id?{...item,active:updated.active}:item));
   notify(updated.active?"Consulta reaberta.":"Consulta encerrada.");
  }catch(e){fail(e)}finally{setConsultationBusy(false)}
 }
 async function deleteConsultation(c:Consultation){
  if(!confirm("Excluir definitivamente a consulta “"+c.name+"” ("+c.municipality+" · "+formatDate(c.eventDate)+")? Isso apagará todos os participantes e pontos desta consulta, inclusive simulações, e invalidará seu QR Code. Esta ação não poderá ser desfeita. Exporte os resultados antes, se necessário."))return false;
  setConsultationBusy(true);setError("");
  try{
   await post("delete-consultation",{mapId,id:c.id,confirmed:true});
   setConsultations(prev=>prev.filter(item=>item.id!==c.id));
   setPoints(prev=>prev.filter(p=>p.consultationId!==c.id));
   if(selectedConsultation===c.id)selectConsultation("");
   if(shareConsultation===c.id){setShareConsultation("");setModal(null)}
   notify("Consulta excluída.");return true;
  }catch(e){fail(e);return false}finally{setConsultationBusy(false)}
 }
 function showConsultationQR(id:string){selectConsultation(id);setShareConsultation(id);openModal("share");}
 function simulateParticipant(id:string){setIncludeTests(true);window.open("/mapa/"+mapId+"/consulta/"+id+"?simular="+crypto.randomUUID(),"_blank","noopener");}
 function onIdentityChange(p:Participant|null){setParticipant(p);cancel();fetchPoints().catch(fail);}

 useEffect(()=>{
  mounted.current=true;let alive=true;
  fetchProject().catch(e=>{if(alive)setFatal(e.message)});fetchPoints().catch(fail);
  if(admin)fetchConsultations().catch(fail);else if(publicConsultationId)fetchPublicConsultation().catch(e=>{if(alive)setFatal(e.message)});
  const poll=setInterval(()=>{fetchPoints().catch(()=>{});if(admin)fetchConsultations().catch(()=>{});else{fetchProject().catch(()=>{});if(publicConsultationId)fetchPublicConsultation().catch(e=>{if(alive&&e.status===404)setFatal(e.message)});}},5000);
  return ()=>{alive=false;mounted.current=false;clearInterval(poll);clearTimeout(timer.current)};
 },[mapId,admin,publicConsultationId]);
 useEffect(()=>{addingRef.current=adding;activeRef.current=canContribute;if(container.current)container.current.classList.toggle("drawing",adding)},[adding,canContribute]);
 useEffect(()=>{if(draft && window.innerWidth<=720)setTimeout(()=>document.querySelector(".maparea")?.scrollIntoView({behavior:"smooth",block:"start"}),50);},[draft]);
 useEffect(()=>{if(adding && window.innerWidth<=720)document.querySelector(".maparea")?.scrollIntoView({behavior:"smooth",block:"start"});},[adding]);
 const projectLoaded=!!project&&(admin||!publicConsultationId||!!publicConsultation);
 useEffect(()=>{
  if(!projectLoaded||!container.current)return;
  let alive=true;
  loadScript("/vendor/leaflet/leaflet.js").then(()=>{
   if(!alive||!container.current||map.current)return;
   const L=window.L,p=publicProjectRef.current!;const m=L.map(container.current,{zoomControl:false,preferCanvas:true}).setView([p.lat,p.lng],p.zoom);map.current=m;
   L.control.zoom({position:"topright"}).addTo(m);L.control.scale({position:"bottomleft",imperial:false}).addTo(m);
   m.on("click",(e:any)=>{if(addingRef.current&&activeRef.current){
    const location={lat:e.latlng.lat,lng:((e.latlng.lng+180)%360+360)%360-180};
    const validation=spatialError(location.lat,location.lng);
    if(validation){setError(validation);return}
    setDraft(location);setAdding(false);setError("")
   }});
   m.createPane("referenceStack").style.zIndex="410";
   m.createPane("labelsPane").style.zIndex="625";m.getPane("labelsPane").style.pointerEvents="none";
   m.createPane("contributionPane").style.zIndex="650";
   pointGroup.current=L.layerGroup().addTo(m);labelGroup.current=L.layerGroup().addTo(m);
   m.on("moveend zoomend",()=>refreshLabelsRef.current());
   setReady(true);setTimeout(()=>m.invalidateSize(),100);
  }).catch(e=>setFatal(e.message));
  return ()=>{alive=false;if(map.current){map.current.remove();map.current=null;layerObjects.current={};layerData.current={};areaCache.current=null;targetCache.current=null;base.current=null;pointGroup.current=null;labelGroup.current=null;draftMarker.current=null;refreshLabelsRef.current=()=>{}}setReady(false)};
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
    if(admin){
     setPolygonLayerIds(layers.filter(l=>l.kind==="vector"&&isPolygonLayer(layerData.current[l.id])).map(l=>l.id));
     setTargetLayerIds(layers.filter(l=>l.kind==="vector"&&isTargetLayer(layerData.current[l.id])).map(l=>l.id));
    }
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
  if(!admin||showPoints)for(const p of [...filtered].sort((a,b)=>Number(!!a.mine)-Number(!!b.mine))){const c=categoryInfo(p.category);const marker=L.circleMarker([p.lat,p.lng],{pane:"contributionPane",radius:!admin&&!p.mine?6:8,color:"#fff",weight:2,fillColor:admin||p.mine?(c?.color||"#575656"):"#999999",fillOpacity:admin||p.mine?1:.78});marker.bindPopup(()=>popup({Latitude:p.lat.toFixed(6),Longitude:p.lng.toFixed(6),...(admin?{"Consulta":p.consultationName??"Sem consulta","Participante":p.participantName||p.organization||"Não identificado","Órgão":p.organization??""}:{"Contribuição":p.mine?"Minha contribuição":"Outro participante"})},c?.label||p.category));g.addLayer(marker);}
  if(draftMarker.current)draftMarker.current.bringToFront();
 },[ready,filtered,showPoints,admin]);
 useEffect(()=>{
  if(!ready||!map.current)return;
  if(draftMarker.current){draftMarker.current.remove();draftMarker.current=null}
  if(draft){draftMarker.current=window.L.circleMarker([draft.lat,draft.lng],{pane:"contributionPane",radius:11,color:"#fff",weight:3,fillColor:categoryInfo(category)?.color||"#575656",fillOpacity:1}).addTo(map.current);}
 },[ready,draft,category]);
 function chooseCategory(value:string){if(!canContribute){notify(admin?"Selecione uma consulta aberta.":"Clique em Participar primeiro.");return}if(!ready)return;setCategory(value);setError("");setTab("points");if(!draft){setAdding(true);}}
 function begin(){document.querySelector(".contribution-categories")?.scrollIntoView({behavior:"smooth",block:"start"});}
 function cancel(){setAdding(false);setDraft(null);setEditingPoint(null);setCategory("");setError("")}
 function editMine(p:Point){if(!canContribute||!p.mine)return;setEditingPoint(p);setDraft({lat:p.lat,lng:p.lng});setCategory(p.category);setAdding(false);setError("");map.current?.setView([p.lat,p.lng],Math.max(map.current.getZoom(),15));}
 async function savePoint(){if(!draft||!category||!selected||!canContribute)return;const validation=spatialError(draft.lat,draft.lng);if(validation){setError(validation);return}setBusy(true);setError("");try{const {point}=await post<{point:Point}>(editingPoint?"edit-own-point":"add-point",{mapId,consultationId:selected.id,view:admin?"admin":"participant",simulation,id:editingPoint?.id,...draft,category});setPoints(prev=>[point,...prev.filter(p=>p.id!==point.id)]);cancel();notify(editingPoint?"Contribuição atualizada!":"Contribuição registrada!");if(admin)fetchConsultations().catch(()=>{});}catch(e){fail(e)}finally{setBusy(false)}}
 async function updateProject(changes:Record<string,any>){try{const {project:p}=await post<{project:Project}>("update",{mapId,...changes});setProject(p);publicProjectRef.current=p;return true}catch(e){fail(e);return false}}
 async function setStudyArea(layerId:string){
  setAreaBusy(true);setError("");
  try{const {project:p}=await post<{project:Project}>("set-study-area",{mapId,layerId:layerId||null});setProject(p);publicProjectRef.current=p;notify(layerId?"Área de estudo definida.":"Restrição espacial removida.");}
  catch(e){fail(e)}finally{setAreaBusy(false)}
 }
 async function saveTarget(e:React.FormEvent){
  e.preventDefault();
  const layerId=targetDraftLayerId,distanceM=Number(targetDraftDistance);
  if(layerId&&(!targetDraftDistance.trim()||!validTargetDistance(distanceM))){setError("Informe uma distância máxima válida em metros.");return}
  setTargetBusy(true);setError("");
  try{const {project:p}=await post<{project:Project}>("set-target",{mapId,layerId:layerId||null,distanceM:layerId?distanceM:null});setProject(p);publicProjectRef.current=p;notify(layerId?"Camada-alvo e distância salvas.":"Restrição de distância removida.");}
  catch(e){fail(e)}finally{setTargetBusy(false)}
 }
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
 async function deleteLayer(l:Layer){if(project?.studyAreaLayerId===l.id||project?.targetLayerId===l.id){notify("Remova a definição de área de estudo ou de alvo em Restrições antes de excluir esta camada.");return}if(!confirm("Excluir a camada "+l.name+"?"))return;try{await post("delete-layer",{mapId,id:l.id});setLayers(prev=>prev.filter(x=>x.id!==l.id));notify("Camada removida.")}catch(e){fail(e)}}
 async function deletePoint(p:Point){if(!confirm("Excluir esta contribuição?"))return;try{await post(admin?"delete-point":"delete-own-point",{mapId,id:p.id,consultationId:publicConsultationId,simulation});setPoints(prev=>prev.filter(x=>x.id!==p.id));notify("Contribuição excluída.")}catch(e){fail(e)}}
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
 async function exportPoints(format:ResultsFormat){
  if(!admin||exportBusy)return;
  // Fetch a new, complete snapshot directly for this export, not the cached
  // map markers. Capture the chosen scope at the moment the button is clicked.
  const scope=selectedConsultation,tests=includeTests;
  const name=saveName((project?.name||"webmap")+(selected?"_"+selected.name:""));
  setExportBusy(format);setError("");
  try{
   const r=await api<{points:Point[]}>("points",{map:mapId,view:"admin",...(scope?{consultation:scope}:{})});
   const records=exportRecords(r.points,scope,tests);
   const file=serializeResults(format,records,mapId);
   download(file.content,file.mime,name+"_contribuicoes."+file.extension);
   notify(records.length+" "+(records.length===1?"contribuição exportada.":"contribuições exportadas."));
  }catch(e){fail(e)}finally{setExportBusy(null)}
 }
 function openModal(v:"share"|"upload"|"settings"){setError("");setModal(v);if(v==="upload"){setFile(null);setLayerName("");setWmsUrl("");setWmsLayer("");setUploadType("file")}if(v==="settings"){setEditName(project?.name||"");setEditDesc(project?.description||"")}}
 async function copyLink(){try{await navigator.clipboard.writeText(publicUrl);notify("Link copiado!")}catch{const el=document.querySelector<HTMLInputElement>("#share-url");el?.select();try{document.execCommand("copy");notify("Link copiado!")}catch{notify("Selecione e copie o endereço.")}}}
 const shareSession=consultations.find(c=>c.id===shareConsultation);
 const publicUrl=window.location.origin+"/mapa/"+mapId+(shareSession?"/consulta/"+shareSession.id:"");
 if(fatal)return <main className="empty full-empty"><img src="/favicon.svg" width="64" height="64" alt=""/><h1>WebMap indisponível</h1><p>{fatal}</p><a href="/" className="button secondary">Página inicial</a></main>;
 if(!project||(!admin&&publicConsultationId&&!publicConsultation))return <main className="empty full-empty"><img src="/favicon.svg" width="50" height="50" alt=""/><h2>Carregando WebMap…</h2></main>;
 return <div className="workspace">
  <header className="topbar mapbar"><div className="mapbrand">{admin&&<a className="backbutton" href="/" aria-label="Meus WebMaps" title="Meus WebMaps">‹</a>}<img src="/favicon.svg" width="34" height="34" alt=""/><div><strong>{project.name}</strong><small>{admin?"Editor do WebMap":"Mapeamento participativo"}</small></div></div><div className="toolbar">
    {admin?<><button className="secondary settings-button" onClick={()=>openModal("settings")}>⚙ <span>Configurar</span></button><button className="primary" onClick={()=>selected?showConsultationQR(selected.id):setTab("consultations")}>▦ <span>QR da consulta</span></button></>:<span className={active?"status open":"status closed"}>{active?"Coleta aberta":publicConsultation?"Coleta encerrada":"Visualização"}</span>}
  </div></header>
  <div className="workarea">
   <aside className="sidebar">
    {admin?<><div className="sidebar-top"><label className="consultation-filter">Consulta em exibição<select value={selectedConsultation} onChange={e=>selectConsultation(e.target.value)}><option value="">Todas as consultas</option>{consultations.map(c=><option value={c.id} key={c.id}>{c.name} · {c.municipality} · {formatDate(c.eventDate)}</option>)}{points.some(p=>!p.consultationId)&&<option value="legacy">Pontos anteriores (sem consulta)</option>}</select></label>{selected&&<div className="statusline"><span className={selected.active?"status open":"status closed"}>{selected.active?"Consulta aberta":"Consulta encerrada"}</span><button className="textbutton" disabled={consultationBusy} onClick={()=>toggleConsultation(selected)}>{selected.active?"Encerrar consulta":"Reabrir consulta"}</button></div>}<div className="stats"><div><strong>{layers.length}</strong><span>Camadas</span></div><div><strong>{visiblePoints.length}</strong><span>Contribuições</span></div></div></div><div className="tabs"><button className={tab==="consultations"?"selected":""} onClick={()=>setTab("consultations")}>Consultas</button><button className={tab==="layers"?"selected":""} onClick={()=>setTab("layers")}>Camadas</button><button className={tab==="config"?"selected":""} onClick={()=>setTab("config")}>Restrições</button><button className={tab==="points"?"selected":""} onClick={()=>setTab("points")}>Resultados</button></div></>:<div className="participant-intro"><h2>{publicConsultation?.name||"Visualização do projeto"}</h2>{publicConsultation&&<p><strong>{publicConsultation.municipality} · {formatDate(publicConsultation.eventDate)}</strong></p>}{project.description&&<p>{project.description}</p>}{simulation&&<div className="notice"><strong>Simulação</strong> · Os pontos de teste não fazem parte dos resultados reais.</div>}{joined&&<p>Escolha um tipo de uso e marque o local no mapa.</p>}{project.studyAreaLayerId&&publicConsultation&&<p>Os pontos devem ficar dentro da área de estudo.</p>}{project.targetLayerId&&project.targetDistanceM!=null&&publicConsultation&&<p>Distância máxima de {project.targetDistanceM.toLocaleString("pt-BR")} m até {layers.find(l=>l.id===project.targetLayerId)?.name||"a camada-alvo"}.</p>}{!publicConsultation&&<p>Use o QR Code de uma consulta pública para participar.</p>}{publicConsultation&&!active&&<div className="notice">Esta consulta está encerrada.</div>}</div>}
    <div className="sidecontent">
      {admin&&tab==="config"&&<section className="spatial-settings">
       <div className="sectionhead"><h3>Restrições da participação</h3></div>
       <div className="study-area-config"><label>Área de estudo<select value={project.studyAreaLayerId||""} disabled={areaBusy} onChange={e=>setStudyArea(e.target.value)}><option value="">Sem restrição espacial</option>{layers.filter(l=>polygonLayerIds.includes(l.id)||l.id===project.studyAreaLayerId).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><small>{areaBusy?"Salvando área de estudo…":project.studyAreaLayerId?"Participantes só podem salvar pontos dentro desta camada.":polygonLayerIds.length?"Selecione uma camada de polígonos para restringir a coleta.":"Adicione uma camada de polígonos para definir o limite."}</small></div>
       <form className="study-area-config target-config" onSubmit={saveTarget}>
        <label>Alvo<select value={targetDraftLayerId} onChange={e=>setTargetDraftLayerId(e.target.value)} disabled={targetBusy}><option value="">Sem camada-alvo</option>{layers.filter(l=>targetLayerIds.includes(l.id)||l.id===project.targetLayerId).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label>Distância máxima até o alvo (m)<input type="number" min="0" max={MAX_TARGET_DISTANCE_M} step="any" placeholder="Ex.: 100" value={targetDraftDistance} onChange={e=>setTargetDraftDistance(e.target.value)} required={!!targetDraftLayerId} disabled={targetBusy||!targetDraftLayerId}/></label>
        <small>{project.targetLayerId&&project.targetDistanceM!=null?"Ativo: "+(layers.find(l=>l.id===project.targetLayerId)?.name||"Alvo")+" · "+project.targetDistanceM.toLocaleString("pt-BR")+" m.":"Selecione uma camada vetorial e a distância máxima permitida."}</small>
        <button type="submit" className="primary wide" disabled={targetBusy}>{targetBusy?"Salvando…":"Salvar alvo"}</button>
       </form>
       <p className="muted">Os dois limites são independentes e valem para todas as consultas do projeto.</p>
      </section>}
      {admin&&tab==="consultations"&&<ConsultationManager mapId={mapId} consultations={consultations} selected={selectedConsultation} onSelect={selectConsultation} onChange={fetchConsultations} onShare={showConsultationQR} onSimulate={simulateParticipant} onToggle={toggleConsultation} onDelete={deleteConsultation} actionBusy={consultationBusy}/>}
      {!admin&&publicConsultation&&<ParticipantIdentity mapId={mapId} consultationId={publicConsultation.id} participant={participant} active={active} allowAnonymous={!!publicConsultation.allowAnonymous} simulation={simulation} onChange={onIdentityChange}/>}
      {((admin&&tab==="points")||!admin)&&<section className="contribute">
        {admin&&<section className="results-export"><div className="sectionhead"><h3>Exportar resultados</h3></div><p className="muted">{selectedConsultation==="legacy"?"Todos os pontos anteriores sem consulta.":selectedConsultation?"Todos os participantes e categorias da consulta em exibição.":"Todos os participantes e categorias de todas as consultas."}</p>
          <label className="checkboxline"><input type="checkbox" checked={includeTests} onChange={e=>setIncludeTests(e.target.checked)}/> Incluir pontos de simulação</label>
          <div className="exportrow"><button className="secondary" disabled={!!exportBusy} onClick={()=>exportPoints("csv")}>{exportBusy==="csv"?"Exportando…":"↓ Baixar CSV"}</button><button className="secondary" disabled={!!exportBusy} onClick={()=>exportPoints("geojson")}>{exportBusy==="geojson"?"Exportando…":"↓ Baixar GeoJSON"}</button></div>
        </section>}
        {canContribute&&<section className="contribution-categories"><div className="sectionhead"><h3>{editingPoint?"Alterar tipo de uso":"Selecione o tipo de uso"}</h3>{category&&<button className="textbutton" onClick={cancel} disabled={busy}>Cancelar</button>}</div>
          <div className="category-palette">{categories.map(c=><button type="button" key={c.id} className={"category-option"+(category===c.id?" chosen":"")} disabled={busy||!ready} onClick={()=>chooseCategory(c.id)} title={c.detail}><span className="category-pin" style={{background:c.color}}/><span>{c.label}</span>{category===c.id&&<span aria-label="Selecionado">✓</span>}</button>)}</div>
          {category&&<div className="category-instruction"><strong>{categoryInfo(category)?.label}</strong><small>{draft?"Ponto marcado. Salve no mapa.":"Clique no mapa para posicionar o ponto."}</small>{editingPoint&&draft&&<button className="secondary wide" disabled={busy} onClick={()=>{setDraft(null);setAdding(true);setTab("points")}}>Mover ponto</button>}</div>}
        </section>}
        {admin&&!selected&&<p className="muted">Selecione uma consulta para adicionar pontos.</p>}
        {!admin&&!joined&&publicConsultation&&active&&<p className="muted">Inicie a participação acima para cadastrar pontos.</p>}
        <div className="sectionhead"><h3>Contribuições</h3><span className="count">{visiblePoints.length}</span></div>{!admin&&<p className="other-points"><span className="dot" style={{background:"#999999"}}/> Outros participantes: {visiblePoints.length-ownPoints.length}</p>}
        {admin&&<div className="legend-list">{categories.filter(c=>(admin?visiblePoints:ownPoints).some(p=>p.category===c.id)||(!admin&&joined)).map(c=><button key={c.id} className={"legend-item "+(filter===c.id?"legend-active":"")} onClick={()=>setFilter(filter===c.id?"":c.id)} title={c.detail}><span className="dot" style={{background:c.color}}/><span>{c.label}</span><b>{(admin?visiblePoints:ownPoints).filter(p=>p.category===c.id).length}</b></button>)}</div>}
        {admin&&filter&&<button className="textbutton" onClick={()=>setFilter("")}>Limpar filtro</button>}
        {admin&&<label className="checkboxline"><input type="checkbox" checked={showPoints} onChange={e=>setShowPoints(e.target.checked)}/> Mostrar pontos no mapa</label>}
        {admin&&<><div className="point-list">{filtered.length?filtered.map(p=><div className="pointrow" key={p.id}><button className="pointfocus" onClick={()=>map.current?.setView([p.lat,p.lng],Math.max(map.current.getZoom(),15))}><span className="dot" style={{background:categoryInfo(p.category)?.color}}/><div><strong>{categoryInfo(p.category)?.label}</strong><small>{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</small><small>{p.isTest?"SIMULAÇÃO · ":""}{p.consultationName??"Sem consulta"} · {p.participantName||p.organization||"Sem identificação"}</small></div></button><button className="iconbutton danger" title="Excluir contribuição" aria-label="Excluir contribuição" onClick={()=>deletePoint(p)}>×</button></div>):<p className="muted">Nenhuma contribuição cadastrada.</p>}</div></>}
        {!admin&&joined&&<><div className="sectionhead"><h3>Meus pontos</h3><span className="count">{ownPoints.length}</span></div><div className="point-list">{ownPoints.length?ownPoints.map(p=><div className="pointrow own-point" key={p.id}><button className="pointfocus" onClick={()=>map.current?.setView([p.lat,p.lng],Math.max(map.current.getZoom(),15))}><span className="dot" style={{background:categoryInfo(p.category)?.color}}/><div><strong>{categoryInfo(p.category)?.label}</strong><small>{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</small></div></button><div className="own-actions"><button className="secondary" disabled={!canContribute||busy} onClick={()=>editMine(p)}>Editar</button><button className="iconbutton danger" disabled={!canContribute||busy} aria-label="Excluir meu ponto" onClick={()=>deletePoint(p)}>×</button></div></div>):<p className="muted">Ainda não cadastraste pontos.</p>}</div></>}
      </section>}
      {((admin&&tab==="layers")||!admin)&&<section className="layerssection">
       <div className="sectionhead"><h3>Camadas do mapa</h3><span className="count">{layers.length}</span></div>
       {admin&&<button className="secondary wide" onClick={()=>openModal("upload")} disabled={reorderBusy}>＋ Adicionar camada</button>}
       {admin&&layers.length>1&&<p className="layer-order-hint">Arraste para ordenar. As camadas no topo são desenhadas por cima.</p>}
       {!layers.length?<div className="layer-empty">{admin?"Adicione seus arquivos geográficos ou um serviço WMS.":"O administrador ainda não adicionou camadas."}</div>:layers.map((l,index)=>{const appearance=effectiveStyle(l),symbolized=appearance.mode!=="single"&&appearance.classes.length>0;return <div className={"layercard"+(dragId===l.id?" layer-dragging":"")+(dropTarget?.id===l.id?" layer-drop-"+dropTarget.side:"")} key={l.id} onDragOver={e=>dragOverLayer(e,l.id)} onDrop={e=>dropLayer(e,l.id)}>
        <div className="layerline">{admin&&<span className={"layer-grip"+(reorderBusy?" grip-disabled":"")} draggable={!reorderBusy&&layers.length>1} title="Arraste para mudar a ordem da camada" aria-label={"Arrastar camada "+l.name} onDragStart={e=>{if(reorderBusy||layers.length<2){e.preventDefault();return;}e.dataTransfer.setData("text/plain",l.id);e.dataTransfer.effectAllowed="move";setDragId(l.id)}} onDragEnd={endDrag}>⠿</span>}<input aria-label={"Mostrar camada "+l.name} type="checkbox" checked={admin?!!l.visible:(hidden[l.id]??!!l.visible)} onChange={e=>admin?updateLayer(l,{visible:e.target.checked?1:0}):setHidden(prev=>({...prev,[l.id]:e.target.checked}))}/><span className="layerswatch" style={{background:symbolized?`linear-gradient(135deg,${appearance.classes[0].color} 49%,${appearance.classes[appearance.classes.length-1].color} 51%)`:l.color}}/><div><strong>{l.name}</strong><small>{l.kind==="wms"?"Serviço WMS":l.featureCount+" feições"}{project.studyAreaLayerId===l.id?" · Área de estudo":""}{project.targetLayerId===l.id?" · Alvo":""}{appearance.labels.enabled?" · Rótulos ativos":""}{layerError.includes(l.name)?" · Falha de carregamento":""}</small></div>{admin&&<div className="layer-order-controls"><button type="button" disabled={index===0||reorderBusy} title="Mover para cima" aria-label={"Mover "+l.name+" para cima"} onClick={()=>reorderLayer(l.id,layers[index-1].id,"before")}>↑</button><button type="button" disabled={index===layers.length-1||reorderBusy} title="Mover para baixo" aria-label={"Mover "+l.name+" para baixo"} onClick={()=>reorderLayer(l.id,layers[index+1].id,"after")}>↓</button></div>}{admin&&<button onClick={()=>deleteLayer(l)} className="iconbutton danger" title="Remover camada" aria-label="Remover camada" disabled={reorderBusy}>×</button>}</div>
        {symbolized&&<details className="style-legend" open={appearance.classes.length<=8}><summary>Legenda · {appearance.field}</summary><div>{appearance.classes.map(c=><div className="style-legend-row" key={c.key}><span style={{background:c.color}}/><span>{c.label}</span></div>)}<div className="style-legend-row"><span style={{background:l.color}}/><span>Demais valores</span></div></div></details>}
        {admin&&(l.kind==="wms"?<div className="layer-settings"><label>Opacidade <input aria-label="Opacidade" type="range" min="0" max="1" step=".05" value={l.opacity} onChange={e=>setLayers(prev=>prev.map(x=>x.id===l.id?{...x,opacity:Number(e.target.value)}:x))} onPointerUp={e=>updateLayer(l,{opacity:Number(e.currentTarget.value)})} onKeyUp={e=>updateLayer(l,{opacity:Number(e.currentTarget.value)})}/></label></div>:<div className="layer-actions"><button className="secondary" onClick={()=>openProperties(l)} disabled={styleLoading===l.id}>{styleLoading===l.id?"Carregando…":"Propriedades"}</button><button className="textbutton" onClick={()=>fitLayer(l)}>Zoom</button></div>)}
       </div>})}
       <div className="sectionhead"><h3>Mapa base</h3></div><div className="basechoices">{Object.entries({street:"Ruas",light:"Claro",satellite:"Satélite"}).map(([k,v])=><button key={k} className={(localBase||project.basemap)===k?"basechoice chosen":"basechoice"} onClick={()=>admin?updateProject({basemap:k}):setLocalBase(k)}><span className={"basethumb "+k}/>{v}</button>)}</div>
       {admin&&<button className="secondary wide saveview" onClick={saveView}>Salvar vista inicial</button>}
      </section>}
    </div>
    <div className="sidebar-footer">{admin?selected?<button className="textbutton" onClick={()=>simulateParticipant(selected.id)}>Simular participante ↗</button>:<button className="textbutton" onClick={()=>setTab("consultations")}>Selecionar consulta para simular</button>:<small>Usos agrupados a partir do art. 4º da Resolução CONAMA 357/2005.</small>}</div>
   </aside>
   <section className="maparea"><div ref={container} className="leaflet-container-host" aria-label="Mapa interativo"/>
    {adding&&<div className="mapbanner">Marque no mapa: {categoryInfo(category)?.label}</div>}
    {draft&&<div className="map-draft-actions"><strong><span className="dot" style={{background:categoryInfo(category)?.color}}/> {categoryInfo(category)?.label}</strong><div><button className="secondary" disabled={busy} onClick={cancel}>Cancelar</button><button className="primary" disabled={!category||busy||!canContribute} onClick={savePoint}>{busy?"Salvando…":editingPoint?"Salvar alterações":"Salvar ponto"}</button></div>{error&&<small role="alert">{error}</small>}</div>}
    {!ready&&<div className="mapbanner">Carregando mapa…</div>}
    <div className="mapbottom"><button className="map-control" title="Voltar à vista inicial" onClick={()=>map.current?.setView([project.lat,project.lng],project.zoom)}>⌂</button><button className="map-control" title="Mostrar todos os pontos" onClick={()=>{if(visiblePoints.length)map.current?.fitBounds(visiblePoints.map(p=>[p.lat,p.lng]),{padding:[30,30],maxZoom:16});else notify("Ainda não há pontos.")}}>◎</button></div>
    {!admin&&!adding&&!draft&&canContribute&&<button className="map-mobile-add primary" onClick={begin}>＋ Escolher tipo de uso</button>}
    <div className="livebox"><span className="live-dot"/>{visiblePoints.length} {visiblePoints.length===1?"contribuição":"contribuições"}</div>
   </section>
  </div>
  {toast&&<div className="toast" role="status">{toast}</div>}
  {error&&!modal&&!draft&&<div className="toast toast-error" role="alert">{error}<button onClick={()=>setError("")} className="iconbutton">×</button></div>}
  {properties&&<LayerProperties layer={properties.layer} features={properties.features} close={()=>setProperties(null)} onSave={async changes=>{const ok=await updateLayer(properties.layer,changes);if(ok)notify("Propriedades da camada salvas.");return ok}}/>}
  {modal&&<div className="modal-backdrop" onClick={()=>!busy&&setModal(null)}><div className="modal" onClick={e=>e.stopPropagation()}><div className="modalhead"><h2>{modal==="share"?"QR Code da consulta":modal==="upload"?"Adicionar camada":"Configurar WebMap"}</h2><button className="iconbutton" aria-label="Fechar" onClick={()=>setModal(null)}>×</button></div>
   {modal==="share"&&<><p><strong>{shareSession?.name}</strong> · {shareSession?.municipality} · {shareSession&&formatDate(shareSession.eventDate)}</p><p>O participante entra diretamente nesta consulta e pode visualizar todos os pontos dela, mas editar somente os seus.</p><QR url={publicUrl} filename={saveName(project.name+"_"+(shareSession?.name||"consulta")+"_"+(shareSession?.eventDate||""))+"_qrcode"}/><label>Endereço do participante<input id="share-url" readOnly value={publicUrl} onFocus={e=>e.target.select()}/></label><div className="modal-actions"><button className="primary" onClick={copyLink}>Copiar link</button></div>{shareSession&&<button className="secondary wide" onClick={()=>simulateParticipant(shareSession.id)}>Simular novo participante ↗</button>}<a className="textbutton" href={publicUrl} target="_blank" rel="noreferrer">Abrir link real da consulta ↗</a></>}
   {modal==="upload"&&<form onSubmit={upload}><div className="switcher"><button type="button" className={uploadType==="file"?"chosen":""} onClick={()=>setUploadType("file")}>Arquivo geográfico</button><button type="button" className={uploadType==="wms"?"chosen":""} onClick={()=>setUploadType("wms")}>Serviço WMS</button></div><label>Nome da camada<input value={layerName} onChange={e=>setLayerName(e.target.value)} placeholder="Ex.: Hidrografia" required={uploadType==="wms"}/></label>{uploadType==="file"?<><label className="filedrop"><span>↑ Selecionar arquivo</span><input type="file" accept=".geojson,.json,.kml,.kmz,.zip" required onChange={e=>{const f=e.target.files?.[0]||null;setFile(f);if(f&&!layerName)setLayerName(f.name.replace(/\.[^.]+$/,""))}}/><small>{file?file.name:"GeoJSON, KML, KMZ ou shapefile ZIP · até 15 MB"}</small></label><p className="muted">Use WGS 84/SIRGAS 2000 geográfico ou UTM reconhecível no .prj. Para GeoJSON, use longitude/latitude.</p></>:<><label>URL do WMS (HTTPS)<input type="url" required placeholder="https://servidor/geoserver/wms" value={wmsUrl} onChange={e=>setWmsUrl(e.target.value)}/></label><label>Nome técnico da camada<input required placeholder="workspace:camada" value={wmsLayer} onChange={e=>setWmsLayer(e.target.value)}/></label></>}{error&&<div className="notice error">{error}</div>}<div className="modal-actions"><button type="button" className="secondary" onClick={()=>setModal(null)}>Cancelar</button><button className="primary" disabled={busy}>{busy?"Importando…":"Adicionar"}</button></div></form>}
   {modal==="settings"&&<form onSubmit={async e=>{e.preventDefault();setBusy(true);if(await updateProject({name:editName,description:editDesc})){setModal(null);notify("Configurações salvas.")}setBusy(false)}}><label>Nome do WebMap<input required value={editName} maxLength={100} onChange={e=>setEditName(e.target.value)}/></label><label>Descrição<textarea value={editDesc} maxLength={500} onChange={e=>setEditDesc(e.target.value)}/></label><p className="muted">A coleta pode ser encerrada ou reaberta a qualquer momento no painel lateral.</p>{error&&<div className="notice error">{error}</div>}<div className="modal-actions"><button type="button" className="danger-button" onClick={async()=>{if(!confirm("Excluir permanentemente este WebMap e todas as suas contribuições?"))return;try{await post("delete-project",{mapId});window.location.href="/"}catch(e){fail(e)}}}>Excluir WebMap</button><button className="primary" disabled={busy}>Salvar alterações</button></div></form>}
  </div></div>}
 </div>
}
