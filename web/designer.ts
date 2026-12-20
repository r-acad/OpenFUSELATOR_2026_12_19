import {byId,canX,canY,clamp,fine,round,pointName,linked,removePoint} from "./model";
import {canDeleteAnchor,continuity,follows,endMotion,moveEnd,setNose} from "./profiles";
import {constraintDialog} from "./drawing";
import {sectionGraph} from "./crossSections";
import type {spherePanel} from "./payload";
import {drawArea,profileEditor,type AreaRow} from "./profileEditor";
import type {DrawStructure} from "./layout";
import {colors,domain,evaluator,exponents,type Key,type ProfileState,type Evaluation} from "./profiles";

const field=(id:string)=>byId<HTMLInputElement>(id);
const btn=(id:string)=>byId<HTMLButtonElement>(id);
const label=(id:string,v:string)=>byId(id).textContent=v;
function range(id:string,v:number) {
  const el=field(id); el.value=String(v);
  el.style.setProperty("--pct",100*(v-Number(el.min))/(Number(el.max)-Number(el.min))+"%");
}
function options(id:string,names:string[],selected:number) {
  const el=byId<HTMLSelectElement>(id);
  if(names.join()!==el.dataset.labels) {
    el.replaceChildren(...names.map((name,i)=>new Option(name,String(i))));
    el.dataset.labels=names.join();
  }
  el.selectedIndex=selected;
}
type Hooks={
  payload:ReturnType<typeof spherePanel>;
  drawStructure:DrawStructure;
  begin:()=>void; end:()=>void; edit:(fn:()=>void)=>void; change:()=>void;
  select:(x:number)=>void; overlay:(ev:Evaluation)=>void; error:(message:string)=>void;
};

