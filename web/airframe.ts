import {clamp,guide,type Design} from "./model";
import {domain,evaluator,type Profiles} from "./profiles";

export type Floor={z:number;start:number;end:number;thickness?:number};
export const below=(f:Floor)=>f.z-(f.thickness??0);
export const newThickness=.18;
export type Frame={x:number;height:number};
export type Bulkhead={x:number;rise:number;clearance?:number};
export type Layout={floors:Floor[]; frames:Frame[]; bulkhead:Bulkhead|null};
export type AirframeState={design:Design;profile:Profiles|null;layout:Layout};
export type Point3=[number,number,number];
export type Slice={x:number;y:number;z:number;w:number;h:number;mid?:number;up?:number;down?:number;nWidth:number;nUpper:number;nLower:number};
export type Body={a:number;b:number;at:(x:number)=>Slice};
export const emptyLayout=():Layout=>({floors:[],frames:[],bulkhead:null});
export const tones={floor:"#4cded2",frame:"#ffb060",bulkhead:"#b4b6b9"};
export const activeGreen="#51ef85";
export type Kind=keyof typeof tones;
export type Selection={kind:Kind;index:number};

export function readLayout(value:unknown):Layout {
  if(value==null) return emptyLayout();
  const {floors=(value as {decks:Floor[]}).decks,frames,bulkhead}=value as Layout;
  const valid=(n:number)=>Number.isFinite(n)&&Math.abs(n)<=1000;
  if(!Array.isArray(floors)||floors.length>12||!floors.every(f=>valid(f.z)&&valid(f.start)&&valid(f.end)&&f.end>f.start&&
     valid(f.thickness??0)&&(f.thickness??0)>=0&&(f.thickness??0)<=3)||
     !Array.isArray(frames)||frames.length>240||!frames.every(f=>valid(f.x)&&valid(f.height)&&f.height>0)||
     (bulkhead!==null&&(!valid(bulkhead.x)||!valid(bulkhead.rise)||bulkhead.rise<0||
       !valid(bulkhead.clearance??0)||(bulkhead.clearance??0)<0))) throw Error("Invalid structure");
  return {floors,frames,bulkhead};
}

export function bodyOf({profile,design}:Pick<AirframeState,"design"|"profile">):Body {
  if(profile) {
    const [a,b]=domain(profile),ev=evaluator(profile);
    return {a,b,at:x=>({...ev.dimensions(x),y:0})};
  }
  return {a:0,b:design.points.at(-1)!.x,at:x=>{
    let lo=0,hi=1;
    for(let i=0;i<32;i++) {
      const t=(lo+hi)/2;
      if(guide(design,t).x<x) lo=t; else hi=t;
    }
    const {y,z,r}=guide(design,(lo+hi)/2);
    return {x,y,z,h:r,w:r,nWidth:2,nLower:2,nUpper:2};
  }};
}

// Z marks maximum breadth. H remains half the total vertical extent.
export const halfHeight=(s:Slice,upper:boolean)=>(upper?s.up:s.down)??s.h;
export const minRadius=(s:Slice)=>Math.min(s.w,halfHeight(s,true),halfHeight(s,false));

// Invert the upper or lower Lamé law at the deck elevation.
export function halfChord(s:Slice,z:number) {
  const h=halfHeight(s,z>s.z);
  if(!h || !s.w || Math.abs(z-s.z)>h) return 0;
  const n=z>s.z?s.nUpper:s.nLower;
  return s.w*Math.pow(Math.max(0,1-Math.pow(Math.abs(z-s.z)/h,n)),1/s.nWidth);
}

// Use the same radial measurement as the inward frames. Moving a test
// point outwards by the specified inset gives an exact section test.
export function inside(s:Slice,y:number,z:number,inset=0) {
  if(s.w<=0||s.h<=0) return false;
  const u=Math.abs(y-s.y),v=Math.abs(z-s.z);
  if(!u&&!v) return inset<minRadius(s);
  const scale=inset?1+inset/Math.hypot(u,v):1;
  return (u*scale/s.w)**s.nWidth+(v*scale/halfHeight(s,z>s.z))**(z>s.z?s.nUpper:s.nLower)<=1+1e-8;
}

