import type {MeshResult} from "./model";

export type Box={upstream:number;downstream:number;width:number;height:number};
export const flowKeys=["speed","rho","nu","iterations"] as const;
export type FlowInputs=Record<typeof flowKeys[number],number>;
export type Settings={size:number;domain:"surface"|"external";box:Box|null;wake:boolean;packCase:boolean;xcalibre:FlowInputs};
export type Flow={xyz:Float32Array;tet:Uint32Array;bounds:number[];inlet:Uint32Array;outlet:Uint32Array;farfield:Uint32Array};
export const defaults=(size=.42):Settings=>({domain:"external",size,box:null,wake:false,packCase:true,
  xcalibre:{speed:30,rho:1.225,nu:1.5e-5,iterations:2000}});
export const dimensions=["upstream","downstream","width","height"] as const;
export function meshSettings(data?:Settings):Settings {
  if(!data) return defaults();
  if(!["surface","external"].includes(data.domain)||!Number.isFinite(data.size)||data.size<=0||
     data.box&&!dimensions.every(k=>Number.isFinite(data.box![k])&&data.box![k]>0&&data.box![k]<=60000))
    throw Error("Invalid mesh settings");
  const d=defaults(),flow=data.xcalibre??d.xcalibre;
  if(!flowKeys.every(k=>Number.isFinite(flow[k]))||flow.speed<.001||flow.speed>100||
    flow.rho<.001||flow.rho>1000||flow.nu<1e-9||flow.nu>1||
    !Number.isInteger(flow.iterations)||flow.iterations<1||flow.iterations>100000)
    throw Error("Invalid XCALibre flow settings");
  return {domain:data.domain,size:data.size,box:data.box??null,wake:data.wake===true,
    packCase:data.packCase!==false,xcalibre:flow};
}
export function boxBounds(a:number,b:number,{upstream,downstream,width,height}:Box) {
  return [a-upstream,-width/2,-height/2,b+downstream,width/2,height/2];
}
// MessagePack byte strings can start at unaligned offsets, so copy the
// exact byte range before constructing the typed array.
export function fluid(data:MeshResult):Flow|undefined {
  if(!data.cells) return;
  const u32=(bytes:Uint8Array)=>new Uint32Array(bytes.slice().buffer);
  return {xyz:new Float32Array(data.vertices!.slice().buffer),tet:u32(data.tetrahedra!),
    bounds:data.bounds!,inlet:u32(data.inlet!),outlet:u32(data.outlet!),farfield:u32(data.farfield!)};
}
export function edges(cells:Uint32Array,n:number,vertices:number) {
  const links=new Set<number>();
  for(let i=0;i<cells.length;i+=n) for(let j=0;j<n-1;j++) for(let k=j+1;k<n;k++) {
    const a=cells[i+j],b=cells[i+k];
    links.add(Math.min(a,b)*vertices+Math.max(a,b));
  }
  const indices=new Uint32Array(2*links.size);
  let i=0;
  for(const key of links) {indices[i++]=Math.floor(key/vertices);indices[i++]=key%vertices;}
  return indices;
}

// Intersect each tetrahedron with a coordinate plane. A 2+2 split forms
// a quadrilateral, a 1+3 split forms a triangle. Draw just its perimeter.
export function sectionEdges({xyz,tet}:Flow,axis:number,value:number) {
  const points:number[]=[],indices:number[]=[],lo:number[]=[],hi:number[]=[];
  function interpolate(a:number,b:number) {
    const t=(value-xyz[a+axis])/(xyz[b+axis]-xyz[a+axis]);
    for(let i=0;i<3;i++) points.push(xyz[a+i]+t*(xyz[b+i]-xyz[a+i]));
  }
  for(let i=0;i<tet.length;i+=4) {
    lo.length=hi.length=0;
    for(let j=i;j<i+4;j++) {
      const o=tet[j]*3;
      (xyz[o+axis]<value?lo:hi).push(o);
    }
    if(!lo.length||!hi.length) continue;
    const start=points.length/3;
    if(lo.length===2) {
      interpolate(lo[0],hi[0]);interpolate(lo[0],hi[1]);
      interpolate(lo[1],hi[1]);interpolate(lo[1],hi[0]);
    } else {
      const a=lo.length===1?lo[0]:hi[0],b=lo.length===1?hi:lo;
      for(let j=0;j<3;j++) interpolate(a,b[j]);
    }
    const stop=points.length/3;
    for(let j=start;j<stop;j++) indices.push(j,j+1===stop?start:j+1);
  }
  return {points:new Float32Array(points),indices:new Uint32Array(indices)};
}

export function outline(bounds:number[]) {
  const points:number[]=[],indices:number[]=[];
  for(let i=0;i<8;i++) {
    for(let j=0;j<3;j++) {
      const bit=1<<j;
      points.push(bounds[j+(i&bit?3:0)]);
      if(!(i&bit)) indices.push(i,i|bit);
    }
  }
  return {points:new Float32Array(points),indices:new Uint32Array(indices)};
}
