import type {MeshResult} from "./model";

export type Box={upstream:number;downstream:number;width:number;height:number};
export const flowKeys=["speed","rho","nu","iterations","mach","temperature","pressure","alpha","beta"] as const;
export type FlowInputs=Record<typeof flowKeys[number],number>&{compressible:boolean};
export type Solver="XCALibre"|"SU2";
// Keep the shared input table under its original key in studio files.
export type Settings={size:number;domain:"surface"|"external";box:Box|null;wake:boolean;symmetry:boolean;packCase:boolean;solver:Solver;xcalibre:FlowInputs};
export type Flow={xyz:Float32Array;tet:Uint32Array;bounds:number[];inlet:Uint32Array;outlet:Uint32Array;farfield?:Uint32Array;symmetry?:Uint32Array};
export const defaults=(size=.42):Settings=>({domain:"external",size,box:null,wake:false,symmetry:false,packCase:true,solver:"XCALibre",
  xcalibre:{speed:30,rho:1.225,nu:1.5e-5,iterations:2000,compressible:false,mach:.7,temperature:288.15,pressure:101325,alpha:0,beta:0}});
export const dimensions=["upstream","downstream","width","height"] as const;
export function meshSettings(data?:Settings):Settings {
  if(!data) return defaults();
  if(!["surface","external"].includes(data.domain)||!Number.isFinite(data.size)||data.size<=0||
     data.box&&!dimensions.every(k=>Number.isFinite(data.box![k])&&data.box![k]>0&&data.box![k]<=60000))
    throw Error("Invalid mesh settings");
  const d=defaults(),flow={...d.xcalibre,...data.xcalibre};
  const solver=data.solver??d.solver;
  if(solver!=="XCALibre"&&solver!=="SU2") throw Error("Unknown CFD solver");
  if(!flowKeys.every(k=>Number.isFinite(flow[k]))||flow.speed<.001||flow.speed>100||
    Math.abs(flow.alpha)>=90||Math.abs(flow.beta)>=90||flow.rho<.001||flow.rho>1000||flow.nu<1e-9||flow.nu>1||
    typeof flow.compressible!=="boolean"||flow.mach<.01||flow.mach>.99||
    flow.temperature<150||flow.temperature>400||flow.pressure<1000||flow.pressure>200000||
    !Number.isInteger(flow.iterations)||flow.iterations<1||flow.iterations>100000)
    throw Error("Invalid CFD flow settings");
  return {domain:data.domain,size:data.size,box:data.box??null,wake:data.wake===true,solver,
    symmetry:data.symmetry===true&&flow.beta===0,packCase:data.packCase!==false,xcalibre:flow};
}
export function boxBounds(a:number,b:number,{upstream,downstream,width,height}:Box,half=false) {
  return [a-upstream,half?0:-width/2,-height/2,b+downstream,width/2,height/2];
}
// MessagePack byte strings can start at unaligned offsets, so copy the
// exact byte range before constructing the typed array.
export function fluid(data:MeshResult):Flow|undefined {
  if(!data.cells) return;
  const u32=(bytes:Uint8Array)=>new Uint32Array(bytes.slice().buffer);
  return {xyz:new Float32Array(data.vertices!.slice().buffer),tet:u32(data.tetrahedra!),
    bounds:data.bounds!,inlet:u32(data.inlet!),outlet:u32(data.outlet!),
    farfield:data.farfield&&u32(data.farfield),symmetry:data.symmetry&&u32(data.symmetry)};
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
export function sectionPolygons({xyz,tet}:Pick<Flow,"xyz"|"tet">,axis:number,value:number) {
  const points:number[]=[],cells:number[]=[],offsets:number[]=[0],lo:number[]=[],hi:number[]=[];
  let minimum=Infinity;
  for(let i=axis;i<xyz.length;i+=3) minimum=Math.min(minimum,xyz[i]);
  function interpolate(a:number,b:number) {
    if(xyz[a+axis]===value||xyz[b+axis]===value) {
      const n=xyz[a+axis]===value?a:b;
      points.push(xyz[n],xyz[n+1],xyz[n+2]);return;
    }
    const t=(value-xyz[a+axis])/(xyz[b+axis]-xyz[a+axis]);
    for(let i=0;i<3;i++) points.push(xyz[a+i]+t*(xyz[b+i]-xyz[a+i]));
  }
  for(let i=0;i<tet.length;i+=4) {
    // On fine meshes almost all cells miss a given slice. Reject those
    // without filling temporary vertex lists or interpolating any edges.
    const a=xyz[3*tet[i]+axis],b=xyz[3*tet[i+1]+axis];
    const c=xyz[3*tet[i+2]+axis],d=xyz[3*tet[i+3]+axis];
    if(value<Math.min(a,b,c,d)||value>Math.max(a,b,c,d)) continue;
    lo.length=hi.length=0;
    for(let j=i;j<i+4;j++) {
      const o=tet[j]*3;
      (xyz[o+axis]<value||value===minimum&&xyz[o+axis]===value?lo:hi).push(o);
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
    // At a node on the plane, multiple edges may meet in the same point.
    // Keep distinct corners only and discard point or line contacts.
    let stop=start;
    for(let j=start;j<points.length/3;j++) {
      let k=start;
      while(k<stop && (points[3*k]!==points[3*j]||points[3*k+1]!==points[3*j+1]||points[3*k+2]!==points[3*j+2])) k++;
      if(k<stop) continue;
      for(let d=0;d<3;d++) points[3*stop+d]=points[3*j+d];
      stop++;
    }
    if(stop-start<3) {points.length=3*start;continue;}
    points.length=3*stop;
    offsets.push(stop);cells.push(i/4);
  }
  return {points:new Float32Array(points),offsets,cells};
}

export function sectionEdges(flow:Flow,axis:number,value:number) {
  const {points,offsets}=sectionPolygons(flow,axis,value),indices:number[]=[];
  for(let i=1;i<offsets.length;i++) {
    const start=offsets[i-1],stop=offsets[i];
    for(let j=start;j<stop;j++) indices.push(j,j+1===stop?start:j+1);
  }
  return {points,indices:new Uint32Array(indices)};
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
