export type Mode="single"|"unique"|"graduated";
export type ClassItem={key:string;label:string;color:string;upper?:number;count?:number};
export type LabelStyle={enabled:boolean;field:string;color:string;halo:string;haloWidth:number;size:number;bold:boolean;minZoom:number;avoidOverlap:boolean;placement:"auto"|"center"|"above";repeatEnabled:boolean;repeatCount:number;repeatDistance:number;repeatUnit:"m"|"km"};
export type StyleConfig={mode:Mode;field:string;classes:ClassItem[];classCount:number;method:"equal"|"quantile";outline:string;pointSize:number;dash:"solid"|"dash"|"dot";labels:LabelStyle};
export type FieldInfo={name:string;numeric:boolean;nonEmpty:number};
const HEX=/^#[0-9a-f]{6}$/i;
const color=(x:unknown,def:string)=>typeof x==="string"&&HEX.test(x)?x:def;
const str=(x:unknown,max=200)=>typeof x==="string"?x.slice(0,max):"";
const clamp=(x:unknown,min:number,max:number,def:number)=>typeof x==="number"&&Number.isFinite(x)?Math.min(max,Math.max(min,x)):def;
export const PALETTE=["#3478b8","#e09f3e","#429372","#a95d91","#e26750","#735fb5","#4ca8bc","#a29243","#dc83aa","#697e92","#7cc278","#b96e41","#3d597b","#ad7ac8","#9d3c37","#8c9b54","#a1c7dc","#c8a65a","#4c7552","#836d88"];
export function normalizeStyle(input:unknown):StyleConfig{
 let o:any=input;if(typeof input==="string"){try{o=JSON.parse(input)}catch{o={}}}if(!o||typeof o!=="object")o={};
 const l=o.labels&&typeof o.labels==="object"?o.labels:{};
 const mode:Mode=["single","unique","graduated"].includes(o.mode)?o.mode:"single";
 const classes:ClassItem[]=Array.isArray(o.classes)?o.classes.slice(0,100).filter((x:any)=>x&&typeof x.key==="string").map((x:any)=>({key:str(x.key,600),label:str(x.label,240),color:color(x.color,"#247d94"),...(typeof x.upper==="number"&&Number.isFinite(x.upper)?{upper:x.upper}:{}),...(typeof x.count==="number"&&Number.isFinite(x.count)?{count:Math.max(0,Math.min(100000,Math.floor(x.count)))}:{})})):[];
 return {mode,field:str(o.field,200),classes,classCount:Math.round(clamp(o.classCount,2,10,5)),method:o.method==="quantile"?"quantile":"equal",outline:color(o.outline,"#334e4a"),pointSize:clamp(o.pointSize,1,20,5),dash:["dash","dot"].includes(o.dash)?o.dash:"solid",labels:{enabled:l.enabled===true,field:str(l.field,200),color:color(l.color,"#263934"),halo:color(l.halo,"#ffffff"),haloWidth:clamp(l.haloWidth,0,4,1.5),size:clamp(l.size,8,24,12),bold:l.bold===true,minZoom:Math.round(clamp(l.minZoom,1,20,8)),avoidOverlap:l.avoidOverlap!==false,placement:["center","above"].includes(l.placement)?l.placement:"auto",repeatEnabled:l.repeatEnabled===true,repeatCount:Math.round(clamp(l.repeatCount,1,100,1)),repeatDistance:clamp(l.repeatDistance,0.01,100000,5),repeatUnit:l.repeatUnit==="m"?"m":"km"}};
}
function attr(f:any,field:string):unknown{
 const p=f?.properties;
 return p&&Object.prototype.hasOwnProperty.call(p,field)?p[field]:undefined;
}
function number(v:unknown):number|null{
 if(typeof v==="number")return Number.isFinite(v)?v:null;
 if(typeof v==="string"&&v.trim()&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v.trim())){const n=Number(v);return Number.isFinite(n)?n:null;}
 return null;
}
const isEmpty=(v:unknown)=>v===null||v===undefined||v==="";
function display(v:unknown):string{
 if(isEmpty(v))return "(sem valor)";
 if(typeof v==="object")return JSON.stringify(v).slice(0,240);
 return String(v).slice(0,240);
}
function key(v:unknown):string{return isEmpty(v)?"null":(typeof v+":"+display(v)).slice(0,600)}
export function fieldInfo(features:any[]):FieldInfo[]{
 const info=new Map<string,{n:number;numeric:boolean}>();
 for(const f of features){
  for(const [name,v] of Object.entries(f?.properties||{})){
   if(name.length>200)continue;
   let x=info.get(name);if(!x){x={n:0,numeric:true};info.set(name,x)}
   if(!isEmpty(v)){x.n++;if(number(v)===null)x.numeric=false}
  }
 }
 return [...info.entries()].map(([name,x])=>({name,numeric:x.n>0&&x.numeric,nonEmpty:x.n})).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
}
export function uniqueClasses(features:any[],field:string):{classes:ClassItem[];limited:boolean}{
 const counts=new Map<string,{label:string;count:number}>();
 for(const f of features){const v=attr(f,field),k=key(v),item=counts.get(k);if(item)item.count++;else counts.set(k,{label:display(v),count:1})}
 const sorted=[...counts.entries()].sort((a,b)=>b[1].count-a[1].count||a[1].label.localeCompare(b[1].label,"pt-BR"));
 return {limited:sorted.length>100,classes:sorted.slice(0,100).map(([key,item],i)=>({key,label:item.label,count:item.count,color:PALETTE[i%PALETTE.length]}))};
}
function gradColor(i:number,n:number):string{
 const t=n<=1?1:i/(n-1);let a=[217,237,226],b=[10,93,108];return "#"+a.map((v,j)=>Math.round(v+(b[j]-v)*t).toString(16).padStart(2,"0")).join("");
}
const fmt=(x:number)=>new Intl.NumberFormat("pt-BR",{maximumSignificantDigits:8}).format(x);
export function graduatedClasses(features:any[],field:string,n:number,method:"equal"|"quantile"):ClassItem[]{
 const nums=features.map(f=>number(attr(f,field))).filter((x):x is number=>x!==null).sort((a,b)=>a-b);
 if(!nums.length)return [];
 const min=nums[0],max=nums[nums.length-1],thresholds:number[]=[];
 if(min===max)thresholds.push(max);
 else for(let i=1;i<=n;i++){
  const upper=i===n?max:method==="quantile"?nums[Math.max(0,Math.ceil(i*nums.length/n)-1)]:min+(max-min)*i/n;
  if(!thresholds.length||upper>thresholds[thresholds.length-1])thresholds.push(upper);
 }
 const classes=thresholds.map((upper,i)=>({key:"class-"+i,label:thresholds.length===1&&min===max?fmt(max):`${i===0?fmt(min):"> "+fmt(thresholds[i-1])} – ${fmt(upper)}`,upper,count:0,color:gradColor(i,thresholds.length)}));
 for(const v of nums){const cls=classes.find(c=>v<=c.upper);if(cls)cls.count++}
 return classes;
}
export function featureColor(config:StyleConfig,feature:any,fallback:string):string{
 if(config.mode==="unique"){return config.classes.find(c=>c.key===key(attr(feature,config.field)))?.color||fallback;}
 if(config.mode==="graduated"){const v=number(attr(feature,config.field));if(v===null)return fallback;return config.classes.find(c=>typeof c.upper==="number"&&v<=c.upper)?.color||fallback}
 return fallback;
}
export function featureLabel(config:StyleConfig,feature:any):string{
 if(!config.labels.enabled||!config.labels.field)return "";
 const v=attr(feature,config.labels.field);return isEmpty(v)?"":display(v);
}
export function geometryType(g:any):"point"|"line"|"polygon"|"mixed"{
 const t=g?.type||"";return /Point$/.test(t)?"point":/LineString$/.test(t)?"line":/Polygon$/.test(t)?"polygon":"mixed";
}
export function pathStyle(config:StyleConfig,feature:any,baseColor:string,opacity:number,weight:number){
 const fill=featureColor(config,feature,baseColor),type=geometryType(feature?.geometry),line=type==="line";
 return {color:line?fill:config.outline,weight,opacity:line?opacity:Math.min(1,opacity+.25),fillColor:fill,fillOpacity:line?0:opacity,radius:config.pointSize,dashArray:config.dash==="dash"?"8 5":config.dash==="dot"?"2 5":undefined};
}