export function linerRing(s:Slice,offset:number) {
  return ring(s).map(([x,y,z]):Point3=>{
    const r=Math.hypot(y-s.y,z-s.z),scale=r?Math.max(0,1-offset/r):0;
    return [x,s.y+(y-s.y)*scale,s.z+(z-s.z)*scale];
  });
}

export type Web={kind:Kind;index:number;positions:number[];indices:number[];traces:Point3[][];under?:boolean};
function web(kind:Kind,index:number):Web {return {kind,index,positions:[],indices:[],traces:[]};}
function strip(part:Web,a:Point3[],b:Point3[],closed=false) {
  const offset=part.positions.length/3;
  for(let i=0;i<a.length;i++) {
    part.positions.push(...a[i],...b[i]);
    if(i>0||closed) {
      const j=offset+2*i, k=i?j-2:offset+2*(a.length-1);
      part.indices.push(k,k+1,j,j,k+1,j+1);
    }
  }
}

function floorWeb(body:Body,f:Floor,index:number) {
  const part=web("floor",index);
  const a=Math.max(body.a,f.start),b=Math.min(body.b,f.end);
  if(b<=a) return part;
  let left:Point3[]=[],right:Point3[]=[];
  function append(s:Slice) {
    const w=halfChord(s,f.z);
    left.push([s.x,s.y-w,f.z]);right.push([s.x,s.y+w,f.z]);
  }
  function finish() {
    if(left.length>1) {
      strip(part,left,right);
      part.traces.push([...left,...right.reverse(),left[0]]);
    }
    left=[];right=[];
  }
  const inside=(s:Slice)=>s.w>0 && Math.abs(f.z-s.z)<halfHeight(s,f.z>s.z);
  let prev=body.at(a);
  for(let i=0;i<=200;i++) {
    const curr=body.at(a+(b-a)*i/200);
    if(inside(prev)!==inside(curr)) {
      let lo=prev,hi=curr;
      for(let j=0;j<20;j++) {
        const mid=body.at((lo.x+hi.x)/2);
        if(inside(mid)===inside(lo)) lo=mid; else hi=mid;
      }
      append(inside(lo)?lo:hi);
      if(!inside(curr)) finish();
    }
    if(inside(curr)) append(curr);
    prev=curr;
  }
  finish();
  return part;
}

