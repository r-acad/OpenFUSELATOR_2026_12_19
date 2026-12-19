import {halfChord,ring,structure,type Layout,type Point3} from "./airframe";
import type {Surface} from "./model";
import type {Plan} from "./cabin";
import type {Triangle} from "./aft";

type Project=(x:number,y:number,z:number)=>Point3;
const topView:Project=(x,y,z)=>[x,y,z], side:Project=(x,y,z)=>[x,z,-y];
const iso:Project=(x,y,z)=>[(x-y)/Math.sqrt(2),(x+y+2*z)/Math.sqrt(6),(-x-y+z)/Math.sqrt(3)];
const fmt=(x:number)=>+x.toFixed(2);
const pt=([x,y]:Point3)=>fmt(x)+" "+fmt(y);
const label=(x:number,y:number,message:string,cls="note",anchor="start")=>
  '<text class="'+cls+'" x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+message+'</text>';
const path=(d:string,c:string)=>d?'<path class="'+c+'" d="'+d+'"/>':"";
const closed=(a:Point3[])=>a.length?[...a,a[0]]:a;
function dim(a:number,b:number,y:number,edge:number,value:number,vertical=false) {
  const d=y>edge?6:-6;
  return '<g'+(vertical?' transform="rotate(-90)"':'')+'>'+
    path("M"+a+" "+edge+"V"+(y+d)+"M"+b+" "+edge+"V"+(y+d),"witness")+
    path("M"+a+" "+y+"H"+b,"dimension")+label((a+b)/2,y-9,value.toFixed(3),"measure","middle")+'</g>';
}

function bounds(s:Surface,project:Project) {
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  for(let i=0;i<s.positions.length;i+=3) {
    const [u,v]=project(s.positions[i],s.positions[i+1],s.positions[i+2]);
    left=Math.min(left,u);right=Math.max(right,u);bottom=Math.min(bottom,v);top=Math.max(top,v);
  }
  return {left,right,top,bottom,w:right-left,h:top-bottom};
}
type Trace={points:Point3[];kind:"detail"|"station"|"internal"};
// Cancel shared triangle edges to recover the installed panel outlines.
function perimeter(triangles:Triangle[]) {
  const edges=new Map<string,Point3[]>();
  const id=(v:Point3)=>v.map(x=>Math.round(x*1e7)).join(",");
  for(const tri of triangles)for(let i=0;i<3;i++){
    const a=tri[i],b=tri[(i+1)%3],u=id(a),v=id(b);
    if(u===v)continue;
    const key=u<v?u+"/"+v:v+"/"+u;
    if(!edges.delete(key))edges.set(key,[a,b]);
  }
  return edges;
}
function traces(plan:Plan,layout:Layout,xs:number[]) {
  const {body}=plan,result:Trace[]=[];
  for(const x of xs) if(x>body.a&&x<body.b)
    result.push({points:closed(ring(body.at(x))),kind:"station"});
  for(const part of structure(body,layout)) for(const line of part.traces)
    result.push({points:part.kind==="frame"?closed(line):line,kind:"internal"});
  const cargo=(plan.fit?.doors??[]).filter(d=>d.side).map(d=>({...d,z:d.z+d.h/2}));
  for(const e of [...plan.exits,...cargo]) {
    const points:Point3[]=[];
    for(let i=0;i<64;i++) {
      const t=i/16,x=e.x+e.w*(t<1?t-.5:t<2?.5:t<3?2.5-t:-.5);
      const z=e.z+e.h*(t<1?-.5:t<2?t-1.5:t<3?.5:3.5-t);
      if(x<body.a||x>body.b) continue;
      const section=body.at(x);
      points.push([x,section.y+e.side*halfChord(section,z),z]);
    }
    result.push({points:closed(points),kind:"detail"});
  }
  if(plan.aft){
    const {door,ramp}=plan.aft.panels;
    const seams=new Map([...perimeter(door),...perimeter(ramp)]);
    for(const points of seams.values())result.push({points,kind:"detail"});
  }
  for(const seat of plan.fit?.stations??[]) for(const pane of [seat.front,seat.side]) {
    if(!pane) continue;
    const g=pane.grid;
    result.push({points:[...g[0],...g.map(r=>r.at(-1)!),...g.at(-1)!.slice().reverse(),
      ...g.map(r=>r[0]).reverse()],kind:"detail"});
  }
  return result;
}

