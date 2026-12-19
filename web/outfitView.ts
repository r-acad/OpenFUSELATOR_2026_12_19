import {linerRing,type Body,type Point3} from "./airframe";
import {isUnit,ramp,type Load,type Portal} from "./outfit";
import type {Station,WindowPatch} from "./sight";
import type {Batch} from "./cabinView";
import {bounds,rotate,splitZ,type AftView} from "./aft";

const metal=0x9eb5bf,dark=0x32485e,warning=0xff595f;
export function aftAssembly(q:Batch,v:AftView) {
  const {design:a,panels}=v;
  q.deck=a.deck;
  const [lo,hi]=bounds(a);
  for(const key of ["ramp","door"] as const) {
    const color=key==="ramp"?0xf1ad5f:0x75bcf2;
    for(const t of panels[key]) {
      const base=q.pos.length/3;
      for(const p of t) q.vertex(...rotate(p,a[key]),color);
      q.idx.push(base,base+1,base+2);
    }
    if(v.helpers) q.box(a[key].x,a.y,a[key].z,.055,hi[1]-lo[1]+.5,.055,color);
  }
  if(!v.helpers) return;
  for(const margin of [true,false]) {
    if(!margin&&!v.payload) continue;
    const [min,max]=bounds(a,margin),color=margin?0xf9d777:0x46d5ca;
    const b=.025;
    for(const x of [min[0],max[0]]) for(const y of [min[1],max[1]])
      q.box(x,y,(min[2]+max[2])/2,b,b,max[2]-min[2],color);
    for(const z of [min[2],max[2]]) {
      for(const x of [min[0],max[0]]) q.box(x,a.y,z,b,max[1]-min[1],b,color);
      for(const y of [min[1],max[1]]) q.box(a.x+a.l/2,y,z,a.l,b,b,color);
    }
  }
  if(v.payload) q.box(a.x+a.l/2,a.y,a.z+a.h/2,a.l,a.w,a.h,0x378e98);
  for(const y of [lo[1],hi[1]]) panel(q,[a.x,y,splitZ(a,a.x)],[a.x+a.l,y,splitZ(a,a.x+a.l)],
    [a.x+a.l,y,splitZ(a,a.x+a.l)+.03],[a.x,y,splitZ(a,a.x)+.03],0xe988c4);
}
function panel(q:Batch,a:Point3,b:Point3,c:Point3,d:Point3,color:number) {
  const i=q.pos.length/3;
  for(const p of [a,b,c,d]) q.vertex(...p,color);
  q.quad(i,i+1,i+2,i+3);
}
export function equipment(q:Batch,l:Load,selected:boolean) {
  const {x,y,z,w,h,profile}=l;
  q.deck=l.deck;
  const color=l.issues.length?warning:isUnit(l.kind)?0x3597ae:l.kind==="Toilet"?0xb49bde:0xdfa454;
  const rim=selected?0xffea92:metal;
  const a=x-l.l/2,b=x+l.l/2;
  for(const [j,[u,v]] of profile.entries()) {
    const [r,t]=profile[(j+1)%profile.length];
    panel(q,[a,u,v],[b,u,v],[b,r,t],[a,r,t],v===t&&v>z?rim:color);
  }
  for(const end of [a,b]) {
    const start=q.pos.length/3;
    for(const [u,v] of profile) q.vertex(end,u,v,color);
    for(let i=1;i<profile.length-1;i++) q.idx.push(start,start+i,start+i+1);
    q.box(end,(l.left+l.right)/2,z+h-.03,.03,w,.06,rim);
    q.box(end,y,z+.035,.035,profile[1][0]-profile[0][0],.07,dark);
    if(isUnit(l.kind)) {
      q.box(end,y,z+h*.62,.038,w*.51,h*.54,dark);
      q.box(end,y,z+h*.62,.044,w*.47,h*.50,color);
      q.box(end,y,z+h*.77,.05,.32,.115,0xe6edf0);
      for(const k of [-1,1]) q.box(end,y+k*.31,z+h*.3,.05,.11,.08,metal);
    }
  }
  if(isUnit(l.kind)) {
    for(const side of [l.left,l.right]) for(const k of [-1,1]) q.box(x+k*l.l*.37,side,z+h*.69,.046,.026,h*.56,rim);
  } else {
    const face=y+(y>0?-1:1)*w/2;
    if(l.kind==="Toilet") {
      q.box(x,face,z+h*.48,l.l*.72,.025,h*.88,dark);
      q.box(x,face,z+h*.48,l.l*.65,.033,h*.85,color);
      q.box(x+l.l*.19,face,z+.96,.13,.06,.05,metal);
      q.box(x,face,z+h*.77,.22,.045,.18,0xedf5ff);
    } else {
      for(let j=0;j<4;j++) q.box(x+l.l*(j-1.5)/4,face,z+h*.25,l.l*.225,.04,h*.44,dark);
      q.box(x,face,z+h*.51,l.l,.13,.044,rim);
      q.box(x,face,z+h*.67,l.l*.93,.04,h*.26,0x456070);
    }
  }
}
export function rearDoor(q:Batch,d:Portal,selected:boolean) {
  const {x,y,z,w,h}=d;
  const {end,tip,upper,top}=ramp(d);
  q.deck=d.deck;
  const rim=d.issues.length?warning:selected?0xffef82:0xf2a251;
  for(const k of [-1,1]) q.box(x,y+k*w/2,z+h/2,.095,.075,h,rim);
  for(const level of [z,z+h]) q.box(x,y,level,.10,w,.08,rim);
  const plate=(x1:number,z1:number,x2:number,z2:number,a:number,b:number,color:number)=>
    panel(q,[x1,y+a,z1],[x1,y+b,z1],[x2,y+b,z2],[x2,y+a,z2],color);
  if(!d.open) {
    plate(x,z,x,z+h*.6,-w/2,w/2,dark);
    plate(x,z+h*.6,x,z+h,-w/2,w/2,metal);return;
  }
  plate(x,z,end,tip,-w/2,w/2,0x596f81);
  plate(x,z+h,upper,top,-w/2,w/2,metal);
  for(const k of [-1,1]) {
    const u=k*w/2;
    plate(x,z+.012,end,tip+.012,u-.045,u+.045,rim);
    plate(x,z+h+.012,upper,top+.012,u-.04,u+.04,rim);
  }
  for(let j=1;j<=9;j++) q.box(x+(end-x)*j/10,y,z+(tip-z)*j/10,.05,w*.92,.038,metal);
}
// Low-poly rings in aircraft coordinates. Both the joints and the limbs
// follow the editable eye, torso and cushion positions.
function sphere(q:Batch,[x,y,z]:Point3,r:number,color:number) {
  const n=10;
  for(let j=0;j<=6;j++) {
    const lat=Math.PI*(j/6-.5),a=r*Math.cos(lat),base=q.pos.length/3;
    for(let i=0;i<n;i++) {
      const t=2*Math.PI*i/n;
      q.vertex(x+a*Math.cos(t),y+a*Math.sin(t),z+r*Math.sin(lat),color);
    }
    if(j) for(let i=0;i<n;i++) {
      const u=base+i,v=base+(i+1)%n;
      q.quad(u-n,v-n,v,u);
    }
  }
}
function cylinder(q:Batch,a:Point3,b:Point3,r:number,color:number,width=r) {
  const [dx,dy,dz]=b.map((v,i)=>v-a[i]),len=Math.hypot(dx,dy,dz);
  if(len<.00001) return;
  const d=Math.hypot(dx,dz),u=d?dz/d:1,v=d?-dx/d:0;
  const base=q.pos.length/3,n=10;
  for(const [x,y,z] of [a,b]) for(let i=0;i<n;i++) {
    const t=i*2*Math.PI/n,c=r*Math.cos(t),s=width*Math.sin(t)/len;
    q.vertex(x+c*u+s*dy*v,y+s*(dz*u-dx*v),z+c*v-s*dy*u,color);
  }
  for(let i=0;i<n;i++) {
    const k=base+i,l=base+(i+1)%n;
    q.quad(k,l,l+n,k+n);
    if(i>0&&i<n-1) q.idx.push(base,k,l,base+n,l+n,k+n);
  }
}
export function cockpit(q:Batch,s:Station,windows:Batch) {
  q.deck=s.deck;
  const [x,y,z]=s.seat;
  const {seatLength:l,seatWidth:w,cushion:h}=s;
  q.box(x,y,z+h*.5,l*.48,w*.52,h,dark);
  q.box(x,y,z+h-.04,l,w,.09,0x6a7589);
  q.box(x+l*.45,y,z+h+.31,.1,w,.75,metal);
  // Model the figure at nominal stature, then scale about the cushion.
  const start=q.pos.length,tx=x,ty=y,ex=x-.12,ey=y,ez=z+h+.8;
  const skin=0xf6c29d,shirt=0x4889bc,hip=z+h+.076,shoulder=ez-.225;
  cylinder(q,[x,y,hip],[tx,ty,shoulder],.118,shirt,.167);
  cylinder(q,[tx,ty,shoulder],[ex+.084,ey,ez-.07],.065,skin);
  for(const sign of [-1,1]) {
    const knee:Point3=[x-.36,y+sign*.104,hip-.035],ankle:Point3=[x-.43,knee[1],z+h-.435];
    cylinder(q,[x,y+sign*.093,hip],knee,.082,dark);sphere(q,knee,.082,dark);
    cylinder(q,knee,ankle,.066,dark);cylinder(q,ankle,[ankle[0]-.15,ankle[1],ankle[2]],.063,0x192331);
    const arm:Point3=[tx,ty+sign*.178,shoulder-.034],elbow:Point3=[tx-.07,arm[1],shoulder-.27];
    const hand:Point3=[tx-.32,ty+sign*.15,shoulder-.18];
    sphere(q,arm,.066,shirt);cylinder(q,arm,elbow,.064,shirt);sphere(q,elbow,.061,shirt);
    cylinder(q,elbow,hand,.048,0x97bdd5);sphere(q,hand,.053,skin);
  }
  sphere(q,[ex+.107,ey,ez-.018],.115,skin);
  sphere(q,[ex+.12,ey,ez+.033],.091,0x47372d);
  for(const sign of [-1,1]) sphere(q,[ex,ey+.033*sign,ez],.014,0x263344);
  sphere(q,[ex,ey,ez-.036],.021,skin);
  for(let i=start;i<q.pos.length;i+=3) {
    q.pos[i]=x+(q.pos[i]-x)*s.scale;
    q.pos[i+1]=z+h+(q.pos[i+1]-z-h)*s.scale;
    q.pos[i+2]=y+(q.pos[i+2]-y)*s.scale;
  }
  windows.deck=s.deck;
  function glass(patch:WindowPatch,front:boolean) {
    const {grid}=patch;
    // Lift the coverage overlay clear of the tessellated exterior.
    const lift=([a,b,c]:Point3):Point3=>[a+.002*(a-s.eye[0]),b+.002*(b-s.eye[1]),c+.002*(c-s.eye[2])];
    for(let i=1;i<grid.length;i++) for(let j=1;j<grid[i].length;j++) {
      const rim=i===1||i===grid.length-1||j===1||j===grid[i].length-1;
      panel(windows,lift(grid[i-1][j-1]),lift(grid[i-1][j]),lift(grid[i][j]),lift(grid[i][j-1]),
        rim?0x9aebf4:front?0x278eb8:0x326081);
    }
  }
  if(s.front) glass(s.front,true);
  if(s.side) glass(s.side,false);
}

export function lining(q:Batch,body:Body,offset:number) {
  let prev=linerRing(body.at(body.a),offset);
  for(let j=1;j<=128;j++) {
    const row=linerRing(body.at(body.a+(body.b-body.a)*j/128),offset);
    for(let i=0;i<row.length;i+=2) {
      const k=(i+2)%row.length;
      panel(q,prev[i],prev[k],row[k],row[i],0x57cde1);
    }
    prev=row;
  }
}
