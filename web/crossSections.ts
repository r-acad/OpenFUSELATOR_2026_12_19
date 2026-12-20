import {byId,clamp,fine,resize} from "./model";
import {instances,sphereIndex,type spherePanel} from "./payload";
import {colors,exponents,type CrossSection,type ProfileState} from "./profiles";
import {visibleTail,planeColors,planeZ} from "./tailstrike";
import {gridStep} from "./drawing";

type Hooks={begin:()=>void;end:()=>void;payload:ReturnType<typeof spherePanel>};
type Hit={x:number;y:number;index:number;mirror:boolean};
const field=(id:string)=>byId<HTMLInputElement>(id);
const locked=()=>byId<HTMLFieldSetElement>("optSetup").disabled;

// Both canvases use the same section and the same payload objects in the main
// document. Only the screen transform and zoom are local to each drawing.
export function sectionGraph(state:ProfileState,hooks:Hooks){
  const button=byId<HTMLButtonElement>("sectionPlace");
  const radius=field("sectionRadius"),symmetric=field("sectionSymmetry");
  let child:Window|null=null,paintChild:(()=>void)|undefined,current:CrossSection|undefined;
  let placing=false;
  function arm(next:boolean){
    placing=next&&!locked();
    button.setAttribute("aria-pressed",String(placing));
    button.textContent=placing?"Cancel placement":"+ Sphere here";
    byId("sectionHint").textContent=placing?"Click the graph to place the centre.":"Click + Sphere here, then click the graph. Drag a centre to adjust Y and Z.";
    draw();
  }
  button.onclick=()=>arm(!placing);
  radius.onchange=symmetric.onchange=()=>draw();
  function attach(canvas:HTMLCanvasElement,large:boolean){
    let zoom=1,tx=0,ty=0,cx=0,cy=0,scale=1,hits:Hit[]=[];
    let drag:{id:number;hit:Hit;dx:number;dy:number}|undefined;
    let pan:{id:number;x:number;y:number}|undefined;
    const world=(x:number,y:number)=>({y:fine(clamp((x-cx)/scale,-20,20)),z:fine(clamp((cy-y)/scale,-20,20))});
    function render(){
      const d=state.profile,s=current;
      const {w,h,c}=resize(canvas);
      if(!s||!d||!w||!h)return;
      const light=field("lightBackground").checked;
      const active=large||!byId("sectionPayload").hidden;
      canvas.style.cursor=placing&&active?"crosshair":"default";
      canvas.style.background=light?"#f5f8fc":"#10151b";
      const pad=large?96:32;
      scale=zoom*Math.min((w-pad)/Math.max(.15,2*s.w),(h-pad)/Math.max(.15,2*s.h));
      if(scale<=0)return;
      cx=w/2+tx;cy=h/2+ty+s.mid*scale;
      const X=(y:number)=>cx+y*scale,Y=(z:number)=>cy-z*scale;
      const line=(x:number,y:number,a:number,b:number,color:string)=>{
        c.strokeStyle=color;c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.stroke();
      };
      c.font=large?"12px monospace":"10px monospace";c.textAlign="center";c.textBaseline="middle";
      const spacing=gridStep(scale,large?60:24),step=spacing*scale;
      const grid=light?"#dce4ec":"#202933",text=light?"#30495e":"#99aabb";
      c.fillStyle=text;
      for(let i=Math.ceil(-cx/step);i*step+cx<=w;i++){
        const x=X(i*spacing);line(x,0,x,h,grid);if(large)c.fillText(String(fine(i*spacing)),x,h-14);
      }
      for(let i=Math.ceil(-cy/step);i*step+cy<=h;i++){
        const y=Y(-i*spacing);line(0,y,w,y,grid);if(large)c.fillText(String(fine(-i*spacing)),26,y);
      }
      c.setLineDash([4,3]);c.strokeStyle=light?"#8e9cad":"#45515a";
      c.strokeRect(X(-s.w),Y(s.mid+s.h),2*scale*s.w,2*scale*s.h);
      line(cx,0,cx,h,text);line(0,cy,w,cy,text);c.setLineDash([]);
      c.beginPath();for(const p of s.ring)c.lineTo(X(p.x),Y(p.y));c.closePath();
      c.fillStyle=light?"#266fac10":"#ffd36e0d";c.fill();
      c.lineWidth=large?2.3:1.75;c.strokeStyle=light?"#165885":colors.slice;c.stroke();
      line(X(-s.w),Y(s.z),X(s.w),Y(s.z),light?"#c8612d":colors.maxWidth);
      const gear=visibleTail(d);
      if(gear)for(const i of [0,1]){
        const left=-cx/scale,right=(w-cx)/scale;
        const color=light?(i?"#722ecc":"#cd4d14"):planeColors[i];c.setLineDash(i?[6,5]:[]);
        line(0,Y(planeZ(gear,!!i,s.x,left)),w,Y(planeZ(gear,!!i,s.x,right)),color);
      }
      c.setLineDash([]);
      c.fillStyle=text;c.fillText(large?"Y →    Z ↑    metres":"YZ",large?85:15,15);
      hits=[];
      if(field("sphereVisible").checked)for(const p of instances(d.payloadSpheres??[])){
        const dx=p.x-s.x;
        if(Math.abs(dx)>p.r)continue;
        const x=X(p.y),y=Y(p.z),r=scale*Math.sqrt(Math.max(0,p.r*p.r-dx*dx)),at=Math.abs(dx)<1e-6;
        c.setLineDash(at?[]:[3,3]);
        c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle="#ffa72655";c.fill();
        c.strokeStyle=light?"#a45000":p.index===sphereIndex()?"#fff2bf":"#ffad38";c.stroke();c.setLineDash([]);
        if(at){
          hits.push({x,y,index:p.index,mirror:p.mirror});
          c.fillStyle=light?"#924700":"#ffd677";c.beginPath();c.arc(x,y,3,0,Math.PI*2);c.fill();
          if(!p.mirror)c.fillText(String(p.index+1),x,y-Math.max(5,r)-10);
        }
      }
    }
    function fit(){zoom=1;tx=ty=0;render();}
    canvas.oncontextmenu=e=>e.preventDefault();
    canvas.ondblclick=fit;
    canvas.onwheel=e=>{
      if(!large&&!e.ctrlKey)return;
      e.preventDefault();
      const next=clamp(zoom*Math.exp(-e.deltaY*.0015),1,30);
      tx=e.offsetX-canvas.clientWidth/2-(e.offsetX-canvas.clientWidth/2-tx)*next/zoom;
      ty=e.offsetY-canvas.clientHeight/2-(e.offsetY-canvas.clientHeight/2-ty)*next/zoom;
      zoom=next;if(zoom===1)tx=ty=0;render();
    };
    canvas.onpointerdown=e=>{
      if(!current||!state.profile||(!large&&byId("sectionPayload").hidden))return;
      if(e.button!==0||e.shiftKey){
        pan={id:e.pointerId,x:e.clientX-tx,y:e.clientY-ty};canvas.setPointerCapture(e.pointerId);return;
      }
      if(locked())return;
      if(placing){
        if(!radius.reportValidity()||!Number.isFinite(radius.valueAsNumber))return;
        hooks.payload.place({x:current.x,...world(e.offsetX,e.offsetY),r:radius.valueAsNumber,symmetric:symmetric.checked});
        arm(false);return;
      }
      const hit=hits.find(p=>Math.hypot(p.x-e.offsetX,p.y-e.offsetY)<11);
      if(!hit)return;
      hooks.payload.select(hit.index);
      hooks.begin();canvas.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,hit,dx:hit.x-e.offsetX,dy:hit.y-e.offsetY};
    };
    canvas.onpointermove=e=>{
      if(pan?.id===e.pointerId){tx=e.clientX-pan.x;ty=e.clientY-pan.y;render();return;}
      if(drag?.id!==e.pointerId||locked())return;
      const p=state.profile?.payloadSpheres?.[drag.hit.index];if(!p)return;
      const v=world(e.offsetX+drag.dx,e.offsetY+drag.dy);
      p.y=drag.hit.mirror?-v.y:v.y;p.z=v.z;hooks.payload.select(drag.hit.index);
    };
    canvas.onlostpointercapture=()=>{if(drag)hooks.end();drag=pan=undefined;};
    return {render,fit};
  }
  const main=attach(byId<HTMLCanvasElement>("profileSection"),false);
  function draw(){
    main.render();if(child&&!child.closed)paintChild?.();
  }
  byId("popSection").onclick=()=>{
    if(child&&!child.closed){child.focus();return;}
    const win=window.open("","_blank");
    if(!win){window.alert("Allow pop-ups to open the section drawing.");return;}
    child=win;
    const doc=win.document;
    doc.title="Cross sections · Fuselator";
    const css=doc.createElement("link");css.rel="stylesheet";css.href=new URL("/app.css",location.href).href;doc.head.append(css);
    doc.body.className="sectionWindow";
    doc.body.innerHTML=`
      <header><strong>Cross sections</strong><select id="station" aria-label="Shape station"></select>
      <label>Station X <input type="number" step=".1" id="stationX"> m</label>
      <label><input id="sym" type="checkbox"> Link exponents</label>
      <label>Width <input type="number" id="nWidth" step=".05"></label>
      <label>Upper <input type="number" id="nUpper" step=".05"></label>
      <label>Lower <input type="number" id="nLower" step=".05"></label>
      <button id="return">Return to model</button></header>
      <canvas aria-label="Cross section and payload spheres"></canvas>
      <div><strong id="x"></strong><button class="outline" id="add">+ Sphere here</button>
      <label>Radius <input id="radius" type="number" step="any" min=".001" max="20" required> m</label>
      <label><input id="mirror" type="checkbox"> Symmetric about XZ</label>
      <button id="undo">Undo</button><button id="fit">Fit</button><small id="hint"></small></div>`;
    const el=(id:string)=>doc.getElementById(id) as HTMLInputElement;
    const graph=attach(doc.querySelector("canvas")!,true);
    for(const id of ["station","stationX","sym",...exponents]){
      el(id).onchange=()=>{
        const main=field(id);
        if(id==="sym")main.checked=el(id).checked;else main.value=el(id).value;
        main.dispatchEvent(new Event("change"));
        if(id!=="sym")el(id).value=main.value;
        graph.fit();
      };
    }
    el("add").onclick=()=>arm(!placing);
    el("radius").onchange=()=>{if(el("radius").reportValidity())radius.value=el("radius").value;else el("radius").value=radius.value;};
    el("mirror").onchange=()=>symmetric.checked=el("mirror").checked;
    el("return").onclick=()=>win.close();
    el("fit").onclick=graph.fit;
    el("undo").onclick=()=>byId("undo").click();
    paintChild=()=>{
      if(!current||!state.profile)return;
      const station=byId<HTMLSelectElement>("station");
      if(el("station").innerHTML!==station.innerHTML)el("station").innerHTML=station.innerHTML;
      for(const id of ["station","stationX",...exponents])if(id==="station"||doc.activeElement!==el(id))el(id).value=field(id).value;
      el("sym").checked=field("sym").checked;
      el("x").textContent="Slice X "+fine(current.x)+" m";
      el("mirror").checked=symmetric.checked;
      if(doc.activeElement!==el("radius"))el("radius").value=radius.value;
      el("add").textContent=button.textContent;
      el("add").disabled=locked()||(state.profile.payloadSpheres?.length??0)>=256;
      el("undo").disabled=field("undo").disabled;
      el("hint").textContent=placing?"Click to place the sphere centre":"Drag a centre · Wheel to zoom · Shift-drag to pan";
      graph.render();
    };
    const undo=byId<HTMLButtonElement>("undo");
    const monitor=new MutationObserver(()=>el("undo").disabled=undo.disabled);
    monitor.observe(undo,{attributes:true,attributeFilter:["disabled"]});
    win.addEventListener("resize",graph.render);
    win.addEventListener("pagehide",()=>{monitor.disconnect();child=null;paintChild=undefined;arm(false);},{once:true});
    css.onload=graph.render;paintChild();
  };
  window.addEventListener("pagehide",()=>child?.close());
  return (s?:CrossSection)=>{
    current=s;
    if(!s){child?.close();arm(false);return;}
    draw();
  };
}