// Radial height is measured from the skin toward the section center.
// Center-based offsets keep the ring simple even for non-elliptical shapes.
export function ring(s:Slice,inset=0,scale=1) {
  const pow=(a:number,n:number)=>Math.abs(a)<1e-10?0:Math.sign(a)*Math.abs(a)**(2/n);
  return Array.from({length:128},(_,i):Point3=>{
    const t=i*Math.PI/64;
    const y=s.w*pow(Math.cos(t),s.nWidth),z=halfHeight(s,i<64)*pow(Math.sin(t),i<64?s.nUpper:s.nLower);
    const k=scale*Math.max(.02,1-inset/Math.max(1e-10,Math.hypot(y,z)));
    return [s.x,s.y+k*y,s.z+k*z];
  });
}
function frameWeb(body:Body,f:Frame,index:number) {
  const part=web("frame",index);
  if(f.x<body.a||f.x>body.b) return part;
  const s=body.at(f.x);
  if(minRadius(s)<1e-5) return part;
  const outer=ring(s),inner=ring(s,f.height);
  strip(part,outer,inner,true);
  part.traces.push(outer,inner);
  return part;
}
// Minimum radial distance of the two Lamé quadrants from the section centre.
export function inscribed(s:Slice) {
  let min=minRadius(s);
  for(const upper of [true,false]) {
    const n=upper?s.nUpper:s.nLower;
    const r=(a:number)=>Math.hypot(s.w*Math.cos(a)**(2/s.nWidth),halfHeight(s,upper)*Math.sin(a)**(2/n));
    const step=Math.PI/128;
    for(let i=1;i<64;i++) {
      const t=i*step;
      if(r(t)>min||r(t)>r(t-step)||r(t)>r(t+step)) continue;
      let a=t-step,b=t+step;
      for(let j=0;j<35;j++) {
        const x=(2*a+b)/3,y=(a+2*b)/3;
        if(r(x)<r(y)) b=y;else a=x;
      }
      min=Math.min(min,r((a+b)/2));
    }
  }
  return min;
}
export function dome(body:Body,b:Bulkhead) {
  const s=body.at(b.x),radius=Math.max(0,inscribed(s)-(b.clearance??0));
  const limit=Math.max(0,Math.min(radius,body.b-b.x)),depth=Math.min(b.rise,limit);
  const sphere=depth?(radius*radius+depth*depth)/(2*depth):Infinity;
  const at=(x:number)=>{
    const u=x-b.x;
    const r=!depth?radius:Math.sqrt(Math.max(0,(depth-u)*(2*sphere-depth+u)));
    return ring({...s,x,w:r,h:r,mid:s.z,up:r,down:r,nWidth:2,nUpper:2,nLower:2});
  };
  return {s,radius,depth,limit,at};
}
function pressureWeb(body:Body,b:Bulkhead) {
  const part=web("bulkhead",0);
  if(b.x<body.a||b.x>body.b) return part;
  const {s,radius,depth,at}=dome(body,b);
  if(radius<1e-5) return part;
  const count=depth?40:1;
  const outer=ring(s),inner=at(b.x);
  strip(part,outer,inner,true);
  let previous=inner;
  const outlines=[0,32,64,96].map(i=>[previous[i]]);
  for(let j=1;j<=count;j++) {
    const x=b.x+depth*Math.sin(j*Math.PI/(2*count));
    const next=j===count?Array<Point3>(128).fill([x,s.y,s.z]):at(x);
    if(j===count) {
      const base=part.positions.length/3;
      part.positions.push(...next[0]);
      previous.forEach(p=>part.positions.push(...p));
      for(let i=0;i<previous.length;i++) part.indices.push(base,base+i+1,base+(i+1)%previous.length+1);
    } else strip(part,previous,next,true);
    outlines.forEach((line,i)=>line.push(next[32*i]));
    previous=next;
  }
  part.traces=[...outlines,outer,inner];
  return part;
}
export function structure(body:Body,l:Layout) {
  const parts=[...l.frames.map((f,i)=>frameWeb(body,f,i)),...l.floors.map((f,i)=>floorWeb(body,f,i))];
  for(const [i,f] of l.floors.entries()) if(f.thickness) {
    const bottom=floorWeb(body,{...f,z:below(f)},i);
    bottom.under=true;parts.push(bottom);
  }
  if(l.bulkhead) parts.push(pressureWeb(body,l.bulkhead));
  return parts;
}
export const stationX=(body:Body,x:number)=>clamp(x,body.a+.01,body.b-.01);

// Keep the exterior CAD solid and the open interior sheets separate.
export function interiorObj(parts:Web[]) {
  const lines=["# Fuselator interior surfaces | XYZ in metres | Z up"];
  let base=1;
  for(const {kind,index,positions,indices,under} of parts) {
    if(!indices.length) continue;
    lines.push("o "+(kind==="floor"?"deck":kind)+"_"+(index+1)+(under?"_underside":""));
    for(let i=0;i<positions.length;i+=3) {
      lines.push("v "+positions[i]+" "+positions[i+1]+" "+positions[i+2]);
    }
    for(let i=0;i<indices.length;i+=3) {
      lines.push("f "+(indices[i]+base)+" "+(indices[i+1]+base)+" "+(indices[i+2]+base));
    }
    base+=positions.length/3;
  }
  return lines.join("\n")+"\n";
}
