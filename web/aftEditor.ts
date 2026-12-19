import {byId,clamp,round,type Surface} from "./model";
import {area,assemblyObj,bounds,defaultAft,panelsFor,rad,rotate,snapHinges,splitZ,type Aft,type AftView} from "./aft";
import type {Outfit} from "./outfit";
import type {Plan} from "./cabin";
import type {DrawStructure} from "./layout";
import type {Pin} from "./handles";

type Hooks={plan:()=>Plan;deck:()=>number;change:(fn:()=>void)=>void;select:()=>void;
  update:()=>void;begin:()=>void;end:()=>void;setDeck:(n:number)=>void;reveal:()=>void;
  camera:(a:number,b:number,z:number)=>void;error:(message:string)=>void};
const input=(id:string)=>byId<HTMLInputElement>(id);
const btn=(id:string)=>byId<HTMLButtonElement>(id);
const fixed=(n:number)=>String(+n.toFixed(3));
const pairs=[["ramp","ramp"],["leaf","door"]] as const;
const dims=[["aftL","l",.05,300],["aftW","w",.05,50],["aftH","h",.05,50],
  ["aftX","x",-1000,1000],["aftY","y",-1000,1000],["aftZ","z",-1000,1000],
  ["aftSide","side",0,20],["aftTop","top",0,20],["aftSplit","split",-1000,1000],["aftTilt","tilt",-89,89]] as const;
