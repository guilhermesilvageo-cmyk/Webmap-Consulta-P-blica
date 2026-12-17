import {prepareStudyArea,studyAreaCovers,type StudyArea} from "./study-area";
export const EARTH_RADIUS_M=6371008.8;
export const MAX_TARGET_DISTANCE_M=Math.PI*EARTH_RADIUS_M;
export const TARGET_UNAVAILABLE="Não foi possível verificar a camada-alvo. Aguarde e tente novamente.";
export const targetTooFar=(meters:number)=>"O ponto deve estar a no máximo "+meters.toLocaleString("pt-BR")+" m da camada-alvo.";
type Vec=[number,number,number];
type Position=number[];
type Block={coords:Float64Array;pointsOnly:boolean;box:[number,number,number,number,number,number]};
export type PreparedTarget={blocks:Block[];polygons:StudyArea};
const RAD=Math.PI/180,BLOCK_SIZE=64;
const vector=(lng:number,lat:number):Vec=>{const phi=lat*RAD,lambda=lng*RAD,c=Math.cos(phi);return [c*Math.cos(lambda),c*Math.sin(lambda),Math.sin(phi)]};
const validPosition=(p:any):p is Position=>Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
const targetTypes=new Set(["Point","MultiPoint","LineString","MultiLineString","Polygon","MultiPolygon","GeometryCollection"]);
export function isTargetLayer(data:any):boolean{
 return data?.type==="FeatureCollection"&&Array.isArray(data.features)&&data.features.some((f:any)=>targetTypes.has(f?.geometry?.type));
}
export function validTargetDistance(v:unknown):v is number{return typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=MAX_TARGET_DISTANCE_M}
function addPath(blocks:Block[],path:any,pointsOnly:boolean):boolean{
 if(!Array.isArray(path)||path.length<(pointsOnly?1:2)||!path.every(validPosition))return false;
 // Each block has a conservative 3-D bounding box around its geodesic arcs.
 // Blocks overlap by one vertex for lines, so segments are never lost at a boundary.
 for(let start=0;start<path.length;start+=pointsOnly?BLOCK_SIZE:BLOCK_SIZE-1){
  const end=Math.min(start+BLOCK_SIZE,path.length);
  if(!pointsOnly&&end-start<2)break;
  const coords=new Float64Array((end-start)*3);
  const box:Block["box"]=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  let sagitta=0;
  for(let i=start;i<end;i++){
   const v=vector(path[i][0],path[i][1]),offset=(i-start)*3;
   coords.set(v,offset);
   for(let k=0;k<3;k++){box[k]=Math.min(box[k],v[k]);box[k+3]=Math.max(box[k+3],v[k])}
   if(!pointsOnly&&offset>0){
    const d2=(v[0]-coords[offset-3])**2+(v[1]-coords[offset-2])**2+(v[2]-coords[offset-1])**2;
    // Antipodal segment endpoints have no unique shortest arc.
    if(d2>=4-1e-14)return false;
    const a=Math.min(1,d2/4);sagitta=Math.max(sagitta,a/(1+Math.sqrt(1-a)));
   }
  }
  for(let k=0;k<3;k++){box[k]-=sagitta+1e-13;box[k+3]+=sagitta+1e-13}
  blocks.push({coords,pointsOnly,box});
 }
 return true;
}
export function prepareTarget(data:any):PreparedTarget|null{
 if(!isTargetLayer(data))return null;
 const blocks:Block[]=[],polygons:StudyArea=[];
 function addGeometry(g:any,depth=0):boolean{
  if(g===null)return true;
  if(!g||depth>4)return false;
  switch(g.type){
   case "Point":return addPath(blocks,[g.coordinates],true);
   case "MultiPoint":return addPath(blocks,g.coordinates,true);
   case "LineString":return addPath(blocks,g.coordinates,false);
   case "MultiLineString":return Array.isArray(g.coordinates)&&g.coordinates.length>0&&g.coordinates.every((p:any)=>addPath(blocks,p,false));
   case "Polygon":case "MultiPolygon":{
    const area=prepareStudyArea({type:"FeatureCollection",features:[{type:"Feature",geometry:g}]});
    if(!area)return false;
    for(const part of area){polygons.push(part);for(const ring of part.polygon)if(!addPath(blocks,ring,false))return false}
    return true;
   }
   case "GeometryCollection":return Array.isArray(g.geometries)&&g.geometries.every((part:any)=>addGeometry(part,depth+1));
   default:return false;
  }
 }
 for(const f of data.features)if(!addGeometry(f?.geometry))return null;
 return blocks.length?{blocks,polygons}:null;
}
function nearBox(p:Vec,box:Block["box"],threshold:number){
 let d=0;for(let k=0;k<3;k++){const z=p[k]<box[k]?box[k]-p[k]:p[k]>box[k+3]?p[k]-box[k+3]:0;d+=z*z;}return d<=threshold;
}
function pointChord2(c:Float64Array,i:number,p:Vec){return (c[i]-p[0])**2+(c[i+1]-p[1])**2+(c[i+2]-p[2])**2}
function segmentChord2(c:Float64Array,i:number,p:Vec){
 const ax=c[i],ay=c[i+1],az=c[i+2],bx=c[i+3],by=c[i+4],bz=c[i+5];
 const dx=ay*bz-az*by,dy=az*bx-ax*bz,dz=ax*by-ay*bx;
 const sine=Math.hypot(dx,dy,dz),cosine=ax*bx+ay*by+az*bz;
 const ends=Math.min(pointChord2(c,i,p),pointChord2(c,i+3,p));
 if(sine<1e-15)return ends;
 // Tangent at A towards B (unit vector), then projection onto the arc.
 const tx=(dy*az-dz*ay)/sine,ty=(dz*ax-dx*az)/sine,tz=(dx*ay-dy*ax)/sine;
 const along=Math.atan2(p[0]*tx+p[1]*ty+p[2]*tz,p[0]*ax+p[1]*ay+p[2]*az);
 if(along<0||along>Math.atan2(sine,cosine))return ends;
 const u=Math.cos(along),v=Math.sin(along);
 return Math.min(ends,(p[0]-ax*u-tx*v)**2+(p[1]-ay*u-ty*v)**2+(p[2]-az*u-tz*v)**2);
}
// A geodesic distance threshold on the sphere is equivalent to a chord threshold.
// This works at any latitude and across the longitude discontinuity for lines/points.
export function targetWithinDistance(target:PreparedTarget,lng:number,lat:number,meters:number){
 if(!validTargetDistance(meters)||!validPosition([lng,lat]))return false;
 if(target.polygons.length&&studyAreaCovers(target.polygons,lng,lat))return true;
 const p=vector(lng,lat),chord=2*Math.sin(Math.min(Math.PI,(meters+1e-5)/EARTH_RADIUS_M)/2),limit=chord*chord;
 for(const {coords,box,pointsOnly} of target.blocks){
  if(!nearBox(p,box,limit))continue;
  if(pointsOnly){for(let i=0;i<coords.length;i+=3)if(pointChord2(coords,i,p)<=limit)return true;}
  else{for(let i=0;i+5<coords.length;i+=3)if(segmentChord2(coords,i,p)<=limit)return true;}
 }
 return false;
}
