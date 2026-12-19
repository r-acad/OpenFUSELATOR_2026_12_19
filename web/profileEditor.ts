import {byId,clamp,fine,pointName,resize,round} from "./model";
import {drawing,gridStep,inspectionLine,marker,constraintDialog} from "./drawing";
import {canDeleteAnchor,continuity,follows} from "./profiles";
import {colors,keys,combLength,type CrossSection,type Evaluation,type Key,type Point,type ProfileState} from "./profiles";
import type {DrawStructure} from "./layout";

type Ctx=CanvasRenderingContext2D;
const mono="11px Plex, monospace";
const field=(id:string)=>byId<HTMLInputElement>(id);
function stroke(c:Ctx,pts:Point[],color:string,width=1,fill="") {
  c.beginPath();
  for(const p of pts) c.lineTo(p.x,p.y);
  if(fill) { c.closePath(); c.fillStyle=fill; c.fill(); }
  c.strokeStyle=color; c.lineWidth=width; c.stroke();
}
function line(c:Ctx,x:number,y:number,u:number,v:number,color:string,width=1) {
  stroke(c,[{x,y},{x:u,y:v}],color,width);
}
function dot(c:Ctx,p:Point,r:number,fill:string,border?:string) {
  c.beginPath(); c.arc(p.x,p.y,r,0,Math.PI*2); c.fillStyle=fill; c.fill();
  if(border){c.strokeStyle=border; c.lineWidth=1.5; c.stroke();}
}
const pixel=(n:number)=>Math.floor(n)+.5;

export function drawSection(s:CrossSection) {
  const {w,h,c}=resize(byId("profileSection"));
  const x=pixel(w/2),y=pixel(h/2),scale=Math.min((w-26)/Math.max(.1,2*s.w),(h-18)/Math.max(.1,2*s.h));
  for(let i=x%15;i<w;i+=15) line(c,i,0,i,h,"#20262c");
  for(let i=y%15;i<h;i+=15) line(c,0,i,w,i,"#20262c");
  c.strokeStyle="#45515a"; c.setLineDash([3,3]);
  c.strokeRect(x-scale*s.w,y-scale*s.h,2*scale*s.w,2*scale*s.h);
  line(c,0,y,w,y,"#53606c"); line(c,x,0,x,h,"#53606c"); c.setLineDash([]);
  stroke(c,s.ring.map(p=>({x:x+p.x*scale,y:y-(p.y-s.mid)*scale})),colors.slice,1.8,"#ffd36e13");
  const breadth=y-(s.z-s.mid)*scale;
  line(c,x-s.w*scale,breadth,x+s.w*scale,breadth,colors.maxWidth,1.3);
  for(const sign of [-1,1]) dot(c,{x:x+sign*s.w*scale,y:breadth},2.6,colors.maxWidth);
  c.font=mono; c.fillStyle="#8d97a4"; c.fillText("YZ",8,15);
}
export type AreaRow = {x:number;w:number;h:number;area:number;z:number};
export function drawArea(data:AreaRow[],pos:number) {
  const {c,w,h}=resize(byId("areas"));
  const [a,b]=[data[0].x,data.at(-1)!.x], max=Math.max(.0001,...data.map(s=>s.area));
  const X=(x:number)=>5+(w-10)*(x-a)/(b-a);
  const points=data.map(p=>({x:X(p.x),y:h-4-(h-12)*p.area/max}));
  stroke(c,[{x:X(a),y:h-3},...points,{x:X(b),y:h-3}],"transparent",1,"#69caff17");
  stroke(c,points,"#79c9fa",1.4);
  const i=clamp(Math.round((pos-a)/(b-a)*(data.length-1)),0,data.length-1);
  line(c,X(pos),0,X(pos),h,colors.slice,1.25);
  dot(c,{x:X(pos),y:points[i].y},3.4,colors.slice,"#161a20");
  byId("peak").textContent="Peak "+max.toFixed(2)+" m²";
}