export function aftEditor(state:{outfit:Outfit},hooks:Hooks,active:()=>boolean) {
  let surface:Surface|undefined;
  const design=()=>state.outfit.aft!,onDeck=()=>design()?.deck===hooks.deck();
  const legacyDoor=()=>state.outfit.hatches.find(d=>!d.side);
  const floor=()=>hooks.plan().floors[hooks.deck()];
  function view():AftView|undefined {
    const a=design();
    if(!a||!surface) return;
    return {design:a,panels:panelsFor(surface,a),helpers:active()&&onDeck()&&input("aftGuides").checked,
      payload:input("aftPayload").checked};
  }
  function controls() {
    byId("aftTools").hidden=!active()||!floor();
    if(!active()||!floor()) return;
    const a=design(),owner=a??legacyDoor(),other=!!owner&&owner.deck!==hooks.deck();
    byId("goAftDeck").hidden=!other;
    byId("aftBox").hidden=byId("aftMotion").hidden=!onDeck();
    input("aftEnabled").checked=onDeck();input("aftEnabled").disabled=other;
    byId("aftNote").textContent=other?"The aft opening belongs to deck "+(owner.deck+1)+".":
      a?"Move the payload with X, Y and Z in 3D or the teal center in either drawing. L, W and H resize it. Gold handles set clearance.":
      "Enable the cut to place a payload on the active deck. The outer envelope cuts the loft.";
    if(!onDeck()) return;
    for(const [id,key] of dims) if(input(id)!==typing)input(id).value=fixed(a[key]);
    for(const [id,key] of pairs) {
      input(id+"HX").value=fixed(a[key].x);input(id+"HZ").value=fixed(a[key].z);
      input(id+"Angle").value=fixed(a[key].angle);
      const r=input(id+"Spin");r.value=String(a[key].angle);r.style.setProperty("--pct",(180+a[key].angle)/3.6+"%");
    }
    const panels=view()?.panels;
    btn("aftObj").disabled=btn("aftSnap").disabled=!panels||(!panels.door.length&&!panels.ramp.length);
    const status=byId("aftStatus");
    if(!panels) {status.textContent="Waiting for loft…";return;}
    const size=(k:"ramp"|"door")=>panels[k].reduce((n,t)=>n+area(t),0);
    const issues=[];
    if(!panels.door.length&&!panels.ramp.length) issues.push("Envelope misses skin. Extend or move it aft.");
    else if(!panels.door.length||!panels.ramp.length) issues.push("Only one panel. Adjust the separation plane or envelope.");
    if(a.z<floor().z-.001) issues.push("Payload below deck.");
    if(a.x+a.l<hooks.plan().body.b-.01) issues.push("Check the aft end of the cut for remaining skin.");
    status.classList.toggle("bad",!!issues.length);
    status.textContent="Ramp "+size("ramp").toFixed(2)+" m² · Door "+size("door").toFixed(2)+" m²\n"+issues.join(" ");
  }
  function snap() {
    if(surface&&design()) snapHinges(design(),panelsFor(surface,design()));
  }
  input("aftEnabled").onchange=()=>{
    hooks.reveal();
    hooks.change(()=>{
      if(input("aftEnabled").checked) {
        const a=defaultAft(hooks.plan().body,floor(),hooks.deck());
        const legacy=legacyDoor();
        if(legacy) {
          a.x=legacy.x;a.l=Math.max(.5,hooks.plan().body.b-a.x+.2);
          a.w=Math.max(.1,legacy.w-2*a.side);a.h=Math.max(.1,legacy.h-a.top);
          a.z=floor().z+legacy.sill;a.split=a.z+a.h*.58;
          state.outfit.hatches=state.outfit.hatches.filter(d=>d.side);
        }
        state.outfit.aft=a;snap();
      } else delete state.outfit.aft;
    });
  };
  btn("goAftDeck").onclick=()=>{hooks.setDeck((design()??legacyDoor()!).deck);hooks.select();};
  function numeric(id:string,low:number,high:number,apply:(n:number)=>void) {
    const el=input(id);el.min=String(low);el.max=String(high);
    el.onchange=()=>{
      if(!onDeck()||!Number.isFinite(el.valueAsNumber)) {controls();return;}
      hooks.change(()=>apply(clamp(el.valueAsNumber,low,high)));
    };
  }
  let typing:HTMLInputElement|undefined;
  for(const [id,key,lo,hi] of dims) {
    const el=input(id);
    el.min=String(lo);el.max=String(hi);
    el.oninput=()=>{
      if(!onDeck()||!Number.isFinite(el.valueAsNumber))return;
      typing=el;hooks.begin();design()[key]=clamp(el.valueAsNumber,lo,hi);hooks.update();
    };
    el.onchange=el.onblur=()=>{
      if(!onDeck())return;
      if(typing!==el&&Number.isFinite(el.valueAsNumber)&&Number(fixed(design()[key]))!==el.valueAsNumber){
        hooks.begin();design()[key]=clamp(el.valueAsNumber,lo,hi);hooks.update();typing=el;
      }
      if(typing===el){typing=undefined;hooks.end();}
      el.value=fixed(design()[key]);
    };
  }
  for(const [id,key] of pairs) {
    numeric(id+"HX",-1000,1000,n=>design()[key].x=n);
    numeric(id+"HZ",-1000,1000,n=>design()[key].z=n);
    numeric(id+"Angle",-180,180,n=>design()[key].angle=n);
    const el=input(id+"Spin");
    el.oninput=()=>{if(onDeck()){hooks.begin();design()[key].angle=el.valueAsNumber;hooks.update();}};
    el.onchange=hooks.end;
  }
  for(const id of ["aftGuides","aftPayload"]) input(id).onchange=hooks.select;
  btn("aftFloor").onclick=()=>hooks.change(()=>design().z=floor().z);
  btn("aftSnap").onclick=()=>hooks.change(snap);
  btn("aftShut").onclick=()=>hooks.change(()=>design().ramp.angle=design().door.angle=0);
  btn("aftFocus").onclick=()=>{
    const a=design();hooks.camera(a.x-1,a.x+a.l+1,a.z+a.h/2);
  };
  btn("aftObj").onclick=()=>{
    const v=view();if(!v) return;
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([assemblyObj(v.design,v.panels)],{type:"text/plain"}));
    link.download="aft-assembly.obj";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  function draw(pin:Pin,...[c,side,X,Y]:Parameters<DrawStructure>) {
    const v=view();
    if(!v||!active()||!onDeck()) return;
    const a=v.design;
    c.save();c.lineWidth=1.2;
    for(const k of ["ramp","door"] as const) {
      c.beginPath();
      for(const tri of v.panels[k]) {
        tri.forEach((point,i)=>{
          const q=rotate(point,a[k]),x=X(q[0]),y=Y(q[side?2:1]);
          if(!i) c.moveTo(x,y);else c.lineTo(x,y);
        });
        c.closePath();
      }
      c.strokeStyle=k==="ramp"?"#ffab5255":"#77bffa55";c.stroke();
    }
    if(!v.helpers) {c.restore();return;}
    const teal="#53e4ce",gold="#ffdb6e",pink="#ff89c6";
    const [lo,hi]=bounds(a);
    for(const margin of [true,false]) {
      const [l,h]=bounds(a,margin),j=side?2:1;
      c.strokeStyle=margin?gold:teal;c.fillStyle=margin?"#ffd58114":"#43d7cd38";
      c.setLineDash(margin?[5,3]:[]);
      c.beginPath();c.rect(X(l[0]),Y(h[j]),X(h[0])-X(l[0]),Y(l[j])-Y(h[j]));
      c.fill();c.stroke();
    }
    const mid=a.x+a.l/2,b=a.x+a.l;
    function segment(x:number,y:number,u:number,v:number,color:string) {
      c.strokeStyle=color;c.lineWidth=2;c.beginPath();c.moveTo(X(x),Y(y));c.lineTo(X(u),Y(v));c.stroke();
    }
    if(side) {
      segment(a.x,splitZ(a,a.x),b,splitZ(a,b),pink);
      pin(mid,a.split,pink,"Plane height",(_,z)=>a.split=round(z),0,-29);
      pin(b,splitZ(a,b),pink,"Plane pitch",(_,z)=>a.tilt=round(clamp(Math.atan2(z-a.split,a.l/2)/rad,-89,89)),23,0);
    }
    for(const k of ["ramp","door"] as const) {
      const j=a[k],color=k==="ramp"?"#ffab52":"#77bffa";
      if(!side) segment(j.x,lo[1],j.x,hi[1],color);
      pin(j.x,side?j.z:a.y,color,k+" hinge",(x,y)=>{j.x=round(x);if(side) j.z=round(y);},-12,k==="ramp"?17:-17);
    }
    const l=a.l,w=a.w,h=a.h;
    pin(mid,side?a.z+h/2:a.y,teal,"Move payload",(x,y)=>{
      a.x=round(x-l/2);if(side) a.z=round(y-h/2);else a.y=round(y);
    });
    pin(b,side?a.z+h:a.y+w/2,teal,"Resize payload",(x,y)=>{
      a.l=clamp(round(x-a.x),.05,300);
      if(side) a.h=clamp(round(y-a.z),.05,50);else a.w=clamp(round(2*(y-a.y)),.05,50);
    },10,-12);
    pin(b,side?a.z:a.y-w/2,teal,"Payload length",x=>a.l=clamp(round(x-a.x),.05,300),16,10);
    pin(a.x+l*.15,side?a.z+h:a.y+w/2,teal,side?"Payload height":"Payload width",(_,y)=>{
      if(side) a.h=clamp(round(y-a.z),.05,50);
      else a.w=clamp(round(2*(y-a.y)),.05,50);
    },0,-18);
    pin(a.x+l*.72,side?hi[2]:hi[1],gold,side?"Top clearance":"Side clearance",(_,y)=>{
      if(side) a.top=clamp(round(y-a.z-a.h),0,20);else a.side=clamp(round(y-a.y-a.w/2),0,20);
    },0,-18);
    c.restore();
  }
  return {draw,controls,view,surface:(s?:Surface)=>{surface=s;}};
}
