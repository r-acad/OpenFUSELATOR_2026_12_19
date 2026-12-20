import {setProjection} from "./projection";
import {byId,clamp} from "./model";
import {Engine,Scene,ArcRotateCamera,Mesh,VertexData,Vector3,Color4,ShaderMaterial} from "./vendor/babylon.js";
import {sectionPolygons} from "./flow";
import {surfaceFlow} from "./streamlines";
import {streamLayer} from "./streamLayer";

export type ResultData=Record<"xyz"|"tet"|"wall"|"cp"|"p"|"U"|"k"|"omega"|"nut"|"history",Uint8Array>&{
  T?:Uint8Array;
  summary:{solver:string;speed:number;rho:number;limit:number;iterations:number;residual:number;flux:number;force:number[];re:number;mach?:number;temperature?:number;pressure?:number;alpha:number;beta:number;symmetry:boolean}
};
const get=(name:string)=>byId("cfd"+name);
const input=(name:string)=>byId<HTMLInputElement>("cfd"+name);
const label=(name:string,value:string)=>get(name).textContent=value;
const fmt=(x:number)=>Number(x.toPrecision(4)).toString();
const colours=[[48,50,136],[36,116,205],[33,184,199],[113,212,155],[239,220,86],[252,139,65],[207,53,60]];
const rgb=(rgb:number[])=>"rgb("+rgb.join(",")+")";

function summary(data:ResultData) {
  const {iterations:n,limit,speed,rho,force,flux,residual,re}=data.summary;
  const su2=data.summary.solver==="SU2";
  const labels=su2?(data.summary.mach?["ρU","ρV","ρW","ρ","ρE","k","ω"]:["U","V","W","p","k","ω"]):["Ux","Uy","Uz","p"];
  const converged=n<limit&&residual<=(su2?1e-8:1e-6)&&get("Thermal").hidden;
  label("State",converged?"Converged":n===limit?"Limit reached":"Provisional");
  get("State").classList.toggle("provisional",!converged);
  label("Stats",n.toLocaleString()+" / "+limit.toLocaleString()+" iterations\n"+(su2?"Max RMS residual  ":"Max U, p residual  ")+residual.toExponential(2));
  label("Summary",data.summary.solver+(su2?" · RANS SST":" · Steady k–ω")+"\n"+(data.p.length/4).toLocaleString()+" cells · "+(data.cp.length/4).toLocaleString()+" wall faces\n"+
    (data.summary.symmetry?"XZ half model":"Full model")+" · α "+data.summary.alpha+"° · β "+data.summary.beta+"°\n"+
    (data.summary.mach?"Mach "+data.summary.mach+" · "+data.summary.temperature+" K · "+data.summary.pressure+" Pa\n":"")+
    fmt(speed)+" m/s · "+fmt(rho)+" kg/m³ · Re "+re.toExponential(2)+"\n"+
    (flux>=0?"Flux imbalance  "+flux.toExponential(2)+"\n":"")+(data.summary.symmetry?"Full aircraft force XYZ (N)":"Force XYZ (N)")+"\n"+force.map(fmt).join("   "));
  const series=new Float32Array(data.history.slice().buffer);
  const canvas=get("History") as HTMLCanvasElement;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  canvas.width=w*2;canvas.height=h*2;
  const ctx=canvas.getContext("2d")!;
  ctx.scale(2,2);
  let min=-6,max=-6;
  for(const sample of series) if(sample>0) {
    const power=Math.log10(sample);
    min=Math.min(min,Math.floor(power));max=Math.max(max,Math.ceil(power));
  }
  max=Math.max(max,min+1);
  const y=(e:number)=>8+(max-e)/(max-min)*(h-16);
  ctx.font="11px Plex, monospace";ctx.textBaseline="middle";
  const line=(e:number,colour:string)=>{
    ctx.strokeStyle=colour;ctx.beginPath();ctx.moveTo(36,y(e));ctx.lineTo(w,y(e));ctx.stroke();
    ctx.fillStyle="#a5b1c0";ctx.fillText("1e"+e,0,y(e));
  };
  for(let i=max;i>=min;i-=Math.ceil((max-min)/4)) if(Math.abs(y(-6)-y(i))>12) line(i,"#353c45");
  line(-6,"#778593");
  get("Residuals").replaceChildren();
  const colors=["#58ccff","#ffbd60","#dc8fff","#b8ea74","#ff859d","#53d8be","#d6dbe2"];
  labels.forEach((name,j)=>{
    const colour=colors[j];
    ctx.beginPath();ctx.strokeStyle=colour;ctx.lineWidth=1.2;
    for(let i=0;i<n;i++) ctx.lineTo(36+(w-36)*i/Math.max(1,n-1),y(Math.log10(Math.max(10**min,series[labels.length*i+j]))));
    ctx.stroke();
    const item=document.createElement("span");
    item.style.color=colour;item.textContent=name+" "+series[labels.length*(n-1)+j].toExponential(1);
    get("Residuals").append(item);
  });
}

