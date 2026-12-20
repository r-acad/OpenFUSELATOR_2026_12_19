import "./style.css";
import {cfdPanel} from "./cfd";
import {defaultWings,readWings,wingPanel,type Wings} from "./wings";
import {drawingSheet} from "./technical";
import {dockDrawings,drawingState,restoreDrawings} from "./drawing";
import {alignPoints,canX,canY,canMoveCenter,canDeleteControl,fine,linked,removePoint,validMotion} from "./model";
import {lengthEditor} from "./lengthEditor";
import {openStudy,saveStudy} from "./files";
import {constrain,normalizeEnds} from "./profiles";
import {
  createIcons, Activity, Waves, Box, ChevronDown, ChevronLeft, ChevronRight, Circle, CircleQuestionMark, Download,
  FileJson, Folder, FolderOpen, Grid3x3, Layers2, Maximize, Minimize, Minus, Network,
  Pencil, Plus, Redo2, RotateCcw, Save, Scan, SlidersHorizontal, Trash2, Undo2, Volume2, VolumeX, X,
} from "./vendor/icons.js";
import {byId,clamp,initial,limits,pointName,request,round,type Control,type Design,type MeshResult,type MeshBudget,type Surface} from "./model";
import {crossSection,editor} from "./editor";
import {viewer} from "./viewer";
import {readReference,type Reference} from "./reference";
import {referencePanel} from "./external";
import type {Dragger} from "./draggers";
import {activeGreen,halfChord} from "./airframe";
import {designer} from "./designer";
import {spherePanel,readSpheres,sphereIndex,sphereVisible} from "./payload";
import {readTailstrike,tailPanel,visibleTail} from "./tailstrike";
import {stationSnap} from "./stationSnap";
import {optimizationPanel} from "./optimize";
import {emptyLayout,readLayout,type Layout} from "./airframe";
import {layoutEditor} from "./layout";
import {emptyCabin,readCabin,type Cabin} from "./cabin";
import {cabinEditor} from "./cabinEditor";
import {emptyOutfit,readOutfit,createItem,type Outfit} from "./outfit";
import {defaultAft,panelsFor,snapHinges} from "./aft";
import type {DrawStructure} from "./layout";
import {boxBounds,defaults,dimensions,flowKeys,meshSettings,type Settings} from "./flow";
import {domain,keys as guideKeys,preset,syncWidthGuide,type Profiles,type ProfileState} from "./profiles";

const icons={Activity,Waves,Box, ChevronDown, ChevronLeft, ChevronRight, Circle, CircleHelp:CircleQuestionMark, Download,
  FileJson, Folder, FolderOpen, Grid3x3, Layers2, Maximize, Minimize, Minus, Network, Pencil,
  Plus, Redo2, RotateCcw, Save, Scan, SlidersHorizontal, Trash2, Undo2, Volume2, VolumeX, X};
const input=(id:string)=>byId<HTMLInputElement>(id);
const button=(id:string)=>byId<HTMLButtonElement>(id);
const dialog=(id:string)=>byId<HTMLDialogElement>(id);
const text=(id:string,value:string)=>byId(id).textContent=value;
const number=(n:number)=>n.toLocaleString("en-US");
const state:ProfileState & {design:Design;index:number;name:string;ground:number;activeDeck:number;layout:Layout;cabin:Cabin;outfit:Outfit;mesh:Settings;wings:Wings}={
  wings:defaultWings(),
  ground:-3.5,activeDeck:0,layout:emptyLayout(),cabin:emptyCabin(),outfit:emptyOutfit(),mesh:defaults(),
  design:initial(),index:4,name:"Single-aisle",profile:preset("transport"),key:"crown",anchor:1,station:2
};
const payload=()=>({...(state.profile??state.design),wings:state.wings});
const selected=()=>state.design.points[state.index];
const keys = ["x","y","z","w","r"] as const;
type Snapshot={json:string;ref:Reference[];refIndex:number};
const past:Snapshot[]=[], future:Snapshot[]=[],historyLimit=5;
let pending:Snapshot|undefined, version=0, timer=0, running=false, valid=false, activeJob=false;
let latestSurface:Surface|undefined;
let result:MeshResult|undefined;
let panel="shape",meshRevision=0;
let budgetTimer=0,budgetRevision=0;
let openExample=new URLSearchParams(location.search).get("demo");
const cfd=cfdPanel({error,download,name:()=>state.name,generate:generateMesh,solver:()=>state.mesh.solver,
  enabled:()=>state.mesh.domain==="external"&&state.mesh.packCase,caseId:()=>result?.caseId});
function error(message:string) {
  byId("error").querySelector("span")!.textContent=message;
  byId("error").hidden=!message;
}
byId("error").querySelector("button")!.onclick=()=>error("");
function connection(online:boolean) {
  byId("connection").className=online?"online":"offline";
  text("status",online?"Julia connected":"Julia offline");
}
function busy(message="") {
  text("progress",message);
  byId("busy").hidden=!message;
}
function updateButtons() {
  button("undo").disabled=!past.length;
  text("undoCount",String(past.length));
  button("undo").title="Undo last edit (Ctrl+Z) · "+past.length+" of "+historyLimit+" available";
  button("redo").disabled=!future.length;
  button("fileDrawing").disabled=button("drawingSheet").disabled=!valid;
  button("step").disabled=button("solidcraft").disabled=button("fileSolidcraft").disabled=!valid || activeJob;
  button("aftStep").disabled=button("aftAssemblyStep").disabled=!valid||activeJob||!state.outfit.aft;
  button("stl").disabled=!valid || activeJob;
  button("generate").disabled=!valid || activeJob;
  button("buildMesh").disabled=!valid || activeJob;
  cfd.refresh();
  button("msh").disabled=!result;
  button("xcExport").disabled=!result?.casefile;
  document.querySelector<HTMLButtonElement>('[data-mode="Mesh"]')!.disabled=!result;
}

let view:ReturnType<typeof viewer>|undefined;
let pendingCamera:ReturnType<ReturnType<typeof viewer>["snapshot"]>|undefined;
try {
  view=viewer();
} catch (e) {
  console.error(e);
  error("The 3D view requires WebGL. Guide editing and exports are still available.");
}
const reference=referencePanel({show:(r,fit)=>view?.reference(r,fit,panel==="external"&&input("refOnly").checked),activate:()=>showPanel("external"),
  busy,error,download,record:fn=>{begin();try{fn();}finally{end();}}});
