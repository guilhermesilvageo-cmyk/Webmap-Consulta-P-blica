import type { Env } from "./env";
import { eq, and, asc, desc, sql } from "drizzle-orm";
import { getDb } from "../db";
import { maps, layers, points } from "../db/schema";
import { getOperator } from "./auth";
import { categoryInfo } from "../src/categories";
import { normalizeStyle } from "../src/layer-style";
import { isCompleteOrder } from "../src/layer-order";


const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(message:string,status=400)=>json({error:message},status);
const id=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
const title=(v:unknown)=>typeof v==="string"?v.trim().slice(0,100):"";
const descText=(v:unknown)=>typeof v==="string"?v.trim().slice(0,500):"";
const finite=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const safeColor=(v:unknown)=>typeof v==="string"&&/^#[0-9a-fA-F]{6}$/.test(v)?v:"#247d94";
function safeMap(m:typeof maps.$inferSelect){const {owner,...rest}=m;return rest}
async function getMap(env:Env,mapId:string){return (await getDb(env).select().from(maps).where(eq(maps.id,mapId)).limit(1))[0]}
async function ownerMap(request:Request,env:Env,mapId:string){const user=await getOperator(request,env);const map=await getMap(env,mapId);return user&&map?.owner===user.userId?map:null}
async function orderedLayers(env:Env,mapId:string){return getDb(env).select().from(layers).where(eq(layers.mapId,mapId)).orderBy(asc(layers.sortOrder),desc(layers.createdAt),asc(layers.id));}
async function getLayer(env:Env,mapId:string,layerId:string){return (await getDb(env).select().from(layers).where(and(eq(layers.id,layerId),eq(layers.mapId,mapId))).limit(1))[0]}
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
   const result=await Promise.all(records.map(async m=>({...safeMap(m),pointCount:(await db.select({n:sql<number>`count(*)`}).from(points).where(eq(points.mapId,m.id)))[0].n,layerCount:(await db.select({n:sql<number>`count(*)`}).from(layers).where(eq(layers.mapId,m.id)))[0].n})));
   return json({projects:result});
  }
  const map=await getMap(env,mapId); if(!map)return fail("WebMap não encontrado.",404);
  if(action==="project"){
   const layerRows=await orderedLayers(env,mapId);
   return json({project:safeMap(map),layers:layerRows});
  }
  if(action==="points")return json({points:await db.select().from(points).where(eq(points.mapId,mapId)).orderBy(desc(points.createdAt))});
  if(action==="layer"){
   const layer=await getLayer(env,mapId,u.searchParams.get("id")||""); if(!layer||layer.kind!=="vector")return fail("Camada não encontrada.",404);
   const segments:string[]=[];
   // Page the reads to stay comfortably below D1 response-size limits.
   for(let offset=0;offset<40;offset+=4){
    const r=await env.DB.prepare("SELECT data FROM layer_chunks WHERE layer_id=? AND part>=? ORDER BY part LIMIT 4").bind(layer.id,offset).all<{data:string}>();
    segments.push(...r.results.map(row=>row.data));
    if(r.results.length<4)break;
   }
   if(!segments.length)return fail("Arquivo não encontrado.",404);
   return new Response(segments.join(""),{headers:{"Content-Type":"application/geo+json","Cache-Control":"no-store"}});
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
   const m={id:id(),owner:user.userId,name:title(b.name),description:descText(b.description),createdAt:now(),lat:-15.8,lng:-47.9,zoom:5,basemap:"street",active:1};
   await db.insert(maps).values(m);return json({project:safeMap(m)});
  }
  if(action==="add-point"){
   const map=await getMap(env,mapId);if(!map)return fail("WebMap não encontrado.",404);
   if(!map.active)return fail("A coleta está encerrada.",403);
   if(!categoryInfo(b.category)||!finite(b.lat,-90,90)||!finite(b.lng,-180,180))return fail("Selecione uma categoria e uma localização válidas.");
   const p={id:id(),mapId,lat:b.lat,lng:b.lng,category:b.category,createdAt:now()};
   await db.insert(points).values(p);return json({point:p},201);
  }
  if(!await ownerMap(request,env,mapId))return fail("Apenas o administrador pode executar esta operação.",403);
  if(action==="update"){
   const changes:Partial<typeof maps.$inferInsert>={};
   if(typeof b.name==="string"&&title(b.name))changes.name=title(b.name);
   if(typeof b.description==="string")changes.description=descText(b.description);
   if(finite(b.lat,-90,90)&&finite(b.lng,-180,180)&&finite(b.zoom,1,20)){changes.lat=b.lat;changes.lng=b.lng;changes.zoom=Math.round(b.zoom)}
   if(["street","light","satellite"].includes(b.basemap))changes.basemap=b.basemap;
   if(b.active===0||b.active===1)changes.active=b.active;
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
   await db.delete(layers).where(eq(layers.id,l.id));return json({ok:true});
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
