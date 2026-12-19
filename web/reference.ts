import {decode} from "./vendor/msgpack.js";


export type Geometry={positions:number[];indices:number[]};
export const maxPlanes=6;
export const identity={x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1,sx:1,sy:1,sz:1};
export type Plane={axis:"x"|"y"|"z"|"custom";at:number;positive:boolean;enabled:boolean;yaw:number;pitch:number};
export type Reference=Geometry & typeof identity & {name:string;visible:boolean;planes:Plane[]};
const text=new TextDecoder();
function requireData(ok:unknown,why="Invalid or unsupported 3D geometry."):asserts ok {
  if(!ok) throw Error(why);
}
function validate(g:Geometry) {
  requireData(Array.isArray(g.positions)&&g.positions.length%3===0&&g.positions.length<=9000000&&
    g.positions.every(v=>Number.isFinite(v)&&Math.abs(v)<1e10)&&Array.isArray(g.indices)&&g.indices.length>0&&
    g.indices.length%3===0&&g.indices.length<=3000000&&g.indices.every(i=>Number.isInteger(i)&&i>=0&&3*i<g.positions.length),
    "Expected a finite triangle mesh with at most one million triangles.");
  return g;
}
function obj(bytes:Uint8Array):Geometry {
  const positions:number[]=[],indices:number[]=[];
  for(const line of text.decode(bytes).split(/\r?\n/)) {
    const [tag,...values]=line.split("#",1)[0].trim().split(/\s+/);
    if(tag==="v") {
      requireData(values.length>=3);positions.push(+values[0],+values[1],+values[2]);
    }
    if(tag==="f") {
      const face=values.map(v=>{const i=Number(v.split("/")[0]);return i<0?positions.length/3+i:i-1;});
      for(let j=2;j<face.length;j++) indices.push(face[0],face[j-1],face[j]);
      requireData(indices.length<=3000000);
    }
  }
  return {positions,indices};
}
function stl(bytes:Uint8Array):Geometry {
  const positions:number[]=[],indices:number[]=[],v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const count=bytes.length>=84?v.getUint32(80,true):0;
  if(count&&84+count*50<=bytes.length) {
    requireData(count<=1000000);
    for(let i=0;i<count;i++) for(let j=0;j<9;j++) positions.push(v.getFloat32(96+i*50+j*4,true));
  } else {
    for(const a of text.decode(bytes).matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) positions.push(+a[1],+a[2],+a[3]);
  }
  for(let i=0;i<positions.length/3;i++) indices.push(i);
  return {positions,indices};
}
// glTF matrices use column-major storage. Resolve scene transforms before
// mapping Y-up to aircraft Z-up. External resources are never fetched.
function glb(bytes:Uint8Array):Geometry {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),u=(i:number)=>v.getUint32(i,true);
  requireData(u(0)===0x46546c67&&u(4)===2&&u(8)===bytes.length&&u(16)===0x4e4f534a);
  const next=20+u(12),doc=JSON.parse(text.decode(bytes.subarray(20,next))),base=next+8;
  requireData(u(next+4)===0x004e4942&&base+u(next)<=bytes.length);
  const positions:number[]=[],indices:number[]=[];
  function accessor(id:number,points:boolean) {
    const a=doc.accessors[id],b=doc.bufferViews[a.bufferView],type=a.componentType,n=points?3:1;
    requireData(!a.sparse&&b.buffer===0&&Number.isInteger(a.count)&&a.count>0&&a.count<=3000000&&
      (points?a.type==="VEC3"&&type===5126:a.type==="SCALAR"&&[5121,5123,5125].includes(type)),
      "GLB requires uncompressed positions and ordinary triangle indices.");
    const size=type===5121?1:type===5123?2:4,stride=b.byteStride??size*n;
    const start=base+(b.byteOffset??0)+(a.byteOffset??0),end=start+(a.count-1)*stride+size*n;
    requireData(stride>=n*size&&start>=base&&end<=base+u(next)&&end<=base+(b.byteOffset??0)+b.byteLength);
    return {count:a.count,read:(i:number,j=0)=>{
      const k=start+i*stride+j*size;
      return points?v.getFloat32(k,true):size===1?v.getUint8(k):size===2?v.getUint16(k,true):u(k);
    }};
  }
  function transform(n:any):number[] {
    if(n.matrix) {requireData(n.matrix.length===16);return n.matrix;}
    const [x,y,z,w]=n.rotation??[0,0,0,1],[a,b,c]=n.scale??[1,1,1];
    return [(1-2*(y*y+z*z))*a,2*(x*y+z*w)*a,2*(x*z-y*w)*a,0,
      2*(x*y-z*w)*b,(1-2*(x*x+z*z))*b,2*(y*z+x*w)*b,0,
      2*(x*z+y*w)*c,2*(y*z-x*w)*c,(1-2*(x*x+y*y))*c,0,...(n.translation??[0,0,0]),1];
  }
  const visited=new Set<number>();
  function visit(i:number,parent:number[],depth:number) {
    requireData(!visited.has(i)&&depth<256);visited.add(i);
    const node=doc.nodes[i],m=transform(node);
    const a=m.map((_,k)=>[0,1,2,3].reduce((s,j)=>s+parent[k%4+j*4]*m[k-k%4+j],0));
    if(node.mesh!=null) for(const prim of doc.meshes[node.mesh].primitives) {
      const mode=prim.mode??4;
      if(![4,5,6].includes(mode)) continue;
      requireData(!prim.extensions?.KHR_draco_mesh_compression,"Compressed Draco geometry is unsupported.");
      const pos=accessor(prim.attributes.POSITION,true),offset=positions.length/3;
      requireData(offset+pos.count<=3000000);
      for(let k=0;k<pos.count;k++) {
        const x=pos.read(k),y=pos.read(k,1),z=pos.read(k,2);
        const t=(r:number)=>a[r]*x+a[4+r]*y+a[8+r]*z+a[12+r];
        positions.push(t(0),-t(2),t(1));
      }
      const ids=prim.indices==null?null:accessor(prim.indices,false),count=ids?.count??pos.count;
      const at=(k:number)=>{const index=ids?ids.read(k):k;requireData(index<pos.count);return offset+index;};
      for(let j=2;j<count;j+=mode===4?3:1) {
        if(mode===5&&j%2) indices.push(at(j-1),at(j-2),at(j));
        else indices.push(at(mode===6?0:j-2),at(j-1),at(j));
        requireData(indices.length<=3000000);
      }
    }
    for(const c of node.children??[]) visit(c,a,depth+1);
  }
  for(const id of doc.scenes[doc.scene??0].nodes) visit(id,transform({}),0);
  return {positions,indices};
}
export async function readModel(file:File):Promise<Reference> {
  requireData(file.size>0&&file.size<=64*1024**2,"Choose a non-empty model up to 64 MiB.");
  const bytes=new Uint8Array(await file.arrayBuffer()),ext=file.name.split(".").pop()?.toLowerCase();
  let mesh:Geometry;
  if(ext==="step"||ext==="stp") {
    const res=await fetch("/api/import-step",{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:bytes});
    if(res.status===404) throw Error("Restart Fuselator with the updated Julia server for STEP import.");
    const data=decode(new Uint8Array(await res.arrayBuffer())) as Geometry & {error?:string};
    requireData(res.ok,data.error);mesh=data;
  } else if(ext==="stl") mesh=stl(bytes);
  else if(ext==="obj") mesh=obj(bytes);
  else if(ext==="glb") mesh=glb(bytes);
  else throw Error("Choose a STEP, GLB, STL or OBJ file.");
  return {...validate(mesh),...identity,name:file.name,visible:true,planes:[]};
}
export function readReference(r:Reference):Reference {
  validate(r);
  requireData(typeof r.name==="string"&&typeof r.visible==="boolean");
  const v={...identity,...r,planes:r.planes??[]};
  requireData([v.x,v.y,v.z,v.rx,v.ry,v.rz].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6));
  requireData([v.scale,v.sx,v.sy,v.sz].every(n=>Number.isFinite(n)&&n>=1e-8&&n<=100000));
  requireData(Array.isArray(v.planes)&&v.planes.length<=maxPlanes&&v.planes.every(p=>
    p&&["x","y","z","custom"].includes(p.axis)&&typeof p.enabled==="boolean"&&typeof p.positive==="boolean"&&
    [p.at,p.yaw,p.pitch].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e9)));
  return v;
}
