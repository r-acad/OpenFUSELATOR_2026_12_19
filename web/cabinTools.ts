import {byId,clamp,round} from "./model";
import {abreast,blockHex,rows,totalSeats,validateBlock,limits,type Block,type Cabin,type CabinTarget,type Plan} from "./cabin";
import type {Item} from "./outfit";
import type {DrawStructure} from "./layout";
import type {viewer} from "./viewer";

export function blockError(c:Cabin,original:Block,b:Block) {
  return validateBlock(b)||(totalSeats(c)-original.count+b.count>limits.seats?"Limit the cabin to 1,200 seats.":"");
}

// Use the inspector fields as a template, keeping all edits local until Apply.
export function blockDialog(doc:Document,c:Cabin,index:number,commit:(b:Block)=>void) {
  const b=c.blocks[index],dialog=doc.createElement("dialog");
  dialog.className="constraint blockDialog";
  dialog.innerHTML='<form method="dialog"><div class="grouphead"><i></i>Seating block '+(index+1)+' · Deck '+(b.deck+1)+'</div>'+
    '<div class="stack"></div><p>Enter one aisle width or one per gap. Changing rows fills complete rows. Use Seats for a partial last row.</p>'+
    '<p role="alert" class="warning" hidden></p><div class="dialogfoot"><button class="primary">Apply</button><button type="button">Cancel</button></div></form>';
  dialog.querySelector("i")!.style.background=blockHex(index);
  const stack=dialog.querySelector(".stack")!;
  const fields:Record<string,HTMLInputElement>={};
  for(const group of byId("cabBlockSettings").querySelectorAll(".fields")){
    const row=group.cloneNode(true) as HTMLElement;
    row.querySelector("datalist")?.remove();
    for(const input of row.querySelectorAll("input")){
      fields[input.id]=input;
      input.value=byId<HTMLInputElement>(input.id).value;
      input.name=input.id;input.removeAttribute("id");input.removeAttribute("list");
      input.required=true;if(input.type==="number")input.step="any";
    }
    stack.append(row);
  }
  const {cabPattern,cabGaps,cabWidth,cabPitch,cabStart,cabOffset,cabRows,cabCount}=fields;
  const pattern=()=>cabPattern.value.replace(/\s/g,"");
  const places=()=>abreast({...b,pattern:pattern()});
  cabRows.oninput=()=>{if(cabRows.value)cabCount.value=String(cabRows.valueAsNumber*places());};
  cabPattern.onchange=()=>{
    if(!/^[1-9](\+[1-9]){1,4}$/.test(pattern()))return;
    if(cabRows.value)cabCount.value=String(cabRows.valueAsNumber*places());
  };
  cabCount.oninput=()=>{if(cabCount.value&&places()>0)cabRows.value=String(Math.ceil(cabCount.valueAsNumber/places()));};
  dialog.querySelector("form")!.onsubmit=e=>{
    const draft:Block={...b,pattern:pattern(),aisles:cabGaps.value.trim().split(/[,;\s]+/).map(Number),
      width:cabWidth.valueAsNumber,pitch:cabPitch.valueAsNumber,start:cabStart.valueAsNumber,
      offsetY:cabOffset.valueAsNumber,count:cabCount.valueAsNumber};
    const message=blockError(c,b,draft)||(cabRows.valueAsNumber!==rows(draft)?"Choose a whole number of rows.":"");
    if(message) {
      e.preventDefault();const warning=dialog.querySelector<HTMLElement>(".warning")!;
      warning.textContent=message;warning.hidden=false;
    } else commit(draft);
  };
  dialog.querySelector<HTMLButtonElement>('button[type="button"]')!.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  doc.body.append(dialog);dialog.showModal();
}

type Hooks={
  view?:ReturnType<typeof viewer>; enabled:()=>boolean; plan:()=>Plan; deck:()=>number;
  blocks:()=>Block[];items:()=>Item[];activeBlock:()=>number;
  pick:(target:CabinTarget)=>void;edit:(i:number,doc:Document)=>void;
  begin:()=>void;update:()=>void;end:()=>void;
};
type Rect={target:CabinTarget;left:number;right:number;top:number;bottom:number};
type Delta=(u:number,v:number)=>{dx:number;dy:number}|undefined;
type Grab={target:CabinTarget;delta:Delta};

