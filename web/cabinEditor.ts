import {byId,clamp,round,type Surface} from "./model";
import type {Body,Floor,Layout} from "./airframe";
import {newThickness} from "./airframe";
import {abreast,blockHex,cabinWidth,example,exitTypes,lastRow,limits,opening,plan,rows,totalSeats,suggestBlock,suggestDoor,
  type Block,type Cabin,type Door,type DoorType,type Plan} from "./cabin";
import {pose,routePassengers,seated,slideFor,type Pose,type Run} from "./passengers";
import {panicSound} from "./panic";
import {inspectFit,passengerFits,type Outfit} from "./outfit";
import {outfitEditor} from "./outfitEditor";
import {cabinTools,blockDialog,blockError} from "./cabinTools";
import type {DrawStructure} from "./layout";
import type {viewer} from "./viewer";

type Hooks={begin:()=>void;end:()=>void;redraw:()=>void;error:(message:string)=>void;
  view?:ReturnType<typeof viewer>;body:()=>Body;refreshLayout:()=>void};
const field=(id:string)=>byId<HTMLInputElement>(id);
const btn=(id:string)=>byId<HTMLButtonElement>(id);
const set=(id:string,value:string|number)=>field(id).value=String(value);
const text=(id:string,value:string|number)=>byId(id).textContent=String(value);
function choices(id:string,items:[number,string][],selected:number) {
  const el=byId<HTMLSelectElement>(id),key=JSON.stringify(items);
  if(el.dataset.options!==key) {
    el.replaceChildren(...items.map(([i,s])=>new Option(s,String(i))));
    el.dataset.options=key;
  }
  el.value=String(selected);
}
const fmt=(x:number)=>x.toFixed(2);
const three=(x:number)=>Math.round(x*1000)/1000;

