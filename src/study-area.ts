// Coordinates are GeoJSON longitude/latitude. Precompute each polygon's extent
// so that multipart areas and datasets containing many basins are inexpensive to query.
type Position=number[];
type Polygon=Position[][];
type Box=[number,number,number,number];
export type StudyArea={polygon:Polygon;bounds:Box}[];
export const OUTSIDE_STUDY_AREA="O ponto está fora da área de estudo. Escolha um local dentro do limite.";
export const STUDY_AREA_UNAVAILABLE="Não foi possível verificar a área de estudo. Aguarde e tente novamente.";
const EPS=1e-10;
export function isPolygonLayer(data:any):boolean{
 return data?.type==="FeatureCollection"&&Array.isArray(data.features)&&data.features.length>0&&data.features.every((f:any)=>f?.geometry?.type==="Polygon"||f?.geometry?.type==="MultiPolygon");
}
function validRing(r:any):r is Position[]{
 if(!Array.isArray(r)||r.length<4||!r.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90))return false;
 if(r[0][0]!==r[r.length-1][0]||r[0][1]!==r[r.length-1][1])return false;
 // Translated coordinates avoid cancellation for small polygons at large longitudes.
 let area=0;const [x,y]=r[0];for(let i=1;i<r.length;i++)area+=(r[i-1][0]-x)*(r[i][1]-y)-(r[i][0]-x)*(r[i-1][1]-y);
 return area!==0&&Number.isFinite(area);
}
export function prepareStudyArea(data:any):StudyArea|null{
 if(!isPolygonLayer(data))return null;
 const result:StudyArea=[];
 for(const f of data.features){
  const polygons=f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
  if(!Array.isArray(polygons)||!polygons.length)return null;
  for(const poly of polygons){
   if(!Array.isArray(poly)||!poly.length||!poly.every(validRing))return null;
   const bounds:Box=[Infinity,Infinity,-Infinity,-Infinity];
   for(const [x,y] of poly[0]){
    bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
   }
   result.push({polygon:poly,bounds});
  }
 }
 return result.length?result:null;
}
// 0 = outside, 1 = inside, 2 = boundary. Treat the polygon's boundary
// (including hole boundaries) as covered; the interiors of holes are excluded.
function ringLocation(ring:Position[],x:number,y:number):number{
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [ax,ay]=ring[j],[bx,by]=ring[i],dx=bx-ax,dy=by-ay;
  const span=Math.max(Math.abs(dx),Math.abs(dy));
  if(x>=Math.min(ax,bx)-EPS&&x<=Math.max(ax,bx)+EPS&&y>=Math.min(ay,by)-EPS&&y<=Math.max(ay,by)+EPS){
   if(span===0?Math.abs(x-ax)<=EPS&&Math.abs(y-ay)<=EPS:Math.abs((x-ax)*dy-(y-ay)*dx)<=EPS*span)return 2;
  }
  if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
 }
 return inside?1:0;
}
export function studyAreaCovers(area:StudyArea,lng:number,lat:number):boolean{
 if(!Number.isFinite(lng)||!Number.isFinite(lat))return false;
 for(const {polygon,bounds:[minX,minY,maxX,maxY]} of area){
  if(lng<minX-EPS||lng>maxX+EPS||lat<minY-EPS||lat>maxY+EPS)continue;
  const outside=ringLocation(polygon[0],lng,lat);
  if(outside===0)continue;if(outside===2)return true;
  let inHole=false;
  for(let i=1;i<polygon.length;i++){const hole=ringLocation(polygon[i],lng,lat);if(hole===2)return true;if(hole===1){inHole=true;break}}
  if(!inHole)return true;
 }
 return false;
}
