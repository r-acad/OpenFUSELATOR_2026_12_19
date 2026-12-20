import {byId,clamp,resize,round} from "./model";
import {activeGreen,below,newThickness,halfHeight,minRadius} from "./airframe";
import {bodyOf,dome,halfChord,inside,interiorObj,linerRing,ring,stationX,structure,tones,type AirframeState,type Body,type Point3,type Web,type Selection} from "./airframe";

type Hooks={begin:()=>void;end:()=>void;redraw:()=>void;error:(message:string)=>void;
  removeDeck:(index:number)=>boolean;shiftDeck:(index:number,dz:number)=>void;
  model:(parts:Web[],selection:Selection|null)=>void;reveal:()=>void};
type Scale=(v:number)=>number;
export type DrawStructure=(c:CanvasRenderingContext2D,side:boolean,X:Scale,Y:Scale)=>void;
type Handle=Selection & {x:number;y:number;x2:number;y2:number};
const field=(id:string)=>byId<HTMLInputElement>(id);
const btn=(id:string)=>byId<HTMLButtonElement>(id);
const set=(id:string,n:number)=>field(id).value=String(round(n));
function range(id:string,min:number,max:number,value:number) {
  const el=field(id);
  el.min=String(min); el.max=String(max); el.value=String(value);
  el.style.setProperty("--pct",100*clamp((value-min)/(max-min||1),0,1)+"%");
}
function choice(id:string,labels:string[],i:number) {
  const select=byId<HTMLSelectElement>(id);
  if(select.dataset.items!==labels.join()) {
    select.replaceChildren(...labels.map((t,j)=>new Option(t,String(j))));
    select.dataset.items=labels.join();
  }
  select.selectedIndex=i;
}
export function layoutEditor(state:AirframeState & {ground:number;activeDeck:number;outfit:{offset:number}},hooks:Hooks) {
  let body:Body,parts:Web[]=[],signature="",active=false,placing=false;
  let section=0,frameIndex=0,selected:Selection|null=null,displayedDeck=-1;
  let sx=1,sy=1,ox=0,oy=0,hits:Handle[]=[];
  let drag:{part:Handle;dx:number;dy:number;id:number}|undefined;
  const sectionCanvas=byId<HTMLCanvasElement>("frameSection");
  let sectionLines:{index:number;y:number;left:number;right:number;scale:number}[]=[];
  let sectionDrag:{id:number;start:number;z:number;scale:number}|undefined;
  const layout=()=>state.layout,deck=()=>layout().floors[state.activeDeck],rib=()=>layout().frames[frameIndex];
  const visible=()=>field("showInterior").checked;
  const isSelected=(p:Selection)=>active&&selected?.kind===p.kind&&selected.index===p.index;
  const view=()=>{displayedDeck=state.activeDeck;hooks.model(visible()?parts:[],active?selected:null);};
  const xAt=(x:number)=>round(stationX(body,x));
  const span=()=>body.b-body.a;
  const zBounds=()=> {
    const slices=Array.from({length:61},(_,i)=>body.at(body.a+span()*i/60));
    return [Math.min(...slices.map(s=>s.z-halfHeight(s,false))),Math.max(...slices.map(s=>s.z+halfHeight(s,true)))];
  };
  function pick(p:Selection) {
    selected={kind:p.kind,index:p.index};
    if(p.kind==="floor") state.activeDeck=p.index;
    if(p.kind==="frame") {frameIndex=p.index;section=rib().x;}
    if(p.kind==="bulkhead") section=layout().bulkhead!.x;
  }
  function drawSection() {
    sectionLines=[];
    if(!active) return;
    const {w,h,c}=resize(byId("frameSection"));
    if(!w||!h) return;
    const s=body.at(section),k=Math.min((w-36)/Math.max(.05,2*s.w),(h-22)/Math.max(.05,2*s.h));
    const X=(x:number)=>w/2+(x-s.y)*k,Y=(z:number)=>h/2-(z-(s.mid??s.z))*k;
    c.lineWidth=1;c.strokeStyle="#26313b";c.beginPath();
    for(let i=w/2%17;i<w;i+=17) {c.moveTo(i,0);c.lineTo(i,h);}
    for(let i=h/2%17;i<h;i+=17) {c.moveTo(0,i);c.lineTo(w,i);}
    c.stroke(); c.font="11px Plex,monospace";c.fillStyle="#939fab";c.fillText("YZ",9,16);
    const path=(points:Point3[])=>{
      points.forEach(([,y,z],i)=>i?c.lineTo(X(y),Y(z)):c.moveTo(X(y),Y(z))); c.closePath();
    };
    c.beginPath();path(ring(s));c.fillStyle="#a5cbef12";c.fill();c.strokeStyle="#c7d7e5";c.stroke();
    if(state.outfit.offset>0) {
      c.beginPath();path(linerRing(s,state.outfit.offset));c.strokeStyle="#65d9ee";
      c.setLineDash([3,3]);c.stroke();c.setLineDash([]);
    }
    if(!visible()) return;
    const b=layout().bulkhead;
    if(b&&section>=b.x&&section<=b.x+b.rise) {
      const cap=dome(body,b);
      if(section<=b.x+cap.depth) {
        c.beginPath();path(cap.at(section));
        if(Math.abs(section-b.x)<.001) path(ring(s));
        c.fillStyle=tones.bulkhead+"88";c.fill("evenodd");c.strokeStyle=tones.bulkhead;c.stroke();
      }
    }
    const f=layout().frames.find(f=>Math.abs(section-f.x)<.005);
    if(f) {
      c.beginPath();path(ring(s));path(ring(s,f.height));c.fillStyle=tones.frame+"ae";c.fill("evenodd");
      c.strokeStyle=tones.frame;c.stroke();
    }
    for(const [index,f] of layout().floors.entries()) if(section>=f.start&&section<=f.end) {
      const r=halfChord(s,f.z); if(!r) continue;
      sectionLines.push({index,y:Y(f.z),left:X(s.y-r),right:X(s.y+r),scale:k});
      c.beginPath();c.moveTo(X(s.y-r),Y(f.z));c.lineTo(X(s.y+r),Y(f.z));c.strokeStyle=f===deck()?activeGreen:tones.floor;c.lineWidth=f===deck()?3:2;c.stroke();
      if(f.thickness) {
        const u=halfChord(s,below(f));
        c.beginPath();c.moveTo(X(s.y-r),Y(f.z));c.lineTo(X(s.y+r),Y(f.z));
        c.lineTo(X(s.y+u),Y(below(f)));c.lineTo(X(s.y-u),Y(below(f)));c.closePath();
        c.lineWidth=1;c.fillStyle=String(c.strokeStyle)+"35";c.stroke();c.fill();
      }
    }
  }
  function controls() {
    if(!active) return;
    const l=layout();
    section=clamp(section,body.a,body.b);
    if(state.profile) state.profile.params.stationX=section;
    range("frameSlice",body.a,body.b,section);
    byId("frameSliceX").textContent=section.toFixed(2)+" m";
    byId("floorControls").hidden=!deck();byId("frameControls").hidden=!rib();
    btn("addFloor").disabled=l.floors.length>=12;
    btn("addFrame").disabled=btn("placeFrame").disabled=l.frames.length>=240;
    btn("repeatFrame").disabled=!rib()||l.frames.length>=240;
    choice("floorChoice",l.floors.map((s,i)=>`Deck ${i+1}   ·   ${s.z.toFixed(2)} m`),state.activeDeck);
    choice("frameChoice",l.frames.map((f,i)=>`Frame ${i+1}   ·   ${f.x.toFixed(2)} m`),frameIndex);
    if(deck()) {
      const f=deck(),[lo,hi]=zBounds();
      set("floorZ",f.z);set("floorStart",f.start);set("floorEnd",f.end);
      set("deckThickness",f.thickness??0);
      range("floorLevel",lo,hi,f.z);
    }
    set("frameX",rib()?.x??section);
    if(rib()) set("frameDepth",rib().height);
    byId("frameTip").textContent=placing?"Click the side drawing to place a frame. Esc cancels.":
      "Drag an orange frame along X. Adjust its height toward the section center.";
    btn("placeFrame").textContent=placing?"Cancel placement":"Place in side view";
    btn("placeFrame").classList.toggle("armed",placing);
    field("bulkEnabled").checked=!!l.bulkhead;
    byId("bulkControls").hidden=!l.bulkhead;
    if(l.bulkhead) {
      const b=l.bulkhead,cap=dome(body,b);
      set("bulkX",b.x);set("bulkClear",b.clearance??0);
      field("bulkRise").value=String(+cap.depth.toFixed(4));
      field("bulkRise").max=String(cap.limit);
      const conflict=Array.from({length:24},(_,i)=>b.x+cap.depth*(i+1)/24).some(x=>{
        const slice=body.at(x);return cap.at(x).some(([,y,z])=>!inside(slice,y,z));
      });
      byId("bulkInfo").textContent=cap.radius<=0?"No circle fits. Reduce clearance.":
        "R "+cap.radius.toFixed(3)+" m · "+(!cap.depth?"Flat":Math.abs(cap.depth-cap.radius)<.0001?"Hemisphere":"Spherical cap")+
        (b.rise>cap.limit+.0001?" · Depth limited to fit":"")+(conflict?" · Intersects the skin":"");
      btn("bulkHemisphere").disabled=cap.limit<cap.radius||!cap.radius;
    }
    const outside=parts.some(p=>!p.indices.length);
    const trimmed=l.frames.some(f=>{const s=body.at(clamp(f.x,body.a,body.b));return f.height>=minRadius(s);});
    const note=byId("layoutNote");
    note.textContent=outside?"Some parts miss the skin. Check their positions and deck limits.":
      trimmed?"Frame depth is limited near the section center. Reduce inward height.":
      l.bulkhead&&l.bulkhead.x+l.bulkhead.rise>body.b?"Bulkhead depth is limited at the tail.":"";
    note.hidden=!note.textContent;
    drawSection();
  }
  function refresh() {
    const next=JSON.stringify([state.profile?{...state.profile,params:null}:state.design,layout()]);
    if(signature!==next) {
      const reset=!signature;
      signature=next; body=bodyOf(state);
      if(reset) section=state.profile?.params.stationX??(body.a+body.b)/2;
      if(!deck()) state.activeDeck=0;
      if(!rib()) frameIndex=0;
      parts=structure(body,layout());
      btn("obj").disabled=!parts.some(p=>p.indices.length);
      view();
    } else if(displayedDeck!==state.activeDeck) view();
    controls();
  }
  function update() {refresh();hooks.redraw();}
  function reveal() {
    field("showInterior").checked=true;
    hooks.reveal();
  }
  function edit(fn:()=>void) {
    hooks.begin();fn();hooks.end();update();
  }
  function numeric(id:string,fn:(v:number)=>void) {
    const el=field(id);
    el.onchange=()=>{if(Number.isFinite(el.valueAsNumber)) edit(()=>fn(el.valueAsNumber));else controls();};
  }
  function choose(kind:"frame"|"floor",index:number) {
    pick({kind,index});view();controls();hooks.redraw();
  }
  field("floorChoice").onchange=()=>choose("floor",Number(field("floorChoice").value));
  field("frameChoice").onchange=()=>choose("frame",Number(field("frameChoice").value));
  field("frameSlice").oninput=()=>{section=field("frameSlice").valueAsNumber;controls();hooks.redraw();};
  btn("addFloor").onclick=()=>edit(()=>{
    reveal();
    const s=body.at((body.a+body.b)/2);
    const occupied=layout().floors;
    const z=[-.26,.35,-.65,.7,0,...Array.from({length:21},(_,i)=>-.9+i*.09)]
      .map(t=>round((s.mid??s.z)+t*s.h)).find(z=>occupied.every(f=>Math.abs(z-f.z)>.03))??s.z;
    occupied.push({z,thickness:newThickness,start:round(body.a+span()*.10),end:round(layout().bulkhead?.x??body.a+span()*.81)});
    if(occupied.at(-1)!.end<=occupied.at(-1)!.start) occupied.at(-1)!.end=body.b;
    pick({kind:"floor",index:occupied.length-1});
  });
  btn("deleteFloor").onclick=()=>edit(()=>{
    if(!hooks.removeDeck(state.activeDeck)) return;
    layout().floors.splice(state.activeDeck,1);state.activeDeck=0;selected=null;
  });
  function setLevel(z:number) {
    const [lo,hi]=zBounds(),newZ=round(clamp(z,lo,hi));
    hooks.shiftDeck(state.activeDeck,newZ-deck().z);deck().z=newZ;pick({kind:"floor",index:state.activeDeck});
  }
  function sectionHit(e:PointerEvent) {
    return sectionLines.filter(l=>e.offsetX>=l.left&&e.offsetX<=l.right&&Math.abs(e.offsetY-l.y)<7)
      .sort((a,b)=>Math.abs(a.y-e.offsetY)-Math.abs(b.y-e.offsetY))[0];
  }
  sectionCanvas.title="Drag a deck up or down to adjust its elevation";
  sectionCanvas.onpointerdown=e=>{
    const line=sectionHit(e);
    if(!line||e.button!==0||sectionDrag) return;
    hooks.begin();pick({kind:"floor",index:line.index});
    sectionDrag={id:e.pointerId,start:e.clientY,z:deck().z,scale:line.scale};
    sectionCanvas.setPointerCapture(e.pointerId);update();
  };
  sectionCanvas.onpointermove=e=>{
    if(!sectionDrag) {sectionCanvas.style.cursor=sectionHit(e)?"ns-resize":"default";return;}
    if(sectionDrag.id!==e.pointerId) return;
    setLevel(sectionDrag.z+(sectionDrag.start-e.clientY)/sectionDrag.scale);update();
  };
  sectionCanvas.onlostpointercapture=()=>{if(sectionDrag) {sectionDrag=undefined;hooks.end();}};
  numeric("floorZ",setLevel);
  numeric("deckThickness",v=>deck().thickness=round(clamp(v,0,3)));
  field("floorLevel").oninput=()=>{hooks.begin();setLevel(field("floorLevel").valueAsNumber);update();};
  field("floorLevel").onchange=hooks.end;
  numeric("floorStart",v=>deck().start=round(clamp(v,body.a,deck().end-.01)));
  numeric("floorEnd",v=>deck().end=round(clamp(v,deck().start+.01,body.b)));
  const depth=()=>clamp(field("frameDepth").valueAsNumber||.12,.01,20);
  function addFrame(x:number) {
    const frames=layout().frames;
    if(frames.length>=240) return;
    x=xAt(x);
    const index=frames.findIndex(f=>f.x===x);
    if(index>=0) {choose("frame",index);return;}
    edit(()=>{
      reveal();frames.push({x,height:depth()});
      pick({kind:"frame",index:frames.length-1});
    });
  }
  btn("addFrame").onclick=()=>addFrame(section);
  btn("placeFrame").onclick=()=>{placing=!placing;controls();};
  document.addEventListener("keydown",e=>{if(placing&&e.key==="Escape"){placing=false;controls();}});
  btn("deleteFrame").onclick=()=>edit(()=>{layout().frames.splice(frameIndex,1);frameIndex=0;selected=null;});
  numeric("frameX",x=>{section=xAt(x);if(rib()){rib().x=section;pick({kind:"frame",index:frameIndex});}});
  numeric("frameDepth",v=>{const h=round(clamp(v,.01,20));set("frameDepth",h);if(rib()) rib().height=h;});
  btn("repeatFrame").onclick=()=>{
    const f=rib(),pitch=field("framePitch").valueAsNumber,count=field("copies").valueAsNumber;
    if(!f||!(pitch>=.01)||!Number.isInteger(count)||count<1||count+layout().frames.length>240||f.x+count*pitch>=body.b) {
      hooks.error("Use a positive pitch and whole number of copies within the tail and 240-frame limit.");return;
    }
    edit(()=>{
      reveal();
      for(let j=1;j<=count;j++) {
        const x=round(f.x+j*pitch);
        if(!layout().frames.some(t=>t.x===x)) layout().frames.push({x,height:f.height});
      }
    });
  };
  field("bulkEnabled").onchange=()=>edit(()=>{
    if(field("bulkEnabled").checked) {
      reveal();const b={x:xAt(body.a+.81*span()),rise:0,clearance:.12};
      b.rise=dome(body,b).limit;layout().bulkhead=b;section=b.x;
      pick({kind:"bulkhead",index:0});
    } else {layout().bulkhead=null;selected=null;}
  });
  const moveBulk=(x:number,clearance=layout().bulkhead!.clearance)=>{
    const b=layout().bulkhead!,previous=dome(body,b);
    b.x=section=xAt(x);b.clearance=clearance;
    if(previous.radius>0&&Math.abs(previous.radius-b.rise)<1e-6) b.rise=dome(body,b).limit;
    pick({kind:"bulkhead",index:0});
  };
  numeric("bulkX",moveBulk);
  numeric("bulkRise",rise=>{const b=layout().bulkhead!;b.rise=clamp(rise,0,dome(body,b).limit);});
  numeric("bulkClear",gap=>moveBulk(layout().bulkhead!.x,clamp(gap,0,100)));
  btn("bulkHemisphere").onclick=()=>edit(()=>{const b=layout().bulkhead!;b.rise=dome(body,b).limit;section=b.x;});
  field("bulkTranslucent").onchange=field("showInterior").onchange=()=>{view();controls();hooks.redraw();};
  const draw:DrawStructure=(c,side,X,Y)=>{
    if(!body) return;
    if(side) {sx=X(1)-X(0);sy=Y(0)-Y(1);ox=X(0);oy=Y(0);hits=[];}
    c.save();
    if(visible()) for(const p of parts) {
      if(!p.traces.length) continue;
      const hot=p.kind==="floor"?p.index===state.activeDeck:isSelected(p);
      const color=p.kind==="floor"&&hot?activeGreen:tones[p.kind];
      const V=(q:Point3)=>Y(q[side?2:1]);
      c.strokeStyle=color;c.fillStyle=color+"25";c.lineWidth=hot?2.5:1.35;
      c.globalAlpha=active||p.kind==="floor"?1:.7;
      const mark=(x:number,y:number,x2:number,y2:number)=>{
        if(!side||(!active&&p.kind!=="floor")) return;
        hits.push({kind:p.kind,index:p.index,x,y,x2,y2});
        if(hot&&p.kind!=="floor") {
          c.fillStyle=color;c.beginPath();c.arc((x+x2)/2,(y+y2)/2,4,0,Math.PI*2);c.fill();
        }
      };
      if(p.kind==="floor") {
        if(p.under) {c.globalAlpha=.72;c.lineWidth=1;c.fillStyle="transparent";if(!side)c.setLineDash([4,3]);}
        for(const t of p.traces) {
          c.beginPath();for(const q of t) c.lineTo(X(q[0]),V(q)); c.fill();c.stroke();
          const a=t[0],b=t[Math.floor(t.length/2)];
          if(p.under) {c.setLineDash([]);continue;}
          mark(X(a[0]),V(a),X(b[0]),V(b));
          if(side&&X(b[0])>0&&X(a[0])<c.canvas.clientWidth) {
            const x=Math.max(50,Math.min(X(a[0])+20,X(b[0])-12)),y=V(a);
            c.fillStyle="#10191e";c.beginPath();c.roundRect(x-16,y-8,32,16,4);c.fill();
            c.strokeStyle=color;c.lineWidth=1;c.stroke();
            c.fillStyle=color;c.font="11px Plex,monospace";c.textAlign="center";c.textBaseline="middle";
            c.fillText("↕ D"+(p.index+1),x,y);
            hits.push({kind:p.kind,index:p.index,x:x-16,y,x2:x+16,y2:y});
          }
        }
      } else {
        const positive=side?32:0,negative=positive+64;
        c.beginPath();
        if(p.kind==="frame") {
          const [outer,inner]=p.traces,x=X(outer[0][0]);
          const top=V(outer[positive]),bottom=V(outer[negative]);
          c.moveTo(x,top);c.lineTo(x,bottom);c.stroke();
          c.lineWidth=hot?6:3.5;c.beginPath();
          c.moveTo(x,top);c.lineTo(x,V(inner[positive]));
          c.moveTo(x,bottom);c.lineTo(x,V(inner[negative]));c.stroke();
          mark(x,top,x,bottom);
        } else {
          const top=p.traces[side?1:0],bottom=p.traces[side?3:2],x=X(top[0][0]);
          c.lineWidth=3;
          c.beginPath();c.moveTo(x,V(p.traces[4][positive]));c.lineTo(x,V(top[0]));
          c.moveTo(x,V(p.traces[4][negative]));c.lineTo(x,V(bottom[0]));c.stroke();
          c.beginPath();c.lineWidth=1.5;
          for(const q of [...top,...bottom.slice().reverse()]) c.lineTo(X(q[0]),V(q));
          c.closePath();c.fill();c.stroke();mark(x,V(top[0]),x,V(bottom[0]));
        }
      }
    }
    c.restore();
  };
  function hit(e:PointerEvent) {
    let best:Handle|undefined,dist=7;
    for(const h of hits) {
      const d=Math.hypot(e.offsetX-clamp(e.offsetX,Math.min(h.x,h.x2),Math.max(h.x,h.x2)),
        e.offsetY-clamp(e.offsetY,Math.min(h.y,h.y2),Math.max(h.y,h.y2)));
      if(d<dist) {best=h;dist=d;}
    }
    return best;
  }
  for(const id of ["guideSide","side"]) {
    const el=byId(id);
    function startDrag(e:PointerEvent) {
      if(el.classList.contains("placingPoint")||e.button!==0||!(e.target instanceof HTMLCanvasElement)||e.target.hasPointerCapture(e.pointerId))return;
      if(placing) {e.stopImmediatePropagation();placing=false;addFrame((e.offsetX-ox)/sx);controls();return;}
      const p=hit(e);if(!p) return;
      e.stopImmediatePropagation();hooks.begin();pick(p);e.target.setPointerCapture(e.pointerId);
      drag={part:p,id:e.pointerId,dx:p.x-e.offsetX,dy:p.y-e.offsetY};
      view();controls();hooks.redraw();
    }
    el.addEventListener("pointerdown",e=>{if(active) startDrag(e);},true);
    el.addEventListener("pointerdown",e=>{if(!active) startDrag(e);});
    el.addEventListener("pointermove",e=>{
      if(!(e.target instanceof HTMLCanvasElement)) return;
      if(!drag) {
        if(e.target.hasPointerCapture(e.pointerId)) return;
        const h=hit(e);
        if(placing||h) {e.stopPropagation();e.target.style.cursor=placing?"crosshair":h?.kind==="floor"?"ns-resize":"ew-resize";}
        return;
      }
      if(e.pointerId!==drag.id) return;
      e.stopImmediatePropagation();
      const x=xAt((e.offsetX+drag.dx-ox)/sx);
      if(drag.part.kind==="floor") setLevel((oy-e.offsetY-drag.dy)/sy);
      else if(drag.part.kind==="frame") section=rib().x=x;
      else moveBulk(x);
      update();
    },true);
    el.addEventListener("lostpointercapture",()=>{
      if(drag) {drag=undefined;hooks.end();}
    },true);
  }
  type Grip={name:"start"|"end"|"ground";x:number;y:number;scale:number;value:number};
  const grips:Grip[][]=[[],[]];
  const overlay:DrawStructure=(c,side,X,Y)=>{
    const list=grips[+side]=[] as Grip[],height=c.canvas.clientHeight;
    c.save();c.font="11px Plex,monospace";c.textAlign="center";c.textBaseline="middle";
    function grip(name:Grip["name"],x:number,y:number,text:string,color:string,value:number) {
      list.push({name,x,y,value,scale:side?Y(1)-Y(0):X(1)-X(0)});
      c.fillStyle="#101820";c.strokeStyle=color;c.lineWidth=1;
      c.beginPath();c.roundRect(x-24,y-9,48,18,4);c.fill();c.stroke();
      c.fillStyle=color;c.fillText(text,x,y);
    }
    if(side&&byId<HTMLInputElement>("showGround").checked) {
      const y=Y(state.ground);
      c.strokeStyle="#c1ac89";c.setLineDash([8,4,2,4]);c.beginPath();c.moveTo(35,y);c.lineTo(c.canvas.clientWidth,y);c.stroke();c.setLineDash([]);
      grip("ground",61,clamp(y,74,height-37),"↕ GND","#f2ca89",state.ground);
    } else if(!side&&active&&deck()&&visible()) {
      const d=deck();
      for(const key of ["start","end"] as const) {
        const x=X(d[key]),s=body.at(d[key]),y=Y(s.y+halfChord(s,d.z)),end=key==="end";
        const label=clamp(x+(end?17:-17),27,c.canvas.clientWidth-27),top=clamp(y-(end?26:34),74,height-38);
        c.strokeStyle=activeGreen;c.beginPath();c.moveTo(x,Y(s.y-halfChord(s,d.z)));c.lineTo(x,y);c.lineTo(label,top);c.stroke();
        grip(key,label,top,end?"End ↔":"↔ Start",activeGreen,d[key]);
      }
    }
    c.restore();
  };
  for(const id of ["side","guideSide","top","guideTop"]) {
    const el=byId(id),side=id.toLowerCase().includes("side");
    let moving:{id:number;grip:Grip;start:number}|undefined;
    const near=(e:PointerEvent)=>grips[+side].find(g=>Math.abs(g.y-e.offsetY)<=10&&
      Math.abs(g.x-e.offsetX)<=25);
    el.addEventListener("pointerdown",e=>{
      if(e.button||!(e.target instanceof HTMLCanvasElement)||el.classList.contains("placingPoint")) return;
      const grip=near(e);if(!grip) return;
      e.stopImmediatePropagation();e.target.setPointerCapture(e.pointerId);
      hooks.begin();moving={id:e.pointerId,grip,start:side?e.clientY:e.clientX};
    },true);
    el.addEventListener("pointermove",e=>{
      if(!(e.target instanceof HTMLCanvasElement)) return;
      if(!moving) {
        if(!e.target.hasPointerCapture(e.pointerId)&&near(e)) {e.stopPropagation();e.target.style.cursor=side?"ns-resize":"ew-resize";}
        return;
      }
      if(moving.id!==e.pointerId) return;
      e.stopImmediatePropagation();
      const {grip:g,start}=moving,v=round(g.value+((side?e.clientY:e.clientX)-start)/g.scale);
      if(g.name==="ground") state.ground=clamp(v,-100,30);
      else if(g.name==="start") deck().start=clamp(v,body.a,deck().end-.01);
      else deck().end=clamp(v,deck().start+.01,body.b);
      update();
    },true);
    el.addEventListener("lostpointercapture",()=>{if(moving){moving=undefined;hooks.end();}},true);
  }
  new ResizeObserver(drawSection).observe(sectionCanvas);
  return {draw,overlay,refresh,body:()=>body,obj:()=>interiorObj(parts),
    inspection:()=>active&&!state.profile?section:undefined,
    moveSlice:(x:number,exact=false)=>{section=exact?x:xAt(x);controls();hooks.redraw();},
    moveDeck:(index:number,z:number)=>{state.activeDeck=index;setLevel(z);update();},
    inspect:(x:number)=>{
    if(active&&state.profile&&section!==x) {section=x;controls();}
  },activate:(enabled:boolean)=>{
    active=enabled;placing=false;
    if(enabled&&state.profile) section=state.profile.params.stationX;
    view();controls();hooks.redraw();
  },reset:()=>{signature="";selected=null;frameIndex=0;placing=false;}};
}
