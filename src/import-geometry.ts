type Geo={type:string;coordinates?:any;geometries?:Geo[]};
type Feature={type:"Feature";geometry:Geo|null;properties:Record<string,any>};
type Collection={type:"FeatureCollection";features:Feature[]};
const collection=(features:Feature[]):Collection=>({type:"FeatureCollection",features});
const feature=(geometry:Geo|null,properties:Record<string,any>={}):Feature=>({type:"Feature",geometry,properties});
const LIMIT=15*1024*1024;
function geojson(x:any):Collection{
 if(x?.type==="FeatureCollection"&&Array.isArray(x.features))return x;
 if(x?.type==="Feature")return collection([x]);
 if(["Point","MultiPoint","Polygon","MultiPolygon","LineString","MultiLineString","GeometryCollection"].includes(x?.type))return collection([feature(x)]);
 throw new Error("O arquivo não contém uma geometria GeoJSON reconhecida.");
}
const local=(el:Element,name:string)=>[...el.children].find(c=>c.localName===name);
const children=(el:Element,name:string)=>[...el.children].filter(c=>c.localName===name);
const coords=(e:Element|undefined):number[][]=>(e?.textContent||"").trim().split(/\s+/).filter(Boolean).map(v=>v.split(",").slice(0,2).map(Number));
function kgeom(e:Element):Geo|null{
 if(e.localName==="Point")return {type:"Point",coordinates:coords(local(e,"coordinates"))[0]};
 if(e.localName==="LineString")return {type:"LineString",coordinates:coords(local(e,"coordinates"))};
 if(e.localName==="Polygon"){
  const out=local(e,"outerBoundaryIs"),ring=out&&local(out,"LinearRing");
  const holes=children(e,"innerBoundaryIs").map(h=>coords(local(local(h,"LinearRing")!,"coordinates")));
  return ring?{type:"Polygon",coordinates:[coords(local(ring,"coordinates")),...holes]}:null;
 }
 if(e.localName==="MultiGeometry"){return {type:"GeometryCollection",geometries:[...e.children].map(kgeom).filter((g):g is Geo=>!!g)}}
 return null;
}
function kml(text:string):Collection{
 const doc=new DOMParser().parseFromString(text,"application/xml");if(doc.querySelector("parsererror"))throw new Error("KML inválido.");
 const result:Feature[]=[];
 for(const pm of [...doc.getElementsByTagNameNS("*","Placemark")]){
  const geometries=[...pm.children].map(kgeom).filter((g):g is Geo=>!!g);
  if(!geometries.length)continue;
  const props:Record<string,any>={name:local(pm,"name")?.textContent||"",description:local(pm,"description")?.textContent||""};
  for(const d of [...pm.getElementsByTagNameNS("*","Data")]){const n=d.getAttribute("name");if(n)props[n]=local(d,"value")?.textContent||"";}
  result.push(feature(geometries.length===1?geometries[0]:{type:"GeometryCollection",geometries},props));
 }
 if(!result.length)throw new Error("Não foram encontradas feições no KML.");return collection(result);
}
async function unzip(buffer:ArrayBuffer):Promise<Map<string,Uint8Array>>{
 const data=new DataView(buffer),out=new Map<string,Uint8Array>();let end=buffer.byteLength-22;
 while(end>=Math.max(0,buffer.byteLength-65557)&&data.getUint32(end,true)!==0x06054b50)end--;
 if(end<0||data.getUint32(end,true)!==0x06054b50)throw new Error("Arquivo ZIP inválido.");
 let pos=data.getUint32(end+16,true),total=0;
 const count=data.getUint16(end+10,true);if(count>500)throw new Error("ZIP contém arquivos demais.");
 for(let i=0;i<count;i++){
  if(data.getUint32(pos,true)!==0x02014b50)throw new Error("ZIP inválido.");
  const method=data.getUint16(pos+10,true),compressed=data.getUint32(pos+20,true),expanded=data.getUint32(pos+24,true),nameLen=data.getUint16(pos+28,true),extra=data.getUint16(pos+30,true),comment=data.getUint16(pos+32,true),offset=data.getUint32(pos+42,true);
  const name=new TextDecoder().decode(new Uint8Array(buffer,pos+46,nameLen));pos+=46+nameLen+extra+comment;
  if(!/\.(shp|dbf|prj|cpg|kml)$/i.test(name))continue;
  total+=expanded;if(total>LIMIT*2)throw new Error("Conteúdo descompactado muito grande.");
  if(data.getUint32(offset,true)!==0x04034b50)throw new Error("ZIP inválido.");
  const start=offset+30+data.getUint16(offset+26,true)+data.getUint16(offset+28,true);
  const input=new Uint8Array(buffer,start,compressed);
  if(method===0)out.set(name.toLowerCase(),input);
  else if(method===8){
   const reader=new Blob([input]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
   const chunks:Uint8Array[]=[];let bytes=0;
   while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>expanded||bytes>LIMIT*2){await reader.cancel();throw new Error("ZIP excede o limite permitido.");}chunks.push(value)}
   const content=new Uint8Array(bytes);let at=0;for(const c of chunks){content.set(c,at);at+=c.length}out.set(name.toLowerCase(),content);
  }else throw new Error("Método de compactação não suportado.");
 }
 return out;
}
function dbf(bytes?:Uint8Array,cpg?:Uint8Array):Record<string,any>[]{
 if(!bytes||bytes.length<32)return [];
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),n=d.getUint32(4,true),head=d.getUint16(8,true),row=d.getUint16(10,true),fields:{name:string;type:string;size:number}[]=[];
 let encoding=cpg?new TextDecoder().decode(cpg).trim().replace(/^\uFEFF/,""):"windows-1252";
 if(/^(65001|utf-?8)$/i.test(encoding))encoding="utf-8";
 if(/^1252$/.test(encoding))encoding="windows-1252";
 let decoder:TextDecoder;try{decoder=new TextDecoder(encoding)}catch{decoder=new TextDecoder("windows-1252")}
 for(let p=32;p+32<=head&&bytes[p]!==13;p+=32)fields.push({name:decoder.decode(bytes.subarray(p,p+11)).replace(/\0.*$/,""),type:String.fromCharCode(bytes[p+11]),size:bytes[p+16]});
 const result:Record<string,any>[]=[];
 for(let i=0;i<Math.min(n,100000);i++){
  let p=head+i*row+1;if(p+row-1>bytes.length)break;const props:Record<string,any>={};
  for(const f of fields){const raw=decoder.decode(bytes.subarray(p,p+f.size)).trim();props[f.name]=f.type==="N"||f.type==="F"?(raw&&Number.isFinite(Number(raw))?Number(raw):null):raw;p+=f.size;}
  result.push(props);
 }
 return result;
}
function signedArea(r:number[][]){return r.reduce((s,p,i)=>{const q=r[(i+1)%r.length];return s+p[0]*q[1]-q[0]*p[1]},0)/2;}
function contains(r:number[][],p:number[]){let inside=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside}
function polygons(rings:number[][][]):Geo{
 const shells=rings.filter(r=>signedArea(r)<0).map(r=>[r]);
 if(!shells.length)return {type:"Polygon",coordinates:rings};
 for(const ring of rings.filter(r=>signedArea(r)>=0)){
  const candidates=shells.filter(p=>contains(p[0],ring[0])).sort((a,b)=>Math.abs(signedArea(a[0]))-Math.abs(signedArea(b[0])));
  if(candidates.length)candidates[0].push(ring);else shells.push([ring]);
 }
 return shells.length===1?{type:"Polygon",coordinates:shells[0]}:{type:"MultiPolygon",coordinates:shells};
}
function transformFromPrj(prj:string):(x:number,y:number)=>number[]{
 if(!prj)throw new Error("O ZIP precisa incluir o arquivo .prj. Exporte em WGS 84 (EPSG:4326) ou SIRGAS 2000.");
 const projected=/PROJCS|PROJCRS/i.test(prj),geoOk=/WGS[_ ]?1984|WGS[_ ]?84|WGS_1984|SIRGAS[_ ]?2000/i.test(prj);
 if(!geoOk)throw new Error("Sistema de coordenadas não suportado. Reprojete para WGS 84 (EPSG:4326).");
 if(!projected)return (x,y)=>[x,y];
 const zoneMatch=prj.match(/UTM[^0-9]*(\d{1,2})\s*([NS])\b/i);
 if(!zoneMatch)throw new Error("Projeção não suportada. Reprojete para WGS 84 (EPSG:4326).");
 const zone=Number(zoneMatch[1]),south=zoneMatch[2].toUpperCase()==="S";
 if(zone<1||zone>60)throw new Error("Zona UTM inválida.");
 return (x,y)=>{
  const a=6378137,e=0.00669437999014,k=.9996,ep=e/(1-e),e1=(1-Math.sqrt(1-e))/(1+Math.sqrt(1-e));
  const X=x-500000,Y=y-(south?10000000:0),M=Y/k,mu=M/(a*(1-e/4-3*e*e/64-5*e*e*e/256)),p=mu+(3*e1/2-27*e1**3/32)*Math.sin(2*mu)+(21*e1**2/16-55*e1**4/32)*Math.sin(4*mu)+(151*e1**3/96)*Math.sin(6*mu)+(1097*e1**4/512)*Math.sin(8*mu);
  const N=a/Math.sqrt(1-e*Math.sin(p)**2),R=a*(1-e)/(1-e*Math.sin(p)**2)**1.5,T=Math.tan(p)**2,C=ep*Math.cos(p)**2,D=X/(N*k);
  const lat=p-(N*Math.tan(p)/R)*(D**2/2-(5+3*T+10*C-4*C*C-9*ep)*D**4/24+(61+90*T+298*C+45*T*T-252*ep-3*C*C)*D**6/720);
  const lon=(D-(1+2*T+C)*D**3/6+(5-2*C+28*T-3*C*C+8*ep+24*T*T)*D**5/120)/Math.cos(p);
  return [zone*6-183+lon*180/Math.PI,lat*180/Math.PI];
 };
}
function shapefile(bytes:Uint8Array,props:Record<string,any>[],convert:(x:number,y:number)=>number[]):Collection{
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(bytes.length<100||d.getInt32(0,false)!==9994)throw new Error("Shapefile inválido.");
 let offset=100,idx=0;const features:Feature[]=[];
 while(offset+8<=bytes.length){
  const end=offset+8+d.getInt32(offset+4,false)*2;offset+=8;if(end>bytes.length||end<offset+4)throw new Error("Shapefile truncado.");
  const type=d.getInt32(offset,true);let g:Geo|null=null;
  const xy=(p:number)=>convert(d.getFloat64(p,true),d.getFloat64(p+8,true));
  if([1,11,21].includes(type))g={type:"Point",coordinates:xy(offset+4)};
  else if([8,18,28].includes(type)){
   const n=d.getInt32(offset+36,true);if(n<0||offset+40+n*16>end)throw new Error("Shapefile inválido.");
   g={type:"MultiPoint",coordinates:Array.from({length:n},(_,i)=>xy(offset+40+16*i))};
  }else if([3,5,13,15,23,25].includes(type)){
   const nParts=d.getInt32(offset+36,true),nPts=d.getInt32(offset+40,true),start=offset+44+nParts*4;
   if(nParts<1||nPts<1||start+nPts*16>end)throw new Error("Shapefile inválido.");
   const parts:number[][][]=[];
   for(let j=0;j<nParts;j++){const a=d.getInt32(offset+44+j*4,true),b=j+1<nParts?d.getInt32(offset+48+j*4,true):nPts;if(a<0||b>nPts||a>b)throw new Error("Shapefile inválido.");parts.push(Array.from({length:b-a},(_,k)=>xy(start+(a+k)*16)))}
   g=[5,15,25].includes(type)?polygons(parts):parts.length===1?{type:"LineString",coordinates:parts[0]}:{type:"MultiLineString",coordinates:parts};
  }else if(type!==0)throw new Error("Tipo de geometria shapefile não suportado.");
  if(g)features.push(feature(g,props[idx]||{}));idx++;offset=end;
  if(features.length>100000)throw new Error("A camada ultrapassa 100.000 feições.");
 }
 return collection(features);
}
export async function importGeometry(file:File):Promise<Collection>{
 if(file.size>LIMIT)throw new Error("O arquivo ultrapassa 15 MB.");
 const name=file.name.toLowerCase();
 if(/\.(geojson|json)$/.test(name))return geojson(JSON.parse(await file.text()));
 if(name.endsWith(".kml"))return kml(await file.text());
 if(/\.(zip|kmz)$/.test(name)){
  const files=await unzip(await file.arrayBuffer());const k=[...files.keys()].find(n=>n.endsWith(".kml"));if(k)return kml(new TextDecoder().decode(files.get(k)!));
  const shp=[...files.keys()].filter(n=>n.endsWith(".shp"));if(shp.length!==1)throw new Error("O ZIP deve conter exatamente um shapefile (.shp, .dbf e .prj).");
  const stem=shp[0].slice(0,-4),prj=files.get(stem+".prj");
  return shapefile(files.get(shp[0])!,dbf(files.get(stem+".dbf"),files.get(stem+".cpg")),transformFromPrj(prj?new TextDecoder().decode(prj):""));
 }
 throw new Error("Use GeoJSON, KML, KMZ ou shapefile ZIP.");
}