export function designer(state:ProfileState,hooks:Hooks) {
  const drawSection=sectionGraph(state,hooks);
  const d=()=>state.profile!, current=()=>d()[state.key], point=()=>current()[state.anchor];
  const station=()=>d().sections[state.station];
  let geometry:Evaluation,signature="",rows:AreaRow[]=[];
  const {begin,end,edit,change}=hooks;
  const getEval=()=>geometry;
  const actions={begin,end,change,render,inspect,setAxis,moveStation,insert,drop};
  const side=profileEditor(true,state,getEval,actions,hooks.drawStructure);
  const top=profileEditor(false,state,getEval,actions,hooks.drawStructure);
  // Keep the original controls when a drawing moves into a different document.
  const guideButtons=document.querySelectorAll<HTMLButtonElement>("[data-guide]");
  const ordinates=["Width","Upper","Lower"];
  byId("exponents").innerHTML=exponents.map((k,i)=>`<div class="row"><label for="${k}">${ordinates[i]}</label>
    <input id="${k}Range" aria-label="${ordinates[i]} exponent slider" type="range" min=".6" max="6" step=".01">
    <div class="input"><input id="${k}" type="number" step=".05" min=".6" max="6"></div></div>`).join("");
  function drawSlice() {
    const x=d().params.stationX, s=geometry.section(x);
    field("sliceX").value=String(x); range("slice",x);
    drawSection(s); drawArea(rows,x);
    label("breadth",(s.w*2).toFixed(2)+" m"); label("depth",(s.h*2).toFixed(2)+" m");
    label("sliceArea",s.area.toFixed(2)+" m²");
    label("sectionWidthZ","Max width Z  "+s.z.toFixed(3)+" m");
    label("laws",`nᵧ ${s.nWidth.toFixed(2)}   n upper ${s.nUpper.toFixed(2)}   n lower ${s.nLower.toFixed(2)}`);
    const near=d().sections.some(v=>Math.abs(v.x-x)<.05-1e-6);
    btn("insertStation").disabled=near||d().sections.length>=24;
    btn("insertStation").title=near?"Move the slice away from the existing station":"Insert a station at the inspection slice";
    side(); top(); hooks.select(x);
  }
  function inspect(x:number,exact=false) {
    const [a,b]=domain(d());
    if(Number.isFinite(x))d().params.stationX=clamp(exact||x===station().x?x:round(x),a,b);
    drawSlice();
  }
  function render() {
    if(!state.profile) return;
    const data=d(), [a,b]=domain(data);
    const next=JSON.stringify({...data,params:{...data.params,stationX:0}});
    if(signature!==next) {
      geometry=evaluator(data); signature=next;
      rows=Array.from({length:161},(_,i)=>{
        const {x,w,h,z,area}=geometry.section(a+(b-a)*i/160);
        return {x,w,h,z,area};
      });
      hooks.overlay(geometry);
    }
    const p=point(),s=station();
    const breadth=state.key==="maxWidth",endpoint=state.anchor===0||state.anchor===current().length-1;
    byId("breadthGuide").hidden=!breadth;
    btn("centerWidth").disabled=!!data.autoWidth;
    label("widthMode",state.anchor===0?"Nose tangent fixed at 0°":data.autoWidth?"Midpoint · drag to edit":geometry.breadthLine().some(p=>p.limited)?"Limited to 1–99% of height":"Custom height");
    guideButtons.forEach(b=>{
      b.classList.toggle("chosen",b.dataset.guide===state.key);
      b.style.setProperty("--key",colors[b.dataset.guide as Key]);
    });
    options("anchor",current().map((p,i)=>pointName(i)+"  ·  "+p.x.toFixed(2)+" m"),state.anchor);
    field("ax").value=String(fine(p.x)); field("ay").value=String(fine(p.y));
    const nose=!breadth&&state.anchor===0;
    const motion=endpoint&&!breadth?endMotion(data,state.key,nose):{x:canX(p.motion),y:canY(p.motion)};
    field("ax").disabled=!motion.x||breadth&&endpoint;
    field("ay").disabled=!motion.y||breadth&&endpoint&&geometry.dimensions(p.x).h<1e-6;
    field("lock").disabled=nose;
    label("anchorLimits",(linked(p.motion)?"Aligned with "+p.motion:p.motion??"free")+" · G"+continuity(p)+
      (continuity(p)&&p.adapt&&p.adapt!=="both"?" · Adapt "+p.adapt:""));
    if(nose)label("anchorLimits","Vertical · Both sides · G"+continuity(p));
    if(!breadth&&endpoint&&!nose)label("anchorLimits","X linked"+(state.key==="width"?data.baseWidth!==undefined?" · Width locked":"":data.baseHeight!==undefined?" · Height locked":""));
    label("ayLabel",state.key==="width"?"Y":"Z");
    byId("ayLabel").className=state.key==="width"?"axis-y":"axis-z";
    field("lock").checked=p.locked;
    const spans=geometry.curves[state.key].spans;
    const radius=(k:number)=>Math.abs(k)>1e-10?Number(Math.abs(1/k).toPrecision(5))+" m":"∞";
    let limited=false;
    for(const side of ["L","R"] as const){
      const span=nose?spans[0]:spans[state.anchor-(side==="L"?1:0)];
      const k=span?.at(side==="L"&&!nose?1:0).k;
      const auto=breadth&&data.autoWidth;
      label("radius"+side,!span?"—":auto?"Auto":radius(k));
      if(span&&!auto&&Math.abs(k-p[side==="L"?"curvL":"curvR"])>1e-5)limited=true;
    }
    byId("radiusLimit").hidden=!limited;
    for (const k of ["tanL","tanR","curvL","curvR"] as const) {
      field(k).value=String(p[k]);
      field(k).disabled=nose?k.startsWith("tan"):(k.endsWith("L")?state.anchor===0:state.anchor===current().length-1)||
        (breadth&&state.anchor===0&&k==="tanR")||
        follows(p,k.endsWith("L")?"L":"R",k.startsWith("curv"))||
        (k.startsWith("curv")&&continuity(p)===3&&(!p.adapt||p.adapt==="both")&&state.anchor>0&&state.anchor<current().length-1);
    }
    btn("dropPoint").disabled=!canDeleteAnchor(data,state.key,state.anchor);
    btn("newPoint").disabled=current().length>=32;
    for(const id of ["slice","sliceX"]) {
      field(id).min=String(a);field(id).max=String(b);
    }
    options("station",data.sections.map((_,i)=>"Station S"+(i+1)),state.station);
    field("stationX").value=String(s.x);
    btn("removeStation").disabled=data.sections.length<=1;
    field("sym").checked=s.sym;
    for(const k of exponents) {range(k+"Range",s[k]);field(k).value=s[k].toFixed(2);}
    range("sliceCount",data.params.nx); field("slices").value=String(data.params.nx);
    inspect(data.params.stationX,true);
  }
  function setAxis(x:number,y:number) {
    if(state.key==="maxWidth"){
      const a=current(),i=state.anchor,p=point();
      const [start,stop]=domain(d());
      const movable=i>0&&i<a.length-1;
      if(movable&&canX(p.motion))p.x=fine(clamp(x,Math.max(start,a[i-1].x+.05),Math.min(stop,a[i+1].x-.05)));
      const {mid,h}=geometry.dimensions(p.x);
      if(canY(p.motion))p.y=fine(clamp(y,Math.max(-20,mid-.98*h),Math.min(20,mid+.98*h)));
      d().params.stationX=p.x;
      d().autoWidth=false;
      return;
    }
    if(state.anchor===0||state.anchor===current().length-1)return moveEnd(d(),state.key,state.anchor===0,x,y);
    const a=current(),i=state.anchor;
    const [start,stop]=domain(d());
    const lo=i?a[i-1].x+.05:-50, hi=i<a.length-1?a[i+1].x-.05:250;
    if(canX(point().motion)) point().x=fine(clamp(x,i===a.length-1?Math.max(lo,start+1):lo,i===0?Math.min(hi,stop-1):hi));
    if(canY(point().motion)) point().y=fine(clamp(y,state.key==="width"?0:-20,20));
  }
  function insert(k:Key,x:number,y?:number) {
    const pts=d()[k];
    if(pts.length>=32||pts.some(p=>Math.abs(p.x-x)<.049999)||x< -50||x>250) {
      hooks.error("Insert a point at least 0.05 m from another anchor. Each guide can have up to 32 points.");return;
    }
    if(x<=pts[0].x||x>=pts.at(-1)!.x){hooks.error("Insert points between the nose and the base.");return;}
    const sample=geometry.curves[k].atX(x);
    if(k==="maxWidth"){
      const [a,b]=domain(d());
      if(x<=a||x>=b){hooks.error("Place a Max width point within the fuselage.");return;}
      const {mid,h,z}=geometry.dimensions(x);
      y=clamp(y??z,mid-.98*h,mid+.98*h);
    }
    const angle=round(sample.angle), curvature=round(clamp(sample.k,-100,100));
    edit(()=>{
      state.key=k;
      if(k==="maxWidth"){d().autoWidth=false;d().params.stationX=x;}
      const n=pts.findIndex(p=>p.x>x);
      state.anchor=n<0?pts.length:n;
      pts.splice(state.anchor,0,{x,y:fine(clamp(y??sample.y,k==="width"?0:-20,20)),
        tanL:angle,tanR:angle,curvL:curvature,curvR:curvature,locked:true});
    });
  }
  const resetInterpolation=()=>{for(const s of d().sections)delete s.seconds;};
  function moveStation(x:number) {
    resetInterpolation();
    const a=d().sections,i=state.station;
    station().x=round(clamp(x,i?a[i-1].x+.05:-50,i<a.length-1?a[i+1].x-.05:250));
    d().params.stationX=station().x;
  }
  function numeric(id:string,fn:(v:number)=>void) {
    const el=field(id);
    el.onchange=()=>{if(Number.isFinite(el.valueAsNumber)) edit(()=>fn(el.valueAsNumber));else render();};
  }
  function slider(id:string,fn:(v:number)=>void) {
    const el=field(id);
    el.oninput=()=>{ begin();fn(el.valueAsNumber);change(); };
    el.onchange=end;
  }
  guideButtons.forEach(b=>b.onclick=()=>{
    state.key=b.dataset.guide as Key;
    const distance=(i:number)=>Math.abs(current()[i].x-d().params.stationX);
    state.anchor=state.key==="maxWidth"?current().reduce((best,_,i)=>distance(i)<distance(best)?i:best,0):
      Math.min(state.anchor,current().length-1);
    render();
  });
  btn("centerWidth").onclick=()=>edit(()=>{d().autoWidth=true;});
  const modifyPoint=(fn:()=>void)=>edit(()=>{if(state.key==="maxWidth")d().autoWidth=false;fn();});
  btn("setRadius").onclick=()=>constraintDialog(btn("setRadius"),current(),state.anchor,
    (state.key==="maxWidth"?"Max width":state.key)+" "+pointName(state.anchor),modifyPoint,undefined,1,true,
    btn("dropPoint").disabled?undefined:()=>drop(state.key,state.anchor),{profile:d(),key:state.key});
  field("anchor").onchange=()=>{
    state.anchor=Number(field("anchor").value);
    if(state.key==="maxWidth")d().params.stationX=point().x;
    render();
  };
  numeric("ax",x=>setAxis(x,point().y)); numeric("ay",y=>setAxis(point().x,y));
  for(const key of ["tanL","tanR","curvL","curvR"] as const) numeric(key,v=>{
    if(state.key==="maxWidth")d().autoWidth=false;
    const p=point(), limit=key.startsWith("tan")?90:100;
    if(state.key!=="maxWidth"&&state.anchor===0){
      if(key.startsWith("curv"))setNose(d(),state.key==="width",v,continuity(p));
      return;
    }
    p[key]=clamp(v,-limit,limit);
    if(continuity(p)>0&&(key.startsWith("tan")||continuity(p)>=2)) {
      if(key.startsWith("tan")) p.tanL=p.tanR=p[key];
      else p.curvL=p.curvR=p[key];
    }
  });
  field("lock").onchange=()=>modifyPoint(()=>{
    const p=point(); p.locked=field("lock").checked;
    delete p.radiusFixed;
    p.continuity=p.locked?2:0;
    if(p.locked&&p.adapt!=="right") {
      if(state.anchor===current().length-1) {p.tanR=p.tanL;p.curvR=p.curvL;}
      else {p.tanL=p.tanR;p.curvL=p.curvR;}
    }
  });
  btn("newPoint").onclick=()=>{
    const i=Math.min(state.anchor,current().length-2);
    insert(state.key,round((current()[i].x+current()[i+1].x)/2));
  };
  function drop(k:Key,index:number) {
    if(!canDeleteAnchor(d(),k,index))return;
    edit(()=>{
      if(k==="maxWidth")d().autoWidth=false;
      state.key=k;removePoint(current(),index);state.anchor=Math.max(0,index-1);
    });
  }
  btn("dropPoint").onclick=()=>drop(state.key,state.anchor);
  field("slice").oninput=()=>inspect(field("slice").valueAsNumber);
  field("sliceX").onchange=()=>inspect(field("sliceX").valueAsNumber,true);
  const graph=byId("areas");
  function scrub(e:PointerEvent) {
    const [a,b]=domain(d());inspect(a+(b-a)*(e.offsetX-5)/Math.max(1,graph.clientWidth-10));
  }
  graph.onpointerdown=e=>{graph.setPointerCapture(e.pointerId);scrub(e);};
  graph.onpointermove=e=>{if(graph.hasPointerCapture(e.pointerId))scrub(e);};
  field("station").onchange=()=>{
    state.station=Number(field("station").value);d().params.stationX=station().x;render();
  };
  numeric("stationX",moveStation);
  btn("insertStation").onclick=()=>edit(()=>{
    const x=d().params.stationX,s=geometry.section(x);
    const [nWidth,nUpper,nLower]=exponents.map(k=>round(clamp(s[k],.6,6)));
    const fresh={x,nWidth,nUpper,nLower,sym:nWidth===nUpper && nUpper===nLower};
    resetInterpolation();d().sections.push(fresh); d().sections.sort((a,b)=>a.x-b.x);state.station=d().sections.indexOf(fresh);
  });
  btn("removeStation").onclick=()=>edit(()=>{
    resetInterpolation();d().sections.splice(state.station,1);state.station=Math.max(0,state.station-1);d().params.stationX=station().x;
  });
  field("sym").onchange=()=>edit(()=>{
    resetInterpolation();const s=station(); s.sym=field("sym").checked;
    if(s.sym) s.nUpper=s.nLower=s.nWidth;
    d().params.stationX=s.x;
  });
  for(const k of exponents) {
    const update=(v:number)=>{
      resetInterpolation();const s=station(); s[k]=round(clamp(v,.6,6));
      if(s.sym) s.nWidth=s.nLower=s.nUpper=s[k];
      d().params.stationX=s.x;
    };
    numeric(k,update); slider(k+"Range",update);
  }
  const count=(v:number)=>d().params.nx=clamp(Math.round(v),24,140);
  numeric("slices",count); slider("sliceCount",count);
  const redraw=()=>{if(state.profile && geometry) drawSlice();};
  const observer=new ResizeObserver(redraw);
  observer.observe(graph); observer.observe(byId("profileSection"));
  function display() {
    range("combScale",field("combScale").valueAsNumber);
    range("combDensity",field("combDensity").valueAsNumber);
    label("densityLabel",String(2**field("combDensity").valueAsNumber+1));
    label("combUnits",field("combLog").checked?"Comb scale (m)":"Comb scale (m²)");
    label("combLabel",field("combScale").valueAsNumber.toFixed(1));
    if(state.profile && geometry) {redraw();hooks.overlay(geometry);}
  }
  ["guides3d","comb2d","comb3d","polygon","combScale","combDensity","combLog","cut","equalAxes"].forEach(id=>field(id).oninput=display);
  display();
  return {render,redraw,display,inspect,resetSection:()=>drawSection(),csv:()=>["x_m,width_m,height_m,center_z_m,area_m2,max_width_z_m",
    ...rows.map(r=>[r.x,2*r.w,2*r.h,geometry.dimensions(r.x).mid,r.area,r.z].map(n=>n.toFixed(6)).join(","))].join("\r\n")};
}