const interior=layoutEditor(state,{begin,end,error,redraw:()=>{cabin.refresh();redraw();},
  shiftDeck:(deck,dz)=>{
    for(const d of state.cabin.doors) if(d.deck===deck) d.z+=dz;
    const a=state.outfit.aft;
    if(a?.deck===deck) {a.z+=dz;a.ramp.z+=dz;a.door.z+=dz;a.split+=dz;}
  },
  removeDeck:deck=>{
    const items:{deck:number}[]=[...state.cabin.doors,...state.cabin.blocks,...state.outfit.items,...state.outfit.hatches];
    if(state.outfit.pilot) items.push(state.outfit.pilot);
    if(state.outfit.aft) items.push(state.outfit.aft);
    if(items.some(item=>item.deck===deck)) {error("Remove seating, equipment, pilots and doors before deleting this deck.");return false;}
    for(const item of items) if(item.deck>deck) item.deck--;
    cabin.removedDeck(deck);
    return true;
  },
  model:(parts,selection)=>view?.structure(parts,selection,state.activeDeck,input("bulkTranslucent").checked),reveal:()=>view?.reveal()});
const cabin=cabinEditor(state,{begin,end,error,view,redraw:()=>redraw(),body:interior.body,refreshLayout:interior.refresh});
const lengthTool=lengthEditor(state,{active:()=>panel==="shape",body:interior.body,render:redraw,error,
  preview:(xs,body)=>view?.planes(xs,body),commit:draft=>{
    edit(()=>{
      Object.assign(state,draft);
      if(state.profile){
        state.anchor=Math.min(state.anchor,state.profile[state.key].length-1);
        state.station=Math.min(state.station,state.profile.sections.length-1);
      }else state.index=Math.min(state.index,state.design.points.length-1);
      interior.reset();cabin.reset();
    });
    restoreDrawings();view?.fitBody();
  }});
const drawStructure:DrawStructure=(...args)=>{interior.draw(...args);cabin.draw(...args);interior.overlay(...args);lengthTool.draw(...args);};
function moveGround(z:number){
  state.ground=round(clamp(z,-100,30));cabin.refresh();redraw();
}
input("groundZ").onchange=()=>{
  const z=input("groundZ").valueAsNumber;
  if(Number.isFinite(z)) {begin();moveGround(z);end();}else cabin.refresh();
};
const side=editor("side",state,select,begin,change,end,drawStructure,error,interior);
const topView=editor("top",state,select,begin,change,end,drawStructure,error,interior);
function editConstraint(fn:()=>void){begin();fn();end();render();}
const sphereTools=spherePanel(state,editConstraint,redraw);
const tailTools=tailPanel(state,editConstraint,redraw);
const advanced=designer(state,{begin,end,edit,change,error,drawStructure,payload:sphereTools,
  select:x=>{interior.inspect(x);view?.select(x);},overlay:ev=>view?.profiles(state.profile,ev)});
const snapStation=stationSnap(state,x=>state.profile?advanced.inspect(x,true):interior.moveSlice(x,true));
view?.tools.bind({begin,end,list:()=>{
  const list:Dragger[]=[],body=interior.body();
  if(panel==="external"){
    list.push(...reference.draggers());
    const z=state.ground;
    if(body&&input("showGround").checked)list.push({name:"Move ground vertically",label:"↕ GND",color:"#ffd36e",
      axis:2,point:[body.a+.28*(body.b-body.a),0,z],offset:[-10,20],move:dz=>moveGround(z+dz)});
    return list;
  }
  if(!body) return list;
  if(panel==="payload")list.push(...tailTools.handles());
  list.push(...lengthTool.draggers());
  const x=state.profile?.params.stationX??interior.inspection();
  if(x!=null) {
    const s=body.at(x);
    list.push({name:"Move inspection slice along X · Double-click to snap",activate:snapStation,label:"↔ X",color:"#ffd36e",axis:0,
      point:[x,s.y,(s.mid??s.z)+s.h],offset:[0,-22],previewOnly:true,move:dx=>state.profile?advanced.inspect(x+dx):interior.moveSlice(x+dx)});
  }
  if(input("showInterior").checked&&(panel==="structure"||input("translucent").checked)) {
    state.layout.floors.forEach((f,i)=>{
      if(panel!=="structure"&&i!==state.activeDeck) return;
      const z=f.z,x=clamp(f.start+.34*(f.end-f.start),body.a,body.b),s=body.at(x);
      list.push({name:"Move deck "+(i+1)+" vertically",label:"↕ D"+(i+1),axis:2,
        color:i===state.activeDeck?activeGreen:"#4cded2",point:[x,s.y-halfChord(s,z),z],
        offset:[-19,18],move:dz=>interior.moveDeck(i,z+dz)});
    });
  }
  const a=state.outfit.aft;
  if(panel==="aft"&&a&&a.deck===state.activeDeck&&input("showCabin").checked&&input("aftGuides").checked) {
    const {x,y,z,l,w,h,top,side}=a;
    for(const [key,axis,offset] of [["x",0,[-38,0]],["y",1,[0,35]],["z",2,[0,-35]]] as const){
      const start=a[key],label=key.toUpperCase();
      list.push({name:"Move payload along "+label,label,axis,point:[x+l/2,y,z+h/2],offset:[...offset],color:"#53e4ce",
        move:d=>{a[key]=clamp(round(start+d),-1000,1000);cabin.updateAft();}});
    }
    const handle=(key:"l"|"w"|"h"|"top"|"side",label:string,name:string,axis:Dragger["axis"],
      point:Dragger["point"],offset:Dragger["offset"])=>{
      const start=a[key],gap=key==="top"||key==="side";
      list.push({name,label,axis,point,offset,color:gap?"#ffdb6e":"#53e4ce",move:d=>{
        a[key]=clamp(round(start+d*(key==="w"?2:1)),gap?0:.05,gap?20:key==="l"?300:50);
        cabin.updateAft();
      }});
    };
    handle("l","L","Payload length",0,[x+l,y,z+h/2],[26,0]);
    handle("h","H","Payload height",2,[x+.32*l,y,z+h],[0,-25]);
    handle("w","W","Payload width",1,[x+.32*l,y+w/2,z+h/2],[-8,29]);
    handle("top","+H","Top clearance",2,[x+.72*l,y,z+h+top],[0,-25]);
    handle("side","+W","Side clearance",1,[x+.72*l,y+w/2+side,z+h/2],[0,29]);
  }
  return list;
}});
createIcons({icons});
function showPayload(){
  const p=state.profile,t=visibleTail(p);
  view?.payload(sphereVisible()?p?.payloadSpheres:[],sphereIndex());
  if(t&&p){const [a,b]=domain(p);view?.tailPlanes(t,a,b,Math.max(...p.width.map(q=>q.y)));}
  else view?.tailPlanes();
}
function redraw() {
  showPayload();
  view?.tools.invalidate();
  if(state.profile) advanced.redraw();
  else {side();topView();crossSection(selected().r);view?.select(interior.inspection()??selected().x);}
}
new ResizeObserver(()=>crossSection(selected().r)).observe(byId("circle"));
document.fonts.ready.then(redraw);
window.addEventListener("pagehide",dockDrawings);

