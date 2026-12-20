import "./replay.css";
import {byId,clamp,request,resize} from "./model";
import {readWings,type Wings} from "./wings";
import {replayScene,type Frame} from "./replayScene";
import {instances} from "./payload";
import type {PayloadSphere,Tailstrike} from "./profiles";
import {planeColors,planeZ,readTailstrike} from "./tailstrike";
import {encode} from "./vendor/msgpack.js";

type Metrics=Pick<Frame,"tailGaps"|"baseZ"|"gaps"|"step"|"cd"|"cl"|"volume">;
export type Replay={fitFrames?:number;spheres?:PayloadSphere[];tailstrike?:Tailstrike;rows:number;cols:number;frames:Metrics[];samples:Uint8Array;wings:Wings|null;confirmed:boolean|null;complete:boolean};
const btn=(id:string)=>byId<HTMLButtonElement>(id);
const input=(id:string)=>byId<HTMLInputElement>(id);
const label=(id:string,value:string)=>byId(id).textContent=value;
const signed=(x:number,places=1)=>(x>0?"+":"")+x.toFixed(places);
const percent=(slider:HTMLInputElement)=>slider.style.setProperty("--pct",100*(+slider.value-Number(slider.min))/(Number(slider.max)-Number(slider.min))+"%");

function unpack(data:Replay){
  const n=data.rows*data.cols,samples=data.samples;
  if(samples.byteLength!==24*n*data.frames.length||data.frames.length<2)throw Error("Incomplete optimization history.");
  const src=new Float32Array(samples.slice().buffer);
  const frames=data.frames.map((meta,i)=>{
    const start=6*i*n,xyz=src.subarray(start,start+3*n),normal=src.subarray(start+3*n,start+6*n);
    // Convert Julia's XYZ axes to Babylon XZY once for all animation frames.
    for(const a of [xyz,normal])for(let j=1;j<a.length;j+=3){const v=a[j];a[j]=a[j+1];a[j+1]=v;}
    return {...meta,xyz,normal,shift:new Float32Array(n)};
  });
  const first=frames[0],last=frames.at(-1)!;
  // Orient the OCC normals outward using the symmetric lateral coordinate.
  let sign=0,peak=0,range=0;
  for(let i=2;i<3*n;i+=3)sign+=first.xyz[i]*first.normal[i];
  for(const frame of frames){
    for(let i=0;i<n;i++){
      let d=0;
      for(let j=3*i;j<3*i+3;j++)d+=(frame.xyz[j]-first.xyz[j])*first.normal[j];
      frame.shift[i]=d*(sign<0?-1000:1000);
      range=Math.max(range,Math.abs(frame.shift[i]));
    }
  }
  for(let i=1;i<n;i++)if(Math.abs(last.shift[i])>Math.abs(last.shift[peak]))peak=i;
  if(range>0)for(const frame of frames)for(let i=0;i<n;i++)frame.shift[i]/=range;
  return {frames,range,peak:first.xyz[3*peak]};
}