// Orthographic hidden-line removal. Reuse the preview triangulation, extract
// front/back transitions and depth-test the vector strokes against the skin.
function projection(s:Surface,lines:Trace[],project:Project,cx:number,cy:number,scale:number) {
  const {left,right,top,bottom,w,h}=bounds(s,project);
  const x0=cx-scale*w/2,y0=cy-scale*h/2,x1=cx+scale*w/2,y1=cy+scale*h/2;
  const screen:Project=(...p:Point3)=>{
    const [x,y,z]=project(...p);
    return [(x-left)*scale,(top-y)*scale,z*scale];
  };
  const {positions:p,cols,rows}=s;
  const vertices=Array.from({length:rows*cols},(_,i)=>screen(p[3*i],p[3*i+1],p[3*i+2]));
  const width=Math.ceil(scale*w)+1,height=Math.ceil(scale*h)+1;
  const depth=new Float32Array(width*height).fill(-Infinity);
  const edges=new Map<number,boolean>(),outline:Point3[][]=[];
  const id=(i:number)=>i%cols===cols-1?i-cols+1:i;
  function edge(i:number,j:number,front:boolean) {
    i=id(i);j=id(j);
    const key=Math.min(i,j)*vertices.length+Math.max(i,j);
    const prev=edges.get(key);
    if(prev===undefined) edges.set(key,front);
    else {
      if(prev!==front) outline.push([vertices[i],vertices[j]]);
      edges.delete(key);
    }
  }
  function triangle(i:number,j:number,k:number,cap=false) {
    const [x,y,z]=vertices[i],[u,v,t]=vertices[j],[a,b,c]=vertices[k];
    const det=(u-x)*(b-y)-(a-x)*(v-y);
    if(!cap) {edge(i,j,det>0);edge(j,k,det>0);edge(k,i,det>0);}
    if(Math.abs(det)<1e-10)return;
    const minX=Math.floor(Math.min(x,u,a)),maxX=Math.ceil(Math.max(x,u,a));
    const minY=Math.floor(Math.min(y,v,b)),maxY=Math.ceil(Math.max(y,v,b));
    for(let r=minY;r<=maxY;r++)for(let q=minX;q<=maxX;q++) {
      const f=((q-x)*(b-y)-(r-y)*(a-x))/det,g=((u-x)*(r-y)-(v-y)*(q-x))/det;
      if(f>=0&&g>=0&&f+g<=1) {
        const index=r*width+q;
        depth[index]=Math.max(depth[index],z+f*(t-z)+g*(c-z));
      }
    }
  }
  for(let i=1;i<rows;i++)for(let j=1;j<cols;j++){
    const k=i*cols+j;
    triangle(k-cols-1,k-cols,k);triangle(k-cols-1,k,k-1);
  }
  for(const i of [0,(rows-1)*cols]) {
    const mid=i+(cols-1)/2;
    const center=vertices.push(screen(p[i*3],(p[3*i+1]+p[3*mid+1])/2,(p[3*i+2]+p[3*mid+2])/2))-1;
    for(let k=i;k<i+cols-1;k++)triangle(center,k,k+1,true);
    outline.push(vertices.slice(i,i+cols));
  }
  const paths={hidden:"",station:"",detail:"",outline:""};
  function stroke(line:Point3[],kind:Trace["kind"]|"outline") {
    let previous:keyof typeof paths|undefined;
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
      if(Math.hypot(dx,dy)<1e-6)continue;
      const n=kind==="internal"?1:Math.max(1,Math.ceil(Math.hypot(dx,dy)/1.4));
      for(let j=0;j<n;j++){
        const f=(j+.5)/n,u=Math.round(a[0]+f*dx),v=Math.round(a[1]+f*dy),index=v*width+u;
        // A rounded pixel just inside a tangent can lie far above the edge
        // in depth. Preserve the silhouette where its neighbourhood meets air.
        const rim=u<=0||v<=0||u>=width-1||v>=height-1||
          [index-1,index+1,index-width,index+width].some(k=>depth[k]===-Infinity);
        const key=kind==="internal"||(!rim&&depth[index]>a[2]+f*dz+2)?"hidden":kind;
        const at=(t:number)=>pt([a[0]+dx*t,a[1]+dy*t,0]);
        if(previous!==key){
          if(j>0&&previous)paths[previous]+="L"+at(j/n);
          paths[key]+="M"+at(j/n);
          previous=key;
        }
      }
      if(previous)paths[previous]+="L"+pt(b);
    }
  }
  for(const {points,kind} of lines)stroke(points.map(v=>screen(...v)),kind);
  for(const line of outline)stroke(line,"outline");
  let svg='<g transform="translate('+x0+' '+y0+')">'+Object.entries(paths).map(([cls,d])=>path(d,cls)).join("")+'</g>';
  if(project!==iso) {
    const datum=cy+(top+bottom)*scale/2;
    if(datum>y0-12&&datum<y1+12)svg+=path("M"+(x0-20)+" "+datum+"H"+(x1+20),"axis");
    svg+=dim(-y1,-y0,x1+52,x1+7,h,true);
    if(project===topView)svg+=dim(x0,x1,y1+42,y1+6,w);
  }
  return svg;
}
export function drawingSVG(s:Surface,layout:Layout,plan:Plan,xs:number[],name:string) {
  const lines=traces(plan,layout,xs),a=bounds(s,topView),b=bounds(s,side),c=bounds(s,iso);
  const scale=Math.min(810/a.w,260/Math.max(a.h,b.h));
  const title=name.slice(0,30).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1131" width="1600" height="1131">'+
    '<defs><marker id="arrow" orient="auto-start-reverse" markerWidth="9" markerHeight="7" refX="8" refY="3.5"><polygon fill="#24537c" points="0,0 9,3.5 0,7"/></marker></defs>'+
    '<style>text{font-family:Arial,sans-serif;fill:#193249}path{fill:none;stroke:#193249;stroke-linecap:round;stroke-linejoin:round}'+
    '.outline{stroke-width:2}.detail{stroke-width:1.55}.station{stroke:#648299}.hidden{stroke:#728699;stroke-dasharray:1.2 4}.axis{stroke:#7796ae;stroke-dasharray:22 4 3 4}'+
    '.witness,.rule{stroke:#91a5b6}.dimension{stroke:#24537c;marker-start:url(#arrow);marker-end:url(#arrow)}.measure{font:17px monospace;fill:#24537c}'+
    '.note{font-size:16px}.heading{font-weight:bold;font-size:17px;letter-spacing:2px}.title{font-weight:bold;font-size:28px}.small{font-size:14px;letter-spacing:1.1px;fill:#48657c}</style>'+
    '<rect width="100%" height="100%" fill="white"/><rect x="30" y="30" width="1540" height="1071" stroke="#193249" stroke-width="2" fill="none"/>'+
    path("M30 101H1570M1000 101V1101M30 600H1000M1000 818H1570M1000 990H1570","rule")+
    label(60,75,"FUSELATOR    /    GENERAL ARRANGEMENT","heading")+label(1540,75,"01   /   01","heading","end")+
    label(60,152,"01    PLAN","heading")+label(60,652,"02    LEFT ELEVATION","heading")+label(1030,152,"03    ISOMETRIC","heading")+
    projection(s,lines,topView,478,340,scale)+projection(s,lines,side,478,850,scale)+
    projection(s,lines,iso,1285,475,Math.min(488/c.w,547/c.h))+
    label(1030,861,"FUSELAGE   /   PRINCIPAL DIMENSIONS","small")+
    ["Length","Beam","Height"].map((key,i)=>label(1030+173*i,909,key)+label(1030+173*i,945,[a.w,a.h,b.h][i].toFixed(3)+" m","measure")).join("")+
    label(1030,1031,title,"title")+label(1030,1074,"METRES    /    NTS    /    CONCEPT    /    A3","small")+
    path("M62 1053H132","hidden")+label(148,1058,"Hidden edges and internal structure")+
    path("M510 1053H580","axis")+label(592,1058,"Datum")+label(956,1058,"Sampled loft · doors closed","small","end")+'</svg>';
}
export function drawingSheet(s:Surface,layout:Layout,plan:Plan,xs:number[],name:string) {
  const tab=window.open("","_blank");
  if(!tab)throw new Error("Allow new tabs to open the technical drawing.");
  const d=tab.document;
  d.title="Drawing · "+name;
  d.head.appendChild(d.createElement("style")).textContent=
    'body{margin:0;background:#dce4ec;font:14px Arial,sans-serif}nav{background:#152c41;color:white;padding:13px 3%;display:flex;align-items:center;gap:14px}b{margin-right:auto}button{padding:9px 16px;cursor:pointer;border:none;border-radius:4px}svg{display:block;width:96%;height:auto;max-width:1750px;margin:2% auto;box-shadow:0 6px 25px #19324933}@page{size:A3 landscape;margin:0}@media print{nav{display:none}svg{margin:0;width:100%;box-shadow:none}}';
  d.body.innerHTML='<nav><b>Fuselator · Technical drawing</b><label><input type="checkbox" checked/> Hidden lines</label><button id="save">Download SVG</button><button id="print">Print / PDF</button></nav>'+drawingSVG(s,layout,plan,xs,name);
  d.querySelector("input")!.onchange=e=>d.querySelectorAll<SVGPathElement>(".hidden").forEach(el=>el.style.display=(e.target as HTMLInputElement).checked?"":"none");
  d.getElementById("print")!.onclick=()=>tab.print();
  d.getElementById("save")!.onclick=()=>{
    const a=d.createElement("a");
    a.href=URL.createObjectURL(new Blob([d.querySelector("svg")!.outerHTML],{type:"image/svg+xml"}));
    a.download=name.replace(/[^\w .-]/g,"_")+"-drawing.svg";a.click();
    window.setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
}
