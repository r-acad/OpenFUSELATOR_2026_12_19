import {byId} from "./model";
import type {DrawStructure} from "./layout";

type Move=(x:number,y:number)=>void;
type Hit={cx:number;cy:number;x:number;y:number;name:string;move:Move};
type Frame={sx:number;sy:number;hits:Hit[]};
export type Pin=(x:number,y:number,color:string,name:string,move:Move,dx?:number,dy?:number)=>void;
export function handles(h:{begin:()=>void;update:()=>void;end:()=>void},active:()=>boolean) {
  const view=():Frame=>({sx:1,sy:1,hits:[]});
  const side=view(),top=view();
  let drag:{id:number;handle:Hit;x:number;y:number}|undefined;
  for(const id of ["guideSide","side","guideTop","top"]) {
    const el=byId(id),frame=id.toLowerCase().includes("side")?side:top;
    function near(e:PointerEvent) {
      return frame.hits.map(q=>({q,d:Math.hypot(q.cx-e.offsetX,q.cy-e.offsetY)})).filter(a=>a.d<=10)
        .sort((a,b)=>a.d-b.d)[0]?.q;
    }
    el.addEventListener("pointerdown",e=>{
      if(el.classList.contains("placingPoint")||!active()||e.button!==0||!(e.target instanceof HTMLCanvasElement)) return;
      const handle=near(e);
      if(!handle) return;
      e.stopImmediatePropagation();e.target.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,handle,x:e.clientX,y:e.clientY};h.begin();
    },true);
    el.addEventListener("pointermove",e=>{
      if(!active()||!(e.target instanceof HTMLCanvasElement)) return;
      if(!drag) {
        const handle=near(e);
        e.target.title=handle?.name??"";
        if(handle) {e.target.style.cursor="grab";e.stopImmediatePropagation();}
        return;
      }
      if(e.pointerId!==drag.id) return;
      e.stopImmediatePropagation();
      const p=drag.handle;
      p.move(p.x+(e.clientX-drag.x)/frame.sx,p.y+(e.clientY-drag.y)/frame.sy);
      h.update();
    },true);
    el.addEventListener("lostpointercapture",e=>{if(drag?.id===e.pointerId){drag=undefined;h.end();}},true);
  }
  return (...[c,isSide,X,Y]:Parameters<DrawStructure>):Pin=>{
    const v=isSide?side:top;
    v.hits=[];v.sx=X(1)-X(0);v.sy=Y(1)-Y(0);
    return (x,y,color,name,move,dx=0,dy=0)=>{
      const cx=X(x)+dx,cy=Y(y)+dy;
      v.hits.push({cx,cy,x,y,name,move});
      c.save();c.lineWidth=1.5;c.strokeStyle=color;
      c.beginPath();c.moveTo(X(x),Y(y));c.lineTo(cx,cy);c.stroke();
      c.fillStyle="#10161e";c.beginPath();c.arc(cx,cy,5.5,0,Math.PI*2);c.fill();c.stroke();
      c.fillStyle=color;c.beginPath();c.arc(cx,cy,2.1,0,Math.PI*2);c.fill();
      c.restore();
    };
  };
}
