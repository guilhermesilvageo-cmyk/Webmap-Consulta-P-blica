import {featureLabel,geometryType,type StyleConfig} from "./layer-style";
import {repeatSpacingMeters,canRepeatLabel,rememberLabel,lineLabelCandidates} from "./label-repetition";
type LabelLayer={object:any;style:StyleConfig};
function center(layer:any):any{
 try{if(layer.getLatLng)return layer.getLatLng();if(layer.getCenter)return layer.getCenter();if(layer.getBounds){const b=layer.getBounds();return b.isValid()?b.getCenter():null;}}catch{/* skip empty feature */}
 return null;
}
type Rect={x:number;y:number;w:number;h:number};
const overlaps=(a:Rect,b:Rect)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
export function renderMapLabels(L:any,map:any,group:any,layers:LabelLayer[]){
 group.clearLayers();
 const dim=map.getSize(),zoom=map.getZoom(),grid=new Map<string,Rect[]>(),cell=64,occupied=(r:Rect,add:boolean)=>{
  const keys:string[]=[];
  for(let x=Math.floor(r.x/cell);x<=Math.floor((r.x+r.w)/cell);x++)for(let y=Math.floor(r.y/cell);y<=Math.floor((r.y+r.h)/cell);y++)keys.push(x+":"+y);
  if(!add)return keys.some(k=>(grid.get(k)||[]).some(b=>overlaps(r,b)));
  for(const k of keys){let rects=grid.get(k);if(!rects){rects=[];grid.set(k,rects)}rects.push(r)}return false;
 };
 const measures=document.createElement("canvas").getContext("2d");let count=0;
 for(const entry of layers){
  const cfg=entry.style,style=cfg.labels;if(!style.enabled||!style.field||zoom<style.minZoom)continue;
  const spacing=repeatSpacingMeters(style);const seen=new Map<string,any[]>();
  if(measures)measures.font=`${style.bold?"bold ":""}${style.size}px Arial`;
  entry.object.eachLayer((layer:any)=>{
   if(count>=450)return;
   const text=featureLabel(cfg,layer.feature);if(!text)return;

   const above=style.placement==="above"||(style.placement==="auto"&&geometryType(layer.feature?.geometry)==="point");
   const labelWidth=Math.min(400,Math.max(10,measures?measures.measureText(text).width:text.length*style.size*.6))+style.haloWidth*2+6;
   const height=style.size*1.35+style.haloWidth*2+4;
   const geometry=layer.feature?.geometry;
   const lineCandidates=spacing>0&&geometryType(geometry)==="line"?lineLabelCandidates(map,geometry,spacing,style.avoidOverlap?Math.min(labelWidth,style.size*2):10):[];
   const anchors=lineCandidates.length?lineCandidates:[center(layer)].filter(Boolean);
   for(const anchor of anchors){
    if(count>=450)break;
    const point=map.latLngToContainerPoint(anchor);if(point.x<-20||point.y<-30||point.x>dim.x+20||point.y>dim.y+30)continue;
    if(!canRepeatLabel(text,anchor,spacing,seen,(a,b)=>map.distance(a,b)))continue;

   const rect={x:point.x-labelWidth/2,y:point.y-(above?height+cfg.pointSize+3:height/2),w:labelWidth,h:height};
   if(style.avoidOverlap&&occupied(rect,false))continue;occupied(rect,true);if(spacing>0)rememberLabel(text,anchor,seen);
   const el=document.createElement("span");el.className="map-feature-label";el.textContent=text;el.style.color=style.color;el.style.fontSize=style.size+"px";el.style.fontWeight=style.bold?"700":"400";el.style.webkitTextStroke=`${style.haloWidth*2}px ${style.halo}`;el.style.paintOrder="stroke fill";el.style.transform=above?`translate(-50%,calc(-100% - ${cfg.pointSize+3}px))`:"translate(-50%,-50%)";
   const icon=L.divIcon({html:el,className:"map-label-icon",iconSize:[0,0],iconAnchor:[0,0]});
   group.addLayer(L.marker(anchor,{icon,pane:"labelsPane",interactive:false,keyboard:false,zIndexOffset:1000}));count++;
   }
  });
 }
}