type Hit = Point & {type:"anchor"|"tanL"|"tanR"|"station"|"slice"; index:number; key?:Key; mirror?:boolean};
type Actions = {
  drop:(key:Key,index:number)=>void;
  begin:()=>void; end:()=>void; change:()=>void; render:()=>void;
  inspect:(x:number)=>void; setAxis:(x:number,y:number)=>void;
  moveStation:(x:number)=>void; insert:(k:Key,x:number,y:number)=>void;
};
export function profileEditor(side:boolean,state:ProfileState,getEval:()=>Evaluation,actions:Actions,drawStructure:DrawStructure) {
  const id=side?"guideSide":"guideTop";
  const section=byId(id);
  const names:Key[]=side?["crown","keel","maxWidth"]:["width"];
  section.innerHTML=`
    <canvas aria-label="${side?"Crown, keel and max width":"Half-breadth"} guide editor"></canvas>
    <div class="viewhead"><h3>${side?"Side":"Top"} view</h3><small>X${side?"Z":"Y"}</small>
      <div class="spacer"></div>
      ${names.map(k=>`<button data-guide="${k}" style="--key:${colors[k]}">${k==="width"?"Half-breadth":k==="crown"?"Crown":k==="maxWidth"?"Max width":"Keel"}</button>`).join("")}
      <button class="icon expand" title="Maximize view"><i data-lucide="maximize"></i></button>
    </div>`;
  const canvas=section.querySelector("canvas")!;
  const view=drawing(section,draw,e=>{
    const {x,y}=world(e),g=getEval().curves;
    const k=!side?"width":state.key!=="width"?state.key:
      y>=(g.crown.atX(x).y+g.keel.atX(x).y)/2?"crown":"keel";
    actions.insert(k,view.snap(x),view.snap(side?y:Math.abs(y)));
  });
  let hits:Hit[]=[],drag:Hit|undefined;
  let sx=1,sy=1,ox=0,oy=0;
  let offset={x:0,y:0};
  const X=(x:number)=>ox+x*sx, Y=(y:number)=>oy-y*sy;
  const world=(e:PointerEvent|MouseEvent)=>({x:(e.offsetX-ox)/sx,y:(oy-e.offsetY)/sy});
  const screen=(p:Point,sign=1)=>({x:X(p.x),y:Y(sign*p.y)});
  function draw() {
    const d=state.profile;
    if(!d) return;
    const {w,h,c}=resize(canvas);
    if(!w||!h) return;
    const {curves}=getEval();
    view.setFull(names.every(k=>d[k].length>=32));
    const scale=field("combScale").valueAsNumber,log=field("combLog").checked;
    const density=2**field("combDensity").valueAsNumber;
    const magnitude=(p:{k:number})=>combLength(p.k,scale,log);
    const all=keys.filter(k=>k!=="maxWidth"||!d.autoWidth).flatMap(k=>curves[k].spans.flatMap(span=>span.samples));
    const xmin=Math.min(...all.map(p=>p.x)), xmax=Math.max(...all.map(p=>p.x));
    const ymax=Math.max(.25,...all.map(p=>Math.abs(p.y)));
    if(!drag) {
      const factor=field("comb2d").checked?1:0;
      const pad=(xmax-xmin)*.22;
      const start=Math.max(xmin-pad,Math.min(xmin,...all.map(p=>p.x-magnitude(p)*p.nx*factor)));
      const stop=Math.min(xmax+pad,Math.max(xmax,...all.map(p=>p.x-magnitude(p)*p.nx*factor)));
      const height=Math.min(1.8*ymax,Math.max(ymax,...all.map(p=>Math.abs(p.y-magnitude(p)*p.ny*factor))));
      sx=Math.max(1,w-79)/(stop-start);
      sy=Math.max(.1,(h-114)/(2*height));
      if(field("equalAxes").checked) sx=sy=Math.min(sx,sy);
      else sy=Math.min(sy,2.4*sx);
      ox=w/2+4-(start+stop)*sx/2; oy=pixel(h/2+17);
      [ox,oy,sx,sy]=view.transform(ox,oy,sx,sy);
      section.querySelector("small")!.textContent="X"+(side?"Z":"Y")+
        (Math.abs(sy/sx-1)>.01?" · "+(side?"Z":"Y")+" ×"+(sy/sx).toFixed(1):" · 1:1");
    }
    const dx=gridStep(sx,53),dy=gridStep(sy,31);
    c.font=mono; c.textAlign="center"; c.textBaseline="middle";
    for(let i=Math.ceil(-4*ox/dx/sx);X(i*dx/4)<w;i++) {
      const x=pixel(X(i*dx/4));
      line(c,x,0,x,h,i%4?"#1b2026":"#272e36");
      if(i%4===0 && x>25 && x<w-10){c.fillStyle="#8b96a4"; c.fillText(String(fine(i*dx/4)),x,h-14);}
    }
    for(let i=Math.ceil(4*(oy-h)/dy/sy);Y(i*dy/4)>=0;i++) {
      const y=pixel(Y(i*dy/4));
      line(c,0,y,w,y,i%4?"#1b2026":"#272e36");
      if(i%4===0&&y>53&&y<h-20){c.fillStyle="#8b96a4"; c.fillText(String(fine(i*dy/4)),22,y);}
    }
    c.setLineDash([5,5]); line(c,30,oy,w,oy,"#586371"); c.setLineDash([]);
    const trace=(k:Key,sign=1)=>curves[k].spans.flatMap(s=>s.samples.map(p=>screen(p,sign)));
    const hi=trace(names[0]),lo=side?trace("keel"):trace("width",-1);
    stroke(c,[...hi,...lo.slice().reverse()],"#d4e5e21a",1,"#96dce00c");
    hits=[];
    d.sections.forEach((s,index)=>{
      const x=pixel(X(s.x)),active=index===state.station;
      line(c,x,58,x,h-26,active?"#c09afa9a":"#c09afa4d");
      c.fillStyle=active?"#583c7b":"#30263e";
      c.beginPath(); c.roundRect(x-11,43,22,16,4); c.fill();
      c.fillStyle=active?"#f3e7ff":colors.station; c.fillText("S"+(index+1),x,51);
      hits.push({type:"station",x,y:51,index});
    });
    const slice=X(d.params.stationX);
    inspectionLine(c,slice,h);
    hits.push({type:"slice",x:slice,y:h-25,index:-1});
    for(const k of names) {
      const breadth=k==="maxWidth",selected=state.key===k;
      for(const sign of k==="width"?[1,-1]:[1]) {
        for(const span of curves[k].spans) {
          if(breadth&&(d.autoWidth||!selected))continue;
          if(field("polygon").checked) {
            c.setLineDash([3,4]); stroke(c,span.poles.map(p=>screen(p,sign)),"#a6afb8ae"); c.setLineDash([]);
            for(const p of span.poles.slice(1,-1)) dot(c,screen(p,sign),2,"#b2bcc7");
          }
          if(field("comb2d").checked) {
            const envelope:Point[]=[];
            for(const p of span.teeth(density)) {
              const base=screen(p,sign);
              // Transform the signed normal vector with the same axis scales as the curve.
              const tip=screen({x:p.x-magnitude(p)*p.nx,y:p.y-magnitude(p)*p.ny},sign);
              line(c,base.x,base.y,tip.x,tip.y,"#ff89bf91");
              envelope.push(tip);
            }
            stroke(c,envelope,"#f385bfc0");
          }
        }
        if(breadth) {
          const points=getEval().breadthLine().map(p=>screen(p));
          if(!selected)c.setLineDash([6,4]);
          stroke(c,points,colors.maxWidth+(selected?"ff":"b8"),selected?2:1.35);
          c.setLineDash([]);
        } else stroke(c,trace(k,sign),colors[k]+(sign===1?"ff":"a0"),1.9);
        d[k].forEach((a,index)=>{
          if(breadth&&!selected&&(index===0||index===d[k].length-1))return;
          const center=screen(a,sign),chosen=k===state.key&&index===state.anchor;
          if(chosen&&sign===1&&index!==0) {
            for(const type of ["tanL","tanR"] as const) {
              if(follows(a,type==="tanL"?"L":"R")) continue;
              if((type==="tanL"&&index===0)||(type==="tanR"&&index===d[k].length-1)) continue;
              const direction=type==="tanL"?-1:1, angle=a[type]*Math.PI/180;
              const dx=sx*Math.cos(angle),dy=-sy*Math.sin(angle);
              const factor=direction*31/Math.hypot(dx,dy);
              const handle={x:center.x+factor*dx,y:center.y+factor*dy};
              const color=type==="tanL"?"#f58bc1":"#ffca73";
              line(c,center.x,center.y,handle.x,handle.y,color,1.5); dot(c,handle,4,color,"#12171c");
              hits.push({...handle,type,key:k,index});
            }
          }
          if(chosen) dot(c,center,9,colors[k]+"33");
          dot(c,center,chosen?5:breadth&&!selected?2.45:3.8,chosen?"#fff":"#131820",colors[k]);
          marker(c,center.x,center.y,a.motion);
          hits.push({...center,type:"anchor",key:k,index,mirror:sign<0});
        });
      }
    }
    drawStructure(c,side,X,Y);
    view.mirror();
  }
  function hit(e:PointerEvent) {
    const x=e.offsetX,y=e.offsetY;
    const near=hits.filter(h=>h.key && Math.hypot(h.x-x,h.y-y)<10).sort((a,b)=>
      Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y) || Number(b.key===state.key)-Number(a.key===state.key));
    return near[0]??hits.find(h=>h.type==="station" && Math.abs(x-h.x)<11 && Math.abs(y-h.y)<10)
      ??hits.find(h=>h.type==="slice" && y>58 && Math.abs(x-h.x)<(Math.abs(y-h.y)<10?12:7));
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0||drag||!state.profile) return;
    drag=hit(e);
    if(!drag) return;
    canvas.setPointerCapture(e.pointerId);
    offset={x:drag.x-e.offsetX,y:drag.y-e.offsetY};
    if(drag.key) {state.key=drag.key; state.anchor=drag.index;}
    if(drag.key==="maxWidth")state.profile.params.stationX=state.profile.maxWidth[drag.index].x;
    if(drag.type==="station") {
      state.station=drag.index; actions.inspect(state.profile.sections[drag.index].x);
    }
    actions.render();
    if(drag.type!=="slice") actions.begin();
  };
  canvas.onpointermove=e=>{
    if(!drag||!state.profile) {
      const h=hit(e); canvas.style.cursor=h?(h.key?"grab":"ew-resize"):"crosshair"; return;
    }
    const p=world(e);
    const x=view.snap(p.x+offset.x/sx);
    if(drag.type==="slice"){ actions.inspect(x); return; }
    if(drag.type==="station") actions.moveStation(x);
    else if(drag.type==="anchor") actions.setAxis(x,view.snap((p.y-offset.y/sy)*(drag.mirror?-1:1)));
    else {
      const a=state.profile[state.key][state.anchor], dir=drag.type==="tanL"?-1:1;
      if(state.key==="maxWidth")state.profile.autoWidth=false;
      const angle=round(Math.atan2(dir*(p.y-a.y),Math.max(0,dir*(p.x-a.x)))*180/Math.PI);
      a[drag.type]=angle;
      if(continuity(a)>0) a.tanL=a.tanR=angle;
    }
    actions.change();
  };
  canvas.onlostpointercapture=()=>{
    if(drag&&drag.type!=="slice") actions.end();
    drag=undefined; draw();
  };
  canvas.ondblclick=e=>{
    if(!state.profile) return;
    const anchor=hits.filter(a=>a.type==="anchor"&&a.key).sort((a,b)=>
      Math.hypot(a.x-e.offsetX,a.y-e.offsetY)-Math.hypot(b.x-e.offsetX,b.y-e.offsetY)||
      Number(b.key===state.key)-Number(a.key===state.key))[0];
    if(anchor&&Math.hypot(anchor.x-e.offsetX,anchor.y-e.offsetY)<11) {
      const pts=state.profile[anchor.key!];
      constraintDialog(canvas,pts,anchor.index,(anchor.key==="maxWidth"?"Max width":anchor.key)+" "+pointName(anchor.index),
        fn=>{actions.begin();if(anchor.key==="maxWidth")state.profile!.autoWidth=false;fn();actions.change();actions.end();},
        undefined,1,false,canDeleteAnchor(state.profile,anchor.key!,anchor.index)?()=>actions.drop(anchor.key!,anchor.index):undefined,{profile:state.profile,key:anchor.key!});
      return;
    }
    view.fit();
  };
  new ResizeObserver(draw).observe(canvas);
  return draw;
}