function section(frames:Frame[],cols:number,rows:number,time:number,x:number,gain:number,spheres:PayloadSphere[],tail?:Tailstrike) {
  const first=frames[0],a=frames[Math.floor(time)],b=frames[Math.ceil(time)],t=time%1;
  let row=0;
  while(row<rows-2&&first.xyz[3*cols*(row+1)]<x)row++;
  const start=3*cols*row,frac=clamp((x-first.xyz[start])/(first.xyz[start+3*cols]-first.xyz[start]),0,1);
  function ordinate(f:Frame,j:number){return (1-frac)*f.xyz[start+j]+frac*f.xyz[start+3*cols+j];}
  const outline=(f:Frame)=>Array.from({length:cols},(_,i)=>[ordinate(f,3*i+2),ordinate(f,3*i+1)]);
  const initial=outline(first),left=outline(a),right=outline(b);
  const interpolate=(q:number[][],r:number[][],fraction:number)=>q.map(([y,z],i)=>[y+(r[i][0]-y)*fraction,z+(r[i][1]-z)*fraction]);
  const actual=interpolate(left,right,t),display=interpolate(initial,actual,gain);
  function bounds(points:number[][]) {
    const ys=points.map(p=>p[0]),zs=points.map(p=>p[1]);
    return [Math.min(...ys),Math.max(...ys),Math.min(...zs),Math.max(...zs)];
  }
  const span=(p:number[],i:number)=>p[i+1]-p[i];
  const base=bounds(initial),now=bounds(actual);
  for(const [id,i] of [["sectionWidth",0],["sectionHeight",2]] as const) {
    const delta=1000*(span(now,i)-span(base,i));
    label(id,signed(Math.abs(delta)<.05?0:delta)+" mm");
  }
  const ext=bounds([...initial,...display]),midY=(ext[0]+ext[1])/2;
  // Fit both plane traces under the entire section at the same Y and Z scale.
  const ground=tail?.enabled&&x>=tail.x?tail:undefined;
  if(ground){
    for(const y of [ext[0],ext[1]])for(const banked of [false,true]){
      const z=planeZ(ground,banked,x,y);
      ext[2]=Math.min(ext[2],z);ext[3]=Math.max(ext[3],z);
    }
  }
  const midZ=(ext[2]+ext[3])/2;
  const {c,w,h}=resize(byId<HTMLCanvasElement>("sectionCanvas"));
  const scale=Math.min(w/Math.max(.05,span(ext,0)),h/Math.max(.05,span(ext,2)))*.84;
  c.translate(w/2,h/2);
  c.setLineDash([]);
  c.beginPath();
  for(let k=-Math.max(w,h);k<Math.max(w,h);k+=20){
    c.moveTo(k,-h);c.lineTo(k,h);c.moveTo(-w,k);c.lineTo(w,k);
  }
  c.strokeStyle="#222b35";c.lineWidth=.8;c.stroke();
  if(ground)for(const [i,color] of planeColors.entries()){
    const screenZ=(dx:number)=>(midZ-planeZ(ground,!!i,x,midY+dx/scale))*scale;
    c.beginPath();c.moveTo(-w/2,screenZ(-w/2));c.lineTo(w/2,screenZ(w/2));
    c.strokeStyle=color;c.lineWidth=1.5;c.stroke();
  }
  function draw(points:number[][],base:boolean){
    c.beginPath();
    for(const [y,z] of points)c.lineTo((y-midY)*scale,(midZ-z)*scale);
    c.closePath();
    c.strokeStyle=base?"#e0e9fa":"#bcf669";c.lineWidth=base?1.5:2;
    if(base)c.setLineDash([5,4]);else{c.fillStyle="#a5e65410";c.fill();}
    c.stroke();
  }
  draw(display,false);draw(initial,true);
  for(const s of instances(spheres)){
    const r2=s.r*s.r-(s.x-x)**2;if(r2<=0)continue;
    c.beginPath();c.arc((s.y-midY)*scale,(midZ-s.z)*scale,Math.sqrt(r2)*scale,0,Math.PI*2);
    c.fillStyle="#ffb02c99";c.fill();c.setLineDash([]);c.strokeStyle="#ffdc84";c.stroke();
  }
}

