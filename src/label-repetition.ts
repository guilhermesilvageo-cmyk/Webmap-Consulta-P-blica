import type {LabelStyle} from "./layer-style";

type Point={x:number;y:number};
type LatLng={lat:number;lng:number};
type Geometry={type:string;coordinates?:any;geometries?:Geometry[]};
export function repeatSpacingMeters(style:Pick<LabelStyle,"repeatEnabled"|"repeatCount"|"repeatDistance"|"repeatUnit">):number{
 if(!style.repeatEnabled||!Number.isFinite(style.repeatDistance)||style.repeatDistance<=0)return 0;
 return style.repeatDistance*(style.repeatUnit==="km"?1000:1)/Math.max(1,style.repeatCount);
}
export function labelNameKey(name:string){return name.normalize("NFC").trim().replace(/\s+/g," ").toLocaleLowerCase("pt-BR")}
export function canRepeatLabel<T>(name:string,anchor:T,spacing:number,seen:Map<string,T[]>,distance:(a:T,b:T)=>number):boolean{
 return spacing<=0||!(seen.get(labelNameKey(name))||[]).some(previous=>distance(previous,anchor)+1e-7<spacing);
}
export function rememberLabel<T>(name:string,anchor:T,seen:Map<string,T[]>){const k=labelNameKey(name),list=seen.get(k);if(list)list.push(anchor);else seen.set(k,[anchor])}
export function visibleSegmentRange(a:Point,b:Point,width:number,height:number,pad=12):[number,number]|null{
 let lo=0,hi=1;
 const dx=b.x-a.x,dy=b.y-a.y;
 const p=[-dx,dx,-dy,dy],q=[a.x+pad,width+pad-a.x,a.y+pad,height+pad-a.y];
 for(let i=0;i<4;i++){
  if(p[i]===0){if(q[i]<0)return null;continue;}
  const t=q[i]/p[i];
  if(p[i]<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);
  if(lo>hi)return null;
 }
 return [lo,hi];
}
interface MapMetric{
 latLngToContainerPoint(x:LatLng):Point;
 containerPointToLatLng(x:[number,number]):LatLng;
 distance(a:LatLng,b:LatLng):number;
 getSize():Point;
 getCenter():LatLng;
}
function linePaths(geom:Geometry):number[][][]{
 if(geom?.type==="LineString")return [geom.coordinates];
 if(geom?.type==="MultiLineString")return geom.coordinates||[];
 if(geom?.type==="GeometryCollection")return (geom.geometries||[]).flatMap(linePaths);
 return [];
}
export function lineLabelCandidates(map:MapMetric,geometry:Geometry,minSpacing:number,screenGap:number):LatLng[]{
 const paths=linePaths(geometry);if(!paths.length)return [];
 const dim=map.getSize(),centerPx=map.latLngToContainerPoint(map.getCenter()),scale=map.distance(map.getCenter(),map.containerPointToLatLng([centerPx.x+1,centerPx.y]));
 const spacing=Math.max(minSpacing,(Number.isFinite(scale)?scale:0)*Math.max(10,screenGap),0.01),out:LatLng[]=[];
 let fallback:LatLng|null=null,bestVisible=0;
 for(const coords of paths){
  if(!Array.isArray(coords)||coords.length<2)continue;
  let walked=0;
  for(let j=1;j<coords.length;j++){
   const a={lng:coords[j-1][0],lat:coords[j-1][1]},b={lng:coords[j][0],lat:coords[j][1]},length=map.distance(a,b);
   if(!Number.isFinite(length)||length<=0)continue;
   const ap=map.latLngToContainerPoint(a),bp=map.latLngToContainerPoint(b),range=visibleSegmentRange(ap,bp,dim.x,dim.y);
   if(range){
    const [lo,hi]=range,from=walked+lo*length,to=walked+hi*length;
    const visibleLength=to-from;
    const at=(t:number)=>map.containerPointToLatLng([ap.x+(bp.x-ap.x)*t,ap.y+(bp.y-ap.y)*t]);
    if(visibleLength>bestVisible){bestVisible=visibleLength;fallback=at((lo+hi)/2)}
    let k=Math.max(0,Math.ceil((from-spacing/2)/spacing));
    for(let distance=spacing/2+k*spacing;distance<=to+1e-6&&out.length<600;distance+=spacing){
     const frac=(distance-walked)/length;if(frac>=lo-1e-8&&frac<=hi+1e-8)out.push(at(Math.max(0,Math.min(1,frac))));
    }
   }
   walked+=length;
   if(out.length>=600)break;
  }
  if(out.length>=600)break;
 }
 if(!out.length&&fallback)out.push(fallback);
 return out;
}