export function variable(data:{cp:Float32Array;p:Float32Array;U:Float32Array;k:Float32Array;omega:Float32Array;nut:Float32Array;T?:Float32Array},
  key:string,cut:boolean,speed:number,rho:number) {
  // Both server paths supply kinematic gauge pressure.
  const scale=speed*speed/2;
  if(!cut) return key==="cp"?data.cp:data.cp.map(t=>t*scale*rho);
  if(key==="cp") return data.p.map(p=>p/scale);
  if(key==="pressure") return data.p.map(p=>p*rho);
  if(data.T&&key==="temperature") return data.T;
  if(data.T&&key==="mach") return data.T.map((T,i)=>Math.hypot(data.U[i*3],data.U[i*3+1],data.U[i*3+2])/Math.sqrt(1.4*287.05*T));
  if(key==="k"||key==="omega"||key==="nut") return data[key];
  const component=["ux","uy","uz"].indexOf(key);
  return data.p.map((_,i)=>component<0?Math.hypot(data.U[i*3],data.U[i*3+1],data.U[i*3+2]):data.U[i*3+component]);
}

const wallVars={cp:"Pressure coefficient · Cp",pressure:"Gauge pressure · Pa"};
const fieldVars={speed:"Speed · m/s",...wallVars,ux:"X velocity · m/s",uy:"Y velocity · m/s",uz:"Z velocity · m/s",
  k:"Turbulent energy k · m²/s²",omega:"Specific dissipation ω · 1/s",nut:"Eddy viscosity νt · m²/s"};

// An unlit face colour represents one finite-volume value. Map each polygon
// to triangle or square UVs to outline the cell without a diagonal on quads.
const vertexSource=`
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  attribute vec4 color;
  uniform mat4 worldViewProjection;
  varying vec2 vUV;
  varying vec4 vColor;
  void main(){
    gl_Position=worldViewProjection*vec4(position,1.);
    vColor=color;vUV=uv;
  }`;
const fragmentSource=`
  precision highp float;
  varying vec4 vColor;
  varying vec2 vUV;
  uniform float wire;
  void main(){
    vec3 d=vec3(vUV,1.-vUV.x-vUV.y);
    if(vColor.a>.5) d=vec3(min(vUV,1.-vUV),1.);
    vec3 pixels=d/max(fwidth(d),vec3(.00001));
    float edge=1.-smoothstep(.2,1.05,min(pixels.x,min(pixels.y,pixels.z)));
    gl_FragColor=vec4(mix(vColor.rgb,vec3(.03,.07,.10),wire*edge*.68),1.);
  }`;

