import {Vector3,type Scene,type ArcRotateCamera} from "./vendor/babylon.js";
import {byId,clamp} from "./model";
import type {Point3} from "./airframe";

export type Dragger={
  label:string;name:string;color:string;point:Point3;axis:0|1|2;
  offset:[number,number];move:(delta:number)=>void;previewOnly?:boolean;rotation?:boolean;activate?:()=>void;
};
type Hooks={list:()=>Dragger[];begin:()=>void;end:()=>void};

// Anchor each button in aircraft XYZ. Drag along the screen projection of
// its world axis, keeping the scale and the starting value from pointer-down.
export function draggers(scene:Scene,camera:ArcRotateCamera) {
  const parent=byId("view3d"),buttons:HTMLButtonElement[]=[];
  let hooks:Hooks,specs:Dragger[]=[],dirty=true;
  const project=([x,y,z]:Point3)=>{
    const p=Vector3.TransformCoordinates(new Vector3(x,z,y),scene.getTransformMatrix());
    return {x:(1+p.x)*parent.clientWidth/2,y:(1-p.y)*parent.clientHeight/2,z:p.z};
  };
  function direction(s:Dragger) {
    // Rotation badges scrub in degrees (two horizontal pixels per degree).
    if(s.rotation) return [2,0];
    const end:Point3=[...s.point],step=camera.radius*.001;
    end[s.axis]+=step;
    const a=project(s.point),b=project(end);
    const x=(b.x-a.x)/step,y=(b.y-a.y)/step;
    const scale=parent.clientHeight/(2*camera.radius*Math.tan(camera.fov/2));
    // When looking straight down an axis, give it a stable screen direction.
    if(Math.hypot(x,y)<scale*.18) return s.axis===0?[scale,0]:[0,-scale];
    return [x,y];
  }
  function button(i:number) {
    const el=document.createElement("button");
    const leader=document.createElement("i");
    el.className="axisDrag";el.append(leader,document.createElement("span"));parent.append(el);
    let drag:{id:number;x:number;y:number;dx:number;dy:number;spec:Dragger}|undefined;
    el.ondblclick=()=>specs[i]?.activate?.();
    el.onkeydown=e=>{
      if((e.key==="Enter"||e.key===" ")&&specs[i]?.activate){e.preventDefault();specs[i].activate?.();}
    };
    el.onpointerdown=e=>{
      if(e.button!==0||drag) return;
      const spec=specs[i],[dx,dy]=direction(spec);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx,dy,spec};
      el.setPointerCapture(e.pointerId);
      if(!spec.previewOnly) hooks.begin();
      e.preventDefault();
    };
    el.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId) return;
      const {x,y,dx,dy,spec}=drag;
      spec.move(((e.clientX-x)*dx+(e.clientY-y)*dy)/(dx*dx+dy*dy));
    };
    el.onlostpointercapture=()=>{if(drag&&!drag.spec.previewOnly) hooks.end();drag=undefined;};
    buttons.push(el);return el;
  }
  function update(moved:boolean,visible:boolean) {
    if(!hooks||(!dirty&&!moved)) return;
    dirty=false;specs=visible?hooks.list():[];
    const used:{x:number;y:number}[]=[];
    for(let i=0;i<Math.max(buttons.length,specs.length);i++) {
      const el=buttons[i]??button(i),s=specs[i];
      if(!s) {el.hidden=true;continue;}
      const p=project(s.point),w=parent.clientWidth,h=parent.clientHeight;
      el.hidden=p.z< -1||p.z>1||p.x<0||p.y<0||p.x>w||p.y>h;
      if(el.hidden) continue;
      const x=clamp(p.x+s.offset[0],23,w-23);
      let y=clamp(p.y+s.offset[1],61,h-24);
      for(let j=0;j<12&&used.some(q=>Math.abs(q.x-x)<39&&Math.abs(q.y-y)<24);j++)
        y=clamp(p.y+s.offset[1]+(j%2?1:-1)*Math.ceil((j+1)/2)*25,61,h-24);
      used.push({x,y});
      el.title=s.name;el.setAttribute("aria-label",s.name);el.lastElementChild!.textContent=s.label;
      const [dx,dy]=direction(s);
      Object.assign(el.style,{left:x+"px",top:y+"px",color:s.color,cursor:Math.abs(dx)>Math.abs(dy)?"ew-resize":"ns-resize"});
      Object.assign((el.firstElementChild as HTMLElement).style,{width:Math.hypot(p.x-x,p.y-y)+"px",
        transform:"rotate("+Math.atan2(p.y-y,p.x-x)+"rad)"});
    }
  }
  return {update,bind:(h:Hooks)=>{hooks=h;dirty=true;},invalidate:()=>{dirty=true;}};
}
