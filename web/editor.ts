import {pointLabels} from "./pointLabels";
import {byId,canX,canY,canMoveCenter,linked,clamp,fine,guide,lime,limits,pointName,resize,type Design} from "./model";
import {drawing,gridStep,inspectionLine,marker,constraintDialog} from "./drawing";
import {canDeleteControl,removePoint} from "./model";
import type {DrawStructure} from "./layout";
import {drawOutlines,outlines,type Wings} from "./wings";

type State = {design:Design; index:number; wings?:Wings};
type Context = CanvasRenderingContext2D;
const mono = "11px Plex, monospace";

function line(c:Context, x:number,y:number, x2:number,y2:number, stroke:string, width=1) {
  c.beginPath(); c.moveTo(x,y); c.lineTo(x2,y2);
  c.strokeStyle=stroke; c.lineWidth=width; c.stroke();
}
function dot(c:Context,x:number,y:number,r:number,fill:string,stroke?:string,width=1) {
  c.beginPath(); c.arc(x,y,r,0,2*Math.PI);
  c.fillStyle=fill; c.fill();
  if (stroke) { c.strokeStyle=stroke; c.lineWidth=width; c.stroke(); }
}
const pixel = (v:number) => Math.floor(v)+0.5;

export function crossSection(r:number) {
  const {c,w,h}=resize(byId("circle"));
  const x = pixel(w/2), y = pixel(h/2);
  const radius = Math.max(2, (h-24)*0.5*r/Math.max(1.7,r));
  for(let i=x%16;i<w;i+=16) line(c,i,0,i,h,"#1e2329");
  for(let i=y%16;i<h;i+=16) line(c,0,i,w,i,"#1e2329");
  c.setLineDash([4,4]);
  line(c,0,y,w,y,"#48525c"); line(c,x,0,x,h,"#48525c");
  c.setLineDash([]);
  dot(c,x,y,radius,"#bcf66910",lime,1.6);
  const dx = radius*Math.cos(0.65), dy = radius*Math.sin(0.65);
  line(c,x,y,x+dx,y-dy,lime,1.2);
  dot(c,x,y,2.4,lime); dot(c,x+dx,y-dy,2.9,lime);
  line(c,x+dx,y-dy,x+dx+12,y-dy,"#a4d95f");
  c.font=mono; c.fillStyle=lime;
  c.fillText("R "+r.toFixed(2),x+dx+16,y-dy+4);
}

