import {byId,clamp,request} from "./model";
import type {Profiles,PayloadSphere} from "./profiles";
import {type Scene,Mesh,ShaderMaterial,VertexData} from "./vendor/babylon.js";

const input=(id:string)=>byId<HTMLInputElement>("sphere"+id);
const choice=()=>byId<HTMLSelectElement>("sphereChoice");
const axes=["x","y","z","r"] as const;
export const sphereIndex=()=>choice().selectedIndex;
export const sphereVisible=()=>input("Visible").checked&&["optPanel","payloadGroup","sectionPayload"].some(id=>!byId(id).hidden);
// A reflected centre is a view of the same constraint, never another ID.
export function instances(spheres:PayloadSphere[]){
  return spheres.flatMap((s,index)=>{
    const original={...s,index,mirror:false};
    return s.symmetric&&s.y!==0?[original,{...original,y:-s.y,mirror:true}]:[original];
  });
}
export function readSpheres(raw:unknown):PayloadSphere[]|undefined {
  if(raw==null)return;
  if(!Array.isArray(raw)||raw.length>256)throw Error("Invalid payload sphere list.");
  return raw.map(s=>{
    if(!s||axes.some(k=>!Number.isFinite(s[k]))||s.r<.001||s.r>20||s.x< -50||s.x>250||Math.abs(s.y)>20||Math.abs(s.z)>20)
      throw Error("Invalid payload sphere.");
    if(s.symmetric!=null&&typeof s.symmetric!=="boolean")throw Error("Invalid sphere symmetry.");
    return {x:s.x,y:s.y,z:s.z,r:s.r,symmetric:s.symmetric===true};
  });
}
export function spherePanel(state:{profile:Profiles|null},edit:(fn:()=>void)=>void,redraw:()=>void){
  const list=choice(),fields=byId("sphereFields"),status=byId("sphereStatus");
  const check=byId<HTMLButtonElement>("sphereCheck"),add=byId<HTMLButtonElement>("sphereAdd");
  const copy=byId<HTMLButtonElement>("sphereCopy");
  const spheres=()=>state.profile?.payloadSpheres??[];
  let stamp="",gaps:number[]=[];
  const signature=()=>{
    const p=state.profile;
    return p?JSON.stringify({...p,params:{...p.params,stationX:0}}):"";
  };
  function refresh(){
    const a=spheres(),i=clamp(list.selectedIndex,0,a.length-1);
    const key=signature();
    if(key!==stamp) {stamp=key;gaps=[];status.textContent="";status.classList.remove("failed");}
    add.disabled=!state.profile||a.length>=256;copy.disabled=a.length>=256;
    byId<HTMLButtonElement>("sectionPlace").disabled=add.disabled||byId<HTMLFieldSetElement>("optSetup").disabled;
    fields.hidden=!a.length;
    byId("sphereNotice").hidden=!!state.profile;
    input("Symmetric").disabled=!state.profile;
    if(a.length)input("Symmetric").checked=!!a[i].symmetric;
    byId("sphereMirrorAll").textContent=a.every(s=>s.symmetric)?"Remove all mirrors":"Mirror all spheres";
    list.replaceChildren(...a.map((s,i)=>new Option("#"+(i+1)+" · X "+s.x.toFixed(2)+" m"+(s.symmetric?" ±":""),String(i))));
    if(a.length)list.selectedIndex=i;
    for(const k of axes){
      const el=input(k.toUpperCase());el.disabled=!a.length;
      el.value=a.length?String(a[i][k]):"";
    }
    if(gaps.length){
      const closest=gaps.indexOf(Math.min(...gaps));
      const fmt=(j:number)=>"Sphere "+(j+1)+" · "+(gaps[j]*1000).toFixed(2)+" mm";
      status.textContent=(gaps[closest]<0?"Clash · ":"Minimum gap · ")+fmt(closest)+(i===closest?"":"\nSelected · "+fmt(i));
      status.classList.toggle("failed",gaps[closest]<0);
    }
  }
  function select(index:number){
    list.selectedIndex=index;refresh();redraw();
  }
  function place(s:PayloadSphere){
    const d=state.profile;if(!d||spheres().length>=256||byId<HTMLFieldSetElement>("optSetup").disabled)return;
    input("Visible").checked=true;
    edit(()=>d.payloadSpheres=[...spheres(),s]);
    select(spheres().length-1);
  }
  list.onchange=()=>select(list.selectedIndex);
  input("Symmetric").onchange=()=>{
    const s=spheres()[list.selectedIndex],sym=input("Symmetric").checked;
    byId<HTMLInputElement>("sectionSymmetry").checked=sym;
    if(s)edit(()=>s.symmetric=sym);
  };
  byId("sphereMirrorAll").onclick=()=>{
    const on=!spheres().every(s=>s.symmetric);
    edit(()=>spheres().forEach(s=>s.symmetric=on));
    byId<HTMLInputElement>("sectionSymmetry").checked=on;
  };
  input("Visible").onchange=redraw;
  add.onclick=copy.onclick=e=>{
    const d=state.profile;if(!d)return;
    const a=spheres(),x=clamp(d.params.stationX,d.crown[0].x,d.crown.at(-1)!.x);
    const s=a[list.selectedIndex];
    place(e.currentTarget===copy?{...s,x:input("Snap").checked?x:s.x}:{x,y:0,z:0,r:.15,symmetric:input("Symmetric").checked});
  };
  byId("sphereToX").onclick=()=>{
    const p=state.profile,s=spheres()[list.selectedIndex];
    if(p&&s)edit(()=>s.x=p.params.stationX);
  };
  byId("sliceToSphere").onclick=()=>{
    const s=spheres()[list.selectedIndex];if(!s)return;
    const slice=byId<HTMLInputElement>("sliceX");
    slice.value=String(s.x);slice.dispatchEvent(new Event("change"));
    byId("profileSection").scrollIntoView({block:"center"});
  };
  byId("sphereRemove").onclick=()=>{const i=list.selectedIndex;edit(()=>spheres().splice(i,1));refresh();redraw();};
  for(const k of axes){
    const el=input(k.toUpperCase());
    el.onchange=()=>{
      const s=spheres()[list.selectedIndex];
      if(!s||!el.reportValidity())return;
      const v=el.valueAsNumber;
      edit(()=>s[k]=v);
    };
  }
  check.onclick=async()=>{
    const d=state.profile;if(!d)return;
    const key=signature();check.disabled=true;status.textContent="Checking the closed loft…";
    try{
      const data=await request<{gaps:number[]}>("cfd/opt-clearance",{...d,optimization:{spheres:spheres()}});
      if(key!==signature())return;
      gaps=data.gaps;
      list.selectedIndex=gaps.indexOf(Math.min(...gaps));refresh();redraw();
    }catch(e){if(key===signature()){status.textContent=String(e);status.classList.add("failed");}}
    finally{check.disabled=false;}
  };
  refresh();
  return {refresh,select,place};
}

