import {setProjection} from "./projection";
import {ArcRotateCamera,Color4,Engine,Mesh,Scene,ShaderMaterial,Vector3,VertexData} from "./vendor/babylon.js";
import {byId,clamp} from "./model";
import {payloadLayer} from "./payload";
import type {PayloadSphere,Tailstrike} from "./profiles";
import {layers} from "./renderLayers";
import {parts,wingData,type Wings} from "./wings";

const vertexSource=`
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec3 N;
varying float shift;
varying float station;
void main(){
    gl_Position=worldViewProjection*vec4(position,1.);
    N=normal; shift=uv.x; station=position.x;
}`;
const fragmentSource=`
precision highp float;
varying vec3 N;
varying float station;
varying float shift;
uniform vec3 eye;
uniform float mark;
uniform float lineWidth;
uniform float isWing;
void main(){
    vec3 n=normalize(N);
    if(dot(n,eye)<0.)n=-n;
    vec3 light=normalize(vec3(-.25,.84,-.63));
    vec3 base=mix(vec3(.83,.89,.92),shift<0.?vec3(.17,.57,1.):vec3(1.,.51,.27),clamp(abs(shift),0.,1.));
    if(isWing>.5)base=vec3(.49,.59,.70);
    float diffuse=.57+.28*max(0.,dot(n,light))+.20*max(0.,dot(n,eye));
    float spec=pow(max(0.,dot(n,normalize(eye+light))),32.);
    vec3 col=base*diffuse+.15*spec;
    if(isWing<.5)col=mix(col,vec3(.17,.99,.87),1.-smoothstep(.45,1.3,abs(station-mark)/lineWidth));
    gl_FragColor=vec4(col,1.);
}`;

export type Frame={baseZ?:number;gaps?:number[];tailGaps?:number[];xyz:Float32Array;normal:Float32Array;shift:Float32Array;step:number;cd:number|null;cl:number|null;volume:number};

