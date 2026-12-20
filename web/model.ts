import {decode,encode} from "./vendor/msgpack.js";

export type Motion="free"|"horizontal"|"vertical"|"fixed"|"previous"|"next";
export type Control = {x:number; y:number; z:number; r:number; w:number;motion?:Motion;alignAxis?:"y"|"z";alignSign?:number;fixedDiameter?:boolean};
export const linked=(m?:Motion)=>m==="previous"||m==="next";
export const canX=(m?:Motion)=>!m||m==="free"||m==="horizontal"||linked(m);
export const canY=(m?:Motion)=>!m||m==="free"||m==="vertical";
export const canMoveCenter=(p:Control,axis:"y"|"z")=>canY(p.motion)||linked(p.motion)&&p.alignAxis!==axis;
export function validMotion(pts:{motion?:Motion}[],i:number,m=pts[i].motion) {
  if(m==="previous") return i>0&&pts[i-1].motion!=="next";
  if(m==="next") return i+1<pts.length&&pts[i+1].motion!=="previous";
  return m===undefined||["free","fixed","vertical","horizontal"].includes(m);
}
// Links are between adjacent handles on the same guide. Each chain can
// be evaluated in one direction, starting at its independent end.
export function alignPoints(pts:({y:number;motion?:Motion}|Control)[]) {
  function align(i:number,direction:"previous"|"next") {
    const p=pts[i];
    if(p.motion!==direction) return;
    if(!validMotion(pts,i)) {p.motion="free";return;}
    const q=pts[i+(direction==="previous"?-1:1)];
    if("r" in p&&"r" in q) {
      // The visible circular handle is the centre plus or minus its radius.
      const axis=p.alignAxis??"z",sign=p.alignSign===-1?-1:1;
      const target=q[axis]+sign*q.r;
      p.r=clamp(p.r,Math.max(.04,sign*target-5),Math.min(4,sign*target+5));
      p[axis]=clamp(target-sign*p.r,-5,5);
    } else p.y=q.y;
  }
  for(let i=0;i<pts.length;i++) align(i,"previous");
  for(let i=pts.length-1;i>=0;i--) align(i,"next");
}
export function removePoint(pts:{motion?:Motion}[],i:number) {
  if(pts[i-1]?.motion==="next") pts[i-1].motion="free";
  if(pts[i+1]?.motion==="previous") pts[i+1].motion="free";
  pts.splice(i,1);
}
export type Design = {points:Control[]; sections:number; degree:number};
export const canDeleteControl=(d:Design,i:number)=>d.points.length>Math.max(4,d.degree+1)&&i>0&&
  i<d.points.length&&(i<d.points.length-1||d.points[i-1].x>=2);
export type Surface = {positions:number[]; normals:number[]; rows:number; cols:number; area:number; volume:number; length:number; origin:number; gaussian:number[]; scale:number};
export type MeshBudget = {triangles:number|null;cells:number|null;bytes:number|null;diskBytes:number|null;
  ram:number;scratch:number;available:number;total:number;workers:number;solverThreads:number;warning:string;
  suggested?:number;finest?:number;parallel:boolean};
export type MeshResult = {positions:number[]; indices:number[]; nodes:number; cells:number; triangles:number; file:Uint8Array;resources?:MeshBudget;
  alpha?:number;beta?:number;solver?:string;
  casefile?:Uint8Array;caseId?:string;quality?:{volume:number;min_volume:number;min_sicn:number;patches:Record<string,number>};
  bounds?:number[];vertices?:Uint8Array;tetrahedra?:Uint8Array;inlet?:Uint8Array;outlet?:Uint8Array;farfield?:Uint8Array;symmetry?:Uint8Array};
export const initial = (): Design => ({
  points: [
    [0, -0.10, 0.12], [0.28, 0, 0.74], [1.20, 0.06, 1.18],
    [3.25, 0.10, 1.38], [5.80, 0.12, 1.37], [8.15, 0.16, 1.13],
    [10.10, 0.32, 0.68], [11.60, 0.56, 0.27], [12, 0.63, 0.09],
  ].map(([x,z,r]) => ({x,y:0,z,r,w:1})),
  sections:17, degree:3,
});
export const byId = <T extends HTMLElement = HTMLElement>(id:string) => document.getElementById(id) as T;
export const clamp = (value:number, min:number, max:number) => Math.min(max, Math.max(min, value));
export const round = (x:number) => Math.round(x*100)/100;
export const fine = (x:number) => Math.round(x*10000)/10000;
export const pointName = (index:number) => "P" + String(index+1).padStart(2,"0");
export const lime = "#bcf669";

export async function request<T>(operation:string, design:object, extra = {}):Promise<T> {
  const response = await fetch("/api/" + operation, {
    method:"POST", headers:{"Content-Type":design instanceof Blob?"application/octet-stream":"application/msgpack"},
    body:design instanceof Blob?design:new Uint8Array(encode({...design, ...extra})),
  });
  if (!response.headers.get("content-type")?.includes("msgpack")) throw new Error("Unexpected server response.");
  const data = decode(await response.arrayBuffer()) as T & {error?:string};
  if (!response.ok) throw new Error(data.error ?? "Could not build the surface.");
  return data;
}

// Fast 2D feedback during a drag. The actual loft and exports always come from Julia.
export function guide({points,degree:p}:Design, t:number) {
  const spans = points.length-p, u = t*spans, i = Math.min(Math.floor(u),spans-1);
  const q = points.slice(i,i+p+1).map(({x,y,z,r,w}) => [x*w,y*w,z*w,r*w,w]);
  for(let k=1;k<=p;k++) for(let j=p;j>=k;j--) {
    const lo = Math.max(0,i+j-p), hi = Math.min(spans,i+j-k+1);
    const f = (u-lo)/(hi-lo);
    for(let n=0;n<5;n++) q[j][n] = (1-f)*q[j-1][n]+f*q[j][n];
  }
  const [x,y,z,r,w] = q[p];
  return {x:x/w, y:y/w, z:z/w, r:r/w};
}

export function limits(design:Design, index:number, key:keyof Control) {
  const a = design.points;
  switch(key) {
    case "x": return index===0 ? [0,0] : [
      Math.max(a[index-1].x+0.05, index===a.length-1 ? 2 : 0),
      index===a.length-1 ? 40 : a[index+1].x-0.05,
    ];
    case "r": return [0.04,4];
    case "w": return [0.2,4];
    default: return [-5,5];
  }
}

export function resize(canvas:HTMLCanvasElement) {
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width!==Math.round(w*ratio) || canvas.height!==Math.round(h*ratio)) {
    canvas.width = Math.round(w*ratio);
    canvas.height = Math.round(h*ratio);
  }
  const c = canvas.getContext("2d")!;
  c.setTransform(ratio,0,0,ratio,0,0);
  c.clearRect(0,0,w,h);
  return {c,w,h};
}