export function cabinEditor(state:{ground:number;activeDeck:number;cabin:Cabin;layout:Layout;outfit:Outfit},hooks:Hooks) {
  const {view}=hooks;
  const sound=panicSound();
  const floors=()=>state.layout.floors,c=()=>state.cabin;
  let deck=0,di=-1,bi=-1,active=false,signature="";
  let p:Plan,poses:Pose[]=[],run:Run|undefined,t=0,running=false,request=0,previous=0,lastDraw=0;
  let sx=1,sy=1,ox=0,oy=0;
  let drag:{id:number;dx:number;dz:number}|undefined;
  const floor=()=>floors()[deck],door=()=>c().doors[di],block=()=>c().blocks[bi];
  const visible=()=>field("showCabin").checked;
  const slides=()=>btn("cabSlides").getAttribute("aria-pressed")==="true";
  function setSlides(on:boolean,fit=false) {
    btn("cabSlides").setAttribute("aria-pressed",String(on));
    text("cabSlides",on?"Hide slides":"Show slides");
    model();hooks.redraw();
    if(on&&fit) view?.evacuationCamera(p);
  }
  btn("cabSlides").onclick=()=>{reveal();setSlides(!slides(),true);};
  const here=<T extends {deck:number}>(items:T[])=>items.map((item,i)=>({item,i})).filter(o=>o.item.deck===deck);
  const localDoors=()=>here(c().doors),localBlocks=()=>here(c().blocks);
  const selectedPlane=()=>active&&visible()&&floor()&&field("cabRoof").checked;
  const equipment=outfitEditor(state,{...hooks,plan:()=>p,active:()=>active,deck:()=>deck,change,select,
    setDeck,
    update:()=>{if(equipment.mode()==="aft")updateAft();else {refresh();hooks.redraw();}},
    pause:()=>{if(running) pause();},reveal,
    camera:(a,b,z)=>view?.cabinCamera(a,b,z)});
  // Update only the cut mesh and shader limits while dragging the envelope.
  function updateAft() {
    view?.setAft(visible()?equipment.selection().aft:undefined);
    equipment.aftControls();hooks.redraw();
  }
  function showRoof() {
    const open=selectedPlane();
    view?.roof(open?floor().z+.18:1e6,open?deck:-1);
  }
  function model() {
    if(!p) return;
    const seats=active&&equipment.mode()==="seats";
    view?.setCabin(visible()?{...p,slides:slides(),...equipment.selection()}:{...p,seats:[],exits:[],fit:undefined},visible()?poses:[],seats?di:-1,seats?bi:-1);
    showRoof();
  }
  function camera() {
    const f=floor();
    if(!f) return;
    const a=hooks.body().a,b=hooks.body().b;
    view?.cabinCamera(clamp(f.start,a,b),clamp(f.end,a,b),f.z);
  }
  function reveal() {
    field("showCabin").checked=true;
    if(!field("showInterior").checked) {
      field("showInterior").checked=true;field("showInterior").dispatchEvent(new Event("change"));
    }
    if(field("cut").checked) {
      field("cut").checked=false;field("cut").dispatchEvent(new Event("input"));
    }
    view?.reveal();
  }
  function status() {
    const total=p.seats.length;
    const left=poses.reduce((n,q)=>n+Number(q.out),0);
    const done=!!run&&t>=run.duration;
    text("cabPax",poses.length-left);
    const progress=byId<HTMLProgressElement>("cabProgress");
    progress.hidden=!run;progress.max=Math.max(1,total);progress.value=left;
    const usable=p.exits.some(e=>slideFor(p,e));
    btn("cabRun").disabled=!total||!c().filled||!usable;
    btn("cabReset").disabled=btn("cabPlayReset").disabled=!run;
    text("cabRun",running?"Pause":done?"Replay":run?"Resume":"Run to doors");
    byId("cabPlayback").hidden=!active||equipment.mode()!=="seats"||!visible()||btn("cabRun").disabled;
    text("cabPlay",btn("cabRun").textContent!);
    text("cabTally",run?left+" / "+total+" grounded · "+t.toFixed(1)+" s":total+" seated");
    const contacts=running?poses.reduce((n,q)=>n+Number(!q.out&&q.standing>0&&q.duck===0&&
      !passengerFits(p.body.at(q.x),q.y,q.z,state.outfit.offset,q.standing,q.duck)),0):0;
    text("cabStatus",run?left+" / "+total+" grounded"+(run.blocked?" · "+run.blocked+" without a route":"")+(contacts?" · "+contacts+(contacts===1?" hull contact":" hull contacts"):"")+(done?" · Finished":""):
      !total?"Add seats to begin.":!c().filled?"Fill the seats to start.":!usable?"Add a usable left door with its sill above ground.":"Passengers seated · All decks");
  }
  function controls() {
    if(!active||!p) {equipment.controls();return;}
    const f=floor(),d=door(),b=block(),n=p.seats.length;
    choices("cabDeck",floors().length?floors().map((s,i)=>[i,`D${i+1} · ${fmt(s.z)} m`]):[[0,"New deck"]],deck);
    field("cabDeck").disabled=floors().length<2;
    btn("cabFocus").disabled=!f;
    byId("cabEmpty").hidden=localDoors().length+localBlocks().length>0;
    text("cabSeats",n);text("cabDoors",p.exits.length);
    btn("cabFill").disabled=!n;
    text("cabFill",c().filled?"Empty seats":"Fill seats");
    btn("cabAddDoor").disabled=c().doors.length>=limits.doors;
    btn("cabAddBlock").disabled=c().blocks.length>=limits.blocks||n>=limits.seats;
    byId("cabDoorSettings").hidden=!d;byId("cabBlockSettings").hidden=!b;
    if(d) {
      choices("cabDoor",localDoors().map(({item,i})=>[i,`D${i+1} · Type ${item.type} · ${fmt(item.x)} m`]),di);
      set("cabSide",d.side);set("cabType",d.type);
      field("cabSillLock").checked=!!d.sillLock;field("cabDZ").disabled=!!d.sillLock;
      set("cabDX",d.x);set("cabDZ",three(d.z));
      const {w,h}=opening(d.type);
      text("cabDoorSize",three(w)+" × "+three(h)+" m");
    }
    if(b) {
      byId("blockSwatch").style.backgroundColor=blockHex(bi);
      set("cabOffset",b.offsetY??0);
      choices("cabBlock",localBlocks().map(({item,i})=>[i,`Block ${i+1} · ${item.pattern} · ${item.count} seats`]),bi);
      set("cabPattern",b.pattern);set("cabGaps",b.aisles.join(", "));set("cabWidth",b.width);
      set("cabPitch",b.pitch);set("cabStart",b.start);set("cabCount",b.count);set("cabRows",rows(b));
      text("cabSpan",fmt(cabinWidth(b))+" m wide · Last X "+fmt(lastRow(b))+" m");
    }
    const note=byId("cabWarning");note.hidden=!p.warnings.length;
    note.textContent=p.warnings.slice(0,3).join(" ");
    equipment.controls();status();
  }
  function cancel() {
    cancelAnimationFrame(request);sound.stop();running=false;t=0;run=undefined;
  }
  function reseat() {
    cancel();poses=c().filled?p.seats.map(seated):[];
    model();status();hooks.redraw();hooks.error("");
  }
  function refresh() {
    const body=hooks.body();
    field("groundZ").value=String(state.ground);
    const key=JSON.stringify([state.ground,state.activeDeck,floors(),c(),state.outfit]);
    if(key===signature&&p?.body===body) return;
    signature=key;cancel();
    deck=state.activeDeck=clamp(state.activeDeck,0,Math.max(0,floors().length-1));
    if(door()?.deck!==deck) di=localDoors()[0]?.i??-1;
    if(block()?.deck!==deck) bi=localBlocks()[0]?.i??-1;
    p=plan(body,floors(),c(),state.ground);p.fit=inspectFit(p,state.layout,state.outfit);
    poses=c().filled?p.seats.map(seated):[];
    model();controls();
  }
  function change(fn:()=>void) {
    hooks.begin();fn();hooks.end();
    hooks.refreshLayout();refresh();controls();hooks.redraw();
  }
  function defaultFloor():Floor {
    const {a,b,at}=hooks.body(),s=at((a+b)/2);
    return {start:round(a+.1*(b-a)),end:round(a+.81*(b-a)),z:round((s.mid??s.z)-.26*s.h),thickness:newThickness};
  }
  function ensureFloor() {if(!floor()) floors().push(defaultFloor());}
  function select() {model();controls();hooks.redraw();}
  function setDeck(index:number) {
    deck=state.activeDeck=index;di=localDoors()[0]?.i??-1;bi=localBlocks()[0]?.i??-1;
    hooks.refreshLayout();
  }
  field("cabDeck").onchange=()=>{setDeck(Number(field("cabDeck").value));select();camera();};
  field("cabDoor").onchange=()=>{di=Number(field("cabDoor").value);select();};
  field("cabBlock").onchange=()=>{bi=Number(field("cabBlock").value);select();};
  field("showCabin").onchange=()=>{if(!visible()&&running) pause();select();};
  field("cabRoof").onchange=()=>{reveal();showRoof();};
  btn("cabFocus").onclick=()=>{reveal();model();camera();};
  btn("cabExample").onclick=()=>{
    let demo:Cabin;
    try {demo=example(hooks.body(),floor()??defaultFloor(),deck);}
    catch(e) {hooks.error((e as Error).message);return;}
    if(totalSeats(c())+totalSeats(demo)>limits.seats||c().doors.length+demo.doors.length>limits.doors||
       c().blocks.length+demo.blocks.length>limits.blocks) {hooks.error("The example would exceed the cabin size limits.");return;}
    reveal();
    change(()=>{
      ensureFloor();di=c().doors.length;bi=c().blocks.length;
      c().doors.push(...demo.doors);c().blocks.push(...demo.blocks);c().filled=true;
    });
    camera();
  };
  byId<HTMLSelectElement>("cabType").replaceChildren(...Object.keys(exitTypes).map(k=>new Option("Type "+k,k)));
  btn("cabAddDoor").onclick=()=>{
    reveal();
    change(()=>{
      ensureFloor();
      c().doors.push(suggestDoor(hooks.body(),floor(),deck,c(),door()));di=c().doors.length-1;
    });
  };
  btn("cabRemoveDoor").onclick=()=>change(()=>{c().doors.splice(di,1);di=localDoors()[0]?.i??-1;});
  field("cabType").onchange=()=>change(()=>{
    const d=door(),aligned=Math.abs(d.z-opening(d.type).h/2-floor().z)<.002;
    d.type=field("cabType").value as DoorType;
    if(aligned||d.sillLock) d.z=floor().z+opening(d.type).h/2;
  });
  field("cabSide").onchange=()=>change(()=>door().side=Number(field("cabSide").value) as Door["side"]);
  btn("cabAlign").onclick=()=>change(()=>door().z=floor().z+opening(door().type).h/2);
  field("cabSillLock").onchange=()=>change(()=>{
    const d=door();d.sillLock=field("cabSillLock").checked;
    if(d.sillLock) d.z=floor().z+opening(d.type).h/2;
  });
  function moveDoor(x:number,z:number) {
    const d=door(),body=hooks.body();
    d.x=three(clamp(x,body.a,body.b));d.z=d.sillLock?floor().z+opening(d.type).h/2:three(clamp(z,-30,30));
  }
  for(const id of ["cabDX","cabDZ"]) field(id).onchange=()=>{
    const v=field(id).valueAsNumber;
    if(!Number.isFinite(v)) {controls();return;}
    change(()=>moveDoor(id==="cabDX"?v:door().x,id==="cabDZ"?v:door().z));
  };
  btn("cabAddBlock").onclick=()=>{
    reveal();
    change(()=>{
      ensureFloor();
      const b=suggestBlock(hooks.body(),floor(),deck,c(),block());
      c().blocks.push(b);bi=c().blocks.length-1;
    });
  };
  btn("cabRemoveBlock").onclick=()=>change(()=>{
    c().blocks.splice(bi,1);bi=localBlocks()[0]?.i??-1;if(!totalSeats(c())) c().filled=false;
  });
  function updateBlock(id:string) {
    const original=block(),b={...original},el=field(id),v=el.valueAsNumber;
    if(id==="cabPattern") {
      b.pattern=el.value.replace(/\s/g,"");
      if(b.aisles.length!==b.pattern.split("+").length-1) b.aisles=[b.aisles[0]];
      b.count=rows(original)*abreast(b);
    } else if(id==="cabGaps") b.aisles=el.value.trim().split(/[,;\s]+/).map(Number);
    else if(id==="cabStart") b.start=v;
    else if(id==="cabOffset") b.offsetY=v;
    else if(id==="cabWidth") b.width=v;
    else if(id==="cabPitch") b.pitch=v;
    else if(id==="cabCount") b.count=v;
    else b.count=Number.isInteger(v)?v*abreast(b):NaN;
    const msg=blockError(c(),original,b);
    if(msg) {controls();hooks.error(msg);return;}
    hooks.error("");change(()=>c().blocks[bi]=b);
  }
  for(const id of ["cabPattern","cabGaps","cabWidth","cabPitch","cabStart","cabOffset","cabRows","cabCount"]) {
    field(id).onchange=()=>updateBlock(id);
    field(id).onkeydown=e=>{if(e.key==="Enter") field(id).blur();};
  }
  btn("cabFill").onclick=()=>{reveal();change(()=>c().filled=!c().filled);};
  const volume=field("cabVolume"),mute=btn("cabMute");
  let audible=Number(volume.defaultValue);
  function setVolume() {
    const level=volume.valueAsNumber;
    if(level) audible=level;
    volume.style.setProperty("--pct",level+"%");
    text("cabLevel",level?level+"%":"Off");
    mute.classList.toggle("muted",!level);
    mute.title=level?"Mute panic cries":"Unmute panic cries";
    mute.setAttribute("aria-label",mute.title);
    if(running) sound.volume(level/100);
  }
  volume.oninput=setVolume;
  mute.onclick=()=>{volume.valueAsNumber=volume.valueAsNumber?0:audible;setVolume();};
  setVolume();
  function pause() {running=false;cancelAnimationFrame(request);sound.stop();status();hooks.redraw();}
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&running) pause();});
  function tick(now:number) {
    if(!running||!run) return;
    t=Math.min(run.duration,t+Math.min(.1,(now-previous)/1000)*Number(field("cabSpeed").value));previous=now;
    poses=p.seats.map((s,i)=>pose(s,run!.routes[i],p.exits,t));
    view?.animate(poses);
    if(t>=run.duration) {running=false;sound.stop();}
    else sound.update(poses.reduce((n,q)=>n+Number(!q.out&&q.standing>0),0));
    if(!running||now-lastDraw>50) {lastDraw=now;status();hooks.redraw();}
    if(running) request=requestAnimationFrame(tick);
  }
  btn("cabRun").onclick=()=>{
    if(running) {pause();return;}
    reveal();
    if(!run||t>=run.duration) {
      run=routePassengers(p);t=0;poses=p.seats.map(seated);setSlides(true,true);
      if(!run.duration) {status();hooks.error("No path to a usable door. Check the deck, seats and door clearances.");return;}
    }
    sound.volume(volume.valueAsNumber/100);
    running=true;previous=performance.now();status();request=requestAnimationFrame(tick);
  };
  btn("cabReset").onclick=btn("cabPlayReset").onclick=reseat;
  btn("cabPlay").onclick=()=>btn("cabRun").click();

  const draw:DrawStructure=(ctx,side,X,Y)=>{
    if(!p||!visible()) return;
    const ux=X(1)-X(0),uy=Y(0)-Y(1);
    if(side) {sx=ux;sy=uy;ox=X(0);oy=Y(0);}
    ctx.save();ctx.font="11px Plex,monospace";
    for(const s of p.seats) {
      if(active&&s.deck!==deck) continue;
      ctx.fillStyle=!s.fits||s.clash?"#ff6969":blockHex(s.block);
      ctx.globalAlpha=active ? .86 : .5;
      if(side) {
        if(s.column) continue;
        ctx.fillRect(X(s.x-.2),Y(s.z+.46),.4*ux,.1*uy);
        ctx.fillRect(X(s.x+.15),Y(s.z+1.07),Math.max(1,.08*ux),.67*uy);
      } else {
        const w=s.width*.87;
        ctx.fillRect(X(s.x-.2),Y(s.y+w/2),Math.max(1,.4*ux),w*uy);
        ctx.fillStyle=active&&s.block===bi?"#f2f9ff":blockHex(s.block);ctx.fillRect(X(s.x+.12),Y(s.y+w/2),Math.max(1,.08*ux),w*uy);
      }
    }
    ctx.globalAlpha=1;
    if(slides()) for(const exit of p.exits) {
      if(active&&exit.deck!==deck) continue;
      const a=slideFor(p,exit);if(!a) continue;
      const left=X(a.x-a.w/2),width=a.w*ux;
      ctx.fillStyle="#ffcf3080";ctx.strokeStyle="#ffdc46";ctx.lineWidth=1.6;
      const top=Y(side?a.z:a.sillY),height=Y(side?a.ground:a.endY)-top;
      ctx.fillRect(left,top,width,height);ctx.strokeRect(left,top,width,height);
    }
    for(const [i,d] of c().doors.entries()) {
      if(active&&d.deck!==deck) continue;
      const exits=p.exits.filter(e=>e.index===i),e=exits[0];
      const color=!e.fits?"#ff6565":active&&i===di?"#ffe68b":"#ff9b54";
      ctx.strokeStyle=color;ctx.fillStyle=color+"42";ctx.lineWidth=active&&i===di?2:1.5;
      const x=X(d.x),y=Y(d.z);
      if(side) {
        const w=e.w*ux,h=e.h*uy;
        ctx.beginPath();ctx.roundRect(x-w/2,y-h/2,w,h,.10*Math.min(ux,uy));ctx.fill();ctx.stroke();
        ctx.fillStyle=color;ctx.fillRect(x-2,y-2,4,4);
        if(active) {
          ctx.textAlign="center";
          const label="D"+(i+1)+" "+d.type+(d.side===0?" · L/R":d.side===1?" R":" L");
          const labelY=y-h/2-20,tw=ctx.measureText(label).width+8;
          ctx.fillStyle="#191d23eb";ctx.fillRect(x-tw/2,labelY-8,tw,16);
          ctx.fillStyle=color;ctx.textBaseline="middle";ctx.fillText(label,x,labelY);
        }
      } else for(const exit of exits) {
        ctx.fillStyle=color;ctx.fillRect(x-e.w*ux/2,Y(exit.y)-2,e.w*ux,4);
      }
    }
    if(active) for(const [i,q] of poses.entries()) {
      if(q.out||p.seats[i].deck!==deck) continue;
      const x=X(q.x),y=Y(side?q.z+(q.sliding?.8:1.18+q.standing*.41-q.duck*.85):q.y);
      ctx.beginPath();ctx.arc(x,y,Math.max(1.6,.12*ux),0,2*Math.PI);
      ctx.fillStyle=run&&!run.routes[i]?"#ff6969":q.standing?"#bcf669":"#ffcb94";ctx.fill();
    }
    ctx.restore();
    layoutTools(ctx,side,X,Y);
    equipment.draw(ctx,side,X,Y);
  };
  function hit(x:number,z:number) {
    return localDoors().filter(({item:d})=>{
      const size=opening(d.type);
      return Math.abs(x-d.x)<=Math.max(7/sx,size.w/2)&&Math.abs(z-d.z)<=Math.max(7/sy,size.h/2);
    }).sort((a,b)=>Number(b.i===di)-Number(a.i===di))[0];
  }
  for(const id of ["guideSide","side"]) {
    const el=byId(id);
    el.addEventListener("dblclick",e=>{
      if(!visible()||!(e.target instanceof HTMLCanvasElement)) return;
      const target=hit((e.offsetX-ox)/sx,(oy-e.offsetY)/sy);
      if(!target) return;
      e.stopImmediatePropagation();di=target.i;select();
      const d=target.item,doc=el.ownerDocument,dialog=doc.createElement("dialog");
      dialog.className="constraint";
      dialog.innerHTML='<form method="dialog"><div class="grouphead">Passenger door · D'+(di+1)+'</div><p>Door type</p><select aria-label="Door type"></select><p><label><input type="checkbox"> Lock sill to deck</label></p><div class="dialogfoot"><button value="cancel">Cancel</button><button class="primary" value="save">Apply</button></div></form>';
      const menu=dialog.querySelector("select")!,lock=dialog.querySelector("input")!;
      for(const type of Object.keys(exitTypes)) menu.add(new Option("Type "+type,type));
      menu.value=d.type;lock.checked=d.sillLock??Math.abs(d.z-opening(d.type).h/2-floor().z)<.002;
      dialog.onclose=()=>{
        if(dialog.returnValue==="save"&&d.deck===deck&&c().doors.includes(d)) change(()=>{
          d.type=menu.value as DoorType;d.sillLock=lock.checked;
          if(d.sillLock) d.z=floor().z+opening(d.type).h/2;
        });
        dialog.remove();
      };
      doc.body.append(dialog);dialog.showModal();
    },true);
    el.addEventListener("pointerdown",e=>{
      if(el.classList.contains("placingPoint")||!active||equipment.mode()!=="seats"||!visible()||drag||e.button!==0||!(e.target instanceof HTMLCanvasElement)) return;
      const x=(e.offsetX-ox)/sx,z=(oy-e.offsetY)/sy,h=hit(x,z);
      if(!h) return;
      e.stopImmediatePropagation();di=h.i;hooks.begin();e.target.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,dx:h.item.x-x,dz:h.item.z-z};select();
    },true);
    el.addEventListener("pointermove",e=>{
      if(!active||!visible()||!(e.target instanceof HTMLCanvasElement)) return;
      const x=(e.offsetX-ox)/sx,z=(oy-e.offsetY)/sy;
      if(!drag) {
        if(hit(x,z)) {e.stopPropagation();e.target.style.cursor="move";}
        return;
      }
      if(e.pointerId!==drag.id) return;
      e.stopPropagation();
      let height=z+drag.dz;
      const aligned=floor().z+opening(door().type).h/2;
      if(!e.shiftKey&&Math.abs(height-aligned)<.05) height=aligned;
      moveDoor(x+drag.dx,height);refresh();hooks.redraw();
    },true);
    el.addEventListener("lostpointercapture",()=>{if(drag){drag=undefined;hooks.end();}},true);
  }
  const layoutTools=cabinTools({
    view,enabled:()=>active&&visible()&&!running&&!!floor()&&["seats","services"].includes(equipment.mode()),
    plan:()=>p,deck:()=>deck,blocks:()=>c().blocks,items:()=>state.outfit.items,
    activeBlock:()=>equipment.mode()==="seats"?bi:-1,
    pick:target=>{
      if(target.kind==="block")bi=target.index;
      equipment.chooseCabin(target.kind==="service"?target.index:undefined);
      select();
    },
    edit:(i,doc)=>{
      const original=c().blocks[i];if(original?.deck!==deck)return;
      bi=i;equipment.chooseCabin();select();
      blockDialog(doc,c(),i,b=>{
        if(original.deck!==state.activeDeck||c().blocks[i]!==original)return;
        hooks.error("");change(()=>{bi=i;c().blocks[i]=b;});
      });
    },
    begin:hooks.begin,end:hooks.end,update:()=>{refresh();hooks.redraw();}
  });
  return {draw,refresh,updateAft,slides,setSlides,plan:()=>({...p,aft:equipment.selection().aft}),removedDeck:(i:number)=>{if(deck>i) deck--;},
    surface:(s?:Surface)=>{equipment.surface(s);if(s&&state.outfit.aft&&p){model();controls();hooks.redraw();}},
    activate:(panel:string)=>{
    if(panel!=="cabin"&&running) pause();
    if(panel!=="cabin") byId("cabPlayback").hidden=true;
    active=["cabin","cargo","cockpit","aft"].includes(panel);equipment.activate(panel);
    if(active&&(floor()||p.seats.length+p.exits.length)) reveal();
    select();
  },reset:()=>{cancel();equipment.reset();signature="";deck=0;bi=di=-1;}};
}