const updateWings=wingPanel(state,fn=>{
  begin();fn();clearMesh();end();updateWings();view?.wings(state.wings);meshOptions();redraw();
});
button("wingMesh").onclick=()=>showPanel("mesh");
const optimization=optimizationPanel(state,edit,download,redraw);
function render() {
  sphereTools.refresh();tailTools.refresh();
  if(panel==="optimize") optimization.refresh();
  showPayload();
  updateWings();view?.wings(state.wings);
  const isAdvanced=!!state.profile;
  const switching=document.body.classList.contains("advanced")!==isAdvanced;
  if(switching) {
    dockDrawings();
    document.querySelector<HTMLButtonElement>(".view.max .expand")?.click();
    document.body.classList.toggle("advanced",isAdvanced);
    if(!isAdvanced)advanced.resetSection();
  }
  text("name",state.name);
  interior.refresh();
  cabin.refresh();
  lengthTool.refresh();
  meshOptions();
  if(isAdvanced) {
    advanced.render();
    if(switching) advanced.display();
    updateButtons();return;
  }
  const {design,index}=state;
  view?.profiles(null,undefined,design);
  const p=selected(), points=design.points;
  text("point",pointName(index)); text("name",state.name);
  for(const key of keys) {
    const el=input(key);
    el.value=String(fine(p[key]));
    const [min,max]=limits(design,index,key);
    el.min=String(fine(min)); el.max=String(fine(max));
    el.readOnly=min===max||(key==="x"?!canX(p.motion):key==="r"?!!p.fixedDiameter||!canY(p.motion):key==="w"?false:!canMoveCenter(p,key));
  }
  for(const [id,value] of [["weights",p.w],["radii",p.r]] as const) {
    const el=input(id);
    el.value=String(value);
    el.style.setProperty("--pct",100*(value-Number(el.min))/(Number(el.max)-Number(el.min))+"%");
  }
  input("degree").value=String(design.degree);
  input("radii").disabled=!!p.fixedDiameter||!canY(p.motion);
  input("sections").value=String(design.sections);
  button("prev").disabled=index===0; button("next").disabled=index===points.length-1;
  button("add").disabled=points.length>=24 || !points.some((p,i)=>i && p.x-points[i-1].x>=.09999);
  button("delete").disabled=!canDeleteControl(design,index);
  button("less").disabled=design.sections<=9; button("more").disabled=design.sections>=49;
  updateButtons(); redraw();
}
function select(i:number) {
  state.index=clamp(i,0,state.design.points.length-1);
  render();
}
// Imported vertex arrays are immutable and shared across snapshots.
const snapshot=():Snapshot=>({json:JSON.stringify(state),ref:reference.read(),refIndex:reference.active()});
function begin() {pending ??= snapshot();}
function end() {
  if(pending && (JSON.stringify(state)!==pending.json||reference.read()!==pending.ref)) {
    past.push(pending); if(past.length>historyLimit) past.shift();
    future.length=0;
  }
  pending=undefined;
  updateButtons();
}
function edit(fn:()=>void) { begin(); fn(); end(); change(); }
// Moving an inspection plane or an interior part leaves the external mesh valid.
function geometryKey() {
  const p=state.profile;
  return JSON.stringify([state.wings,p?{...p,payloadSpheres:undefined,tailstrike:undefined,params:{...p.params,stationX:0}}:state.design]);
}
function restore(from:Snapshot[],to:Snapshot[]) {
  if(!from.length || pending) return;
  const shape=geometryKey(),mesh=JSON.stringify(state.mesh);
  to.push(snapshot());
  const saved=from.pop()!;
  Object.assign(state,JSON.parse(saved.json));
  if(reference.read()!==saved.ref)reference.apply(saved.ref,saved.refIndex);
  interior.reset();
  if(shape!==geometryKey()) change();
  else {
    if(mesh!==JSON.stringify(state.mesh)) clearMesh();
    render();
  }
}
button("undo").onclick=()=>restore(past,future);
button("redo").onclick=()=>restore(future,past);

// Coalesce drags and never let a response from an earlier edit replace a newer one.
function change() {
  cabin.surface();
  if(!state.profile) alignPoints(state.design.points);
  const unsolved:string[]=[];
  if(state.profile)normalizeEnds(state.profile);
  if(state.profile) for(const k of guideKeys) {
    if(k==="maxWidth") {
      syncWidthGuide(state.profile);
      if(state.key===k)state.anchor=Math.min(state.anchor,state.profile[k].length-1);
      if(state.profile.autoWidth)continue;
    }
    for(const i of constrain(state.profile[k])) unsolved.push(k+" "+pointName(i));
  }
  byId("guideWarning").hidden=!unsolved.length;
  text("guideWarning",unsolved.length?"G3 unavailable · G2 retained at "+unsolved.join(", "):"");
  version++; valid=false;
  clearMesh();
  render();
  clearTimeout(timer);
  timer=window.setTimeout(refresh,85);
}
async function refresh() {
  if(running) return;
  running=true;
  const id=version;
  const slow=window.setTimeout(()=>busy("Building surface…"),350);
  try {
    const surface=await request<Surface>("preview",payload());
    if(version!==id) return;
    latestSurface=surface;connection(true); valid=true; error("");
    text("length",surface.length.toFixed(2)+" m");
    text("area",surface.area.toFixed(2)+" m²");
    text("volume",surface.volume.toFixed(2)+" m³");
    view?.surface(surface,state.profile?Math.min(state.profile.params.nx,21):state.design.sections);
    if(pendingCamera) {view?.restore(pendingCamera);pendingCamera=undefined;}
    cabin.surface(surface);
    if(openExample) {
      const demo=openExample;openExample=null;
      if(version===0&&!past.length&&panel==="shape"&&!pending) {
        if(demo==="cabin") {showPanel("cabin");button("cabExample").click();}
        if(demo==="cargo") {
          begin();
          state.layout.floors.push({start:5.5,end:27,z:-.70,thickness:.18},{start:3.1,end:5.5,z:-.04,thickness:.18});
          state.layout.frames.push(...[9,11,13,15,17,19].map(x=>({x,height:.14})));
          state.outfit.items.push(...[10,11.65,13.3,14.95,16.6].map(x=>createItem("AKH",0,x,0)),
            createItem("Toilet",0,6.8,-.72),createItem("Galley",0,6.8,.74));
          state.outfit.hatches.push({deck:0,x:19.95,side:-1,w:1.75,h:1.32,sill:0,open:true,length:3,angle:12});
          const aft=defaultAft(interior.body(),state.layout.floors[0],0);
          snapHinges(aft,panelsFor(surface,aft));
          aft.ramp.angle=-16;aft.door.angle=18;
          state.outfit.aft=aft;
          state.outfit.pilot={deck:1,x:4.15,y:-.5,cushion:.5,stature:1.75,pair:true};
          end();render();input("cabRoof").checked=false;showPanel("cargo");
        }
      }
    }
    if(panel==="mesh") meshOptions();
    if(!view) error("WebGL is unavailable. Use a WebGL-enabled browser to inspect the loft.");
  } catch(e) {
    if(version!==id) return;
    const offline=e instanceof TypeError;
    connection(!offline);
    for (const id of ["length","area","volume"]) text(id,"—");
    error(offline?"Cannot reach Julia. Retrying…":String((e as Error).message)+" Showing the last valid surface.");
    if(offline) timer=window.setTimeout(refresh,3500);
  } finally {
    clearTimeout(slow); running=false;
    if(!activeJob) busy();
    updateButtons();
    if(version!==id) {clearTimeout(timer); timer=window.setTimeout(refresh,35);}
  }
}

