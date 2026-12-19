import type {Surface} from "./model";
import type {Body,Floor,Point3} from "./airframe";

export type Hinge={x:number;z:number;angle:number};
export type Aft={deck:number;x:number;y:number;z:number;l:number;w:number;h:number;
  side:number;top:number;split:number;tilt:number;ramp:Hinge;door:Hinge};
export type Triangle=[Point3,Point3,Point3];
export type Panels={skin:Triangle[];ramp:Triangle[];door:Triangle[]};
export type AftView={design:Aft;panels:Panels;helpers:boolean;payload:boolean};
export const rad=Math.PI/180;
export function defaultAft(body:Body,f:Floor,deck:number):Aft {
  const size=body.at((body.a+body.b)/2),x=Math.max(f.start,Math.min(f.end,body.a+.70*(body.b-body.a)));
  const l=Math.max(.5,body.b-x+.15),w=Math.max(.3,size.w*1.05),h=Math.max(.3,size.h*.78);
  const z=f.z,split=z+h*.58;
  return {deck,x,l,w,h,z,y:size.y,side:.12,top:.14,split,tilt:0,
    ramp:{x,z,angle:0},door:{x:x+.7*l,z:z+h+.14,angle:0}};
}
export function readAft(value:unknown,floors:Floor[]):Aft|undefined {
  if(value==null) return;
  const a=value as Aft;
  const valid=(v:number,lo=-1000,hi=1000)=>Number.isFinite(v)&&v>=lo&&v<=hi;
  const hinge=(p:Hinge)=>p&&valid(p.x)&&valid(p.z)&&valid(p.angle,-180,180);
  if(!Number.isInteger(a.deck)||!floors[a.deck]||!valid(a.x)||!valid(a.y)||!valid(a.z)||!valid(a.split)||
    !valid(a.l,.05,300)||!valid(a.w,.05,50)||!valid(a.h,.05,50)||!valid(a.side,0,20)||!valid(a.top,0,20)||
    !valid(a.tilt,-89,89)||!hinge(a.ramp)||!hinge(a.door)) throw Error("Invalid aft door.");
  return a;
}
export function bounds(a:Aft,margin=true):[Point3,Point3] {
  const r=a.w/2+(margin?a.side:0);
  return [[a.x,a.y-r,a.z],[a.x+a.l,a.y+r,a.z+a.h+(margin?a.top:0)]];
}
export const splitZ=(a:Aft,x:number)=>a.split+(x-a.x-a.l/2)*Math.tan(rad*a.tilt);
export function rotate([x,y,z]:Point3,h:Hinge):Point3 {
  const c=Math.cos(rad*h.angle),s=Math.sin(rad*h.angle);
  return [h.x+c*(x-h.x)-s*(z-h.z),y,h.z+s*(x-h.x)+c*(z-h.z)];
}
export function area(t:Triangle) {
  const [a,b,c]=t;
  const [u,v,w]=b.map((x,i)=>x-a[i]),[p,q,r]=c.map((x,i)=>x-a[i]);
  return .5*Math.hypot(v*r-w*q,w*p-u*r,u*q-v*p);
}
function triangulate(poly:Point3[],out:Triangle[]) {
  for(let i=2;i<poly.length;i++) {
    const tri:Triangle=[poly[0],poly[i-1],poly[i]];
    if(area(tri)>1e-12) out.push(tri);
  }
}
// Partition a convex polygon once. The shared edge vertices in both
// outputs are identical so the two leaves close back onto the cut.
function divide(poly:Point3[],distance:(p:Point3)=>number) {
  const plus:Point3[]=[],minus:Point3[]=[];
  let a=poly.at(-1)!,da=distance(a);
  for(const b of poly) {
    const db=distance(b);
    if((da<0&&db>0)||(da>0&&db<0)) {
      const t=da/(da-db);
      const q:Point3=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])];
      plus.push(q);minus.push(q);
    }
    if(db>=0) plus.push(b);
    if(db<=0) minus.push(b);
    a=b;da=db;
  }
  if(plus.length===poly.length&&minus.length===poly.length&&poly.every(p=>distance(p)===0)) minus.length=0;
  return [plus,minus];
}
const meshCache=new WeakMap<Surface,Triangle[]>();
export function surfaceTriangles(s:Surface) {
  const known=meshCache.get(s);if(known) return known;
  const {rows,cols,positions:v}=s;
  const p=Array.from({length:rows*cols},(_,i):Point3=>[v[i*3],v[i*3+1],v[i*3+2]]);
  const out:Triangle[]=[];
  for(let i=1;i<rows;i++) for(let j=1;j<cols;j++) {
    const k=i*cols+j;
    out.push([p[k-cols-1],p[k-cols],p[k]],[p[k-cols-1],p[k],p[k-1]]);
  }
  for(const start of [0,(rows-1)*cols]) {
    const a=p[start],b=p[start+(cols-1)/2];
    const center:Point3=[a[0],(a[1]+b[1])/2,(a[2]+b[2])/2];
    for(let i=0;i<cols-1;i++) {
      const face:Triangle=start?[center,p[start+i+1],p[start+i]]:[center,p[start+i],p[start+i+1]];
      if(area(face)>1e-12) out.push(face);
    }
  }
  meshCache.set(s,out);return out;
}
export function cutPanels(tris:Triangle[],design:Aft):Panels {
  const [lo,hi]=bounds(design);
  const out:Panels={skin:[],ramp:[],door:[]};
  const planes=[0,1,2].flatMap(i=>[(q:Point3)=>q[i]-lo[i],(q:Point3)=>hi[i]-q[i]]);
  for(const tri of tris) {
    if(planes.some(plane=>tri.every(v=>plane(v)<0))) {out.skin.push(tri);continue;}
    let piece:Point3[]=tri;
    for(const plane of planes) {
      if(piece.every(v=>plane(v)>=0)) continue;
      const [inside,outside]=divide(piece,plane);
      triangulate(outside,out.skin);piece=inside;
      if(piece.length<3) break;
    }
    if(piece.length<3) continue;
    const [upper,lower]=divide(piece,q=>q[2]-splitZ(design,q[0]));
    triangulate(upper,out.door);triangulate(lower,out.ramp);
  }
  return out;
}
const recent=new WeakMap<Surface,{key:string;panels:Panels}>();
export function panelsFor(s:Surface,a:Aft) {
  const key=JSON.stringify([bounds(a),a.split,a.tilt]);
  const prev=recent.get(s);
  if(prev?.key===key) return prev.panels;
  const panels=cutPanels(surfaceTriangles(s),a);
  recent.set(s,{key,panels});
  return panels;
}
export function snapHinges(a:Aft,panels:Panels) {
  for(const key of ["door","ramp"] as const) {
    const pts=panels[key].flat();
    if(!pts.length) continue;
    const i=key==="door"?1:-1;
    const zLimit=i>0?a.z+a.h+a.top:a.z;
    // Prefer the forward edge where the panel meets its upper/lower sill.
    const rank=(p:Point3)=>p[0]+3*Math.abs(p[2]-zLimit);
    const v=pts.reduce((x,y)=>rank(x)<rank(y)?x:y);
    a[key].x=v[0];a[key].z=v[2];
  }
}
export function assemblyObj(a:Aft,panels:Panels) {
  const lines=["# Fuselator | cut skin and articulated panels | m, Z up"];
  const vertices=new Map<string,number>();
  for(const key of ["skin","ramp","door"] as const) {
    lines.push("o "+key);
    for(const t of panels[key]) {
      const ids=t.map(p=>{
        const v=key==="skin"?p:rotate(p,a[key]),label=v.map(x=>x.toFixed(7)).join(" ");
        if(!vertices.has(label)) {vertices.set(label,vertices.size+1);lines.push("v "+label);}
        return vertices.get(label)!;
      });
      if(new Set(ids).size===3) lines.push("f "+ids.join(" "));
    }
  }
  return lines.join("\n")+"\n";
}
