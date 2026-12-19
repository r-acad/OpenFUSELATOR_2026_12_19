import {clamp} from "./model";
import {halfChord,type Point3} from "./airframe";
import {type Exit,type Plan,type Seat} from "./cabin";

export type Slide={x:number;y:number;z:number;sillY:number;endY:number;ground:number;w:number};
export function slideFor(p:Plan,e:Exit):Slide|undefined {
  const z=e.z-e.h/2;
  if(e.side!==-1||!e.fits||p.ground>=z-.01) return;
  const s=p.body.at(e.x),sillY=s.y-halfChord(s,z),y=Math.min(e.y,sillY)-.32;
  return {x:e.x,y,z,sillY,endY:y-Math.max(1.6,(z-p.ground)*1.85),ground:p.ground,w:Math.max(.82,e.w+.17)};
}
export type Route={seat:number;exit:number;start:number;end:number;length:number;points:Point3[];distance:number[];
  slide:Slide;launch:number;times:number[];step:number;speed:number};
export type Run={routes:(Route|null)[];duration:number;blocked:number};
export type Pose={x:number;y:number;z:number;angle:number;standing:number;stride:number;duck:number;out:boolean;sliding?:boolean;slope?:number;ground?:number};
const pace=2.15,standTime=.56;

// A single shortest-path field per deck serves every passenger. The field
// is clipped to the floor, with chair footprints removed. Longitudinal
// travel within a row of seats is restricted to the aisles.
function deckRoutes(p:Plan,deck:number,routes:(Route|null)[]) {
  const seats=p.seats.map((s,i)=>({s,i})).filter(({s})=>s.deck===deck&&s.fits);
  const exits=p.exits.map((e,i)=>({e,i})).filter(({e})=>e.deck===deck&&slideFor(p,e));
  if(!seats.length||!exits.length) return;
  const f=p.floors[deck],a=Math.max(p.body.a,f.start),b=Math.min(p.body.b,f.end);
  if(a>=b) return;
  const samples=Array.from({length:65},(_,i)=>p.body.at(a+(b-a)*i/64));
  const y0=Math.min(...samples.map(s=>s.y-s.w))-.15,y1=Math.max(...samples.map(s=>s.y+s.w))+.15;
  const step=Math.max(.075,Math.sqrt((b-a)*(y1-y0)/600000));
  const nx=Math.floor((b-a)/step)+1,ny=Math.ceil((y1-y0)/step)+1,n=nx*ny;
  const X=(x:number)=>clamp(Math.round((x-a)/step),0,nx-1);
  const Y=(y:number)=>clamp(Math.round((y-y0)/step),0,ny-1);
  const xy=(k:number):Point3=>[a+Math.floor(k/ny)*step,y0+(k%ny)*step,f.z];
  const next=new Int32Array(n).fill(-1),owner=new Int32Array(n).fill(-1);
  const queue=new Int32Array(n),longitudinal=new Uint8Array(n).fill(1);
  for(let i=0;i<nx;i++) {
    const s=p.body.at(a+step*i);
    const radius=Math.min(halfChord(s,f.z),halfChord(s,f.z+1.08))-.12-(p.fit?.offset??0);
    for(let j=0;j<ny;j++) if(Math.abs(y0+step*j-s.y)>radius) next[i*ny+j]=-2;
  }
  // Keep the walkable grid clear of installed equipment and pilot seats.
  function obstacle(x:number,l:number,left:number,right:number) {
    const lo=Y(left-.13),hi=Y(right+.13);
    for(let i=X(x-l/2-.13);i<=X(x+l/2+.13);i++) next.fill(-2,i*ny+lo,i*ny+hi+1);
  }
  for(const item of p.fit?.loads??[]) if(item.deck===deck) obstacle(item.x,item.l,item.left,item.right);
  for(const {seat:[x,y],deck:d,seatWidth,seatLength} of p.fit?.stations??[]) if(deck===d)
    obstacle(x,seatLength,y-seatWidth/2,y+seatWidth/2);
  // The gaps between consecutive chairs allow movement across a row.
  const ranges=new Map<string,{x:number;min:number;max:number}>();
  for(const {s} of seats) {
    const key=s.block+"_"+s.row;
    const row=ranges.get(key)??{x:s.x,min:Infinity,max:-Infinity};
    row.min=Math.min(row.min,s.y-s.width/2);
    row.max=Math.max(row.max,s.y+s.width/2);
    ranges.set(key,row);
    const l=Y(s.y-s.width/2-.055),r=Y(s.y+s.width/2+.055);
    for(let i=X(s.x-.21);i<=X(s.x+.23);i++) next.fill(-2,i*ny+l,i*ny+r+1);
  }
  // Stop passengers treating the strip by the windows as another aisle.
  for(const row of ranges.values()) {
    for(let i=X(row.x-.18);i<=X(row.x+.2);i++) {
      longitudinal.fill(0,i*ny,i*ny+Y(row.min));
      longitudinal.fill(0,i*ny+Y(row.max),(i+1)*ny);
    }
  }
  let head=0,tail=0;
  for(const {e,i} of exits) {
    const wall=halfChord(p.body.at(e.x),f.z),target=e.center+e.side*wall;
    let seed=-1,best=Infinity;
    for(let u=X(e.x-e.w*.45);u<=X(e.x+e.w*.45);u++) {
      for(let v=0;v<ny;v++) {
        const k=u*ny+v;
        if(next[k]!==-1) continue;
        const dy=Math.abs(y0+v*step-target);
        const score=dy+2*Math.abs(a+u*step-e.x);
        if(dy<=.55&&score<best) {seed=k;best=score;}
      }
    }
    if(seed<0) continue;
    next[seed]=seed;owner[seed]=i;queue[tail++]=seed;
  }
  const visit=(src:number,k:number)=>{
    if(next[k]!==-1) return;
    next[k]=src;owner[k]=owner[src];queue[tail++]=k;
  };
  while(head<tail) {
    const k=queue[head++];
    if(k%ny>0) visit(k,k-1);
    if(k%ny<ny-1) visit(k,k+1);
    if(!longitudinal[k]) continue;
    if(k>=ny&&longitudinal[k-ny]) visit(k,k-ny);
    if(k+ny<n&&longitudinal[k+ny]) visit(k,k+ny);
  }
  for(const {s,i} of seats) {
    let k=-1;
    for(const offset of [.31,.36,.28,.40]) {
      const t=X(s.x-offset)*ny+Y(s.y);
      if(owner[t]!==-1) {k=t;break;}
    }
    if(k<0) continue;
    const exit=owner[k],e=p.exits[exit];
    const points:Point3[]=[[s.x,s.y,s.z],xy(k)];
    let prev=0;
    while(next[k]!==k) {
      const dk=next[k]-k;
      if(dk!==prev&&prev!==0) points.push(xy(k));
      prev=dk;k=next[k];
    }
    if(prev) points.push(xy(k));
    // Ease through the center of the marked opening, including raised sills.
    const slide=slideFor(p,e)!;
    points.push([e.x,e.y,slide.z],[e.x,slide.y,slide.z]);
    const distance=[0];
    for(let j=1;j<points.length;j++) {
      const q=points[j],r=points[j-1];
      distance.push(distance[j-1]+Math.hypot(q[0]-r[0],q[1]-r[1],q[2]-r[2]));
    }
    const length=distance.at(-1)!;
    routes[i]={seat:i,exit,points,distance,length,start:0,end:0,slide,launch:0,times:[],step:0,speed:pace};
  }
}