export function showResults(data:ResultData,source:string) {
  const dialog=get("Dialog") as HTMLDialogElement;
  if(dialog.open) return;
  const canvas=get("Canvas") as HTMLCanvasElement,field=get("Field") as HTMLSelectElement;
  const engine=new Engine(canvas,true,{stencil:false,preserveDrawingBuffer:true});
  const scene=new Scene(engine),camera=new ArcRotateCamera("results",-1.92,1.22,10,Vector3.Zero(),scene);
  scene.clearColor=new Color4(.064,.082,.108,1);
  scene.skipPointerMovePicking=true;
  camera.mode=1; // Babylon orthographic projection
  const material=new ShaderMaterial("results",scene,{vertexSource,fragmentSource},{
    attributes:["position","uv","color"],uniforms:["worldViewProjection","wire"]});
  material.backFaceCulling=false;
  const floats=(arr:Uint8Array)=>new Float32Array(arr.slice().buffer);
  const xyz=floats(data.xyz),tet=new Uint32Array(data.tet.slice().buffer),wall=new Uint32Array(data.wall.slice().buffer);
  const arrays={cp:floats(data.cp),U:floats(data.U),p:floats(data.p),k:floats(data.k),omega:floats(data.omega),nut:floats(data.nut),T:data.T?floats(data.T):undefined};
  const cutVars=data.T?{...fieldVars,mach:"Mach number · M",temperature:"Static temperature · K"}:fieldVars;
  // Screen all cells, even when the displayed slice misses a local spike.
  // A low momentum residual alone cannot validate the energy equation.
  get("Thermal").hidden=true;
  if(arrays.T&&data.summary.mach&&data.summary.temperature) {
    const total=data.summary.temperature*(1+.2*data.summary.mach**2);
    let hottest=0;
    for(const t of arrays.T) hottest=Math.max(t,hottest);
    if(hottest>1.05*total) {
      label("Thermal","Check energy convergence. Peak static temperature "+fmt(hottest)+" K exceeds the freestream total temperature of "+fmt(total)+" K.");
      get("Thermal").hidden=false;
    }
  }
  const domain=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],body=domain.slice();
  function extend(b:number[],i:number) {
    for(let j=0;j<3;j++) {
      b[j]=Math.min(b[j],xyz[3*i+j]);b[j+3]=Math.max(b[j+3],xyz[3*i+j]);
    }
  }
  for(const index of wall) extend(body,index);
  for(let i=0;i<xyz.length/3;i++) extend(domain,i);
  const centre=(b:number[],d:number)=>(b[d]+b[d+3])/2,span=(b:number[],d:number)=>b[d+3]-b[d];
  const size=Math.hypot(span(domain,0),span(domain,1),span(domain,2));
  const streams=streamLayer(scene);
  let flow:ReturnType<typeof surfaceFlow>|undefined;
  let streamFrame=0;
  input("Streams").checked=true;
  input("Count").value="20";
  input("Seed").min=String(body[0]+span(body,0)*.01);
  input("Seed").max=String(body[3]-span(body,0)*.01);
  input("Seed").value=String(body[0]+span(body,0)*.4);
  const center=Vector3.Zero(),bodySize=Math.hypot(span(body,0),span(body,1),span(body,2));
  input("Light").checked=byId<HTMLInputElement>("lightBackground").checked;
  input("Projection").onchange=input("Light").onchange=project;
  label("Source",source);
  dialog.showModal();
  get("Ramp").style.background="linear-gradient(90deg,"+colours.map(rgb).join(",")+")";
  input("Wire").checked=false;
  input("Axis").value="1";
  let cut=false,axis=1,u=0,v=2,pixels=1,panX=0,panY=0,frame=0;
  let previous={wall:"cp",cut:"speed"};
  let mesh:InstanceType<typeof Mesh>|undefined,values=new Float32Array(),faceIds=new Uint32Array();
  let points:Float32Array,offsets:number[],cells:number[];
  function project() {
    const w=canvas.clientWidth/pixels,h=canvas.clientHeight/pixels;
    input("Projection").disabled=cut;
    setProjection(camera,center,w,h,-panX,panY,cut||input("Projection").value==="parallel",cut?size:bodySize);
    scene.clearColor=input("Light").checked?new Color4(.91,.935,.96,1):new Color4(.064,.082,.108,1);
    streams.viewport(canvas.clientWidth,canvas.clientHeight,pixels,camera.maxZ-camera.minZ,camera.mode===0?camera.minZ:0);
    label("Probe","");
    scene.render();
  }
  function fit(b=body,side=false) {
    center.set(centre(b,u),centre(b,v),centre(b,axis));
    camera.alpha=cut||side?-Math.PI/2:-1.96;camera.beta=cut||side?Math.PI/2:1.23;
    camera.radius=2*size;
    panX=panY=0;
    pixels=Math.min(canvas.clientWidth/Math.max(span(b,u),.0001),(canvas.clientHeight-120)/Math.max(span(b,v),.0001))*
      (b===domain?.92:cut?.71:.87);
    pixels=Math.max(pixels,.1/size);
    project();
  }
  function section() {
    if(cut) {
      const t=input("Slice").valueAsNumber;
      const plane=sectionPolygons({xyz,tet},axis,t);
      ({points,offsets,cells}=plane);
      label("Caption",["Cross section","Side section","Top section"][axis]+"   /   "+"XYZ"[axis]+" = "+fmt(t)+" m");
    } else {
      label("Caption","Wall pressure   /   3D surface");
      points=new Float32Array(3*wall.length);
      for(let i=0;i<wall.length;i++) for(let d=0;d<3;d++) points[i*3+d]=xyz[wall[i]*3+d];
      cells=Array.from({length:wall.length/3},(_,i)=>i);
      offsets=Array.from({length:cells.length+1},(_,i)=>i*3);
    }
    paint();
  }
  function paint() {
    mesh?.dispose();mesh=undefined;
    faceIds=new Uint32Array();
    label("Legend",field.selectedOptions[0].textContent!);
    label("Hint",cut?"Drag to pan · Wheel to zoom · Hover to probe":"Drag to orbit · Shift-drag to pan · Wheel to zoom · Hover to probe");
    get("Ramp").hidden=!cells.length;
    if(!cells.length) {label("Ticks","");label("Hint","No fluid cells intersect this plane.");project();return;}
    let lo=Infinity,hi=-Infinity;
    for(const id of cells) {lo=Math.min(lo,values[id]);hi=Math.max(hi,values[id]);}
    if(lo===hi) {const eps=Math.max(Math.abs(lo)*.01,1e-6);lo-=eps;hi+=eps;}
    if(input("Auto").checked) {
      input("Min").value=String(+lo.toPrecision(7));input("Max").value=String(+hi.toPrecision(7));
    } else if(input("Min").valueAsNumber<input("Max").valueAsNumber) {
      lo=input("Min").valueAsNumber;hi=input("Max").valueAsNumber;
    } else {
      input("Min").value=String(lo);input("Max").value=String(hi);
    }
    get("Ticks").replaceChildren();
    for(let i=0;i<5;i++) {
      const tick=document.createElement("span");
      tick.textContent=fmt(lo+(hi-lo)*i/4);
      get("Ticks").append(tick);
    }
    // Large aircraft meshes have millions of display vertices. Allocate
    // exactly one triangle per wall face or two per quadrilateral slice.
    const vertexCount=points.length/3,triangleCount=vertexCount-2*cells.length;
    const geometry=new VertexData(),positions=new Float32Array(points.length);
    const indices=new Uint32Array(3*triangleCount),uv=new Float32Array(2*vertexCount),colors=new Float32Array(4*vertexCount);
    faceIds=new Uint32Array(triangleCount);
    let triangle=0;
    function add(a:number,b:number,c:number,cell:number) {
      indices[3*triangle]=a;indices[3*triangle+1]=b;indices[3*triangle+2]=c;
      faceIds[triangle++]=cell;
    }
    for(let i=0;i<cells.length;i++) {
      const a=offsets[i],b=offsets[i+1],quad=b-a===4;
      const t=clamp((values[cells[i]]-lo)/(hi-lo),0,1)*(colours.length-1);
      const k=Math.min(Math.floor(t),colours.length-2);
      for(let j=a;j<b;j++) {
        positions[3*j]=points[3*j+u];positions[3*j+1]=points[3*j+v];positions[3*j+2]=points[3*j+axis];
        for(let d=0;d<3;d++) colors[4*j+d]=(colours[k][d]+(t-k)*(colours[k+1][d]-colours[k][d]))/255;
        colors[4*j+3]=quad?1:0;
      }
      uv[2*a+2]=uv[2*a+5]=1;
      add(a,a+1,a+2,cells[i]);
      if(quad) {uv[2*a+4]=uv[2*a+7]=1;add(a,a+2,a+3,cells[i]);}
    }
    geometry.positions=positions;geometry.indices=indices;geometry.colors=colors;geometry.uvs=uv;
    mesh=new Mesh("field",scene);
    geometry.applyToMesh(mesh);mesh.material=material;
    material.setFloat("wire",Number(input("Wire").checked));
    project();
    // The effect starts compiling only after the first mesh is attached.
    // Request a frame after compilation even if the pointer hasn't moved.
    if(!scene.isReady()) scene.executeWhenReady(()=>{if(dialog.open) project();});
  }
  function changeField() {
    previous[cut?"cut":"wall"]=field.value;
    values=variable(arrays,field.value,cut,data.summary.speed,data.summary.rho);
    input("Auto").checked=true;get("Limits").hidden=true;
  }
  function position(immediate=false) {
    const t=input("Slice").valueAsNumber;
    input("Position").value=String(+t.toFixed(5));
    input("Slice").style.setProperty("--pct",100*(t-domain[axis])/span(domain,axis)+"%");
    cancelAnimationFrame(frame);
    if(immediate) section();else frame=requestAnimationFrame(section);
  }
  function updateStreams(immediate=false) {
    cancelAnimationFrame(streamFrame);
    const show=!cut&&input("Streams").checked;
    get("StreamTools").hidden=cut;
    get("Seeds").hidden=!show;
    streams.visible(false);
    if(!show) {project();return;}
    const x=input("Seed").valueAsNumber,count=input("Count").valueAsNumber;
    for(const id of ["Seed","Count"]) {
      const el=input(id);
      el.style.setProperty("--pct",100*(el.valueAsNumber-Number(el.min))/(Number(el.max)-Number(el.min))+"%");
    }
    label("Station",x.toFixed(2)+" m");label("LineCount",String(count));
    label("FlowNote","Tracing near-wall velocity…");
    function drawStreams() {
      if(!dialog.open||cut) return;
      flow??=surfaceFlow(xyz,wall,tet,arrays.U,data.summary.speed);
      const paths=flow.lines(x,count,span(body,0));
      streams.draw(paths,span(body,0));
      label("FlowNote",paths.length?"Arrows follow near-wall velocity projected onto the skin.":"No tangential flow found here. Move the seed station.");
      project();
      if(!scene.isReady()) scene.executeWhenReady(()=>{if(dialog.open) project();});
    }
    if(immediate) drawStreams();else streamFrame=requestAnimationFrame(drawStreams);
  }
  input("Streams").onchange=input("Count").oninput=input("Seed").oninput=()=>updateStreams();
  function orient() {
    axis=cut?Number(input("Axis").value):1;
    u=axis===0?1:0;v=axis===2?1:2;
    label("Coord","XYZ"[axis]);
    for(const id of ["Slice","Position"]) {
      input(id).min=String(domain[axis]);input(id).max=String(domain[axis+3]);
    }
    input("Slice").value=String(axis===0?centre(body,0):clamp(0,body[axis],body[axis+3]));
    position(!cut);fit();
  }
  function mode(section:boolean) {
    cut=section;
    get("Surface").setAttribute("aria-pressed",String(!cut));
    get("Cut").setAttribute("aria-pressed",String(cut));
    get("Plane").hidden=get("Domain").hidden=!cut;get("Side").hidden=cut;
    field.replaceChildren(...Object.entries(cut?cutVars:wallVars).map(([id,title])=>new Option(title,id)));
    field.value=previous[cut?"cut":"wall"];
    changeField();orient();updateStreams(true);
  }
  get("Surface").onclick=()=>mode(false);get("Cut").onclick=()=>mode(true);
  get("Fit").onclick=()=>fit();get("Domain").onclick=()=>fit(domain);get("Side").onclick=()=>fit(body,true);
  input("Axis").onchange=orient;
  input("Slice").oninput=()=>position();
  input("Position").onchange=()=>{
    if(Number.isFinite(input("Position").valueAsNumber)) input("Slice").value=input("Position").value;
    position();
  };
  field.onchange=()=>{changeField();paint();};
  input("Min").onchange=input("Max").onchange=paint;
  input("Auto").onchange=()=>{get("Limits").hidden=input("Auto").checked;paint();};
  input("Wire").onchange=()=>{material.setFloat("wire",Number(input("Wire").checked));project();};
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.ondblclick=()=>fit();
  canvas.onwheel=e=>{
    e.preventDefault();
    const old=pixels;
    pixels=clamp(old*Math.exp(-.0014*e.deltaY),10/size,1e6/size);
    panX+=(e.offsetX-canvas.clientWidth/2)*(1/pixels-1/old);
    panY+=(e.offsetY-canvas.clientHeight/2)*(1/pixels-1/old);
    project();
  };
  let drag:{x:number;y:number;pan:boolean}|undefined;
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:cut||e.button!==0||e.shiftKey};
  };
  canvas.onlostpointercapture=canvas.onpointerup=()=>drag=undefined;
  canvas.onpointerleave=()=>label("Probe","");
  canvas.onpointermove=e=>{
    if(drag) {
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
      if(drag.pan) {panX+=dx/pixels;panY+=dy/pixels;}
      else {camera.alpha-=dx*.007;camera.beta=clamp(camera.beta-dy*.007,.01,Math.PI-.01);}
      project();return;
    }
    const hit=mesh&&scene.pick(e.offsetX,e.offsetY,m=>m===mesh);
    if(!hit?.hit||!hit.pickedPoint) {label("Probe","");return;}
    const pos:number[]=[];
    pos[u]=hit.pickedPoint.x;pos[v]=hit.pickedPoint.y;pos[axis]=hit.pickedPoint.z;
    label("Probe",pos.map((p,i)=>"XYZ"[i]+" "+p.toFixed(3)).join("   ")+" m   /   "+fmt(values[faceIds[hit.faceId]])+" "+field.selectedOptions[0].text.split(" · ").at(-1));
  };
  function resize() {
    engine.setHardwareScalingLevel(1/Math.min(2,devicePixelRatio));
    engine.resize();summary(data);
  }
  const observer=new ResizeObserver(()=>{if(dialog.open) {resize();fit();}});
  resize();mode(false);observer.observe(canvas);
  dialog.onclose=()=>{
    observer.disconnect();cancelAnimationFrame(frame);cancelAnimationFrame(streamFrame);
    scene.dispose();engine.dispose();
    for(const el of dialog.querySelectorAll<HTMLElement>("button:not(.close):not(#cfdDownload),input,select,canvas")) {
      el.onclick=el.oninput=el.onchange=el.onwheel=el.onpointermove=el.onpointerdown=el.ondblclick=null;
      el.onpointerleave=el.onlostpointercapture=el.onpointerup=null;
    }
    dialog.onclose=null;
  };
}
