export async function api<T=any>(action:string,params:Record<string,string>={}):Promise<T>{
 const q=new URLSearchParams({action,...params});const res=await fetch("/api/webmaps?"+q,{cache:"no-store"});return parse(res);
}
export async function post<T=any>(action:string,values:Record<string,any>={}):Promise<T>{
 return parse(await fetch("/api/webmaps",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...values})}));
}
async function parse(res:Response){const data:any=await res.json();if(!res.ok)throw Object.assign(new Error(data.error||"Não foi possível executar a operação."),{status:res.status});return data;}