// Draw the actual radii in a separate depth group. The payload remains
// visible through opaque skin without changing the model or the CFD mesh.
export function payloadLayer(scene:Scene){
  let key="",mesh:Mesh|undefined;
  const shader=new ShaderMaterial("payload markers",scene,{vertexSource:`
    precision highp float;
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    varying float shade;
    varying float selected;
    void main(){
      gl_Position=worldViewProjection*vec4(position,1.);
      shade=.64+.36*dot(normal,normalize(vec3(-.4,.8,-.4)));
      selected=uv.x;
    }`,fragmentSource:`
    precision highp float;
    varying float shade;
    varying float selected;
    void main(){gl_FragColor=vec4(mix(vec3(1.,.66,.08),vec3(1.,.95,.49),selected)*shade,1.);}
  `},{attributes:["position","normal","uv"],uniforms:["worldViewProjection"]});
  shader.backFaceCulling=false;
  return (spheres:PayloadSphere[]=[],index=-1)=>{
    const next=JSON.stringify([spheres,index]);if(next===key)return;key=next;
    mesh?.dispose();mesh=undefined;
    if(!spheres.length)return;
    const positions:number[]=[],normals:number[]=[],uvs:number[]=[],indices:number[]=[];
    for(const s of instances(spheres)){
      const i=s.index;
      for(let a=0;a<=12;a++)for(let b=0;b<=24;b++){
        const u=Math.PI*a/12,v=Math.PI*b/12;
        const x=Math.sin(u)*Math.cos(v),y=Math.cos(u),z=Math.sin(u)*Math.sin(v);
        const j=positions.length/3;
        positions.push(s.x+s.r*x,s.z+s.r*y,s.y+s.r*z);normals.push(x,y,z);uvs.push(+(i===index),0);
        if(a&&b)indices.push(j-26,j-25,j,j-26,j,j-1);
      }
    }
    const data=new VertexData();
    data.positions=positions;data.normals=normals;data.uvs=uvs;data.indices=indices;
    mesh=new Mesh("Fixed payload",scene);mesh.renderingGroupId=3;mesh.isPickable=false;
    data.applyToMesh(mesh);mesh.material=shader;
  };
}
