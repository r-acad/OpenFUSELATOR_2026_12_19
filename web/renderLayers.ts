import {type Scene,ShaderMaterial,Mesh,VertexData,Color3,Constants,Matrix} from "./vendor/babylon.js";
import {planeColors,planeZ} from "./tailstrike";
import type {Tailstrike} from "./profiles";
import type {MeshResult} from "./model";
import {maxPlanes,type Reference} from "./reference";
import {colours,equation,placement} from "./referenceGeometry";
import {type Body,activeGreen,tones,type Selection,type Web} from "./airframe";
import {edges,fluid,outline,sectionEdges,type Flow} from "./flow";

const vertexSource=`
  precision highp float;
  attribute vec3 position;
  uniform mat4 worldViewProjection;
  uniform mat4 world;
  varying vec3 pos;
  void main() {
    pos=(world*vec4(position,1.)).xyz;
    gl_Position=worldViewProjection*vec4(position,1.);
  }`;
// Babylon reserves the high layer bits for cameras with a custom mask.
export const externalLayer=0x10000000;
const fragmentSource=`
  precision highp float;
  varying vec3 pos;
  uniform vec3 tint;
  uniform float clipX,opacity,isLine,roof;
  #ifdef EXTERNAL
    uniform vec4 sections[${maxPlanes}];
  #endif
  void main() {
    #ifdef EXTERNAL
    for(int i=0;i<${maxPlanes};i++)
      if(dot(sections[i],vec4(pos,1.))<0.) discard;
    #else
    if(pos.x<clipX || pos.y>roof) discard;
    #endif
    float light=1.;
    if(isLine<.5) {
      vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
      light=.53+.42*abs(dot(n,normalize(vec3(.48,.82,-.38))));
    }
    gl_FragColor=vec4(tint*light,opacity);
  }`;
function dispose(meshes:Mesh[]) { for(const m of meshes) m.dispose(false,true); meshes.length=0; }