export function editor(id:"side"|"top", state:State, select:(index:number)=>void,
                       begin:()=>void, change:()=>void, end:()=>void,drawStructure:DrawStructure,error:(s:string)=>void,
                       slice:{inspection:()=>number|undefined;moveSlice:(x:number)=>void}) {
  const side = id==="side", coord = side ? "z" : "y";
  const section = byId(id);
  section.innerHTML = `
    <canvas aria-label="${id} guide"></canvas>
    <div class="viewhead">
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round">
        <path d="M10 1.5 18 6v8l-8 4.5L2 14V6Z M2 6l8 4.5L18 6M10 10.5v8"/>
        <path d="${side ? "M2 6l8 4.5v8L2 14Z" : "M10 1.5 18 6l-8 4.5L2 6Z"}" fill="currentColor" />
      </svg><h3>${side ? "Side" : "Top"} view</h3><small>X${coord.toUpperCase()}</small>
      <div class="spacer"></div><button class="icon expand" title="Maximize view"><i data-lucide="maximize"></i></button>
    </div>`;
  const canvas = section.querySelector("canvas")!;
  const view=drawing(section,draw,e=>{
    const pts=state.design.points,x=view.snap((e.offsetX-x0)/sx),i=pts.findIndex(p=>p.x>x);
    if(i<1||pts.length>=24||x-pts[i-1].x<.049999||pts[i].x-x<.049999) {
      error("Click between two control points, at least 0.05 m from either point.");return;
    }
    const a=pts[i-1],b=pts[i],t=(x-a.x)/(b.x-a.x);
    const mix=(v:number,w:number)=>fine(v+t*(w-v));
    const p={x,y:mix(a.y,b.y),z:mix(a.z,b.z),w:mix(a.w,b.w),r:1};
    p.r=clamp(view.snap(Math.abs((y0-e.offsetY)/sy-p[coord])),.04,4);
    begin();pts.splice(i,0,p);state.index=i;change();end();
  });
  type Hit = {index:number; sign:number; x:number; y:number};
  let handles:Hit[] = [], sx=1,sy=1, x0=0,y0=0;
  let drag:{handle:Hit; startX:number; startY:number; center:boolean; x:number; r:number; offset:number}|null=null;
  let hover:Hit|undefined;
  let sliceOffset:number|undefined;
  function draw() {
    const {w,h,c}=resize(canvas);
    if (!w || !h) return;
    const {design,index}=state;
    const a=design.points, length=a.at(-1)!.x;
    const wings=outlines(state.wings,side),outline=wings.flat();
    view.setFull(a.length>=24);
    if (!drag) {
      const max = Math.max(1.7,...outline.map(p=>Math.abs(p.y)),...a.map(p=>Math.max(Math.abs(p.y),Math.abs(p.z))+p.r));
      const start=Math.min(0,...outline.map(p=>p.x)),stop=Math.max(length,...outline.map(p=>p.x));
      x0 = Math.max(35,w*.085);
      sx = Math.max(1,w-x0-Math.max(25,w*.06))/(stop-start);
      y0 = pixel(h*.5+9);
      sy = sx = Math.max(.1,Math.min(sx, (h-92)/(2*max)));
      x0=(w-sx*(start+stop))/2;
      [x0,y0,sx,sy]=view.transform(x0,y0,sx,sy);
    }
    const X=(x:number)=>x0+x*sx, Y=(y:number)=>y0-y*sy;
    const light=byId<HTMLInputElement>("lightBackground").checked;
    const step=gridStep(sx,54),vertical=gridStep(sy,32);
    c.font=mono;
    c.textAlign="center"; c.textBaseline="middle";
    for (let j=Math.ceil(-x0/sx*4/step); X(j*step/4)<w; j++) {
      const x=pixel(X(j*step/4));
      line(c,x,0,x,h,light?(j%4?"#e1e7ed":"#ccd5de"):j%4?"#1b2026":"#242a31");
      if (j>=0 && j%4===0 && x<w-12) {
        c.fillStyle="#778390"; c.fillText(String(fine(j*step/4)),x,h-17);
      }
    }
    for(let j=Math.ceil((y0-h)*4/sy/vertical);Y(j*vertical/4)>=0;j++) {
      const y=pixel(Y(j*vertical/4));
      line(c,0,y,w,y,light?(j%4?"#e1e7ed":"#ccd5de"):j%4?"#1b2026":"#242a31");
      if (j%4===0 && y>46 && y<h-30) {
        c.fillStyle="#778390"; c.fillText(String(fine(j*vertical/4)),22,y);
      }
    }
    c.setLineDash([6,5]);
    line(c,28,y0,w,y0,"#5a6671");
    const chosen=a[index], cx=pixel(X(chosen.x));
    c.setLineDash([3,5]);
    const inspection=slice.inspection();
    if(inspection===undefined) line(c,cx,45,cx,h-29,"#bcf66977");
    else inspectionLine(c,X(inspection),h);
    c.setLineDash([]);
    const curve=Array.from({length:161},(_,i)=>guide(design,i/160));
    c.beginPath();
    for (const p of curve) c.lineTo(X(p.x),Y(p[coord]+p.r));
    for (const p of curve.reverse()) c.lineTo(X(p.x),Y(p[coord]-p.r));
    c.closePath();
    c.fillStyle="#bcf66910"; c.fill();
    c.strokeStyle=light?"#398140":lime; c.lineWidth=1.8; c.stroke();
    handles=[];
    for(const sign of [1,-1]) {
      c.beginPath();
      a.forEach((p,index)=>{
        const x=X(p.x), y=Y(p[coord]+sign*p.r);
        handles.push({index,x,y,sign});
        c.lineTo(x,y);
      });
      c.setLineDash([4,4]); c.lineWidth=1; c.strokeStyle="#b7c8a980"; c.stroke(); c.setLineDash([]);
    }
    for (const q of handles) {
      const selected=q.index===index, hot=hover?.index===q.index && hover.sign===q.sign;
      if (selected || hot) dot(c,q.x,q.y,9,lime+"2a");
      dot(c,q.x,q.y,selected||hot?5:3.7,selected||hot?lime:"#191e23",selected?"#19200e":"#d4f6a8",1.5);
      const p=a[q.index];
      if(!linked(p.motion)||(coord===p.alignAxis&&q.sign===p.alignSign)) marker(c,q.x,q.y,p.motion);
    }
    drawOutlines(wings,c,X,Y);
    drawStructure(c,side,X,Y);
    pointLabels(c,handles.filter(q=>q.sign===1));
    view.mirror();
  }
  function hit(e:MouseEvent) {
    let best:Hit|undefined, distance=13;
    for (const p of handles) {
      const d=Math.hypot(e.offsetX-p.x,e.offsetY-p.y);
      if (d<distance) {best=p; distance=d;}
    }
    return best;
  }
  canvas.onpointerdown = e=>{
    const handle=hit(e);
    const inspection=slice.inspection();
    if(e.button===0&&!handle&&inspection!==undefined&&e.offsetY>55&&Math.abs(e.offsetX-x0-inspection*sx)<10) {
      sliceOffset=e.offsetX-x0-inspection*sx;canvas.setPointerCapture(e.pointerId);return;
    }
    if (e.button!==0 || !handle || drag) return;
    select(handle.index);
    const p=state.design.points[handle.index];
    drag={handle,startX:e.clientX,startY:e.clientY,center:e.shiftKey||!!p.fixedDiameter,x:p.x,r:p.r,offset:p[coord]};
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor="grabbing"; begin();
  };
  canvas.onpointermove = e=>{
    if(sliceOffset!==undefined) {slice.moveSlice((e.offsetX-x0-sliceOffset)/sx);return;}
    if(!drag) {
      const next=hit(e);
      if (next!==hover) {hover=next; draw();}
      canvas.style.cursor=hover?"grab":"default";
      return;
    }
    const p=state.design.points[drag.handle.index];
    const [min,max]=limits(state.design,drag.handle.index,"x");
    if(canX(p.motion)) p.x=fine(clamp(view.snap(drag.x+(e.clientX-drag.startX)/sx),min,max));
    if(drag.center?!canMoveCenter(p,coord):!canY(p.motion)) {change();return;}
    const offset=(drag.startY-e.clientY)/sy;
    if(drag.center) p[coord]=view.snap(clamp(drag.offset+offset,-5,5));
    else p.r=view.snap(clamp(drag.r+offset*drag.handle.sign,0.04,4));
    change();
  };
  canvas.onlostpointercapture=()=>{
    sliceOffset=undefined;
    if(!drag) return;
    drag=null; hover=undefined; canvas.style.cursor="default";
    end(); draw();
  };
  canvas.onpointerleave=()=>{hover=undefined; draw();};
  canvas.ondblclick=e=>{
    const pos=slice.inspection();
    if(pos!=null&&Math.abs(e.offsetX-x0-pos*sx)<14&&Math.abs(e.offsetY-canvas.clientHeight+25)<11){
      byId("snapSlice").click();return;
    }
    const h=hit(e);if(!h) {view.fit();return;}
    const edit=(fn:()=>void)=>{begin();fn();change();end();};
    constraintDialog(canvas,state.design.points,h.index,pointName(h.index),edit,coord,h.sign,false,
      canDeleteControl(state.design,h.index)?()=>edit(()=>{
        removePoint(state.design.points,h.index);state.index=Math.min(h.index,state.design.points.length-1);
      }):undefined);
  };
  new ResizeObserver(draw).observe(canvas);
  return draw;
}
