import {prefixes} from "./pointLabels";
import {byId,canX,canY,pointName,request} from "./model";
import type {Settings} from "./flow";
import {colors,continuity,type Profiles,type Anchor} from "./profiles";
import type {Wings} from "./wings";
import {replayPanel} from "./replay";

const guides=["crown","keel","width","maxWidth"] as const;
const label={crown:"Crown",keel:"Keel",width:"Half-breadth",maxWidth:"Max width height"};
type Axis="x"|"y"|"baseZ"|"tanL"|"tanR"|"curvL"|"curvR";
type Variable={guide:typeof guides[number];point:number;axis:Axis};
const varId=(guide:string,i:number,ax:string)=>"opt-"+guide+"-"+i+(ax==="y"?"":"-"+ax);
const angle=(ax:Axis)=>ax.startsWith("tan");
const curvature=(ax:Axis)=>ax.startsWith("curv");
const linked=(p:Anchor,ax:Axis)=>continuity(p)>=(angle(ax)?1:2);
function variableName(guide:string,ax:Axis,p?:Anchor){
  if(ax==="x")return "X";
  if(ax==="baseZ")return "Base Z";
  if(ax==="y")return guide==="width"?"Y":"Z";
  return (angle(ax)?"θ":"κ")+(p&&linked(p,ax)?"":ax.slice(-1));
}
function available(d:Profiles,key:Variable["guide"],i:number,ax:Axis){
  const pts=d[key],p=pts[i];
  if(ax==="baseZ")return key==="crown"&&i===pts.length-1&&
    [d.crown,d.keel,...(d.maxWidth&&!d.autoWidth?[d.maxWidth]:[])].every(line=>
      canY(line.at(-1)!.motion)&&!line.at(-1)!.piece&&!line.at(-2)?.piece);
  if(p.motion==="fixed"||pts[i-1]?.piece||p.piece)return false;
  if(ax==="x"||ax==="y"){
    if(i===0||i===pts.length-1)return false;
    if(ax==="x")return canX(p.motion);
    if(!canY(p.motion))return false;
    for(const step of [1,-1])for(let j=i+step;pts[j]?.motion===(step===1?"previous":"next");j+=step){
      if(j===0||j===pts.length-1||pts[j].piece||pts[j-1].piece)return false;
    }
    return true;
  }
  if(curvature(ax)&&p.radiusFixed)return false;
  if(!i){
    if(ax!=="curvR"||key==="keel")return false;
    const bottom=d.keel[0];
    return key!=="crown"||!(bottom.radiusFixed||bottom.motion==="fixed"||bottom.piece);
  }
  if(i===pts.length-1)return ax.endsWith("L");
  if(curvature(ax)&&continuity(p)===3&&(!p.adapt||p.adapt==="both"))return false;
  return !linked(p,ax)||ax.endsWith(p.adapt==="right"?"L":"R");
}
const fields=["Mach","Alpha","Beta","Area","Size","Volume","Step","Travel","XScale","BaseScale","AngleStep","AngleTravel","CurvatureStep","CurvatureTravel","Cycles","Direct","Adjoint","Cfl",
  "Mach2","Alpha2","Beta2","Weight","Start","Stop","Width","Height","FineSize","Temperature","Pressure","MinLift","Layers","Growth","Height1","GapMin","GapMax"] as const;
const options=["Multi","Protect","Lift","Lifting","Verify","Hybrid","Angles","Curvatures","GapRange"] as const;
type Setup={values:Record<typeof fields[number],number>;half:boolean;check:boolean;selected:string[];physics:string;options:Record<string,boolean>};
type Condition={mach:number;alpha:number;beta:number;weight:number;value:number;cl:number;pressureDrag?:number;frictionDrag?:number};
type Step={gaps:number[];tailGaps?:number[];base:{width:number;height:number};g3Error:number;step:number;cd:number;cl:number;volume:number;directRMS:number;gradient?:number[];adjointRMS?:number;liftRMS?:number;conditions:Condition[]};
type Study={bestGuides?:Partial<Profiles>;state:string;phase:string;elapsed:number;history:Step[];initial:number[];values:number[];cells:number;
  input:{variables:Variable[];physics:string;lifting:boolean};check?:{central:number;adjoint:number};
  verification?:{passed:boolean;initial:number;final:number;size:number;remeshed?:boolean};prisms:number;junctionNodes:number;directionModel:string;trials:{reason:string}[]};
