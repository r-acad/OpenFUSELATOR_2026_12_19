import type {Plane,Reference} from "./reference";
import type {Point3} from "./airframe";

const rad=Math.PI/180, centres=new WeakMap<number[],Point3>();
export const colours=["#65d8eb","#ffbf79","#c8a4ff","#76e5a0","#ff8bbc","#a1bffa"];
function centre(p:number[]):Point3 {
  const cached=centres.get(p);
  if(cached) return cached;
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<p.length;i++){
    const a=i%3;
    lo[a]=Math.min(lo[a],p[i]);hi[a]=Math.max(hi[a],p[i]);
  }
  const c=lo.map((v,i)=>(v+hi[i])/2) as Point3;
  centres.set(p,c);return c;
}

// File units and axis scales act about the file origin. Apply extrinsic
// X, Y, Z rotations about the scaled box centre, then translate in aircraft XYZ.
export function placement(r:Reference){
  const [a,b,c]=[r.rx*rad,r.ry*rad,r.rz*rad],ca=Math.cos(a),cb=Math.cos(b),cc=Math.cos(c),
    sa=Math.sin(a),sb=Math.sin(b),sc=Math.sin(c);
  const x:Point3=[cc*cb,sc*cb,-sb],y:Point3=[cc*sb*sa-sc*ca,sc*sb*sa+cc*ca,cb*sa],
        z:Point3=[cc*sb*ca+sc*sa,sc*sb*ca-cc*sa,cb*ca];
  const mid=centre(r.positions),offset:Point3=[r.x,r.y,r.z];
  for(let i=0;i<3;i++){x[i]*=r.sx*r.scale;y[i]*=r.sy*r.scale;z[i]*=r.sz*r.scale;}
  const pivot=mid.map((v,i)=>offset[i]+v*r.scale*[r.sx,r.sy,r.sz][i]) as Point3;
  const origin=pivot.map((v,i)=>v-mid[0]*x[i]-mid[1]*y[i]-mid[2]*z[i]) as Point3;
  const transform=(u:number,v:number,w:number):Point3=>[
    origin[0]+x[0]*u+y[0]*v+z[0]*w,origin[1]+x[1]*u+y[1]*v+z[1]*w,origin[2]+x[2]*u+y[2]*v+z[2]*w];
  return {x,y,z,origin,pivot,transform};
}

type Equation=[number,number,number,number];
export function equation(p:Plane):Equation {
  const a=p.yaw*rad,b=p.pitch*rad,s=p.positive?1:-1;
  const n=p.axis==="custom"?[Math.cos(a)*Math.cos(b),Math.sin(a)*Math.cos(b),Math.sin(b)]:
    [+(p.axis==="x"),+(p.axis==="y"),+(p.axis==="z")];
  return [s*n[0],s*n[1],s*n[2],-s*p.at];
}
function distance(n:Equation,v:Point3) {return n[0]*v[0]+n[1]*v[1]+n[2]*v[2]+n[3];}
function clip(poly:Point3[],n:Equation) {
  const out:Point3[]=[];
  let a=poly[poly.length-1],da=distance(n,a);
  for(const b of poly) {
    const db=distance(n,b);
    if((da<0&&db>0)||(da>0&&db<0)) {
      const t=da/(da-db);
      out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]);
    }
    if(db>=0) out.push(b);
    a=b;da=db;
  }
  return out;
}

// Clip against exactly the half-spaces used by the live shader. References
// may be open meshes, so leave the new section edges open as well.
export function cutOBJ(r:Reference){
  const {transform}=placement(r),planes=r.planes.filter(p=>p.enabled).map(equation);
  const {positions:p,indices:f}=r;
  const vertex=(i:number)=>transform(p[3*i],p[3*i+1],p[3*i+2]);
  let next=1,part="";
  const parts:string[]=["# Fuselator external geometry in metres\n"];
  for(let i=0;i<f.length;i+=3) {
    let poly=[vertex(f[i]),vertex(f[i+1]),vertex(f[i+2])];
    for(const n of planes) {poly=clip(poly,n);if(poly.length<3) break;}
    if(poly.length<3) continue;
    for(const v of poly) part+="v "+v.join(" ")+"\n";
    for(let j=2;j<poly.length;j++) part+="f "+next+" "+(next+j-1)+" "+(next+j)+"\n";
    next+=poly.length;
    if(part.length>1e6){parts.push(part);part="";}
  }
  if(next===1) throw Error("No triangles remain. Reverse or disable a cutting plane.");
  parts.push(part);
  return new Blob(parts,{type:"text/plain"});
}
