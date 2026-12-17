import type { Env } from "./env";
import { eq, and, or, asc, desc, sql, isNull } from "drizzle-orm";
import { getDb } from "../db";
import { maps, layers, points, consultations, participants } from "../db/schema";
import { getConsultation, readParticipant, safeParticipant, generateCode, tokenHash, participantCookie, boundedText, validDate, uuid } from "./consultations";
import { getOperator } from "./auth";
import { categoryInfo } from "../src/categories";
import { hasParticipantIdentity } from "../src/participant-identity";
import {prepareTarget,targetWithinDistance,validTargetDistance,TARGET_UNAVAILABLE,targetTooFar,type PreparedTarget} from "../src/target-distance";
import { prepareStudyArea, studyAreaCovers, OUTSIDE_STUDY_AREA, STUDY_AREA_UNAVAILABLE, type StudyArea } from "../src/study-area";
import { normalizeStyle } from "../src/layer-style";
import { isCompleteOrder } from "../src/layer-order";


const json=(data:unknown,status=200,cookie?:string)=>Response.json(data,{status,headers:{"Cache-Control":"no-store",...(cookie?{"Set-Cookie":cookie}:{})}});
const fail=(message:string,status=400)=>json({error:message},status);
const id=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
const title=(v:unknown)=>typeof v==="string"?v.trim().slice(0,100):"";
const descText=(v:unknown)=>typeof v==="string"?v.trim().slice(0,500):"";
const finite=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const safeColor=(v:unknown)=>typeof v==="string"&&/^#[0-9a-fA-F]{6}$/.test(v)?v:"#247d94";
function safeMap(m:typeof maps.$inferSelect){const {owner,...rest}=m;return {...rest,active:1}} // Legacy project status no longer affects consultations.
async function getMap(env:Env,mapId:string){return (await getDb(env).select().from(maps).where(eq(maps.id,mapId)).limit(1))[0]}
async function ownerMap(request:Request,env:Env,mapId:string){const user=await getOperator(request,env);const map=await getMap(env,mapId);return user&&map?.owner===user.userId?map:null}
async function orderedLayers(env:Env,mapId:string){return getDb(env).select().from(layers).where(eq(layers.mapId,mapId)).orderBy(asc(layers.sortOrder),desc(layers.createdAt),asc(layers.id));}
async function getLayer(env:Env,mapId:string,layerId:string){return (await getDb(env).select().from(layers).where(and(eq(layers.id,layerId),eq(layers.mapId,mapId))).limit(1))[0]}
async function readLayerContent(env:Env,layerId:string){
 const segments:string[]=[];
 // Page reads to remain within D1 response-size limits.
 for(let offset=0;offset<40;offset+=4){
  const r=await env.DB.prepare("SELECT data FROM layer_chunks WHERE layer_id=? AND part>=? ORDER BY part LIMIT 4").bind(layerId,offset).all<{data:string}>();
  segments.push(...r.results.map(row=>row.data));
  if(r.results.length<4)break;
 }
 return segments.join("");
}
// Vector geometry is immutable. Cache only the last compiled area in this isolate.
let cachedArea:{mapId:string;layerId:string;area:StudyArea}|null=null;
async function loadStudyArea(env:Env,mapId:string,layerId:string){
 if(cachedArea?.mapId===mapId&&cachedArea.layerId===layerId)return cachedArea.area;
 const l=await getLayer(env,mapId,layerId);
 if(!l||l.kind!=="vector")return null;
 const content=await readLayerContent(env,layerId);if(!content)return null;
 const area=prepareStudyArea(JSON.parse(content));
 if(area)cachedArea={mapId,layerId,area};
 return area;
}
// Geometry is immutable; reuse the last compiled target for subsequent contributions.
let cachedTarget:{mapId:string;layerId:string;target:PreparedTarget}|null=null;
async function loadTarget(env:Env,mapId:string,layerId:string){
 if(cachedTarget?.mapId===mapId&&cachedTarget.layerId===layerId)return cachedTarget.target;
 const l=await getLayer(env,mapId,layerId);
 if(!l||l.kind!=="vector")return null;
 const content=await readLayerContent(env,layerId);if(!content)return null;
 const target=prepareTarget(JSON.parse(content));
 if(target)cachedTarget={mapId,layerId,target};
 return target;
}
function validCoords(value:any,depth=0):boolean{
 if(depth>6||!Array.isArray(value)||value.length===0)return false;
 if(typeof value[0]==="number")return value.length>=2&&finite(value[0],-180,180)&&finite(value[1],-90,90);
 return value.every(v=>validCoords(v,depth+1));
}
function validGeom(g:any,depth=0):boolean{
 if(g===null)return true;
 if(!g||depth>4)return false;
 if(g.type==="GeometryCollection")return Array.isArray(g.geometries)&&g.geometries.every((x:any)=>validGeom(x,depth+1));
 return ["Point","MultiPoint","LineString","MultiLineString","Polygon","MultiPolygon"].includes(g.type)&&validCoords(g.coordinates);
}
function validGeo(g:any):boolean{
 return g?.type==="FeatureCollection"&&Array.isArray(g.features)&&g.features.length<=100000&&g.features.every((f:any)=>f?.type==="Feature"&&validGeom(f.geometry));
}
export async function GET(request:Request,env:Env){
 try{
  const u=new URL(request.url), action=u.searchParams.get("action"), mapId=u.searchParams.get("map")||"";
  const db=getDb(env);
  if(action==="list"){
   const user=await getOperator(request,env); if(!user)return fail("Entre para gerenciar seus WebMaps.",401);
   const records=await db.select().from(maps).where(eq(maps.owner,user.userId)).orderBy(desc(maps.createdAt));
   const result=await Promise.all(records.map(async m=>({...safeMap(m),pointCount:(await db.select({n:sql<number>`count(*)`}).from(points).leftJoin(participants,eq(points.participantId,participants.id)).where(and(eq(points.mapId,m.id),or(isNull(participants.isTest),eq(participants.isTest,0)))))[0].n,layerCount:(await db.select({n:sql<number>`count(*)`}).from(layers).where(eq(layers.mapId,m.id)))[0].n})));
   return json({projects:result});
  }
  const map=await getMap(env,mapId); if(!map)return fail("WebMap não encontrado.",404);
  if(action==="project"){
   const layerRows=await orderedLayers(env,mapId);
   return json({project:safeMap(map),layers:layerRows});
  }
  if(action==="consultations"){
   if(!await ownerMap(request,env,mapId))return fail("Acesso administrativo necessário.",403);
   const rows=await db.select().from(consultations).where(eq(consultations.mapId,mapId)).orderBy(desc(consultations.eventDate),desc(consultations.createdAt));
   const result=await Promise.all(rows.map(async c=>({...c,pointCount:(await db.select({n:sql<number>`count(*)`}).from(points).leftJoin(participants,eq(points.participantId,participants.id)).where(and(eq(points.consultationId,c.id),or(isNull(participants.isTest),eq(participants.isTest,0)))))[0].n,participantCount:(await db.select({n:sql<number>`count(*)`}).from(participants).where(and(eq(participants.consultationId,c.id),eq(participants.isTest,0))))[0].n,testPointCount:(await db.select({n:sql<number>`count(*)`}).from(points).innerJoin(participants,eq(points.participantId,participants.id)).where(and(eq(points.consultationId,c.id),eq(participants.isTest,1))))[0].n})));
   return json({consultations:result});
  }
  const consultationId=u.searchParams.get("consultation")||"";
  const simulation=u.searchParams.get("simulation")||"";
  if(simulation&&(!uuid(simulation)||!await ownerMap(request,env,mapId)))return fail("Simulação disponível apenas no editor.",403);
  if(action==="consultation"){
   const c=await getConsultation(env,mapId,consultationId);if(!c)return fail("Consulta pública não encontrada.",404);
   const p=await readParticipant(request,env,c.id,simulation);
   return json({consultation:c,participant:p?safeParticipant(p):null});
  }
  if(action==="points"){
   const isAdmin=u.searchParams.get("view")==="admin";
   if(isAdmin&&!await ownerMap(request,env,mapId))return fail("Acesso administrativo necessário.",403);
   if(consultationId&&consultationId!=="legacy"&&!await getConsultation(env,mapId,consultationId))return fail("Consulta pública não encontrada.",404);
   if(!isAdmin&&consultationId==="legacy")return fail("Consulta pública não encontrada.",404);
   const where=consultationId==="legacy"?and(eq(points.mapId,mapId),sql`${points.consultationId} IS NULL`):consultationId?and(eq(points.mapId,mapId),eq(points.consultationId,consultationId)):eq(points.mapId,mapId);
   if(isAdmin){
    const rows=await db.select({point:points,consultationName:consultations.name,municipality:consultations.municipality,eventDate:consultations.eventDate,participantName:participants.name,organization:participants.organization,isTest:participants.isTest}).from(points).leftJoin(consultations,eq(points.consultationId,consultations.id)).leftJoin(participants,eq(points.participantId,participants.id)).where(where).orderBy(desc(points.createdAt));
    return json({points:rows.map(({point,...details})=>({...point,...details,isTest:!!details.isTest}))});
   }
   const p=consultationId?await readParticipant(request,env,consultationId,simulation):null;
   const rows=await db.select({id:points.id,mapId:points.mapId,lat:points.lat,lng:points.lng,category:points.category,createdAt:points.createdAt,updatedAt:points.updatedAt,participantId:points.participantId}).from(points).leftJoin(participants,eq(points.participantId,participants.id)).where(simulation?where:and(where,or(isNull(participants.isTest),eq(participants.isTest,0)))).orderBy(desc(points.createdAt));
   return json({points:rows.map(({participantId,...point})=>({...point,mine:!!p&&participantId===p.id}))});
  }
  if(action==="layer"){
   const layer=await getLayer(env,mapId,u.searchParams.get("id")||""); if(!layer||layer.kind!=="vector")return fail("Camada não encontrada.",404);
   const content=await readLayerContent(env,layer.id);
   if(!content)return fail("Arquivo não encontrado.",404);
   return new Response(content,{headers:{"Content-Type":"application/geo+json","Cache-Control":"no-store"}});
  }
  return fail("Operação inválida.");
 }catch(e){console.error(e);return fail("Não foi possível consultar os dados.",500)}
}
export async function POST(request:Request,env:Env){
 try{
  if(request.headers.get("origin")!==new URL(request.url).origin)return fail("Origem inválida.",403);
  if(Number(request.headers.get("content-length"))>18*1024*1024)return fail("Arquivo maior que 15 MB.",413);
  const raw=await request.text();if(raw.length>17*1024*1024)return fail("Arquivo maior que 15 MB.",413);
  let b:any;try {b=JSON.parse(raw)}catch{return fail("Dados inválidos.")}
  const db=getDb(env),action=b.action,mapId=String(b.mapId||"");
  if(action==="create"){
   const user=await getOperator(request,env);if(!user)return fail("É necessário entrar para criar WebMaps.",401);
   if(!title(b.name))return fail("Informe o nome do WebMap.");
   const m={id:id(),owner:user.userId,name:title(b.name),description:descText(b.description),createdAt:now(),lat:-15.8,lng:-47.9,zoom:5,basemap:"street",active:1,studyAreaLayerId:null,targetLayerId:null,targetDistanceM:null};
   await db.insert(maps).values(m);return json({project:safeMap(m)});
  }
  if(["participant-join","add-point","edit-own-point","delete-own-point"].includes(action)){
   const map=await getMap(env,mapId);if(!map)return fail("WebMap não encontrado.",404);
   const c=await getConsultation(env,mapId,String(b.consultationId||""));if(!c)return fail("Use o QR Code da consulta pública.",404);
   const simulation=typeof b.simulation==="string"?b.simulation:"";
   if(simulation&&(!uuid(simulation)||!await ownerMap(request,env,mapId)))return fail("Simulação disponível apenas no editor.",403);
   if(!c.active)return fail("A coleta desta consulta está encerrada.",403);
   let participant=await readParticipant(request,env,c.id,simulation);
   
   const admin=action==="add-point"&&b.view==="admin"&&!simulation&&!!await ownerMap(request,env,mapId);
   const valid=categoryInfo(b.category)&&finite(b.lat,-90,90)&&finite(b.lng,-180,180);
   if(action==="add-point"&&!valid)return fail("Selecione uma categoria e uma localização válidas.");
   if(action==="participant-join"){
    const anonymous=b.anonymous===true;
    if(anonymous&&!c.allowAnonymous)return fail("Esta consulta exige identificação.");
    // Keep the legacy name+organization payload valid during rollout.
    const individual=b.individual!==false;
    const name=anonymous?"":boundedText(b.name,150);
    const organization=anonymous?"":boundedText(b.organization,180);
    if(!anonymous){
     if(individual&&!name)return fail("Informe o nome.");
     if(!organization)return fail("Informe a organização.");
    }
    if(participant){
     const [updated]=await db.update(participants).set({name,organization}).where(eq(participants.id,participant.id)).returning();
     return json({participant:safeParticipant(updated)});
    }
    const code=generateCode();
    const p={id:id(),consultationId:c.id,name,organization,tokenHash:await tokenHash(code),createdAt:now(),isTest:simulation?1:0};
    await db.insert(participants).values(p);
    return json({participant:safeParticipant(p)},201,participantCookie(c.id,code,simulation));
   }
   if(!participant&&!admin)return fail("Clique em Participar para iniciar.",401);
   if(!admin&&!c.allowAnonymous&&!hasParticipantIdentity(participant))return fail("Esta consulta exige identificação.",403);
   if(!admin&&map.studyAreaLayerId&&(action==="add-point"||action==="edit-own-point")){
    if(!valid)return fail("Selecione uma categoria e uma localização válidas.");
    const area=await loadStudyArea(env,mapId,map.studyAreaLayerId);
    if(!area)return fail(STUDY_AREA_UNAVAILABLE,503);
    if(!studyAreaCovers(area,b.lng,b.lat))return fail(OUTSIDE_STUDY_AREA,422);
   }
   if(!admin&&map.targetLayerId&&(action==="add-point"||action==="edit-own-point")){
    if(!valid)return fail("Selecione uma categoria e uma localização válidas.");
    if(!validTargetDistance(map.targetDistanceM))return fail(TARGET_UNAVAILABLE,503);
    const target=await loadTarget(env,mapId,map.targetLayerId);
    if(!target)return fail(TARGET_UNAVAILABLE,503);
    if(!targetWithinDistance(target,b.lng,b.lat,map.targetDistanceM))return fail(targetTooFar(map.targetDistanceM),422);
   }
   if(action==="add-point"){
    const p={id:id(),mapId,consultationId:c.id,participantId:admin?null:participant!.id,lat:b.lat,lng:b.lng,category:b.category,createdAt:now()};
    await db.insert(points).values(p);
    const {participantId,...publicPoint}=p;
    return json(admin?{point:{...p,consultationName:c.name,municipality:c.municipality,eventDate:c.eventDate}}:{point:{...publicPoint,mine:true},participant:safeParticipant(participant!)},201);
   }
   if(!participant)return fail("Apenas o navegador que criou o ponto pode alterá-lo.",403);
   const where=and(eq(points.mapId,mapId),eq(points.consultationId,c.id),eq(points.participantId,participant.id),eq(points.id,String(b.id||"")));
   if(action==="delete-own-point"){
    const result=await db.delete(points).where(where).returning({id:points.id});
    if(!result.length)return fail("Só podes excluir as tuas próprias contribuições.",403);
    return json({ok:true});
   }
   if(!valid)return fail("Selecione uma categoria e uma localização válidas.");
   const [edited]=await db.update(points).set({lat:b.lat,lng:b.lng,category:b.category,updatedAt:now()}).where(where).returning();
   if(!edited)return fail("Só podes editar as tuas próprias contribuições.",403);
   const {participantId,...publicPoint}=edited;
   return json({point:{...publicPoint,mine:true}});
  }
  if(!await ownerMap(request,env,mapId))return fail("Apenas o administrador pode executar esta operação.",403);
  if(action==="create-consultation"||action==="update-consultation"){
   const name=boundedText(b.name,100),municipality=boundedText(b.municipality,120),eventDate=b.eventDate;
   if(!name||!municipality||!validDate(eventDate))return fail("Informe o nome, município e uma data válida.");
   if(action==="create-consultation"){
    const c={id:id(),mapId,name,municipality,eventDate,allowAnonymous:b.allowAnonymous===0?0:1,active:1,createdAt:now()};
    await db.insert(consultations).values(c);return json({consultation:c},201);
   }
   const c=await getConsultation(env,mapId,String(b.id||""));if(!c)return fail("Consulta pública não encontrada.",404);
   const [updated]=await db.update(consultations).set({name,municipality,eventDate,allowAnonymous:b.allowAnonymous===0?0:b.allowAnonymous===1?1:c.allowAnonymous,active:b.active===0?0:b.active===1?1:c.active}).where(and(eq(consultations.id,c.id),eq(consultations.mapId,mapId))).returning();
   return json({consultation:updated});
  }
  if(action==="set-consultation-status"||action==="delete-consultation"){
   const c=await getConsultation(env,mapId,String(b.id||""));if(!c)return fail("Consulta pública não encontrada.",404);
   const where=and(eq(consultations.id,c.id),eq(consultations.mapId,mapId));
   if(action==="set-consultation-status"){
    if(b.active!==0&&b.active!==1)return fail("Informe um estado válido para a consulta.");
    const [updated]=await db.update(consultations).set({active:b.active}).where(where).returning();
    if(!updated)return fail("Consulta pública não encontrada.",404);
    return json({consultation:updated});
   }
   if(b.confirmed!==true)return fail("Confirme a exclusão definitiva da consulta.");
   // Foreign-key cascades remove only the participants and points of this consultation.
   const removed=await db.delete(consultations).where(where).returning({id:consultations.id});
   if(!removed.length)return fail("Consulta pública não encontrada.",404);
   return json({ok:true});
  }
  if(action==="set-study-area"){
   if(b.layerId===null||b.layerId===""){
    await db.update(maps).set({studyAreaLayerId:null}).where(eq(maps.id,mapId));
   }else{
    if(!uuid(b.layerId))return fail("Selecione uma camada de polígonos.");
    const area=await loadStudyArea(env,mapId,b.layerId);
    if(!area)return fail("A área de estudo deve ser uma camada vetorial com polígonos ou multipolígonos válidos.");
    const result=await db.update(maps).set({studyAreaLayerId:b.layerId}).where(and(eq(maps.id,mapId),sql`EXISTS (SELECT 1 FROM layers WHERE id=${b.layerId} AND map_id=${mapId})`)).returning({id:maps.id});
    if(!result.length)return fail("Camada indisponível. Atualize o WebMap.",409);
   }
   return json({project:safeMap((await getMap(env,mapId))!)});
  }
  if(action==="set-target"){
   if(b.layerId===null||b.layerId===""){
    await db.update(maps).set({targetLayerId:null,targetDistanceM:null}).where(eq(maps.id,mapId));
   }else{
    if(!uuid(b.layerId))return fail("Selecione uma camada-alvo vetorial.");
    if(!validTargetDistance(b.distanceM))return fail("Informe uma distância máxima válida em metros (maior ou igual a zero).");
    const target=await loadTarget(env,mapId,b.layerId);
    if(!target)return fail("A camada-alvo deve conter geometrias vetoriais válidas.");
    const result=await db.update(maps).set({targetLayerId:b.layerId,targetDistanceM:b.distanceM}).where(and(eq(maps.id,mapId),sql`EXISTS (SELECT 1 FROM layers WHERE id=${b.layerId} AND map_id=${mapId})`)).returning({id:maps.id});
    if(!result.length)return fail("Camada indisponível. Atualize o WebMap.",409);
   }
   return json({project:safeMap((await getMap(env,mapId))!)});
  }
  if(action==="update"){
   const changes:Partial<typeof maps.$inferInsert>={};
   if(typeof b.name==="string"&&title(b.name))changes.name=title(b.name);
   if(typeof b.description==="string")changes.description=descText(b.description);
   if(finite(b.lat,-90,90)&&finite(b.lng,-180,180)&&finite(b.zoom,1,20)){changes.lat=b.lat;changes.lng=b.lng;changes.zoom=Math.round(b.zoom)}
   if(["street","light","satellite"].includes(b.basemap))changes.basemap=b.basemap;
   if(Object.keys(changes).length)await db.update(maps).set(changes).where(eq(maps.id,mapId));
   return json({project:safeMap((await getMap(env,mapId))!)});
  }
  if(action==="add-layer"){
   const name=title(b.name);if(!name)return fail("Informe o nome da camada.");
   const kind=b.kind==="wms"?"wms":"vector",layerId=id();
   let url="",serviceLayer="",featureCount=0,content="";
   if(kind==="vector"){
    if(!validGeo(b.geojson))return fail("GeoJSON inválido, fora dos limites de coordenadas geográficas ou com mais de 100.000 feições.");
    content=JSON.stringify(b.geojson);if(new TextEncoder().encode(content).byteLength>15*1024*1024)return fail("Camada acima de 15 MB.",413);
    featureCount=b.geojson.features.length;
   }else{
    try{ const u=new URL(b.url);if(u.protocol!=="https:")throw new Error();url=u.toString().slice(0,1000); }catch{return fail("O serviço WMS deve ter endereço HTTPS válido.")}
    serviceLayer=title(b.serviceLayer);if(!serviceLayer)return fail("Informe o nome técnico da camada WMS.");
   }
   const existing=(await db.select({minimum:sql<number|null>`min(${layers.sortOrder})`}).from(layers).where(eq(layers.mapId,mapId)))[0];
   const l={id:layerId,mapId,name,color:safeColor(b.color),opacity:0.65,weight:2,visible:1,kind,url,serviceLayer,featureCount,sortOrder:(existing?.minimum??0)-1,createdAt:now()};
   if(kind==="vector"){
    // 500k UTF-16 units are at most 1.5 MB UTF-8. Retain surrogate pairs across chunk boundaries.
    const chunks:string[]=[];for(let start=0;start<content.length;){
     let end=Math.min(start+500000,content.length);
     const last=content.charCodeAt(end-1);if(end<content.length&&last>=0xd800&&last<=0xdbff)end--;
     chunks.push(content.slice(start,end));start=end;
    }
    const insert=env.DB.prepare("INSERT INTO layers(id,map_id,name,color,opacity,weight,visible,kind,url,service_layer,feature_count,sort_order,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(l.id,l.mapId,l.name,l.color,l.opacity,l.weight,l.visible,l.kind,l.url,l.serviceLayer,l.featureCount,l.sortOrder,l.createdAt);
    await env.DB.batch([insert,...chunks.map((chunk,part)=>env.DB.prepare("INSERT INTO layer_chunks(layer_id,part,data) VALUES (?,?,?)").bind(l.id,part,chunk))]);
   }else await db.insert(layers).values(l);
   return json({layer:l},201);
  }
  if(action==="reorder-layers"){
   const current=await orderedLayers(env,mapId);
   if(!isCompleteOrder(current,b.order))return fail("A lista de camadas mudou. Atualize o WebMap e tente novamente.",409);
   if(!env.DB)return fail("Armazenamento indisponível.",503);
   if(b.order.length){
    const orderJson=JSON.stringify(b.order);
    await env.DB.prepare("UPDATE layers SET sort_order=(SELECT CAST(key AS INTEGER) FROM json_each(?) WHERE value=layers.id) WHERE map_id=? AND id IN (SELECT value FROM json_each(?))").bind(orderJson,mapId,orderJson).run();
   }
   return json({layers:await orderedLayers(env,mapId)});
  }
  if(action==="update-layer"){
   const l=await getLayer(env,mapId,String(b.id||""));if(!l)return fail("Camada não encontrada.",404);
   const changes:Partial<typeof layers.$inferInsert>={};
   if(title(b.name))changes.name=title(b.name);
   if(typeof b.color==="string")changes.color=safeColor(b.color);
   if(finite(b.opacity,0,1))changes.opacity=b.opacity;
   if(finite(b.weight,1,12))changes.weight=b.weight;
   if(b.visible===0||b.visible===1)changes.visible=b.visible;
   if(b.style!==undefined&&l.kind==="vector")changes.styleJson=JSON.stringify(normalizeStyle(b.style));
   await db.update(layers).set(changes).where(eq(layers.id,l.id));return json({layer:await getLayer(env,mapId,l.id)});
  }
  if(action==="delete-layer"){
   const l=await getLayer(env,mapId,String(b.id||""));if(!l)return fail("Camada não encontrada.",404);
   const removed=await db.delete(layers).where(and(eq(layers.id,l.id),sql`NOT EXISTS (SELECT 1 FROM maps WHERE id=${mapId} AND (study_area_layer_id=${l.id} OR target_layer_id=${l.id}))`)).returning({id:layers.id});
   if(!removed.length)return fail("Remova a definição de área de estudo ou de alvo antes de excluir esta camada.",409);
   if(cachedArea?.layerId===l.id)cachedArea=null;
   if(cachedTarget?.layerId===l.id)cachedTarget=null;
   return json({ok:true});
  }
  if(action==="delete-point"){
   await db.delete(points).where(and(eq(points.mapId,mapId),eq(points.id,String(b.id||""))));return json({ok:true});
  }
  if(action==="delete-project"){
   await db.delete(maps).where(eq(maps.id,mapId));
   return json({ok:true});
  }
  return fail("Operação inválida.");
 }catch(e){console.error(e);return fail("Não foi possível salvar. Tente novamente.",500)}
}
