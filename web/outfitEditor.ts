import {byId,clamp,round} from "./model";
import type {Layout} from "./airframe";
import {createItem,isUnit,units,type Item,type Outfit,type Hatch} from "./outfit";
import {drawOutfit,sectionView,sightDiagram} from "./outfitDrawing";
import type {Plan} from "./cabin";
import type {DrawStructure} from "./layout";
import {aftEditor} from "./aftEditor";
import {handles} from "./handles";
import {mirror,limitsAt,type Pilot,type Station} from "./sight";
import type {Pin} from "./handles";

type Mode="seats"|"services"|"cockpit"|"cargo"|"aft";
type Hooks={plan:()=>Plan;active:()=>boolean;deck:()=>number;change:(fn:()=>void)=>void;
  select:()=>void;setDeck:(index:number)=>void;update:()=>void;pause:()=>void;reveal:()=>void;begin:()=>void;end:()=>void;
  camera:(a:number,b:number,z:number)=>void;error:(s:string)=>void};
const field=(id:string)=>byId<HTMLInputElement>(id);
const btn=(id:string)=>byId<HTMLButtonElement>(id);
const text=(id:string,s:string)=>byId(id).textContent=s;
const hide=(id:string,value:boolean)=>byId(id).hidden=value;
const set=(id:string,n:number)=>field(id).value=String(Math.round(n*1000)/1000);
const format=(n:number)=>n.toFixed(2);
function options(id:string,items:[number|string,string][],selected:number|string) {
  const box=byId<HTMLSelectElement>(id),key=JSON.stringify(items);
  if(box.dataset.key!==key) {
    box.replaceChildren(...items.map(([i,s])=>new Option(s,String(i))));
    box.dataset.key=key;
  }
  box.value=String(selected);
}
export function outfitEditor(state:{layout:Layout;outfit:Outfit},h:Hooks) {
  let tab:Mode="seats",panel="cabin",cargo=false,li=-1,di=-1,station=NaN,showHull=false;
  const mode=():Mode=>panel==="cockpit"||panel==="aft"||panel==="cargo"?panel:tab;
  const aft=aftEditor(state,h,()=>h.active()&&mode()==="aft");
  const pins=handles(h,()=>h.active()&&field("showCabin").checked&&(mode()==="aft"||mode()==="cockpit"));
  const deck=h.deck,floor=()=>state.layout.floors[deck()],o=()=>state.outfit,p=h.plan;
  const loads=()=>o().items,doors=()=>o().hatches,item=()=>loads()[li],door=()=>doors()[di];
  const local=(l:Item)=>l.deck===deck()&&isUnit(l.kind)===cargo;
  const here=(d:Hatch)=>d.deck===deck();
  function normalize() {
    if(!item()||!local(item())) li=loads().findIndex(local);
    if(!door()||!here(door())) di=doors().findIndex(here);
    if(!Number.isFinite(station)) station=item()?.x??(p().body.a+p().body.b)/2;
    station=clamp(station,p().body.a,p().body.b);
  }
  const editing=()=>h.active()&&(mode()==="services"||cargo);
  let priorDeck=-1;
  function selection() {
    if(priorDeck!==deck()) {station=NaN;priorDeck=deck();}
    normalize();
    return {selectedLoad:editing()?li:-1,selectedHatch:h.active()&&cargo?di:-1,liner:showHull,aft:aft.view()};
  }
  function section() {
    if(!h.active()||!cargo||!floor()) return;
    const s=field("loadSlice"),{a,b}=p().body;
    s.min=String(a);s.max=String(b);set("loadSlice",station);
    s.style.setProperty("--pct",100*(station-a)/(b-a)+"%");
    text("loadStation","X "+format(station)+" m");
    sectionView(p(),state.layout,station,li,deck());
  }
  const second=()=>field("pilotPick").value==="1"&&!!o().pilot?.pair&&!!o().pilot?.second;
  const spec=()=>second()?o().pilot!.second!:o().pilot!;
  function cockpit() {
    const pilot=o().pilot;
    const other=!!pilot&&pilot.deck!==deck();
    field("pilotEnabled").disabled=other;field("pilotEnabled").checked=!!pilot&&!other;
    hide("pilotMove",!other);
    hide("pilotFields",!pilot||other);hide("visionGroup",!pilot||other);
    text("pilotInfo",pilot?"Deck "+(pilot.deck+1)+" · Forward is −X. Negative Y is left.":"Place the seat on this deck. The design eye point moves with the seat.");
    if(!pilot||other) return;
    field("pilotPair").checked=pilot.pair;
    field("pilotLink").checked=!pilot.second;field("pilotLink").disabled=!pilot.pair;
    field("pilotPick").disabled=!pilot.pair||!pilot.second;
    if(!second()) field("pilotPick").value="0";
    const s=spec();
    set("pilotX",s.x);set("pilotY",s.y);set("pilotCushion",s.cushion);set("pilotH",s.stature);
    set("glassSplit",pilot.divide??40);set("glassIn",pilot.extraIn??0);
    set("glassUp",pilot.extraUp??0);set("glassDown",pilot.extraDown??0);
    const stations=p().fit!.stations;
    text("eyeCoords",stations.map(s=>(s.right?"R":"L")+" XYZ   "+s.eye.map(format).join("   ")+" m").join("\n"));
    text("glassReport",stations.map(s=>{
      const side=s.right?"RIGHT":"LEFT";
      if(!s.front||!s.side) return side+" · Check eye position";
      return side+" · projected span / area\nFront  "+format(s.front.width)+" × "+format(s.front.height)+" m  "+format(s.front.area)+" m²\nSide   "+
        format(s.side.run)+" × "+format(s.side.height)+" m  "+format(s.side.area)+" m²";
    }).join("\n\n"));
    sightDiagram();
  }
  function result(id:string,issues:string[]) {
    text(id,issues.length?issues.join(" · "):"No sampled clashes");
    byId(id).classList.toggle("bad",issues.length>0);
  }
  function controls() {
    if(!p()?.fit) return;
    const report=p().fit!,issues=report.issues;
    for(const id of ["linerInset","cargoInset"]) {set(id,o().offset);field(id+"Show").checked=showHull;}
    hide("structureClash",!issues.length);
    text("structureClash",issues.length+" fit warnings. Open Cabin or Cargo for details.");
    if(!h.active()) return;
    normalize();
    const m=mode(),seat=m==="seats",f=floor();
    text("deckTitle",cargo?"Cargo layout":m==="aft"?"Aft cargo door":m==="cockpit"?"Cockpit":"Cabin layout");
    hide("cabModes",panel!=="cabin");hide("needFloor",!!f||seat);
    aft.controls();
    for(const id of ["cabAnimation","cabPortals","cabBlocks","cabCounts"]) hide(id,!seat);
    if(!seat) {hide("cabEmpty",true);hide("cabWarning",true);}
    hide("loadGroup",!f||!editing());
    hide("cargoCheck",!cargo||!f);hide("cargoDoors",!cargo||!f);
    hide("flightGroup",m!=="cockpit"||!f);hide("visionGroup",m!=="cockpit"||!f);
    document.querySelectorAll<HTMLButtonElement>("[data-cabin]").forEach(b=>b.classList.toggle("selected",b.dataset.cabin===m));
    hide("clashDetails",!issues.length);
    text("clashTitle",issues.length+" fit warning"+(issues.length===1?"":"s")+" · All decks");
    byId("clashList").replaceChildren(...issues.map(s=>{const el=document.createElement("div");el.textContent=s;return el;}));
    if(!f) return;
    if(m==="cockpit") cockpit();
    if(!editing()) return;
    text("loadTitle",cargo?"Unit load devices":"Cabin services");
    const types:[string,string][]=cargo?Object.entries(units).map(([k,v])=>[k,k+" · "+v.label]):[["Toilet","Toilet"],["Galley","Galley"]];
    const kind=field("loadType").value;
    options("loadType",types,types.some(([k])=>k===kind)?kind:types[0][0]);
    btn("loadCopy").disabled=btn("loadAdd").disabled=loads().length>=180;
    const s=item();
    hide("loadFields",!s);
    if(s) {
      options("loadPick",loads().flatMap((t,i)=>local(t)?[[i,t.kind+" "+(i+1)+" · X "+format(t.x)+" m"]]:[]),li);
      set("loadX",s.x);set("loadY",s.y);set("loadL",s.l);set("loadW",s.w);set("loadH",s.h);
      field("loadFlip").checked=s.flip;hide("loadFlip",s.kind!=="AKE");
      hide("serviceSize",isUnit(s.kind));
      text("loadSize",isUnit(s.kind)?"L × W × H   "+[s.l,s.w,s.h].join(" × ")+" m\nBase width  "+units[s.kind].base+" m":"");
      result("loadResult",report.loads[li].issues);
    }
    if(!cargo) return;
    btn("loadSnap").disabled=!state.layout.frames.length;
    section();
    btn("hatchAdd").disabled=doors().length>=8;
    btn("rampAdd").disabled=false;
    const d=door();
    hide("hatchFields",!d);
    if(d) {
      options("hatchPick",doors().flatMap((t,i)=>here(t)?[[i,(t.side?"Side "+(i+1):"Rear ramp")+" · X "+format(t.x)+" m"]]:[]),di);
      set("hatchSide",d.side);field("hatchOpen").checked=d.open;
      byId<HTMLSelectElement>("hatchSide").options[2].disabled=!!d.side;
      set("hatchX",d.x);set("hatchW",d.w);set("hatchH",d.h);set("hatchSill",d.sill);
      set("rampLength",d.length);set("legacyAngle",d.angle);hide("rampFields",!!d.side);
      result("hatchResult",report.doors[di].issues);
    }
  }
  function openMode(value:Mode) {
    h.pause();tab=value;station=NaN;
    h.reveal();h.select();
  }
  document.querySelectorAll<HTMLButtonElement>("[data-cabin]").forEach(b=>b.onclick=()=>openMode(b.dataset.cabin as Mode));
  btn("makeFloor").onclick=()=>{btn("addFloor").click();h.reveal();h.select();};
  function numeric(id:string,fn:(x:number)=>void,lo=-1000,hi=1000) {
    const input=field(id);input.min=String(lo);input.max=String(hi);
    input.onchange=()=>{
      const v=input.valueAsNumber;
      if(!Number.isFinite(v)||v<lo||v>hi) {controls();h.error("Enter a value between "+lo+" and "+hi+".");return;}
      h.error("");h.change(()=>fn(v));
    };
  }
  for(const id of ["linerInset","cargoInset"]) {
    numeric(id,v=>o().offset=v,0,2);
    field(id+"Show").onchange=()=>{
      showHull=field(id+"Show").checked;
      if(showHull) h.reveal();
      h.select();
    };
  }
  field("loadSlice").oninput=()=>{station=field("loadSlice").valueAsNumber;section();};
  btn("loadSnap").onclick=()=>{
    station=state.layout.frames.reduce((a,b)=>Math.abs(a.x-station)<Math.abs(b.x-station)?a:b).x;section();
  };
  new ResizeObserver(section).observe(byId("loadSection"));
  new ResizeObserver(()=>{if(!byId("visionGroup").hidden) sightDiagram();}).observe(byId("sightDiagram"));
  function add(copy:boolean) {
    const f=floor(),s=copy?{...item()}:createItem(field("loadType").value as Item["kind"],deck(),0,0);
    const previous=item();
    s.x=round(previous?previous.x+(previous.l+s.l)/2+.05:(f.start+f.end)/2);
    if(!copy&&!isUnit(s.kind)) s.y=round(Math.min(.85,p().body.at(s.x).w*.42))*(s.kind==="Toilet"?-1:1);
    h.reveal();h.change(()=>{station=s.x;li=loads().push(s)-1;});
  }
  btn("loadAdd").onclick=()=>add(false);btn("loadCopy").onclick=()=>add(true);
  btn("loadDelete").onclick=()=>h.change(()=>{loads().splice(li,1);li=-1;station=NaN;});
  field("loadPick").onchange=()=>{li=Number(field("loadPick").value);station=item().x;h.select();};
  field("loadFlip").onchange=()=>h.change(()=>item().flip=field("loadFlip").checked);
  numeric("loadX",v=>station=item().x=v);numeric("loadY",v=>item().y=v);
  numeric("loadL",v=>item().l=v,.1,15);numeric("loadW",v=>item().w=v,.1,15);numeric("loadH",v=>item().h=v,.1,10);
  function addDoor(side:Hatch["side"]) {
    const f=floor(),s=item();
    const w=round((s?(side?s.l:s.w):side?1.8:2.1)+.14),height=round((s?s.h:1.75)+.12);
    const x=round(side?(s?.x??(f.start+f.end)/2):f.end-.1);
    field("cabRoof").checked=false;h.reveal();
    h.change(()=>{di=doors().push({deck:deck(),x,side,w,h:height,sill:0,open:true,length:3.5,angle:12})-1;station=x;});
  }
  btn("hatchAdd").onclick=()=>addDoor(-1);
  btn("rampAdd").onclick=()=>document.querySelector<HTMLButtonElement>('[data-panel="aft"]')!.click();
  btn("hatchDelete").onclick=()=>h.change(()=>{doors().splice(di,1);di=-1;});
  field("hatchPick").onchange=()=>{di=Number(field("hatchPick").value);station=door().x;h.select();};
  field("hatchSide").onchange=()=>h.change(()=>door().side=Number(field("hatchSide").value) as Hatch["side"]);
  field("hatchOpen").onchange=()=>h.change(()=>door().open=field("hatchOpen").checked);
  numeric("hatchX",v=>station=door().x=v);numeric("hatchW",v=>door().w=v,.3,15);
  numeric("hatchH",v=>door().h=v,.3,10);numeric("hatchSill",v=>door().sill=v,0,10);
  numeric("rampLength",v=>door().length=v,.3,20);numeric("legacyAngle",v=>door().angle=v,0,70);
  field("pilotEnabled").onchange=()=>h.change(()=>{
    const f=floor();
    o().pilot=field("pilotEnabled").checked?{deck:deck(),x:round(f.start+Math.min(.6,(f.end-f.start)/2)),y:-.5,cushion:.50,stature:1.75,pair:true}:null;
  });
  btn("pilotMove").onclick=()=>{h.setDeck(o().pilot!.deck);h.select();};
  field("pilotPair").onchange=()=>h.change(()=>o().pilot!.pair=field("pilotPair").checked);
  field("pilotLink").onchange=()=>h.change(()=>{
    const pilot=o().pilot!;
    if(field("pilotLink").checked) delete pilot.second;else pilot.second=mirror(pilot);
  });
  field("pilotPick").onchange=()=>h.select();
  numeric("pilotX",v=>spec().x=v);numeric("pilotY",v=>spec().y=v);
  numeric("pilotCushion",v=>spec().cushion=v,.25,1.3);
  numeric("pilotH",v=>spec().stature=v,1.2,2.3);
  numeric("glassUp",v=>o().pilot!.extraUp=v,0,30);numeric("glassDown",v=>o().pilot!.extraDown=v,0,30);
  numeric("glassIn",v=>o().pilot!.extraIn=v,0,25);numeric("glassSplit",v=>o().pilot!.divide=v,20,85);
  btn("pilotFocus").onclick=()=>{
    const s=o().pilot!;field("cabRoof").checked=false;h.reveal();h.select();
    h.camera(Math.max(p().body.a,s.x-4),s.x+2,state.layout.floors[s.deck].z);
  };

  function cockpitPins(pin:Pin,side:boolean,pilot:Pilot,station:Station,index:number) {
    if(side&&index!==Number(second())) return;
    const s=index&&pilot.second?pilot.second:pilot,sign=index&&!pilot.second?-1:1;
    const [x,y,z]=station.seat,[ex,ey,ez]=station.eye;
    const pick=()=>field("pilotPick").value=String(index&&pilot.second?1:0);
    const dir=station.right?-1:1;
    pin(x,side?z+station.cushion:y,"#8cb9ff","Move seat",(a,b)=>{
      pick();s.x=round(a);
      if(side) s.cushion=clamp(round(b-z),.25,1.3);else s.y=round(sign*b);
    },21,side?16:dir*14);
    // The pilot and eye are rigidly attached to the seat.
    if(!station.forward||!station.front) return;
    const cyan="#6eeaff";
    if(side) {
      for(const up of [false,true]) {
        const q=station.forward.at(up?-1:0)!;
        pin(q[0],q[2],cyan,up?"Upper windshield edge":"Lower windshield edge",(a,b)=>{
          const angle=Math.atan2(b-ez,Math.max(.001,ex-a))*180/Math.PI;
          if(up) pilot.extraUp=clamp(round(angle-limitsAt(0).up),0,30);
          else pilot.extraDown=clamp(round(-angle-limitsAt(0).down),0,30);
        },-15,up?-17:17);
      }
    } else {
      const {grid}=station.front,outer=grid[0][8],inner=grid.at(-1)![8];
      const bearing=(a:number,b:number)=>round(Math.atan2(dir*(b-ey),ex-a)*180/Math.PI);
      pin(outer[0],outer[1],"#d4a0ff","Windshield split",(a,b)=>pilot.divide=clamp(-bearing(a,b),20,85),-8,dir*22);
      pin(inner[0],inner[1],cyan,"Inboard coverage",(a,b)=>pilot.extraIn=clamp(bearing(a,b)-20,0,25),-22,dir*8);
    }
  }

  let x0=0,y0=0,sx=1,sy=1,drag:{id:number;dx:number;dy:number}|undefined;
  const draw:DrawStructure=(c,side,X,Y)=>{
    if(!side) {x0=X(0);y0=Y(0);sx=X(1)-x0;sy=Y(1)-y0;}
    drawOutfit(p(),h.active(),deck(),editing()?li:-1,h.active()&&cargo?di:-1,showHull,c,side,X,Y);
    const pin=pins(c,side,X,Y);
    if(h.active()&&mode()==="aft") aft.draw(pin,c,side,X,Y);
    if(h.active()&&mode()==="cockpit"&&o().pilot?.deck===deck())
      p().fit!.stations.forEach((s,i)=>cockpitPins(pin,side,o().pilot!,s,i));
  };
  for(const id of ["guideTop","top"]) {
    const el=byId(id);
    el.addEventListener("pointerdown",e=>{
      if(el.classList.contains("placingPoint")||!editing()||!cargo||!field("showCabin").checked||e.button!==0||!(e.target instanceof HTMLCanvasElement)) return;
      const x=(e.offsetX-x0)/sx,y=(e.offsetY-y0)/sy;
      const hit=p().fit!.loads.map((s,i)=>({s,i})).reverse().find(({s})=>
        local(s)&&Math.abs(s.x-x)<=s.l/2&&y>=s.left&&y<=s.right);
      if(!hit) return;
      e.stopPropagation();li=hit.i;station=item().x;
      drag={id:e.pointerId,dx:item().x-x,dy:item().y-y};e.target.setPointerCapture(e.pointerId);
      h.begin();h.select();
    },true);
    el.addEventListener("pointermove",e=>{
      if(!drag||drag.id!==e.pointerId) return;
      e.stopPropagation();station=item().x=round(clamp((e.offsetX-x0)/sx+drag.dx,p().body.a,p().body.b));
      item().y=round(clamp((e.offsetY-y0)/sy+drag.dy,-30,30));h.update();
    },true);
    el.addEventListener("lostpointercapture",()=>{if(drag){drag=undefined;h.end();}},true);
  }
  return {draw,controls,selection,mode,aftControls:aft.controls,surface:aft.surface,chooseCabin:(service?:number)=>{
    tab=service==null?"seats":"services";
    if(service!=null){li=service;station=item().x;}
  },activate:(value:string)=>{
    panel=value;cargo=value==="cargo";station=NaN;
    if(value==="aft"||value==="cockpit") field("cabRoof").checked=false;
  },reset:()=>{li=di=priorDeck=-1;station=NaN;tab="seats";}};
}
