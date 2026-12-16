type Identifiable={id:string};
export function moveLayer<T extends Identifiable>(layers:T[],source:string,target:string,placement:"before"|"after"):T[]{
 if(source===target)return layers;
 const from=layers.findIndex(l=>l.id===source),dest=layers.findIndex(l=>l.id===target);
 if(from<0||dest<0)return layers;
 const result=layers.slice();const [item]=result.splice(from,1);
 const at=result.findIndex(l=>l.id===target)+(placement==="after"?1:0);
 result.splice(at,0,item);
 return result.every((l,i)=>l.id===layers[i]?.id)?layers:result;
}
export function isCompleteOrder(expected:Identifiable[],order:unknown):order is string[]{
 if(!Array.isArray(order)||order.length!==expected.length||!order.every(x=>typeof x==="string"))return false;
 const ids=new Set(expected.map(l=>l.id));
 return new Set(order).size===order.length&&order.every(id=>ids.has(id));
}
export function layerPaneName(id:string){return "referenceLayer-"+id}
export function layerPaneLevel(index:number,total:number){return total-index}