async function saveMovie(data:Replay) {
  const response=await fetch("/movie.html");
  if(!response.ok)throw Error("Unable to load movie player.");
  const template=await response.text();
  // This module is bundled in the player too. Keep the literal placeholder unique.
  const parts=template.split(["<!--FUSELATOR","MOVIE","DATA-->"].join("_"));
  if(parts.length!==2)throw Error("Invalid movie player.");
  // A binary payload encoded as base64 cannot inject markup into the file.
  const encoded=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve((reader.result as string).split(",")[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(new Blob([encode(data)]));
  });
  const url=URL.createObjectURL(new Blob([parts[0],encoded,parts[1]],{type:"text/html;charset=utf-8"}));
  const a=document.createElement("a");
  a.href=url;a.download="Fuselator-shape-movie.html";a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export function showReplay(data:Replay,split:boolean) {
  const dialog=byId<HTMLDialogElement>("shapeReplay");
  const {frames,range,peak}=unpack(data),end=frames.length-1,first=frames[0],last=frames[end];
  const wings=data.wings?readWings(data.wings):undefined;
  const gain=input("replayGain"),seek=input("replaySeek"),rate=input("replayRate"),marker=input("stationSlider");
  const visible=input("replayWings"),loop=input("replayLoop");
  const spheres=data.spheres??[],payload=input("replayPayload");
  const tail=readTailstrike(data.tailstrike),planes=input("replayTail");
  byId("replayTailToggle").hidden=!tail?.enabled;planes.checked=!!tail?.enabled;
  if(tail?.enabled){
    label("replayGear","Gear XYZ · "+[tail.x,tail.y,tail.z].join(", ")+" m");
    byId("replayPitch").style.color=planeColors[0];
    byId("replayBank").style.color=planeColors[1];
  }
  payload.checked=true;
  const closest=last.gaps?.indexOf(Math.min(...last.gaps))??-1;
  byId("replayPayloadToggle").hidden=byId("replayTightest").hidden=!spheres.length;
  if(closest>=0)label("replayTightest","Final gap · sphere "+(closest+1)+" · "+(1000*last.gaps![closest]).toFixed(2)+" mm →");
  const start=first.xyz[0],stop=first.xyz[first.xyz.length-3];
  marker.min=String(start);marker.max=String(stop);marker.value=String(peak);
  label("sectionStart",start.toFixed(3)+" m");label("sectionEnd",stop.toFixed(3)+" m");
  gain.value="1";rate.value="1";visible.checked=!!wings;
  seek.max=String(end);seek.value="0";
  byId("replayWingToggle").hidden=!wings;
  // A standalone movie can include the original CAD shape and samples
  // of the geometry fit before the first feasible adjoint design.
  const fit=data.fitFrames??0;
  const frameName=(i:number)=>fit?(i===0?"Original":i<fit?"Fit "+Math.round(100*i/fit)+"%":i===fit?"CFD start":"Step "+(i-fit)):"Step "+i;
  label("replayInfo",(fit?"Geometry fit + ":"")+(end-fit)+" accepted step"+(end-fit===1?"":"s")+
    (!fit&&data.confirmed===true?" · Finer grid confirmed":""));
  label("replayCaution",!data.complete?"Partial run · Last accepted shape shown.":data.confirmed===false?"Finer grid did not confirm this result.":"");
  byId("replayCaution").hidden=data.complete&&data.confirmed!==false;
  label("replayDrag",first.cd&&last.cd!=null?signed((last.cd/first.cd-1)*100,2)+"%":"—");
  label("shiftIn","−"+range.toFixed(1)+" mm");label("shiftOut","+"+range.toFixed(1)+" mm");
  const table=byId("replayMetrics");table.replaceChildren();
  for(const [key,name,digits] of [["cd","Drag Cᴅ",6],["cl","Lift Cʟ",5],["volume","Vol. m³",3],["baseZ","Base Z m",4]] as const){
    if(key==="baseZ"&&first.baseZ===undefined)continue;
    const row=document.createElement("tr");
    for(const text of [name,first[key]?.toFixed(digits)??"—",last[key]?.toFixed(digits)??"—"]){
      const cell=document.createElement("td");cell.textContent=text;row.append(cell);
    }
    table.append(row);
  }
  if(first.tailGaps?.length&&last.tailGaps?.length)for(const [i,name] of ["Pitch gap mm","Banked gap mm"].entries()){
    const row=document.createElement("tr");
    for(const text of [name,(first.tailGaps[i]*1000).toFixed(2),(last.tailGaps[i]*1000).toFixed(2)]){
      const cell=document.createElement("td");cell.textContent=text;row.append(cell);
    }
    table.append(row);
  }
  dialog.showModal();
  let scene:ReturnType<typeof replayScene>;
  try{scene=replayScene(data.rows,data.cols,frames,wings,spheres);}
  catch(e){dialog.close();throw e;}
  const events=new AbortController(),options={signal:events.signal};
  function on(id:string,fn:()=>void,event="click"){byId(id).addEventListener(event,fn,options);}
  let time=0,playing=false,previous=0,wait=0,animation=0,ready=false;
  byId("replayView").classList.add("loading");
  const light=()=>byId("replayView").classList.toggle("light",input("replayLight").checked);
  input("replayLight").checked=document.querySelector<HTMLInputElement>("#lightBackground")?.checked??false;
  light();
  on("replayProjection",draw,"change");on("replayLight",light,"change");
  const sectionTime=()=>split?end:time;
  function redrawSection(){
    percent(marker);
    label("replayX","X "+Number(marker.value).toFixed(2)+" m");
    scene.station(+marker.value);
    section(frames,data.cols,data.rows,sectionTime(),+marker.value,+gain.value,payload.checked?spheres:[],planes.checked?tail:undefined);
  }
  function draw(){
    const at=sectionTime(),lo=Math.floor(at),hi=Math.ceil(at);
    const caption=at===end?"Final":at===0&&!fit?"Initial":lo===hi?frameName(lo):
      frameName(lo)+" → "+(fit?frameName(hi):hi)+" · "+Math.round((at-lo)*100)+"%";
    scene.display(frames[lo],frames[hi],at-lo);
    label("replayLabel",caption);
    // Interpolated and exaggerated positions have no corresponding OCC clearance check.
    byId("replayClearance").hidden=!tail?.enabled||!planes.checked;
    if(tail?.enabled&&planes.checked){
      const step=frames[Math.round(at)];
      const gap=(i:number)=>step.tailGaps?.[i]==null?"":" · "+(step.tailGaps[i]*1000).toFixed(2)+" mm";
      label("replayStepZ",frameName(Math.round(at))+" at 1×"+(step.baseZ==null?"":" · Base Z "+step.baseZ.toFixed(4)+" m"));
      label("replayPitch","Pitch "+tail.pitch+"°"+gap(0));
      label("replayBank","Bank "+tail.bank+"° + pitch "+tail.bankPitch+"°"+gap(1));
    }
    label("sectionNow",at===end?"Final":"Displayed");
    label("replayPosition",caption);
    const solved=frames[lo].cd;
    label("replayMeta",lo===hi?(solved==null?"Fit sample":"CD "+solved.toFixed(6))+" · "+frames[lo].volume.toFixed(3)+" m³":"Interpolated geometry");
    if(fit&&data.complete&&data.confirmed!==false){
      const step=frames[Math.round(at)];
      const strike=step.tailGaps?.some(gap=>gap<0);
      byId("replayCaution").hidden=false;
      label("replayCaution",at<fit&&!split?(strike?"Ground interference · ":"")+"Geometry fit before CFD optimization":
        "Overall change includes the geometry fit. Adjoint steps alone "+(frames[fit].cd&&last.cd!=null?signed((last.cd/frames[fit].cd-1)*100,2)+"%":"—"));
    }
    seek.value=String(at);percent(seek);
    btn("frameBack").disabled=at===0;btn("frameNext").disabled=at===end;
    redrawSection();
  }
  function play(run:boolean){
    playing=run;wait=0;previous=performance.now();
    label("framePlay",run?"Pause":time===end?"Replay":"Play");
    if(run&&time===end){time=0;draw();}
  }
  function jump(x:number){
    time=clamp(x,0,end);play(false);draw();
  }
  function layout(){
    const scale=+gain.value;
    byId("replayScaled").hidden=scale===1;
    label("replayScaled",scale+"× displacement");
    scene.view(split,visible.checked,scale,payload.checked,planes.checked?tail:undefined);
    draw();
  }
  function mode(compare:boolean){
    split=compare;dialog.classList.toggle("comparing",split);
    byId("replayOriginal").hidden=byId("compareHelp").hidden=!split;
    byId("replayTimeline").hidden=byId("replayButtons").hidden=split;
    btn("modeMovie").setAttribute("aria-pressed",String(!split));
    btn("modeCompare").setAttribute("aria-pressed",String(split));
    play(!split);layout();
  }
  const presets=document.querySelectorAll<HTMLButtonElement>("[data-orbit]");
  function preset(name:string){
    scene.orbit(name);
    presets.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.orbit===name)));
  }
  presets.forEach(b=>b.addEventListener("click",()=>preset(b.dataset.orbit!),options));
  on("replayClose",()=>dialog.close());
  on("replaySave",async()=>{
    const save=btn("replaySave");
    save.disabled=true;save.textContent="Saving…";
    try {await saveMovie(data);save.textContent="Save movie";}
    catch(e){save.textContent="Retry save";save.title=String(e);}
    finally {save.disabled=false;}
  });
  on("modeCompare",()=>mode(true));on("modeMovie",()=>mode(false));
  on("framePlay",()=>play(!playing));
  on("frameBack",()=>jump(Math.ceil(time)-1));on("frameNext",()=>jump(Math.floor(time)+1));
  on("replaySeek",()=>jump(+seek.value),"input");
  on("stationSlider",redrawSection,"input");
  on("sectionPeak",()=>{marker.value=String(peak);redrawSection();});
  on("replayGain",layout,"change");on("replayWings",layout,"change");
  on("replayPayload",layout,"change");on("replayTail",layout,"change");
  on("replayTightest",()=>{marker.value=String(spheres[closest].x);payload.checked=true;gain.value="1";mode(true);});
  on("replayFit",scene.fit);
  const resizeSection=new ResizeObserver(redrawSection);
  resizeSection.observe(byId("sectionCanvas"));
  document.addEventListener("visibilitychange",()=>{previous=performance.now();},options);
  function tick(now:number){
    if(playing&&ready){
      const stepMs=clamp(8500/end,450,4200)/+rate.value;
      const elapsed=Math.max(0,now-previous);previous=now;
      if(wait>0)wait-=elapsed;
      else {
        const next=Math.floor(time)+1;
        time=time===end?0:Math.min(next,time+elapsed/stepMs);
        draw();
        if(time===end&&!loop.checked)play(false);
        else if(Number.isInteger(time))wait=(time===end||time===0?950:320)/+rate.value;
      }
    }
    if(scene.render()&&!ready){
      ready=true;previous=now;wait=500;
      byId("replayView").classList.remove("loading");
    }
    animation=requestAnimationFrame(tick);
  }
  dialog.addEventListener("close",()=>{
    cancelAnimationFrame(animation);events.abort();resizeSection.disconnect();scene.dispose();
  },{once:true});
  mode(split);preset("iso");
  animation=requestAnimationFrame(tick);
}