button("prev").onclick=()=>select(state.index-1);
button("next").onclick=()=>select(state.index+1);
for(const key of keys) {
  input(key).onchange=()=>{
    const el=input(key);
    if(!Number.isFinite(el.valueAsNumber)) return render();
    const [lo,hi]=limits(state.design,state.index,key);
    edit(()=>selected()[key]=fine(clamp(el.valueAsNumber,lo,hi)));
  };
}
for(const [id,key] of [["weights","w"],["radii","r"]] as const) {
  const el=input(id);
  el.oninput=()=>{begin(); selected()[key]=el.valueAsNumber; change();};
  el.onchange=end;
}
document.querySelectorAll<HTMLInputElement>("aside input[type=number]").forEach(el=>{
  el.onkeydown=e=>{if(e.key==="Enter") el.blur();};
});
input("degree").onchange=()=>edit(()=>state.design.degree=Number(input("degree").value));
const sections=(n:number)=>edit(()=>state.design.sections=clamp(Math.round(n),9,49));
input("sections").onchange=()=>sections(input("sections").valueAsNumber||state.design.sections);
button("less").onclick=()=>sections(state.design.sections-1);
button("more").onclick=()=>sections(state.design.sections+1);
button("add").onclick=()=>edit(()=>{
  const pts=state.design.points;
  const intervals=pts.slice(1).map((p,i)=>({i,dx:p.x-pts[i].x})).filter(s=>s.dx>=.09999);
  const {i}=intervals.sort((a,b)=>Math.abs(a.i-state.index)-Math.abs(b.i-state.index))[0];
  const p={...pts[i]};
  delete p.motion;delete p.alignAxis;delete p.alignSign;
  for(const k of keys) p[k]=round((pts[i][k]+pts[i+1][k])/2);
  pts.splice(i+1,0,p); state.index=i+1;
});
button("delete").onclick=()=>edit(()=>{
  removePoint(state.design.points,state.index);
  state.index=Math.min(state.index,state.design.points.length-1);
});

function closeMenus() {
  document.querySelectorAll<HTMLElement>(".menu").forEach(m=>m.hidden=true);
}
document.addEventListener("click",event=>{
  if((event.target as Element).closest("#layers,.projection")) return;
  const trigger=(event.target as Element).closest<HTMLElement>("[data-menu]");
  const menu=trigger && byId(trigger.dataset.menu!);
  const open=menu?.hidden; closeMenus();
  if(menu && open) menu.hidden=false;
});
document.querySelectorAll<HTMLButtonElement>(".expand").forEach(b=>b.onclick=()=>{
  const max=b.closest(".view")!.classList.toggle("max");
  document.querySelector(".views")!.classList.toggle("max",max);
  b.title=max?"Restore views":"Maximize view";
  b.innerHTML=max?'<i data-lucide="minimize"></i>':'<i data-lucide="maximize"></i>';
  createIcons({icons,root:b});
});
document.querySelectorAll<HTMLButtonElement>(".close").forEach(b=>b.onclick=()=>b.closest("dialog")!.close());
button("help").onclick=()=>dialog("helpDialog").showModal();
document.addEventListener("keydown",e=>{
  if(document.querySelector("dialog[open]")) return;
  if(e.key==="Escape") {
    if(document.querySelector(".menu:not([hidden])")) closeMenus();
    else document.querySelector<HTMLButtonElement>(".view.max .expand")?.click();
  }
  if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&["s","o"].includes(e.key.toLowerCase())){
    e.preventDefault();
    if(e.target instanceof HTMLInputElement)e.target.blur();
    button(e.key.toLowerCase()==="s"?"saveStudio":"loadStudio").click();return;
  }
  if(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==="z") {
    e.preventDefault(); button(e.shiftKey?"redo":"undo").click();
  } else if(e.key.toLowerCase()==="f" && !e.ctrlKey && !e.metaKey) button("fit").click();
});
function loadPreset(id:"transport"|"bizjet"|"cargo"|"circular") {
  begin();
  pendingCamera=undefined;
  reference.apply();cabin.setSlides(false);
  const profile=id==="circular"?null:preset(id);
  const name={transport:"Single-aisle",bizjet:"Business jet",cargo:"Tactical cargo",circular:"Fuselage 01"}[id];
  interior.reset();cabin.reset();
  edit(()=>Object.assign(state,{design:initial(),index:4,name,profile,key:"crown",anchor:1,station:id==="bizjet"?1:2,
    wings:profile?defaultWings(...domain(profile)):defaultWings(0,12),
    ground:profile?-3.5:-2.5,activeDeck:0,layout:emptyLayout(),cabin:emptyCabin(),outfit:emptyOutfit(),mesh:defaults(profile ? .42 : .24)}));
  showPanel("shape");input("translucent").checked=false;input("translucent").dispatchEvent(new Event("input"));
  lengthTool.restore();restoreDrawings();button("fit").click();
}
document.querySelectorAll<HTMLButtonElement>("[data-preset]").forEach(b=>b.onclick=()=>loadPreset(b.dataset.preset as Parameters<typeof loadPreset>[0]));
button("reset").onclick=()=>loadPreset(state.profile?"transport":"circular");
button("rename").onclick=()=>{
  input("newName").value=state.name;
  dialog("renameDialog").showModal(); input("newName").select();
};
byId("renameForm").onsubmit=e=>{
  e.preventDefault();
  begin();state.name=input("newName").value.trim()||state.name;end();
  text("name",state.name); dialog("renameDialog").close();
};
function download(ext:string,bytes:Uint8Array|string|Blob,name=state.name) {
  const blob=bytes instanceof Blob?bytes:new Blob([typeof bytes==="string"?bytes:new Uint8Array(bytes)]);
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);
  a.download=name.replace(/[^\w .-]/g,"_")+"."+ext;
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
const project=()=>({name:state.name,ground:state.ground,...payload(),layout:state.layout,cabin:state.cabin,outfit:state.outfit,mesh:state.mesh});
button("json").onclick=()=>download("json",JSON.stringify(project(),null,2));
button("save").onclick=()=>{
  const data=JSON.stringify(project(),null,2);
  return saveStudy(state.name,data,()=>download("json",data),error);
};
const switches=["wingContours","sphereSnap","showTail","pointLabels","lightBackground","sphereVisible","sectionSymmetry","refOnly","bulkTranslucent","linerInsetShow","cabRoof","showInterior","showCabin","translucent","isoLines","stations3d",
  "guides3d","polygon","equalAxes","comb2d","comb3d","combLog","cut","aftPayload","aftGuides","outlineBox"];
