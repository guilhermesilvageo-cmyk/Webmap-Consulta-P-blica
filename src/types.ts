export type Project={id:string;name:string;description:string;lat:number;lng:number;zoom:number;basemap:string;active:number;createdAt:string;pointCount?:number;layerCount?:number};
export type Layer={id:string;mapId:string;name:string;color:string;opacity:number;weight:number;visible:number;kind:string;url:string;serviceLayer:string;featureCount:number;styleJson?:string;sortOrder?:number;createdAt:string};
export type Point={id:string;mapId:string;lat:number;lng:number;category:string;createdAt:string};