// Both cameras use the same projection and target. The two
// viewports in Compare differ only in which of the lofts they draw.
export function replayScene(rows:number,cols:number,frames:Frame[],wings:Wings|undefined,spheres:PayloadSphere[]) {
  const canvas=byId<HTMLCanvasElement>("replayCanvas");
  const engine=new Engine(canvas,true,{alpha:true,stencil:false});
  const scene=new Scene(engine);
  scene.clearColor=new Color4(0,0,0,0);scene.skipPointerMovePicking=true;
  const showPayload=payloadLayer(scene),overlay=layers(scene);
  const first=frames[0],n=rows*cols;
  const length=first.xyz[3*(rows-1)*cols]-first.xyz[0];
  const target=new Vector3(first.xyz[0]+length/2,0,0);
  let minZ=Infinity,maxZ=-Infinity;
  for(let i=1;i<first.xyz.length;i+=3){minZ=Math.min(minZ,first.xyz[i]);maxZ=Math.max(maxZ,first.xyz[i]);}
  target.y=(minZ+maxZ)/2;
  const makeCamera=(name:string,mask:number)=>{
    const c=new ArcRotateCamera(name,-1.98,1.19,1000,target.clone(),scene);
    c.mode=1;c.minZ=.01;c.maxZ=3000;c.layerMask=mask;
    return c;
  };
  const initial=makeCamera("Initial",1),current=makeCamera("Current",2);
  const material=(wing:boolean)=>{
    const m=new ShaderMaterial(wing?"airfoils":"normal change",scene,{vertexSource,fragmentSource},{
      attributes:["position","normal","uv"],uniforms:["worldViewProjection","eye","mark","lineWidth","isWing"]
    });
    m.backFaceCulling=false;m.setFloat("isWing",Number(wing));return m;
  };
  const hull=material(false),foil=material(true);
  const aircraft:{mesh:Mesh;xyz:ArrayLike<number>}[]=[];
  if(wings)for(const part of parts)if(wings[part].enabled){
    const data=wingData(wings[part],part==="fin"),mesh=new Mesh(part,scene);
    data.applyToMesh(mesh);mesh.material=foil;mesh.layerMask=3;
    aircraft.push({mesh,xyz:data.positions!});
  }
  const indices:number[]=[];
  for(let r=1;r<rows;r++)for(let c=1;c<cols;c++){
    const i=r*cols+c;indices.push(i-cols-1,i-cols,i,i-cols-1,i,i-1);
  }
  for(const [j,start] of [0,n-cols].entries()){
    for(let i=0;i<cols-1;i++)indices.push(n+j,start+i,start+i+1);
  }
  const xyz=new Float32Array((n+2)*3),normal=new Float32Array(xyz.length),uv=new Float32Array((n+2)*2);
  let gain=1;
  function blend(a:Frame,b:Frame,t:number) {
    for(let j=0;j<n;j++){
      const i=3*j;
      for(let k=i;k<i+3;k++){
        xyz[k]=first.xyz[k]+gain*(a.xyz[k]+(b.xyz[k]-a.xyz[k])*t-first.xyz[k]);
        normal[k]=a.normal[k]+(b.normal[k]-a.normal[k])*t;
      }
      uv[2*j]=a.shift[j]+(b.shift[j]-a.shift[j])*t;
    }
    for(const [j,start] of [0,n-cols].entries()){
      const cap=3*(n+j);
      for(let k=0;k<3;k++)xyz[cap+k]=(xyz[3*start+k]+xyz[3*(start+(cols-1)/2)+k])/2;
      normal[cap]=j?1:-1;
    }
  }
  blend(first,first,0);
  function skin(mask:number) {
    const mesh=new Mesh(mask===1?"initial":"displayed",scene),data=new VertexData();
    data.positions=xyz.slice();data.normals=normal.slice();data.uvs=uv.slice();data.indices=indices;
    data.applyToMesh(mesh,mask===2);mesh.material=hull;mesh.layerMask=mask;
    mesh.alwaysSelectAsActiveMesh=true;
    return mesh;
  }
  skin(1);
  const moving=skin(2);
  let alpha=-1.98,beta=1.19,compare=false,wingOn=!!aircraft.length,zoom=1,span=length;
  let panX=0,panY=0,dirty=true;
  let gear:Tailstrike|undefined,halfWidth=0;
  for(let i=2;i<first.xyz.length;i+=3)halfWidth=Math.max(halfWidth,Math.abs(first.xyz[i]));
  const eye=new Vector3();
  // Fit every displayed frame at the same scale so the camera never
  // compensates for shape changes during playback.
  function fit() {
    const ca=Math.cos(alpha),sa=Math.sin(alpha),cb=Math.cos(beta),sb=Math.sin(beta);
    const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight)*(compare?2:1);
    let half=0;
    function include(x:number,y:number,z:number){
      x-=target.x;y-=target.y;
      half=Math.max(half,Math.abs(-sa*x+ca*z)/aspect,Math.abs(sb*y-cb*(ca*x+sa*z)));
    }
    for(const f of frames)for(let i=0;i<f.xyz.length;i+=3){
      include(f.xyz[i],first.xyz[i+1]+gain*(f.xyz[i+1]-first.xyz[i+1]),first.xyz[i+2]+gain*(f.xyz[i+2]-first.xyz[i+2]));
    }
    if(wingOn)for(const {xyz} of aircraft)for(let i=0;i<xyz.length;i+=3)include(xyz[i],xyz[i+1],xyz[i+2]);
    if(gear)include(gear.x,gear.z,gear.y);
    span=2.34*half;zoom=1;panX=panY=0;dirty=true;
  }
  function view(split:boolean,showWings:boolean,scale:number,markers:boolean,tail?:Tailstrike){
    gear=tail;overlay.tailPlanes(tail,first.xyz[0],first.xyz[0]+length,halfWidth);
    showPayload(markers?spheres:[]);
    compare=split;wingOn=showWings;gain=scale;
    initial.viewport.y=.5;initial.viewport.height=.5;
    current.viewport.height=split?.5:1;
    scene.activeCameras=split?[initial,current]:[current];
    for(const {mesh} of aircraft)mesh.setEnabled(showWings);
    fit();
  }
  function orbit(preset:string) {
    alpha=preset==="iso"?-1.98:-Math.PI/2;
    beta=preset==="iso"?1.19:preset==="top"?.0001:Math.PI/2;
    fit();
  }
  function render(){
    if(!dirty)return true;
    const h=span/zoom,w=h*canvas.clientWidth/Math.max(1,canvas.clientHeight)*(compare?2:1);
    for(const camera of [initial,current]){
      camera.alpha=alpha;camera.beta=beta;
      setProjection(camera,target,w,h,panX,panY,byId<HTMLSelectElement>("replayProjection").value==="parallel",Math.max(length,span));
    }
    eye.set(Math.cos(alpha)*Math.sin(beta),Math.cos(beta),Math.sin(alpha)*Math.sin(beta));
    hull.setVector3("eye",eye);foil.setVector3("eye",eye);
    hull.setFloat("lineWidth",w/Math.max(1,canvas.clientWidth)*1.25);
    scene.render();dirty=!scene.isReady();
    return !dirty;
  }
  function display(a:Frame,b:Frame,t:number) {
    blend(a,b,t);
    moving.updateVerticesData("position",xyz);
    moving.updateVerticesData("normal",normal);
    moving.updateVerticesData("uv",uv);
    dirty=true;
  }
  let drag:{x:number;y:number;pan:boolean}|undefined;
  const events=new AbortController(),opts={signal:events.signal};
  canvas.addEventListener("pointerdown",e=>{
    drag={x:e.clientX,y:e.clientY,pan:e.button!==0||e.shiftKey};
    canvas.setPointerCapture(e.pointerId);
  },opts);
  canvas.addEventListener("pointermove",e=>{
    if(!drag)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(drag.pan){
      const unit=span/zoom/canvas.clientHeight*(compare?2:1);
      panX-=dx*unit;panY+=dy*unit;
    }else{
      alpha-=dx*.008;beta=clamp(beta-dy*.008,.0001,Math.PI-.0001);
      document.querySelectorAll("[data-orbit]").forEach(b=>b.setAttribute("aria-pressed","false"));
    }
    drag.x=e.clientX;drag.y=e.clientY;dirty=true;
  },opts);
  canvas.addEventListener("lostpointercapture",()=>{drag=undefined;},opts);
  canvas.addEventListener("contextmenu",e=>e.preventDefault(),opts);
  canvas.addEventListener("dblclick",fit,opts);
  canvas.addEventListener("wheel",e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(-.0014*e.deltaY),.15,45);dirty=true;},{...opts,passive:false});
  const observer=new ResizeObserver(()=>{engine.resize();fit();});
  observer.observe(canvas);
  return {view,display,orbit,fit,render,station:(x:number)=>{hull.setFloat("mark",x);dirty=true;},
    dispose(){
      events.abort();observer.disconnect();scene.dispose();engine.dispose();
      // Reopening the dialog must not pick up a disposed WebGL context
      // or keep the previous study's last framebuffer during loading.
      canvas.replaceWith(canvas.cloneNode(false));
    }};
}