const sliders=["opacity","combDensity","combScale","kScale","cabVolume"];
function studioState() {
  const {activeDeck,key,anchor,station,index}=state;
  return {version:1,activeDeck,key,anchor,station,index,panel,refIndex:reference.active(),cutting:lengthTool.snapshot(),slides:cabin.slides(),inspection:interior.inspection(),camera:view?.snapshot(),drawings:drawingState(),
    optimization:optimization.snapshot(),
    services:document.querySelector('[data-cabin="services"]')?.classList.contains("selected"),
    options:Object.fromEntries([...switches.map(id=>[id,input(id).checked]),...sliders.map(id=>[id,input(id).valueAsNumber])])};
}
button("saveStudio").onclick=()=>{
  const {floors:decks,frames,bulkhead}=state.layout;
  let data:string;
  try {
    data=JSON.stringify({...project(),layout:{decks,frames,bulkhead},studio:studioState(),references:reference.read()});
    if(data.length>256*1024**2 || new Blob([data]).size>256*1024**2) throw Error();
  } catch {
    error("Studio exceeds 256 MiB. Remove large external models or import lighter meshes before saving.");
    return;
  }
  return saveStudy(state.name+".studio",data,()=>download("studio.json",data),error);
};
function restoreStudio(s?:ReturnType<typeof studioState>) {
  pendingCamera=s?.camera;lengthTool.restore(s?.cutting);
  optimization.restore(s?.optimization);
  if(!s) {restoreDrawings();return;}
  const next=["shape","structure","cabin","cargo","cockpit","aft","wings","mesh","optimize","external","sections","payload"].includes(s.panel)?s.panel:"shape";
  showPanel(next);
  cabin.setSlides(!!s.slides);
  if(!state.profile&&next==="structure"&&s.inspection!=null&&Number.isFinite(s.inspection)) interior.moveSlice(s.inspection);
  if(next==="cabin"&&s.services) document.querySelector<HTMLButtonElement>('[data-cabin="services"]')?.click();
  for(const id of sliders) {
    const v=s.options?.[id];if(!Number.isFinite(v)) continue;
    input(id).valueAsNumber=v;input(id).dispatchEvent(new Event("input"));
  }
  for(const id of switches) {
    const v=s.options?.[id];if(typeof v!=="boolean") continue;
    input(id).checked=v;
    if(id==="linerInsetShow") input(id).dispatchEvent(new Event("change"));
  }
  for(const id of ["pointLabels","lightBackground","showTail","translucent","stations3d"]) input(id).dispatchEvent(new Event("input"));
  for(const id of ["isoLines","showCabin","showInterior"]) input(id).dispatchEvent(new Event("change"));
  reference.refresh();advanced.display();meshOptions();restoreDrawings(s.drawings);
}
button("csv").onclick=()=>download("csv",advanced.csv());
button("fileDrawing").onclick=button("drawingSheet").onclick=()=>{
  if(!valid||!latestSurface)return;
  try {
    drawingSheet(latestSurface,state.layout,cabin.plan(),(state.profile?.sections??state.design.points).map(p=>p.x),state.name);
  } catch(e) {error((e as Error).message);}
};
button("obj").onclick=()=>download("obj",interior.obj(),state.name+"-interior");
button("loadStudio").onclick=button("load").onclick=()=>openStudy(loadFile,()=>input("file").click(),error);
input("file").onchange=async()=>{
  const file=input("file").files?.[0];
  if(!file) return;
  input("file").value="";
  await loadFile(file);
};
async function loadFile(file:File) {
  try {
    if(file.size>256*1024**2) throw new Error();
    const raw=JSON.parse(await file.text());
    const references=raw.references??(raw.reference?[raw.reference]:[]);
    if(!Array.isArray(references))throw new Error();
    const refs=references.map(readReference);
    const studio=raw.studio;
    if(studio!=null&&studio.version!==1) throw new Error();
    const layout=readLayout(raw.layout),mesh=meshSettings(raw.mesh);
    const wings=readWings(raw.wings,raw.crown?.[0]?.x??0,raw.crown?.at(-1)?.x??raw.points?.at(-1)?.x);
    const contents=readCabin(raw.cabin,layout.floors),outfit=readOutfit(raw.outfit,layout);
    const choice=(v:number,n:number,fallback=0)=>Number.isInteger(v)&&v>=0&&v<n?v:fallback;
    const loaded=()=>{
      state.wings=wings;
      openExample=null;interior.reset();cabin.reset();
      reference.apply(refs,choice(studio?.refIndex,refs.length));
      Object.assign(state,{layout,mesh,cabin:contents,outfit,ground:Number.isFinite(raw.ground)?clamp(raw.ground,-100,30):-3.5,activeDeck:choice(studio?.activeDeck,layout.floors.length)});
      input("showCabin").checked=true;
      if(layout.bulkhead||layout.frames.length||layout.floors.length) {
        input("showInterior").checked=true;
        view?.reveal();
      }
    };
    if(raw.crown) {
      const {crown,keel,width,sections,params,maxWidth}=raw;
      const profile:Profiles={crown,keel,width,sections,params,maxWidth,autoWidth:!maxWidth||raw.autoWidth===true};
      profile.tailstrike=readTailstrike(raw.tailstrike??raw.optimization?.tailstrike);
      profile.payloadSpheres=readSpheres(raw.payloadSpheres??raw.optimization?.spheres);
      if(!Number.isFinite(params.stationX)) throw new Error();
      // Apply the same link rules as the Julia importer, including files
      // edited outside the app with inconsistent values on the two sides.
      if(Number.isFinite(raw.noseBlendLength)&&raw.noseBlendLength>0)profile.noseBlendLength=raw.noseBlendLength;
      normalizeEnds(profile);
      if(Number.isFinite(raw.baseHeight))profile.baseHeight=crown.at(-1).y-keel.at(-1).y;
      if(Number.isFinite(raw.baseWidth))profile.baseWidth=width.at(-1).y*2;
      syncWidthGuide(profile);
      for(const key of guideKeys) for(const [i,p] of profile[key].entries()) {
        if(p.radiusFixed!=null&&typeof p.radiusFixed!=="boolean") throw new Error();
        if(p.continuity!=null&&![0,1,2,3].includes(p.continuity)) throw new Error();
        if(!validMotion(profile[key],i)) throw new Error();
        if(p.continuity!=null) p.locked=p.continuity>=2;
        p.locked=p.locked===true;
        if(p.adapt!=null&&!["both","left","right"].includes(p.adapt)) throw new Error();
      }
      for(const s of profile.sections) {
        s.sym=s.sym===true;
        if(s.sym) s.nUpper=s.nLower=s.nWidth;
      }
      for(const key of guideKeys) constrain(profile[key]);
      await request("preview",profile);
      const key:typeof state.key=guideKeys.includes(studio?.key)?studio.key:"crown";
      edit(()=>{
        loaded();
        state.name=typeof raw.name==="string"?raw.name.slice(0,52):"Imported fuselage";
        Object.assign(state,{profile,key,anchor:choice(studio?.anchor,profile[key].length,1),
          station:choice(studio?.station,sections.length)});
      });
      restoreStudio(studio);
      if(!studio&&raw.optimization)optimization.loadCase(raw.optimization);
      return;
    }
    const design:Design={degree:raw.degree,sections:raw.sections,
      points:raw.points.map((p:Control,i:number)=>{
        if(!validMotion(raw.points,i)) throw new Error();
        return {x:p.x,y:p.y,z:p.z,r:p.r,w:p.w,...(i===raw.points.length-1&&p.fixedDiameter?{fixedDiameter:true}:{}),...(p.motion?{motion:p.motion}:{}),
          ...(linked(p.motion)?{alignAxis:p.alignAxis==="y"?"y":"z",alignSign:p.alignSign===-1?-1:1}:{})};
      })};
    alignPoints(design.points);
    await request("preview",design);
    edit(()=>{
      loaded();
      state.name=typeof raw.name==="string" ? raw.name.slice(0,52):"Imported fuselage";
      state.profile=null;state.design=design;state.index=choice(studio?.index,design.points.length,Math.floor(design.points.length/2));
    });
    restoreStudio(studio);
  } catch {error("Could not open project. Choose a valid Fuselator JSON file.");}
};
async function exportCad(ext:"step"|"stl"|"solidcraft",part?:string) {
  if(!valid||activeJob||(part&&!state.outfit.aft)) return;
  const name=part?state.name+"-aft-"+part:state.name;
  const extra=part?{aft:state.outfit.aft,part,guides:part==="assembly"||part==="skin"}:ext==="solidcraft"?{smoothKinks:input("smoothKinks").checked}:{};
  activeJob=true; updateButtons(); error("");
  busy(ext==="solidcraft"?"Building and checking the SolidCraft skin…":part?"Trimming aft "+part+" for STEP…":"Exporting "+ext.toUpperCase()+"…");
  try {
    const data=await request<{file:Uint8Array;warning?:string}>(part?"aft-step":ext,payload(),extra);
    download(ext==="solidcraft"?"sc":ext,data.file,name);
    if(data.warning) error("SolidCraft saved with a warning. "+data.warning);
  } catch(e) {error((e as Error).message);}
  finally {activeJob=false; updateButtons(); busy();}
}
button("step").onclick=()=>exportCad("step");
button("fileSolidcraft").onclick=button("solidcraft").onclick=()=>dialog("solidcraftDialog").showModal();
button("saveSolidcraft").onclick=()=>{dialog("solidcraftDialog").close();exportCad("solidcraft");};
button("stl").onclick=()=>exportCad("stl");
button("aftStep").onclick=()=>exportCad("step",input("aftPart").value);
button("aftAssemblyStep").onclick=()=>exportCad("step","assembly");