const input=(name:string)=>byId<HTMLInputElement>("opt"+name);
const button=(name:string)=>byId<HTMLButtonElement>("opt"+name);
const value=(name:string)=>input(name).valueAsNumber;
const note=(id:string,message:string)=>{
  const el=byId("opt"+id);el.textContent=message;el.hidden=!message;
};

export function optimizationPanel(state:{profile:Profiles|null;mesh:Settings;wings:Wings},edit:(fn:()=>void)=>void,
                                  download:(ext:string,data:Uint8Array,name:string)=>void,redraw:()=>void) {
  const panel=byId<HTMLFormElement>("optPanel"),setup=byId<HTMLFieldSetElement>("optSetup");
  const points=byId("optPoints"),half=input("Half");
  const physics=byId<HTMLSelectElement>("optPhysics");
  const replay=replayPanel();
  const signature=(lifting=report?.input.lifting)=>state.profile?JSON.stringify({...state.profile,
    params:{...state.profile.params,stationX:0},wings:lifting?state.wings:undefined}):"";
  let profile:Profiles|null=null,base="",applied="",busy=false,id="",report:Study|undefined;
  const boxes=()=>Array.from(points.querySelectorAll<HTMLInputElement>("input")).filter(b=>!b.disabled);
  function selection():Variable[] {
    return boxes().filter(b=>b.checked).map(b=>({guide:b.dataset.guide as Variable["guide"],point:Number(b.value),axis:b.dataset.axis as Variable["axis"]}));
  }
  function controls() {
    byId("tailGroup").inert=byId("payloadGroup").inert=busy;
    byId<HTMLButtonElement>("sectionPlace").disabled=busy||!state.profile||(state.profile.payloadSpheres?.length??0)>=256;
    const t=state.profile?.tailstrike;
    note("Tail",t?.enabled?"Tailstrike active · "+t.pitch+"° pitch and "+t.bank+"° bank with "+t.bankPitch+"° pitch":"");
    const n=selection().length;
    const parts=Object.entries(state.wings).filter(([,w])=>w.enabled).map(([k])=>k);
    const lifting=input("Lifting").checked;
    button("Run").disabled=busy||!n||lifting&&!parts.length;
    note("Aircraft",lifting?(parts.length?"Fixed lifting surfaces · "+parts.join(", "):"Enable a surface in Wings & tails first."):"");
    note("Goal","Minimize "+(physics.value==="Euler"?"pressure":"total")+" drag on the "+(lifting?"aircraft":"isolated fuselage")+
      " by moving the selected fuselage guides.");
    button("Run").hidden=busy;
    button("Cancel").hidden=!busy;
    button("Cancel").disabled=!id||report?.state==="cancelling";
    byId("optTools").hidden=busy||!report;
    replay(!busy&&report&&report.history.length>=2?id:"");
    button("Apply").hidden=report?.state!=="complete"||report.history.length<2||report.verification?.passed===false;
    button("Apply").disabled=busy||signature()!==base;
    if(!busy) note("Hint",state.profile?n+" variables selected. X, Y and Z in metres. θ is tangent angle (°), κ is curvature (m⁻¹). L and R indicate independent sides. Linked values move together.":"Choose a guide-based fuselage preset to optimize.");
    const changed=!busy&&!button("Apply").hidden&&button("Apply").disabled;
    note("Note",changed?(applied===signature()?"Best shape applied. Undo restores the previous shape.":
      "The loft changed. Restore the original shape or start another study."):
      !busy&&report?"Save the ZIP before starting another study.":"");
  }
  function refresh() {
    input("Labels").checked=byId<HTMLInputElement>("pointLabels").checked;
    if(busy) return;
    const p=state.profile,keep=p===profile?new Set(boxes().filter(b=>!b.checked).map(b=>b.id)):new Set<string>();
    profile=p;
    points.replaceChildren();
    if(p) for(const guide of guides) {
      if(guide==="maxWidth"&&(!p.maxWidth||p.autoWidth))continue;
      const group=document.createElement("section"),title=document.createElement("strong");
      title.textContent=prefixes[guide]+" · "+label[guide];title.style.color=colors[guide];group.append(title);
      const pts=p[guide];
      const axes:Axis[]=["x","y","baseZ"];
      if(input("Angles").checked)axes.push("tanL","tanR");
      if(input("Curvatures").checked)axes.push("curvL","curvR");
      for(let i=0;i<pts.length;i++){
        const row=document.createElement("div"),name=document.createElement("b");
        name.textContent=pointName(i);name.style.color=colors[guide];row.append(name);
        for(const axis of axes){
          if(!available(p,guide,i,axis))continue;
          const control=document.createElement("label"),b=document.createElement("input"),coord=document.createElement("small");
          const dir=variableName(guide,axis,pts[i]),v=axis==="baseZ"?(p.crown.at(-1)!.y+p.keel.at(-1)!.y)/2:pts[i][axis];
          b.type="checkbox";b.id=varId(guide,i,axis);b.dataset.guide=guide;b.dataset.axis=axis;b.value=String(i+1);
          b.checked=!keep.has(b.id);
          coord.textContent=String(+v.toFixed(curvature(axis)?4:2));
          control.title=label[guide]+" · "+pointName(i)+" "+dir+" = "+v+(angle(axis)?"°":curvature(axis)?" m⁻¹":" m");
          b.setAttribute("aria-label",control.title);control.append(b,dir,coord);row.append(control);
        }
        if(row.childElementCount>1)group.append(row);
      }
      points.append(group);
    }
    controls();
  }
  points.onchange=controls;
  for(const name of ["All","None"]) button(name).onclick=()=>{for(const b of boxes()) b.checked=name==="All";controls();};
  function symmetry() {
    const viscous=physics.value!=="Euler";
    const hybrid=input("Hybrid").checked;
    byId("optCflRow").hidden=input("Cfl").disabled=hybrid;
    note("ViscousNote",hybrid?"Euler supplies approximate directions. Full-model RANS checks both probe shapes and every trial.":
      "Full-model continuous RANS adjoint with frozen viscosity. A two-sided flow check tests the first direction.");
    for(const [name,on] of [["Air",viscous],["Second",input("Multi").checked],["Fine",input("Verify").checked],
      ["AngleFields",input("Angles").checked],["CurvatureFields",input("Curvatures").checked],
      ["GapFields",input("GapRange").checked],["Limits",input("Protect").checked],["LiftFields",input("Lift").checked]] as const) {
      const el=byId<HTMLFieldSetElement>("opt"+name);
      el.disabled=el.hidden=!on;
    }
    input("Check").disabled=viscous;
    if(viscous)input("Check").checked=true;
    const slip=value("Beta")!==0||input("Multi").checked&&value("Beta2")!==0;
    half.disabled=slip||viscous;
    if(half.disabled) half.checked=false;
    byId("optSlip").hidden=!slip;
    byId("optHalfRans").hidden=!viscous;
    button("HalfEuler").hidden=slip;
    controls();
  }
  button("HalfEuler").onclick=()=>{
    physics.value="Euler";
    half.checked=true;
    symmetry();
  };
  input("Beta").oninput=input("Beta2").oninput=physics.onchange=symmetry;
  for(const name of options)input(name).onchange=()=>{
    if(name==="Angles"||name==="Curvatures")refresh();
    symmetry();
  };
  button("Choose").onclick=()=>byId("optHint").scrollIntoView({block:"center"});
  button("Payload").onclick=()=>document.querySelector<HTMLButtonElement>('[data-panel="payload"]')!.click();
  input("Labels").onchange=()=>{
    const el=byId<HTMLInputElement>("pointLabels");
    el.checked=input("Labels").checked;el.dispatchEvent(new Event("input"));
  };
  button("Copy").onclick=()=>{
    const {size,symmetry:useHalf,xcalibre:f}=state.mesh;
    input("Size").valueAsNumber=size;half.checked=useHalf;
    input("Mach").valueAsNumber=f.mach;input("Alpha").valueAsNumber=f.alpha;input("Beta").valueAsNumber=f.beta;
    input("Temperature").valueAsNumber=f.temperature;input("Pressure").valueAsNumber=f.pressure;
    symmetry();
  };
  function row(table:HTMLElement,...cells:string[]) {
    const tr=document.createElement("tr");
    for(const v of cells){const td=document.createElement("td");td.textContent=v;tr.append(td);}
    table.append(tr);
  }
  function show(r:Study) {
    report=r;
    busy=["running","cancelling"].includes(r.state);
    setup.disabled=busy;
    const first=r.history[0],last=r.history.at(-1),steps=byId("optSteps"),deltas=byId("optDelta");
    byId("optStatus").classList.toggle("failed",r.state==="failed");
    note("Status",(r.state==="cancelling"?"Stopping solver":r.phase)+" · "+r.elapsed+" s");
    byId("optResults").hidden=!last;
    if(last) {
      byId("optGrid").textContent=r.cells.toLocaleString("en-US")+" cells";
      byId("optChange").textContent="Drag "+((last.cd/first.cd-1)*100).toFixed(2)+"%";
      steps.replaceChildren();deltas.replaceChildren();
      note("Geometry","Fixed base · "+(last.base.width*1000).toFixed(2)+" × "+(last.base.height*1000).toFixed(2)+" mm"+
        (last.gaps?.length?"\nNearest sphere "+(last.gaps.indexOf(Math.min(...last.gaps))+1)+" · "+(Math.min(...last.gaps)*1000).toFixed(2)+" mm clear":"")+
        (last.tailGaps?.length?"\nTailstrike · pitch / banked\n"+last.tailGaps.map(v=>(v*1000).toFixed(2)+" mm").join(" / "):""));
      for(const s of r.history) row(steps,s.step?String(s.step):"Base",s.cd.toFixed(6),s.cl.toFixed(4),s.volume.toFixed(2),s.directRMS.toExponential(1));
      const components=[r.input.physics+" flow · "+r.directionModel+" adjoint · "+r.junctionNodes+" junction nodes · "+r.prisms+" prisms"];
      for(const s of r.history)for(const c of s.conditions){
        components.push("Step "+s.step+" · Mach "+c.mach+" · α "+c.alpha+"° · β "+c.beta+"° · "+(c.weight*100).toFixed(1)+"%",
          "CD "+c.value.toFixed(6)+" · CL "+c.cl.toFixed(5));
        if(c.frictionDrag!==undefined)components.push("Pressure "+c.pressureDrag?.toFixed(6)+" · Friction "+c.frictionDrag.toFixed(6));
      }
      if(r.input.physics!=="Euler"&&last.conditions.some(c=>!c.frictionDrag))components.push("Friction is unresolved at the reported precision. Check the wall mesh.");
      if(r.trials.length)components.push("Rejected trials · "+r.trials.map(t=>t.reason).join(", "));
      note("Breakdown",components.join("\n"));
      const v=r.verification;
      note("VerifyResult",v?(v.remeshed?"Independent finer grids":"Finer grid")+" · "+v.size+" m · "+(v.passed?"confirmed":"inconclusive")+" · "+
        v.initial.toFixed(6)+" → "+v.final.toFixed(6)+" ("+((v.final/v.initial-1)*100).toFixed(2)+"%)":"");
      byId("optVerifyResult").classList.toggle("failed",v?.passed===false);
      const adj=r.history.findLast(s=>s.gradient);
      r.input.variables.forEach(({guide,point,axis="y"},i)=>{
        const units=angle(axis)?"°":curvature(axis)?" m⁻¹":" mm";
        const delta=(r.values[i]-r.initial[i])*(units===" mm"?1000:1);
        row(deltas,label[guide]+" "+pointName(point-1)+" "+variableName(guide,axis,r.bestGuides?.[guide]?.[point-1]),
          delta.toFixed(curvature(axis)?5:3)+units,adj?.gradient?.[i].toPrecision(4)??"—");
      });
      const details=[];
      if(adj?.adjointRMS!==undefined)details.push("Adjoint RMS at step "+adj.step+" · "+adj.adjointRMS.toExponential(2));
      if(adj?.liftRMS!==undefined)details.push("Lift adjoint RMS · "+adj.liftRMS.toExponential(2));
      if(r.check){
        details.push("First directional slope\nAdjoint "+r.check.adjoint.toPrecision(4)+" · Flow "+r.check.central.toPrecision(4));
        const ratio=r.check.adjoint/r.check.central;
        if(ratio>0&&(ratio>2||ratio<.5))details.push("Slope magnitudes differ by more than 2×. Treat the adjoint as directional only.");
      }
      note("Slope",details.join("\n"));
    }
    if(!busy){refresh();redraw();}else controls();
  }
  async function poll() {
    try {
      show(await request<Study>("cfd/opt-status",{id}));
      if(busy) window.setTimeout(poll,1300);
    } catch(e) {
      if(e instanceof TypeError) {
        note("Status","Waiting for the Julia server…");window.setTimeout(poll,3000);return;
      }
      note("Status",String(e));setup.disabled=busy=false;report=undefined;refresh();
    }
  }
  panel.onsubmit=async e=>{
    e.preventDefault();
    if(busy||!state.profile)return;
    const variables=selection();
    if(!variables.length||value("Travel")<value("Step")||!(value("Size")>0)){
      note("Status",!variables.length?"Select design points.":value("Travel")<value("Step")?
        "Total travel must be at least one step.":"Use a positive wall size.");return;
    }
    for(const [enabled,step,travel,name] of [["Angles","AngleStep","AngleTravel","Angle"],["Curvatures","CurvatureStep","CurvatureTravel","Curvature"]] as const){
      if(input(enabled).checked&&value(step)>value(travel)){
        note("Status",name+" travel must be at least one step.");return;
      }
    }
    const derivatives={
      ...(input("Angles").checked?{angleStep:value("AngleStep"),angleTravel:value("AngleTravel")} : {}),
      ...(input("Curvatures").checked?{curvatureStep:value("CurvatureStep"),curvatureTravel:value("CurvatureTravel")} : {})
    };
    if(input("GapRange").checked){
      if(!state.profile.payloadSpheres?.length){note("Status","Add a payload sphere before limiting clearance.");return;}
      if(value("GapMax")<=value("GapMin")){note("Status","Maximum clearance must exceed the minimum.");return;}
    }
    const gapLimits=input("GapRange").checked?{minGap:value("GapMin")/1000,maxGap:value("GapMax")/1000}:{};
    const optimization={...derivatives,...gapLimits,variables,tailstrike:state.profile.tailstrike??null,spheres:state.profile.payloadSpheres??[],xScale:value("XScale"),baseScale:value("BaseScale"),mach:value("Mach"),alpha:value("Alpha"),beta:value("Beta"),area:value("Area"),
      step:value("Step"),travel:value("Travel"),minVolume:value("Volume"),cycles:value("Cycles"),
      direct:value("Direct"),adjoint:value("Adjoint"),check:input("Check").checked,physics:physics.value,
      lifting:input("Lifting").checked,pressure:value("Pressure"),temperature:value("Temperature"),
      hybrid:input("Hybrid").checked,adjointCfl:input("Hybrid").checked?2:value("Cfl"),
      minLift:input("Lift").checked?value("MinLift"):null,verify:input("Verify").checked,fineSize:value("FineSize"),
      multipoint:input("Multi").checked,secondWeight:value("Weight"),second:{mach:value("Mach2"),alpha:value("Alpha2"),beta:value("Beta2")},
      protect:input("Protect").checked,start:value("Start"),stop:value("Stop"),width:value("Width"),height:value("Height"),
      layers:physics.value==="Euler"?0:value("Layers"),firstHeight:value("Height1")/1000,growth:value("Growth")};
    const payload={...state.profile,wings:state.wings,box:state.mesh.box,size:value("Size"),symmetry:half.checked,optimization};
    const key=signature(optimization.lifting);
    setup.disabled=busy=true;controls();button("Cancel").disabled=true;
    byId("optStatus").classList.remove("failed");
    note("Status","Starting SU2 study…");
    try {
      const next=await request<{id:string}>("cfd/optimize",payload);
      id=next.id;base=key;applied="";report=undefined;byId("optResults").hidden=true;
      controls();void poll();
    } catch(e) {
      note("Status",String(e));setup.disabled=busy=false;refresh();
    }
  };
  button("Cancel").onclick=async()=>{
    button("Cancel").disabled=true;
    try{await request("cfd/opt-cancel",{id});}
    catch(e){note("Status",String(e));button("Cancel").disabled=false;}
  };
  button("Save").onclick=async()=>{
    button("Save").disabled=true;
    try{download("zip",(await request<{file:Uint8Array}>("cfd/opt-download",{id})).file,"Fuselator-adjoint");}
    catch(e){note("Status",String(e));}
    finally{button("Save").disabled=false;}
  };
  button("Apply").onclick=()=>{
    const r=report,p=state.profile;
    if(!p||r?.state!=="complete"||signature()!==base||r.history.length<2||r.verification?.passed===false)return;
    if(!r.bestGuides)return;
    edit(()=>Object.assign(p,structuredClone(r.bestGuides)));
    applied=signature();controls();
  };
  function snapshot():Setup {
    if(!busy)refresh();
    return {values:Object.fromEntries(fields.map(k=>[k,value(k)])) as Setup["values"],
      physics:physics.value,options:Object.fromEntries(options.map(k=>[k,input(k).checked])),
      half:half.checked,check:input("Check").checked,selected:boxes().filter(b=>b.checked).map(b=>b.id)};
  }
  function restore(saved?:Setup) {
    if(busy||!saved)return;
    input("BaseScale").value=input("XScale").value="1";
    input("GapMin").value="10";input("GapMax").value="16";
    for(const k of fields) if(Number.isFinite(saved.values?.[k]))input(k).valueAsNumber=saved.values[k];
    physics.value=["SA","SST"].includes(saved.physics)?saved.physics:"Euler";
    for(const k of options)input(k).checked=saved.options?.[k]===true;
    half.checked=saved.half===true;input("Check").checked=saved.check!==false;
    symmetry();refresh();
    if(Array.isArray(saved.selected))for(const b of boxes())b.checked=saved.selected.includes(b.id);
    controls();
  }
  // Solver projects contain the dimensional Julia inputs. The studio uses
  // millimetres for the first layer and zero-based control IDs.
  function loadCase(raw:Record<string,unknown>) {
    if(busy||!Array.isArray(raw.variables))return;
    const saved=snapshot(),v=saved.values;
    const second=raw.second as Record<string,unknown>|undefined;
    const numbers={Size:state.mesh.size,Mach:raw.mach,Alpha:raw.alpha,Beta:raw.beta,Area:raw.area,Volume:raw.minVolume,
      AngleStep:raw.angleStep??1,AngleTravel:raw.angleTravel??8,CurvatureStep:raw.curvatureStep??.01,CurvatureTravel:raw.curvatureTravel??.08,
      Step:raw.step,Travel:raw.travel,XScale:raw.xScale??1,BaseScale:raw.baseScale??1,Cycles:raw.cycles,Direct:raw.direct,Adjoint:raw.adjoint,
      Temperature:raw.temperature??288.15,Pressure:raw.pressure??101325,Layers:raw.layers??0,Growth:raw.growth,
      Height1:typeof raw.firstHeight==="number"?raw.firstHeight*1000:undefined,Cfl:raw.adjointCfl??2,
      Mach2:second?.mach,Alpha2:second?.alpha,Beta2:second?.beta,Weight:raw.secondWeight,MinLift:raw.minLift,
      GapMin:typeof raw.minGap==="number"?raw.minGap*1000:10,GapMax:typeof raw.maxGap==="number"?raw.maxGap*1000:16,
      Start:raw.start,Stop:raw.stop,Width:raw.width,Height:raw.height,FineSize:raw.fineSize};
    for(const k of fields){const n=numbers[k];if(typeof n==="number"&&Number.isFinite(n))v[k]=n;}
    saved.selected=raw.variables.filter(q=>guides.includes(q?.guide)&&Number.isInteger(q.point))
      .map(q=>varId(q.guide,q.point-1,q.axis??"y"));
    saved.physics=typeof raw.physics==="string"?raw.physics:"Euler";
    saved.half=state.mesh.symmetry;saved.check=raw.check===true;
    saved.options={Angles:raw.variables.some(q=>q.axis?.startsWith("tan")),Curvatures:raw.variables.some(q=>q.axis?.startsWith("curv")),Lift:typeof raw.minLift==="number",Lifting:raw.lifting===true,Multi:raw.multipoint===true,
      GapRange:typeof raw.minGap==="number"&&typeof raw.maxGap==="number",Protect:raw.protect===true,Verify:raw.verify===true,Hybrid:raw.hybrid===true};
    restore(saved);
  }
  return {refresh,snapshot,restore,loadCase};
}
