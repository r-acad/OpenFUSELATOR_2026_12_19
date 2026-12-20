import {byId,clamp,fine,request} from "./model";
import {domain,type Profiles,type Tailstrike} from "./profiles";
import type {Dragger} from "./draggers";

const fields={x:"tailX",y:"tailY",z:"tailZ",pitch:"tailPitch",bank:"tailBank",bankPitch:"tailBankPitch"};
const keys=Object.keys(fields) as (keyof typeof fields)[];
const input=(id:string)=>byId<HTMLInputElement>(id);
const deg=Math.PI/180;
export const planeColors=["#fa8a54","#ba95ff"];
export function planeZ(t:Tailstrike,banked:boolean,x:number,y:number){
  // First roll the normal about X, then pitch it about fixed Y. The
  // lateral slope in the resulting plane includes the pitch cosine.
  const a=(banked?t.bankPitch:t.pitch)*deg;
  return t.z+(x-t.x)*Math.tan(a)+(banked?(y-t.y)*Math.tan(t.bank*deg)/Math.cos(a):0);
}
export function readTailstrike(raw:any):Tailstrike|undefined{
  if(raw==null)return;
  const t={enabled:raw.enabled??true,x:raw.x,y:raw.y,z:raw.z,pitch:raw.pitch,bank:raw.bank,bankPitch:raw.bankPitch};
  if(typeof t.enabled!=="boolean"||keys.some(k=>!Number.isFinite(t[k]))||
      t.x< -50||t.x>250||Math.abs(t.y)>100||t.z< -100||t.z>30||
      t.pitch<0||t.pitch>89||Math.abs(t.bank)>89||t.bankPitch<0||t.bankPitch>89)
    throw Error("Invalid tailstrike definition.");
  return t;
}
export function visibleTail(d:Profiles|null){
  return d?.tailstrike?.enabled&&input("showTail").checked?d.tailstrike:undefined;
}

type Scale=(v:number)=>number;
export function gearOutline(d:Profiles,side:boolean){
  const t=visibleTail(d);
  return t?[{x:t.x,y:side?t.z:t.y}]:[];
}
export function drawTail(c:CanvasRenderingContext2D,d:Profiles,side:boolean,X:Scale,Y:Scale){
  const t=visibleTail(d);if(!t)return;
  const [a,b]=domain(d),end=Math.max(t.x,b)+.025*(b-a);
  const x=X(t.x),y=Y(side?t.z:t.y);
  c.save();
  const light=input("lightBackground").checked;
  c.lineWidth=1.65;
  if(side)for(const i of [0,1]){
    c.strokeStyle=light?(i?"#722ecc":"#cd4d14"):planeColors[i];
    c.setLineDash(i?[6,5]:[]);
    const z=(v:number)=>Y(planeZ(t,!!i,v,0));
    c.beginPath();c.moveTo(x,z(t.x));c.lineTo(X(end),z(end));c.stroke();
  }
  c.setLineDash([]);c.fillStyle="#1a2028";c.strokeStyle=planeColors[0];
  c.beginPath();c.arc(x,y,5,0,Math.PI*2);c.fill();c.stroke();
  c.beginPath();c.moveTo(x-9,y);c.lineTo(x+9,y);c.moveTo(x,y-9);c.lineTo(x,y+9);c.stroke();
  c.font="11px Plex, monospace";c.fillStyle=light?"#9c3910":"#ffa574";
  c.textAlign="center";c.fillText("GEAR",x,y+17);c.restore();
}

export function tailPanel(state:{profile:Profiles|null;ground:number},edit:(fn:()=>void)=>void,redraw:()=>void){
  const status=byId("tailStatus"),enabled=input("tailEnabled"),editButton=byId("tailEdit");
  let stamp="",timer=0;
  function settings(d:Profiles):Tailstrike{
    const [a,b]=domain(d);
    return d.tailstrike??{enabled:false,x:fine(a+.58*(b-a)),y:0,z:state.ground,pitch:10,bank:5,bankPitch:10};
  }
  function expand(on:boolean){
    byId("tailInputs").hidden=!on;editButton.textContent=on?"Collapse":"Set up";
    editButton.setAttribute("aria-expanded",String(on));
  }
  function update(patch:Partial<Tailstrike>){
    const d=state.profile;if(!d||input("optSetup").disabled)return;
    edit(()=>d.tailstrike={...settings(d),...patch});
  }
  function check(d:Profiles|undefined){
    const key=d?JSON.stringify({...d,payloadSpheres:undefined,params:{...d.params,stationX:0}}):"";
    if(key===stamp)return;
    stamp=key;window.clearTimeout(timer);
    status.hidden=!d;
    if(!d)return;
    status.classList.remove("failed");
    status.textContent="Checking fuselage clearance…";
    timer=window.setTimeout(async()=>{
      try{
        const {tailGaps:g}=await request<{tailGaps:number[]}>("cfd/opt-clearance",
          {...d,payloadSpheres:undefined,optimization:{tailstrike:d.tailstrike}});
        if(stamp!==key)return;
        if(g?.length!==2)throw Error("Restart Fuselator for tailstrike checks.");
        const hit=g.some(v=>v< -1e-7);
        const fmt=(v:number)=>(Math.abs(v)<1e-7?0:v*1000).toFixed(2)+" mm";
        status.classList.toggle("failed",hit);
        status.textContent=(hit?"Fuselage intersects the ground":"Minimum fuselage clearance")+"\nPitch  "+fmt(g[0])+"\nBanked  "+fmt(g[1]);
      }catch(e){if(stamp===key){status.textContent=String(e);status.classList.add("failed");}}
    },280);
  }
  function refresh(){
    const d=state.profile;
    if(!d){check(undefined);return;}
    const t=settings(d);
    enabled.checked=t.enabled;
    for(const k of keys)input(fields[k]).value=String(t[k]);
    input("tailVisible").checked=input("showTail").checked;
    check(t.enabled?d:undefined);
  }
  editButton.onclick=()=>expand(byId("tailInputs").hidden);
  enabled.onchange=()=>{
    if(enabled.checked){expand(true);input("showTail").checked=true;}
    update({enabled:enabled.checked});
  };
  byId("tailGround").onclick=()=>update({z:state.ground});
  byId("tailSlice").onclick=()=>{if(state.profile)update({x:state.profile.params.stationX});};
  input("showTail").oninput=()=>{input("tailVisible").checked=input("showTail").checked;redraw();};
  input("tailVisible").onchange=()=>{input("showTail").checked=input("tailVisible").checked;redraw();};
  for(const k of keys){
    const el=input(fields[k]);
    el.onchange=()=>{if(el.reportValidity())update({[k]:el.valueAsNumber});};
  }
  function handles():Dragger[]{
    const t=visibleTail(state.profile);
    if(!t||input("optSetup").disabled)return [];
    return (["x","y","z"] as const).map((k,i)=>{
      const el=input(fields[k]),start=t[k];
      return {point:[t.x,t.y,t.z],axis:i as 0|1|2,name:"Move gear "+k.toUpperCase(),
        label:"G "+k.toUpperCase(),color:"#ff995e",offset:([[37,0],[-36,0],[0,-30]] as [number,number][])[i],
        move:delta=>{t[k]=fine(clamp(start+delta,+el.min,+el.max));refresh();redraw();}};
    });
  }
  return {refresh,handles};
}