export function replayPanel(){
  const file=input("replayFile"),status=byId("replayStatus");
  let current="",cached:Replay|undefined,loading=false;
  async function open(split:boolean,archive?:File){
    if(loading)return;
    const id=current;
    loading=true;
    for(const key of ["replayOpen","replayCompare","replayMovie"])btn(key).disabled=true;
    status.classList.remove("failed");status.hidden=false;
    status.textContent="Rebuilding accepted shapes in OpenCASCADE…";
    try{
      const data=archive?await request<Replay>("cfd/opt-open",archive):cached??await request<Replay>("cfd/opt-replay",{id});
      if(!archive&&current===id)cached=data;
      showReplay(data,split);
      status.hidden=true;
    }catch(e){status.classList.add("failed");status.textContent=String(e);}
    finally{
      loading=false;
      for(const key of ["replayOpen","replayCompare","replayMovie"])btn(key).disabled=false;
    }
  }
  btn("replayMovie").onclick=()=>void open(false);
  btn("replayCompare").onclick=()=>void open(true);
  btn("replayOpen").onclick=()=>file.click();
  file.onchange=()=>{
    const archive=file.files?.[0];file.value="";
    if(archive)void open(false,archive);
  };
  return (id:string)=>{
    if(current!==id){cached=undefined;current=id;status.hidden=true;}
    byId("replayActions").hidden=!id;
  };
}