function clearMesh() {
  meshRevision++;
  if(result) {result=undefined;view?.showMesh();}
}
function extents() {
  return state.profile?domain(state.profile):[0,state.design.points.at(-1)!.x];
}
function effectiveBox() {
  const [a,b]=extents(),l=Math.max(1,b-a);
  return state.mesh.box??{upstream:round(l),downstream:round(2*l),width:round(2*l),height:round(2*l)};
}
function previewBox(fit=false) {
  const [a,b]=extents();
  const enabled=panel==="mesh"&&state.mesh.domain==="external"&&input("outlineBox").checked;
  view?.domain(enabled?(result?.bounds??boxBounds(a,b,effectiveBox(),state.mesh.symmetry)):undefined,fit);
}
function showPanel(next:string) {
  const refreshWings=panel==="wings"||next==="wings";
  const wasExternal=panel==="external";
  panel=next;
  byId("externalPanel").hidden=next!=="external";
  byId("wingsPanel").hidden=next!=="wings";
  if(wasExternal||next==="external") reference.refresh();
  view?.tools.invalidate();
  lengthTool.refresh();
  document.querySelectorAll<HTMLButtonElement>("[data-panel]").forEach(b=>b.classList.toggle("selected",b.dataset.panel===next));
  const payloadTab=next==="payload",sectionTab=next==="sections";
  byId("profilePanel").hidden=next!=="shape"&&!sectionTab&&!payloadTab;
  byId("profilePanel").classList.toggle("payloadMode",payloadTab);
  byId("simplePanel").hidden=byId("geometryGroup").hidden=byId("guideControls").hidden=next!=="shape";
  byId("stationControls").hidden=byId("sectionsNotice").hidden=!sectionTab;
  byId("sectionPayload").hidden=byId("snapSlice").hidden=!sectionTab&&!payloadTab;
  byId("sectionEdit").hidden=payloadTab;
  byId("sectionTab").hidden=sectionTab||payloadTab;
  byId("payloadGroup").hidden=byId("tailGroup").hidden=!payloadTab;
  if(payloadTab||sectionTab){sphereTools.refresh();tailTools.refresh();}
  if(next==="sections"&&state.profile)advanced.inspect(state.profile.sections[state.station].x);
  byId("structurePanel").hidden=next!=="structure";
  byId("cabinPanel").hidden=!["cabin","cargo","cockpit","aft"].includes(next);
  byId("meshForm").hidden=next!=="mesh";
  byId("optPanel").hidden=next!=="optimize";
  if(next==="optimize") optimization.refresh();
  const inspector=document.querySelector("aside")!;
  inspector.scrollTop=0;
  if(inspector.getBoundingClientRect().top<0) inspector.scrollIntoView({block:"start"});
  interior.activate(next==="structure");
  cabin.activate(next);
  meshOptions();
  if(next==="mesh"&&result) showFlow();
  else view?.shape();
  if(refreshWings||state.profile) redraw();
}
document.querySelectorAll<HTMLButtonElement>("[data-panel]").forEach(b=>b.onclick=()=>showPanel(b.dataset.panel!));
button("sectionTab").onclick=()=>showPanel("sections");
button("sectionEdit").onclick=()=>showPanel("payload");
input("wingContours").oninput=redraw;
input("pointLabels").oninput=()=>{
  input("optLabels").checked=input("pointLabels").checked;redraw();view?.labels();
};
input("lightBackground").oninput=()=>{
  const light=input("lightBackground").checked;
  document.body.classList.toggle("lightViews",light);
  redraw();
};
input("showGround").onchange=()=>{view?.showGround(input("showGround").checked);redraw();};
input("externalGround").onchange=()=>{
  input("showGround").checked=input("externalGround").checked;
  input("showGround").dispatchEvent(new Event("change"));
};
function meshRequest() {
  const {domain,wake,packCase,xcalibre,symmetry,solver}=state.mesh;
  return {size:input("size").valueAsNumber,domain,box:effectiveBox(),wake:domain==="external"&&wake,
    symmetry:domain==="external"&&symmetry,
    ...(domain!=="external"?{}:packCase?{flow:xcalibre,solver}:{alpha:xcalibre.alpha,beta:xcalibre.beta})};
}
function displayBudget(plan:MeshBudget,actual=false) {
  const gib=(bytes:number|null)=>bytes==null?"—":(bytes/1024**3).toLocaleString("en-US",{maximumFractionDigits:2})+" GiB";
  const n=state.mesh.domain==="external"?plan.cells:plan.triangles;
  const description=n==null?"":(actual?"":"≈ ")+number(n)+(state.mesh.domain==="external"?" cells":" triangles");
  text("meshBudget",[
    description,
    "RAM  "+gib(plan.bytes)+" / "+gib(plan.ram),
    "Temp "+gib(plan.diskBytes)+" / "+gib(plan.scratch),
    "Threads · "+(plan.parallel?"HXT":"Gmsh")+" "+plan.workers+(plan.solverThreads?" · CFD "+plan.solverThreads:"")
  ].filter(Boolean).join("\n"));
  byId("meshBudget").title=gib(plan.available)+" currently available of "+gib(plan.total)+". Each ratio shows estimated use against the current budget.";
  byId("meshWarning").hidden=!plan.warning;text("meshWarning",plan.warning);
  const suggested=plan.suggested;
  const finest=plan.finest;
  button("maxResolution").hidden=!finest;
  if(finest) {
    text("maxResolution","Use finest estimated size · "+finest+" m");
    button("maxResolution").onclick=()=>updateSettings(()=>state.mesh.size=finest);
  }
  button("suggestSize").hidden=!suggested;
  if(suggested) {
    text("suggestSize","Use suggested size · "+suggested+" m");
    button("suggestSize").onclick=()=>updateSettings(()=>state.mesh.size=suggested);
  }
}
function checkCapacity(refresh=false) {
  const id=++budgetRevision,el=input("size");
  clearTimeout(budgetTimer);
  if(panel!=="mesh"||!valid) return;
  el.setCustomValidity(el.valueAsNumber>0?"":"Enter a positive element size in metres.");
  byId("meshWarning").hidden=button("suggestSize").hidden=button("maxResolution").hidden=true;
  if(!el.validity.valid) {text("meshBudget","Enter a positive size in metres.");return;}
  if(!refresh&&result?.resources&&el.valueAsNumber===state.mesh.size) {
    displayBudget(result.resources,true);return;
  }
  text("meshBudget","Checking available resources…");
  budgetTimer=window.setTimeout(async()=>{
    if(activeJob||id!==budgetRevision) return;
    try {
      const plan=await request<MeshBudget>("mesh-plan",payload(),meshRequest());
      if(id===budgetRevision) displayBudget(plan);
    } catch(e) {if(id===budgetRevision) text("meshBudget",(e as Error).message);}
  },refresh?0:300);
}
button("checkCapacity").onclick=()=>checkCapacity(true);
function symmetryOptions(beta:number) {
  const toggle=input("symmetry");
  const reason=beta!==0?"XZ symmetry is disabled. Set sideslip to 0° to use a half model.":
    !state.profile&&state.design.points.some(p=>p.y!==0)?"XZ symmetry is disabled. Centre the guide at Y = 0 to use a half model.":"";
  toggle.disabled=!!reason||state.mesh.domain!=="external";
  toggle.checked=!toggle.disabled&&state.mesh.symmetry;
  text("symmetryWarning",reason);
  byId("symmetryWarning").hidden=!reason;
  byId("symmetryInfo").hidden=!!reason;
  return !!reason;
}
function meshOptions() {
  const [a,b]=extents(),l=b-a,m=state.mesh;
  input("domain").value=m.domain;
  input("size").value=String(m.size);
  input("size").setCustomValidity("");
  const external=m.domain==="external";
  text("domainInfo",external?"Air tetrahedra with inlet and outlet faces set by flow direction. No boundary layers.":"Closed wall triangles including end caps. Exported as the body group.");
  byId("boxSettings").hidden=!external;
  byId("flowDirection").hidden=!external;
  byId("xcGroup").hidden=!external;
  const su2=m.solver==="SU2";
  input("cfdSolver").value=m.solver;
  text("caseExportLabel",m.solver+" case");
  text("caseLabel",m.solver+" case");
  text("caseDownloadLabel",su2?"SU2 · Mesh + CFG + Julia (.zip)":"XCALibre · UNV + Julia (.zip)");
  input("refineWake").checked=m.wake;
  input("packCase").checked=m.packCase;
  byId("xcOptions").hidden=!m.packCase;
  const flow=m.xcalibre,gas=flow.compressible;
  if(symmetryOptions(flow.beta)) m.symmetry=false;
  input("xcGas").checked=gas;
  byId("xcStatic").hidden=!gas;byId("xcLowSpeed").hidden=gas;
  text("xcModel",su2?"Steady "+(gas?"compressible":"incompressible")+" RANS · SST · Adiabatic wall":
    gas?"Experimental · Steady compressible k–ω":"Steady k–ω · Incompressible");
  for(const key of flowKeys) {
    const el=input("xc-"+key);
    el.disabled=!external||(!m.packCase&&!el.closest("#flowDirection"))||el.closest("#xcStatic,#xcLowSpeed")?.hasAttribute("hidden")===true;
    el.setCustomValidity("");
    el.value=String(m.xcalibre[key]);
  }
  const speed=gas?flow.mach*Math.sqrt(1.4*287.05*flow.temperature):flow.speed;
  text("xcRe",(gas?speed.toFixed(2)+" m/s · "+(flow.pressure/(287.05*flow.temperature)).toFixed(4)+" kg/m³ · ":"")+"Re based on length · "+(l*speed/flow.nu).toExponential(3));
  const q=result?.quality;
  byId("xcResult").hidden=!result?.casefile;
  if(q) text("xcQuality","Min SICN "+q.min_sicn.toFixed(3)+" · "+number(round(q.volume))+" m³\n"+
    "Body "+number(q.patches.body)+(q.patches.farfield?" · Farfield "+number(q.patches.farfield):"")+"\n"+
    (q.patches.symmetry?"XZ symmetry "+number(q.patches.symmetry)+"\n":"")+
    "Inlet "+number(q.patches.inlet)+" · Outlet "+number(q.patches.outlet));
  const box=effectiveBox();
  for(const key of dimensions) {
    input(key).value=String(box[key]);input(key).disabled=!external;
    input(key).max=String(Math.max(1,l)*(key==="width"||key==="height"?200:100));
  }
  text("boxSize",(m.symmetry?"Half · ":"")+[l+box.upstream+box.downstream,box.width/(m.symmetry?2:1),box.height].map(v=>v.toFixed(2)).join(" × ")+" m");
  text("meshInfo",result?number(result.nodes)+" nodes · "+number(result.triangles)+" wall triangles"+
    (result.cells?" · "+number(result.cells)+" tetrahedra":""):"");
  byId("meshInfo").hidden=byId("meshLayers").hidden=button("download").hidden=!result;
  byId("fluidLayers").hidden=!result?.cells;
  byId("farfieldKey").hidden=!result?.farfield;
  byId("symmetryKey").hidden=!result?.symmetry;
  text("buildMesh",result?"Regenerate mesh":"Generate mesh");
  cfd.refresh();
  checkCapacity();
  previewBox();
}
function updateSettings(fn:()=>void) {
  begin();fn();clearMesh();end();meshOptions();
  if(valid) error("");
}
input("domain").onchange=()=>updateSettings(()=>state.mesh.domain=input("domain").value==="surface"?"surface":"external");
input("refineWake").onchange=()=>updateSettings(()=>state.mesh.wake=input("refineWake").checked);
input("symmetry").onchange=()=>updateSettings(()=>state.mesh.symmetry=input("symmetry").checked);
input("packCase").onchange=()=>updateSettings(()=>state.mesh.packCase=input("packCase").checked);
input("cfdSolver").onchange=()=>updateSettings(()=>state.mesh.solver=input("cfdSolver").value==="SU2"?"SU2":"XCALibre");
input("xcGas").onchange=()=>updateSettings(()=>state.mesh.xcalibre.compressible=input("xcGas").checked);
for(const key of flowKeys) {
  const el=input("xc-"+key);
  function validate() {
    if(key==="alpha"||key==="beta")
      el.setCustomValidity(Math.abs(el.valueAsNumber)>=90?"Enter an angle strictly between −90° and 90°.":"");
    if(key==="beta") symmetryOptions(el.valueAsNumber);
  }
  el.oninput=validate;
  el.onchange=()=>{
    validate();
    if(el.checkValidity()) updateSettings(()=>{
      state.mesh.xcalibre[key]=el.valueAsNumber;
      if(key==="beta"&&el.valueAsNumber!==0) state.mesh.symmetry=false;
    });
  };
}
input("size").oninput=()=>checkCapacity();
input("size").onchange=()=>{
  const el=input("size");checkCapacity();
  if(el.checkValidity()) updateSettings(()=>state.mesh.size=el.valueAsNumber);
};
for(const key of dimensions) input(key).onchange=()=>{
  const el=input(key);
  if(el.checkValidity()) updateSettings(()=>state.mesh.box={...effectiveBox(),[key]:el.valueAsNumber});
};
button("autoBox").onclick=()=>updateSettings(()=>state.mesh.box=null);
input("outlineBox").onchange=()=>previewBox(true);
button("fitBox").onclick=()=>{input("outlineBox").checked=true;previewBox(true);};
button("fitBody").onclick=()=>view?.fitBody();
button("generate").onclick=byId("meshStats").onclick=()=>showPanel("mesh");
button("msh").onclick=button("download").onclick=()=>{if(result) download("msh",result.file);};
button("xcExport").onclick=button("xcDownload").onclick=()=>{
  if(result?.casefile) download("zip",result.casefile,state.name+"-"+state.mesh.solver);
};

