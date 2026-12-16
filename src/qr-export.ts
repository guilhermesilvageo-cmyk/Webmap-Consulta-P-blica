/** QR exports always preserve a four-module white quiet zone. */
export const QR_MARGIN = 4;
export const MIN_PNG_SIZE = 1600;
export type QRMatrix = {modules:boolean[][];n:number;d:string};
export function matrixFromQRCode(qr:{getModuleCount():number;isDark(row:number,col:number):boolean}):QRMatrix {
  const n=qr.getModuleCount(),modules=Array.from({length:n},(_,r)=>Array.from({length:n},(_,c)=>qr.isDark(r,c)));
  let d="";
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(modules[r][c])d+=`M${c+QR_MARGIN} ${r+QR_MARGIN}h1v1h-1z`;
  return {modules,n:n+QR_MARGIN*2,d};
}
export function svgForMatrix(qr:QRMatrix):string{
  return `<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 ${qr.n} ${qr.n}" shape-rendering="crispEdges"><rect width="${qr.n}" height="${qr.n}" fill="#fff"/><path d="${qr.d}" fill="#000"/></svg>`;
}
export async function pngForMatrix(qr:QRMatrix):Promise<Blob>{
  const scale=Math.ceil(MIN_PNG_SIZE/qr.n),size=scale*qr.n;
  const canvas=document.createElement("canvas");
  canvas.width=size;canvas.height=size;
  const context=canvas.getContext("2d");
  if(!context)throw new Error("Não foi possível criar a imagem do QR Code.");
  context.imageSmoothingEnabled=false;
  context.fillStyle="#ffffff";context.fillRect(0,0,size,size);
  context.fillStyle="#000000";
  qr.modules.forEach((row,r)=>row.forEach((dark,c)=>{if(dark)context.fillRect((c+QR_MARGIN)*scale,(r+QR_MARGIN)*scale,scale,scale)}));
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Não foi possível exportar o PNG.")),"image/png"));
}