export function cabinTools(h:Hooks) {
  const projections=[false,true].map(()=>({boxes:[] as Rect[],sx:1,sy:1}));
  const draw:DrawStructure=(ctx,side,X,Y)=>{
    const view=projections[+side],boxes=view.boxes;
    boxes.length=0;
    if(!h.enabled())return;
    view.sx=X(1)-X(0);view.sy=Y(1)-Y(0);
    const plan=h.plan(),deck=h.deck(),active=h.activeBlock();
    const blocks=new Map<number,Rect>();
    // Include the gaps between seats so the whole block can be grabbed.
    for(const s of plan.seats) {
      if(s.deck!==deck)continue;
      const left=X(s.x-.21),right=X(s.x+.24),top=Y(side?s.z+1.12:s.y+s.width/2),bottom=Y(side?s.z:s.y-s.width/2);
      const box=blocks.get(s.block);
      if(!box)blocks.set(s.block,{target:{kind:"block",index:s.block},left,right,top,bottom});
      else {
        box.left=Math.min(box.left,left);box.right=Math.max(box.right,right);
        box.top=Math.min(box.top,top);box.bottom=Math.max(box.bottom,bottom);
      }
    }
    ctx.save();ctx.font="bold 11px Plex,monospace";ctx.textAlign="center";ctx.textBaseline="middle";
    for(const [i,box] of blocks) {
      boxes.push(box);
      const {left,right,top,bottom}=box,color=blockHex(i);
      ctx.strokeStyle=color;ctx.fillStyle=color+(i===active?"25":"0e");ctx.lineWidth=i===active?1.8:1;
      ctx.fillRect(left,top,right-left,bottom-top);
      ctx.setLineDash(i===active?[]:[4,3]);ctx.strokeRect(left,top,right-left,bottom-top);ctx.setLineDash([]);
      const x=(left+right)/2,y=top-13;
      if(right-left>26){
        ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x-14,y-8,28,16,4);ctx.fill();
        ctx.fillStyle="#101821";ctx.fillText("B"+(i+1),x,y);
        boxes.push({target:box.target,left:x-14,right:x+14,top:y-8,bottom:y+8});
      }
    }
    ctx.restore();
    for(const [index,l] of (plan.fit?.loads??[]).entries())if(l.deck===deck&&(l.kind==="Toilet"||l.kind==="Galley")){
      boxes.push({target:{kind:"service",index},left:X(l.x-l.l/2),right:X(l.x+l.l/2),
        top:Y(side?l.z+l.h:l.right),bottom:Y(side?l.z:l.left)});
    }
  };
  for(const id of ["guideSide","side","guideTop","top","viewport"]) {
    const el=byId(id),space=id==="viewport",side=id.toLowerCase().includes("side");
    const hit=(e:MouseEvent):Grab|undefined=>{
      if(!h.enabled()||el.classList.contains("placingPoint")||(e.target as HTMLElement)?.tagName!=="CANVAS")return;
      const x=e.offsetX,y=e.offsetY;
      if(space)return h.view?.cabinHit(x,y,h.deck());
      const {boxes,sx,sy}=projections[+side];
      for(let j=boxes.length-1;j>=0;j--){
        const box=boxes[j];
        if(x>=box.left-1&&x<=box.right+1&&y>=box.top-1&&y<=box.bottom+1)
          return {target:box.target,delta:(u,v)=>({dx:(u-x)/sx,dy:side?0:(v-y)/sy})};
      }
    };
    let drag:{id:number;x:number;y:number;moved:boolean;move:(e:PointerEvent)=>void}|undefined;
    el.addEventListener("pointerdown",e=>{
      if(drag||e.button!==0||!e.isPrimary||e.altKey)return;
      const grab=hit(e);if(!grab)return;
      const {target,delta}=grab;
      const obj=target.kind==="block"?h.blocks()[target.index]:h.items()[target.index];
      if(obj?.deck!==h.deck())return;
      e.stopImmediatePropagation();
      (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
      h.pick(target);h.begin();
      const start="start" in obj?obj.start:obj.x,initialY="start" in obj?obj.offsetY:obj.y,offset=initialY??0;
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,move:event=>{
        const d=delta(event.offsetX,event.offsetY);if(!d||obj.deck!==h.deck())return;
        const {a,b}=h.plan().body;
        const x=Math.abs(d.dx)<1e-8?start:round(clamp(start+d.dx,a,b));
        const y=event.shiftKey||Math.abs(d.dy)<1e-8?offset:round(clamp(offset+d.dy,-30,30));
        if("start" in obj){
          obj.start=x;
          if(initialY===undefined&&y===0)delete obj.offsetY;else obj.offsetY=y;
        }
        else {obj.x=x;obj.y=y;}
        h.update();
      }};
    },true);
    el.addEventListener("pointermove",e=>{
      if(!drag) {
        if(!space&&!e.buttons&&hit(e)){e.stopImmediatePropagation();(e.target as HTMLElement).style.cursor=side?"ew-resize":"move";}
        return;
      }
      if(e.pointerId!==drag.id)return;
      e.stopImmediatePropagation();
      if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=2)return;
      drag.moved=true;drag.move(e);
    },true);
    el.addEventListener("lostpointercapture",e=>{if(drag?.id===e.pointerId){drag=undefined;h.end();}},true);
    el.addEventListener("dblclick",e=>{
      const g=hit(e);if(!g)return;
      e.stopImmediatePropagation();
      if(g.target.kind==="block")h.edit(g.target.index,el.ownerDocument);
    },true);
  }
  return draw;
}
