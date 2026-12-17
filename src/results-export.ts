import type {Point} from "./types";
import {categoryInfo} from "./categories";
export type ResultsFormat="csv"|"geojson";

// Export scope is independent of every map/category filter; only the chosen
// consultation and explicit inclusion of simulation points affect the records.
export function exportRecords(points:Point[],consultationId:string,includeTests:boolean){
 return points.filter(p=>(includeTests||!p.isTest)&&(!consultationId||(consultationId==="legacy"?!p.consultationId:p.consultationId===consultationId)));
}
function properties(p:Point,mapId:string){
 return {id:p.id,uso_id:p.category,uso:categoryInfo(p.category)?.label||p.category,data_utc:p.createdAt,atualizado_utc:p.updatedAt??"",projeto:mapId,consulta_id:p.consultationId??"",consulta:p.consultationName??"",municipio:p.municipality??"",data_consulta:p.eventDate??"",participante_id:p.participantId??"",participante_nome:p.participantName??"",orgao:p.organization??"",simulacao:p.isTest?1:0};
}
const csvColumns=["id","longitude","latitude","uso_id","uso","data_utc","atualizado_utc","projeto","consulta_id","consulta","municipio","data_consulta","participante_id","participante_nome","orgao","simulacao"];
function csvEscape(v:unknown){let s=String(v??"");if(typeof v==="string"&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function serializeResults(format:ResultsFormat,records:Point[],mapId:string){
 if(format==="geojson"){
  const g={type:"FeatureCollection",features:records.map(p=>({type:"Feature",geometry:{type:"Point",coordinates:[p.lng,p.lat]},properties:properties(p,mapId)}))};
  return {content:JSON.stringify(g,null,2),mime:"application/geo+json",extension:"geojson"};
 }
 const csv=[csvColumns.join(";"),...records.map(p=>{
  const values:Record<string,unknown>={...properties(p,mapId),longitude:p.lng,latitude:p.lat};
  return csvColumns.map(c=>csvEscape(values[c])).join(";");
 })].join("\r\n");
 return {content:"\uFEFF"+csv,mime:"text/csv;charset=utf-8",extension:"csv"};
}