// Reserve short segments of the shared walkable paths in arrival order.
// Waiting accumulates at merges and at the slide lip, not in the seats.
export function routePassengers(plan:Plan):Run {
  const routes:(Route|null)[]=plan.seats.map(()=>null);
  for(let deck=0;deck<plan.floors.length;deck++) deckRoutes(plan,deck,routes);
  const ordered=routes.filter((r):r is Route=>!!r);
  for(const r of ordered) {
    r.start=.045*((r.seat*17)%9);
    r.speed=pace*(.84+.031*((r.seat*13)%10));
  }
  ordered.sort((a,b)=>a.length-b.length||a.start-b.start);
  const available=plan.exits.map(()=>0),cells=new Map<string,number>();
  let duration=0;
  for(const r of ordered) {
    const n=Math.ceil(r.length/.14),deck=plan.seats[r.seat].deck;
    r.step=r.length/n;
    const dt=r.step/r.speed;
    const keys:string[]=[];
    for(let j=0;j<=n;j++) {
      const [x,y]=look(r,Math.min(r.length,j*r.step));
      const u=Math.round(x/.145),v=Math.round(y/.145);
      let arrival=j?r.times[j-1]+dt:r.start+standTime;
      for(let a=-2;a<=2;a++) for(let b=-2;b<=2;b++) {
        if(a*a+b*b>5) continue;
        arrival=Math.max(arrival,cells.get(deck+"/"+(u+a)+"/"+(v+b))??0);
      }
      if(j===n) arrival=Math.max(arrival,available[r.exit]);
      keys.push(deck+"/"+u+"/"+v);
      r.times.push(arrival);
    }
    for(let j=0;j<=n;j++) cells.set(keys[j],(r.times[j+1]??r.times[j]+.22)+.04);
    r.launch=r.times[n];
    available[r.exit]=r.launch+.88;
    const a=r.slide;
    r.end=r.launch+Math.sqrt(2*Math.hypot(a.z-a.ground,a.y-a.endY)/3.2);
    duration=Math.max(duration,r.end);
  }
  return {routes,duration,blocked:routes.length-ordered.length};
}
export function seated(s:Seat):Pose {
  return {x:s.x,y:s.y,z:s.z,angle:Math.PI,standing:0,stride:0,duck:0,out:false};
}
const smooth=(t:number)=>{const u=clamp(t,0,1);return u*u*(3-2*u);};
function look(r:Route,d:number):Point3 {
  const i=Math.max(1,r.distance.findIndex(x=>x>=d));
  const a=r.points[i-1],b=r.points[i],ratio=clamp((d-r.distance[i-1])/Math.max(1e-8,r.distance[i]-r.distance[i-1]),0,1);
  return [a[0]+(b[0]-a[0])*ratio,a[1]+(b[1]-a[1])*ratio,a[2]+(b[2]-a[2])*ratio];
}
export function pose(s:Seat,r:Route|null,exits:Exit[],seconds:number):Pose {
  if(!r) return {...seated(s),standing:smooth(seconds/standTime)};
  if(seconds<=r.start) return seated(s);
  if(seconds>=r.launch) {
    const a=r.slide,t=clamp((seconds-r.launch)/(r.end-r.launch),0,1);
    const f=t*(.22+.78*t);
    return {x:a.x,y:a.y+(a.endY-a.y)*f,z:a.z+(a.ground-a.z)*f,angle:-Math.PI/2,
      sliding:true,ground:a.ground,slope:(a.z-a.ground)/(a.y-a.endY),standing:0,stride:0,duck:0,out:seconds>=r.end};
  }
  const standing=smooth((seconds-r.start)/standTime);
  let lo=0,hi=r.times.length-1;
  while(hi-lo>1) {
    const mid=(lo+hi)>>1;
    if(r.times[mid]<=seconds) lo=mid;else hi=mid;
  }
  const f=clamp(1-(r.times[hi]-seconds)*r.speed/r.step,0,1);
  const d=Math.min(r.length,(lo+f)*r.step);
  const [x,y,z]=look(r,d),ahead=look(r,Math.min(d+.15,r.length)),behind=look(r,Math.max(d-.15,0));
  const angle=Math.atan2(ahead[1]-behind[1],ahead[0]-behind[0]);
  const stride=Math.sin(2*Math.PI*d/1.49)*smooth(d/.22)*smooth(f*3);
  const duck=clamp(1.76-exits[r.exit].h,0,1.12)*smooth((d-r.length+1.5)/.65);
  return {x:x-.13*Math.sin(standing*Math.PI),y,z,angle,standing,stride,duck,out:false};
}