function showFlow(reset=false) {
  if(!result) return;
  const choice=input("cells").value,axis=Number(choice);
  const el=input("plane"),num=input("planeX");
  const isSection=!!result.cells&&Number.isInteger(axis);
  byId("planeRow").hidden=!isSection;
  el.disabled=num.disabled=!isSection;
  if(isSection) {
    const bounds=result.bounds!,lo=bounds[axis],hi=bounds[axis+3];
    el.min=num.min=String(lo);el.max=num.max=String(hi);
    if(reset) el.value=String(axis===0?extents().reduce((a,b)=>(a+b)/2):0);
    num.value=String(round(el.valueAsNumber));
    el.style.setProperty("--pct",100*(el.valueAsNumber-lo)/(hi-lo)+"%");
  }
  view?.flow(input("outerMesh").checked,choice,el.valueAsNumber);
}
input("wall").onchange=()=>showFlow();
input("cells").onchange=()=>showFlow(true);
input("outerMesh").onchange=()=>{
  if(input("outerMesh").checked) button("fitBox").click();
  showFlow();
};
let frame=0;
input("plane").oninput=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>showFlow());};
input("planeX").onchange=()=>{input("plane").value=input("planeX").value;showFlow();};
byId("meshForm").onsubmit=e=>{e.preventDefault();void generateMesh();};
async function generateMesh() {
  if(!valid||activeJob) return;
  const id=meshRevision;
  const pack=state.mesh.domain==="external"&&state.mesh.packCase;
  activeJob=true; updateButtons(); busy(pack?"Generating and checking the "+state.mesh.solver+" volume mesh…":"Meshing in Gmsh…");
  try {
    const data=await request<MeshResult>("mesh",payload(),meshRequest());
    if(id!==meshRevision) return;
    const {domain,symmetry,xcalibre:{alpha,beta}}=state.mesh;
    if(domain==="external"&&(!!data.symmetry!==symmetry||data.alpha!==alpha||data.beta!==beta))
      throw Error("The server returned a different flow configuration. Relaunch Fuselator and use the newly opened tab.");
    if(pack&&(!data.casefile||!data.caseId||data.solver!==state.mesh.solver)) throw Error("Restart Fuselator with the updated Julia server to run CFD.");
    result=data;
    text("meshStats",data.cells?number(data.cells)+" tetrahedra":number(data.triangles)+" triangles");
    input("cells").value="off";input("outerMesh").checked=false;input("wall").checked=true;
    view?.showMesh(result);
    error("");meshOptions();
    if(panel==="mesh") {
      showFlow();
      byId(pack?"meshActions":"meshLayers").scrollIntoView({block:"nearest"});
    } else view?.shape();
  } catch(e) {if(id===meshRevision) {error((e as Error).message);checkCapacity();}}
  finally {activeJob=false; updateButtons(); busy();}
};
render();
void refresh();