export function layers(scene:Scene) {
  function mesh(name:string,xyz:number[]|Float32Array,indices:number[]|Uint32Array,tint:string,lines=false,alpha=1,external=false) {
    const m=new Mesh(name,scene),data=new VertexData(),positions=new Float32Array(xyz.length);
    for(let i=0;i<xyz.length;i+=3) {
      positions[i]=xyz[i];positions[i+1]=xyz[i+2];positions[i+2]=xyz[i+1];
    }
    data.positions=positions;data.indices=indices;data.applyToMesh(m);
    const mat=new ShaderMaterial(name,scene,{vertexSource,fragmentSource},{
      attributes:["position"],uniforms:["world","worldViewProjection","tint","clipX","isLine","opacity","roof",...(external?["sections"]:[])],
      defines:external?["#define EXTERNAL"]:[],needAlphaBlending:alpha<1
    });
    mat.backFaceCulling=false;
    mat.setColor3("tint",Color3.FromHexString(tint)).setFloat("clipX",-1e6).setFloat("roof",1e6)
       .setFloat("isLine",lines?1:0).setFloat("opacity",alpha);
    if(lines) mat.fillMode=Constants.MATERIAL_LineListDrawMode;
    m.material=mat;m.isPickable=false;
    return m;
  }
  const interior:Mesh[]=[],box:Mesh[]=[],boundary:Mesh[]=[],cells:Mesh[]=[];
  let flow:Flow|undefined,mode="",cut=-1e6,roof=1e6,boxKey="",cellsKey="";
  function visibility() {
    for(const m of interior) {
      m.setEnabled(mode!=="Mesh");
      (m.material as ShaderMaterial).setFloat("clipX",cut).setFloat("roof",roof);
    }
    for(const m of gear)m.setEnabled(mode!=="Mesh");
    for(const m of [...boundary,...cells]) m.setEnabled(mode==="Mesh");
  }
  function structure(parts:Web[],selection:Selection|null,activeDeck:number,transparentBulkhead=false) {
    dispose(interior);
    const groups=new Map<string,{positions:number[];indices:number[]}>();
    for(const p of parts) {
      if(!p.indices.length) continue;
      const hot=p.kind===selection?.kind&&p.index===selection.index;
      const tone=p.kind==="floor"?(p.index===activeDeck?activeGreen:tones.floor):
        hot&&p.kind==="frame"?"#ffe48c":tones[p.kind];
      const data=groups.get(tone)??{positions:[],indices:[]};
      const start=data.positions.length/3;
      for(const v of p.positions) data.positions.push(v);
      for(const i of p.indices) data.indices.push(i+start);
      groups.set(tone,data);
    }
    for(const [color,g] of groups) interior.push(mesh("Interior",g.positions,g.indices,color,false,color===tones.bulkhead&&transparentBulkhead?.36:1));
    visibility();
  }
  const cutting:Mesh[]=[];
  let planeKey="";
  function planes(xs:number[],body:Body){
    const sections=xs.map(x=>body.at(x)),key=JSON.stringify(sections);
    if(key===planeKey)return;
    planeKey=key;dispose(cutting);
    for(const [i,s] of sections.entries()){
      const z=s.mid??s.z,r=Math.max(.35,s.h,s.w)*1.24,x=s.x,y=s.y;
      const corners=[x,y-r,z-r,x,y+r,z-r,x,y+r,z+r,x,y-r,z+r];
      const color=i?"#ff986d":"#5ce1f3";
      cutting.push(mesh("Cutting plane",corners,[0,1,2,0,2,3],color,false,.24),
        mesh("Plane edges",corners,[0,1,1,2,2,3,3,0],color,true));
    }
  }
  const gear:Mesh[]=[];
  let gearKey="";
  function tailPlanes(t?:Tailstrike,a=0,b=0,width=0){
    const key=JSON.stringify([t,a,b,width]);if(key===gearKey)return;
    gearKey=key;dispose(gear);
    if(!t)return;
    const dx=.025*(b-a),x0=Math.min(t.x,b)-dx,x1=Math.max(t.x,b)+dx;
    const w=Math.max(.4,1.35*width,Math.abs(t.y)+dx);
    for(const i of [0,1]){
      const point=(x:number,y:number)=>[x,y,planeZ(t,!!i,x,y)];
      const corners=[...point(x0,-w),...point(x1,-w),...point(x1,w),...point(x0,w)];
      const lines=[...corners,...point(t.x,t.y),...point(x1,t.y),...point(t.x,-w),...point(t.x,w)];
      gear.push(mesh("Tailstrike ground",corners,[0,1,2,0,2,3],planeColors[i],false,.22),
        mesh("Tailstrike limits",lines,[0,1,1,2,2,3,3,0,4,5,6,7],planeColors[i],true));
    }
    const r=Math.max(.045,.005*(b-a)),{x,y,z}=t;
    gear.push(mesh("Gear contact",[x-r,y,z,x+r,y,z,x,y-r,z,x,y+r,z,x,y,z-r,x,y,z+r],
      [0,2,5,2,1,5,1,3,5,3,0,5,2,0,4,1,2,4,3,1,4,0,3,4],"#ffbc5f"));
    visibility();
  }
  function domain(bounds?:number[]) {
    const next=bounds?.join()??"";
    if(boxKey===next) return;
    boxKey=next;dispose(box);
    if(bounds) {
      const o=outline(bounds);
      box.push(mesh("Flow domain",o.points,o.indices,"#87cef8",true,.84));
    }
  }
  function setResult(data?:MeshResult) {
    dispose(boundary);dispose(cells);cellsKey="";
    flow=data&&fluid(data);
  }
  function showFlow(outer:boolean,type:string,value:number) {
    if(!flow) return;
    const {xyz,tet}=flow;
    if(outer&&!boundary.length) {
      const palette={inlet:"#55ddd1",outlet:"#ff996d",farfield:"#96b2df",symmetry:"#c699ff"};
      for(const k of ["inlet","outlet","farfield","symmetry"] as const) {
        if(!flow[k]) continue;
        boundary.push(mesh(k,xyz,edges(flow[k],3,xyz.length/3),palette[k],true,k==="farfield"?.28:.65));
      }
    }
    if(!outer) dispose(boundary);
    const next=type+":"+value;
    if(cellsKey!==next) {
      dispose(cells);cellsKey=next;
      if(type==="all") cells.push(mesh("Tetrahedra",xyz,edges(tet,4,xyz.length/3),"#89cbff",true,.16));
      else if(type!=="off") {
        const s=sectionEdges(flow,Number(type),value);
        if(s.indices.length) cells.push(mesh("Fluid slice",s.points,s.indices,"#7abdf2",true,.64));
      }
    }
    visibility();
  }
  // Geometry is immutable. Changing a placement or plane only updates
  // the mesh matrix and shader uniforms, even on a large STEP import.
  const refs=new Map<number[],Mesh>();
  const displayed=new WeakMap<Mesh,{model:Reference;tint:string}>();
  function showReference(models:Reference[],focus?:number) {
    const keep=new Set(models.map(r=>r.positions));
    for(const [key,m] of refs) if(!keep.has(key)){m.dispose(false,true);refs.delete(key);}
    for(const [i,r] of models.entries()){
      const tint=colours[i%colours.length];
      let m=refs.get(r.positions);
      if(!m){
        m=mesh("External · "+r.name,r.positions,r.indices,tint,false,.86,true);
        m.layerMask|=externalLayer;
        refs.set(r.positions,m);
      }
      const prev=displayed.get(m);
      if(prev?.model===r&&prev.tint===tint)continue;
      displayed.set(m,{model:r,tint});
      m.setEnabled(r.visible);
      const {x,y,z,origin:o}=placement(r);
      // Babylon uses X,Z,Y. Permute both input and output axes.
      m.setPreTransformMatrix(Matrix.FromValues(x[0],x[2],x[1],0,z[0],z[2],z[1],0,y[0],y[2],y[1],0,o[0],o[2],o[1],1));
      m.computeWorldMatrix(true);
      const cuts=r.planes.filter(p=>p.enabled).flatMap(p=>{
        const [a,b,c,d]=equation(p);return [a,c,b,d];
      });
      while(cuts.length<4*maxPlanes) cuts.push(0,0,0,1);
      (m.material as ShaderMaterial).setColor3("tint",Color3.FromHexString(tint)).setArray4("sections",cuts);
    }
    if(focus!=null&&models[focus]) return refs.get(models[focus].positions)?.getBoundingInfo().boundingSphere;
  }
  return {structure,planes,tailPlanes,domain,setResult,showFlow,showReference,display:(next:string)=>{mode=next;visibility();},
    roof:(z:number)=>{roof=z;visibility();},
    clip:(x:number)=>{if(x!==cut){cut=x;visibility();}}};
}
