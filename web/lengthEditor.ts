import {byId,clamp,fine,round,request} from "./model";
import {changeLength,type Assembly,type Operation} from "./length";
import type {Dragger} from "./draggers";
import type {Body} from "./airframe";
import type {DrawStructure} from "./layout";
import {handles} from "./handles";

type Hooks={active:()=>boolean;body:()=>Body;render:()=>void;
  preview:(xs:number[],body:Body)=>void;commit:(draft:Assembly)=>void;error:(msg:string)=>void};
const inp=(id:string)=>byId<HTMLInputElement>(id);
const fmt=(n:number)=>Number(n.toFixed(4))+" m";
export function lengthEditor(state:Assembly,h:Hooks) {
  const enabled=inp("cutEnabled"),mode=inp("lengthMode"),a=inp("cutFirst"),b=inp("cutLast");
  const extra=inp("plugLength"),carry=inp("carryLayout"),go=byId<HTMLButtonElement>("applyLength");
  const active=()=>h.active()&&enabled.checked;
  const shorten=()=>mode.value==="shorten";
  const operation=():Operation=>({x:a.valueAsNumber,delta:shorten()?a.valueAsNumber-b.valueAsNumber:extra.valueAsNumber,carry:carry.checked});
  const planes=()=>!active()||!a.value?[]:(shorten()?[a.valueAsNumber,b.valueAsNumber]:[a.valueAsNumber]).filter(Number.isFinite);
  let working=false;
  function refresh() {
    const body=h.body();if(!body)return;
    h.preview(planes().filter(x=>x>=body.a&&x<=body.b),body);
    byId("lengthSettings").hidden=!enabled.checked;
    if(!active())return;
    byId("secondPlane").hidden=!shorten();byId("stretchInput").hidden=shorten();
    const op=operation(),length=body.b-body.a;
    const valid=Number.isFinite(op.x)&&Number.isFinite(op.delta)&&op.x>=body.a+.049999&&
      op.x-Math.min(0,op.delta)<=body.b-.049999&&(shorten()?-op.delta:op.delta)>=.049999;
    go.disabled=working||!valid;
    go.textContent=working?"Checking loft…":shorten()?"Shorten":"Stretch";
    byId("newLength").textContent=valid?fmt(length)+" → "+fmt(length+op.delta):"Check planes · 0.05 m minimum spacing";
    let help=shorten()?"Remove the band from A to B. Unequal contours meet at their average.":"Insert a constant section at A.";
    if(!state.profile)help+=" Circular controls are interpolated through the join.";
    if(valid){
      const draft=operation();
      try{
        const next=changeLength(state,draft);
        const seats=(s:Assembly)=>s.cabin.blocks.reduce((n,p)=>n+p.count,0);
        const lost=seats(state)-seats(next),frames=state.layout.frames.length-next.layout.frames.length;
        if(lost||frames)help+=" Removes "+lost+" seats and "+frames+" frames.";
        if(next.cabin.blocks.length>state.cabin.blocks.length)help+=" Splits seating at the cut.";
        if(shorten()&&carry.checked)help+=" Review equipment at the join.";
      }catch(e){go.disabled=true;help=(e as Error).message;}
    }
    byId("lengthHelp").textContent=help;
  }
  function update(){refresh();h.render();}
  function start() {
    const body=h.body(),l=body.b-body.a;
    a.value=String(round(body.a+.42*l));b.value=String(round(body.a+.55*l));
    extra.value=String(round(Math.min(2,.1*l)));
  }
  enabled.onchange=()=>{if(enabled.checked&&(!a.value||+a.value<h.body().a||+a.value>=h.body().b))start();update();};
  for(const field of [mode,a,b,extra,carry])field.oninput=field.onchange=update;
  function position(i:number,x:number){
    const body=h.body();
    const lo=i&&a.value?+a.value+.05:body.a+.05,hi=!i&&shorten()&&b.value?+b.value-.05:body.b-.05;
    (i?b:a).value=String(fine(clamp(x,lo,hi)));
  }
  function draggers():Dragger[]{
    if(!active()||!a.value)return [];
    const body=h.body();
    return planes().map((x,i):Dragger=>{
      x=clamp(x,body.a,body.b);
      const s=body.at(x),r=Math.max(.35,s.h,s.w)*1.24;
      const label=i?"B":"A";
      return {label,name:"Move cutting plane "+label,axis:0,previewOnly:true,point:[x,s.y,(s.mid??s.z)+r],
        offset:[i?18:-18,-18],color:i?"#ff986d":"#5ce1f3",move:dx=>{position(i,x+dx);update();}};
    });
  }
  const pins=handles({begin:()=>{},end:()=>{},update},active);
  const draw:DrawStructure=(c,side,X,Y)=>{
    if(!active())return;
    const pin=pins(c,side,X,Y),xs=planes(),height=c.canvas.clientHeight;
    c.save();
    if(xs.length===2){
      c.fillStyle="#ff92631b";c.fillRect(X(xs[0]),60,X(xs[1])-X(xs[0]),height-90);
    }
    for(const [i,x] of xs.entries()){
      const color=i?"#ff986d":"#5ce1f3",label=i?"B":"A",at=height-(i?75:52);
      c.strokeStyle=color;c.lineWidth=1.5;c.setLineDash([6,4]);
      c.beginPath();c.moveTo(X(x),60);c.lineTo(X(x),height-33);c.stroke();c.setLineDash([]);
      c.font="bold 12px Plex,monospace";c.fillStyle=color;c.textAlign="left";c.fillText(label,X(x)+9,at+4);
      pin(x,0,color,"Cutting plane "+label,v=>position(i,v),0,at-Y(0));
    }
    c.restore();
  };
  go.onclick=async()=>{
    if(working)return;
    const key=JSON.stringify(state),op=operation();
    working=true;refresh();h.error("");
    try{
      const draft=changeLength(state,op);
      await request("preview",draft.profile??draft.design);
      if(JSON.stringify(state)!==key||JSON.stringify(op)!==JSON.stringify(operation())||!active())
        throw Error("The design or cutting planes changed. Review the cut before applying again.");
      enabled.checked=false;
      h.commit(draft);start();
    }catch(e){h.error((e as Error).message);}
    finally{working=false;update();}
  };
  function snapshot(){return {enabled:enabled.checked,mode:mode.value,first:a.value,last:b.value,extra:extra.value,carry:carry.checked};}
  function restore(v?:ReturnType<typeof snapshot>){
    enabled.checked=!!v?.enabled;mode.value=v?.mode==="shorten"?"shorten":"stretch";carry.checked=v?.carry!==false;
    start();
    if(v)for(const [field,value] of [[a,v.first],[b,v.last],[extra,v.extra]] as const)if(value&&Number.isFinite(+value))field.value=value;
    update();
  }
  return {draw,refresh,restore,snapshot,draggers};
}
