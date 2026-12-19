import {clamp,guide,type Design} from "./model";
import {constrain,domain,elevate,exponents,guideCurve,keys,law,normalizeEnds,spanShape,syncWidthGuide,
  type Anchor,type Point,type Profiles,type Station} from "./profiles";
import {abreast,limits,rows,type Block,type Cabin} from "./cabin";
import type {Layout} from "./airframe";
import type {Outfit} from "./outfit";

export type Operation={x:number;delta:number;carry:boolean};
export type Assembly={profile:Profiles|null;design:Design;layout:Layout;cabin:Cabin;outfit:Outfit};
const after=({x,delta}:Operation)=>x-Math.min(delta,0);
const shift=(v:number,op:Operation)=>v<op.x?v:Math.max(op.x,v+op.delta);
const shifted=<T extends {x:number}>(p:T,d:number):T=>({...p,x:p.x+d});
const close=(a:number,b:number)=>Math.abs(a-b)<1e-8;

// de Casteljau subdivision in parameter space. Binary search the monotone
// longitudinal coordinate to find the YZ cutting plane.
function split(q:Point[],x:number,keepLeft:boolean) {
  function at(t:number) {
    let v=q;
    const a=[v[0]],b=[v.at(-1)!];
    while(v.length>1){
      v=v.slice(1).map((p,i)=>({x:v[i].x+t*(p.x-v[i].x),y:v[i].y+t*(p.y-v[i].y)}));
      a.push(v[0]);b.unshift(v.at(-1)!);
    }
    return {x:v[0].x,a,b};
  }
  let lo=0,hi=1;
  for(let i=0;i<48;i++){
    const t=(lo+hi)/2;
    if(at(t).x<x)lo=t;else hi=t;
  }
  const r=at((lo+hi)/2);
  return keepLeft?r.a:r.b;
}
function spliceGuide(pts:Anchor[],op:Operation) {
  const {x,delta}=op,y=after(op),g=guideCurve(pts);
  const a=g.atX(x),b=g.atX(y),left=pts.find(p=>close(p.x,x)),right=pts.find(p=>close(p.x,y));
  const front=pts.filter(p=>p.x<x-.049998),rear=pts.filter(p=>p.x>y+.049998).map(p=>shifted(p,delta));
  if(!front.length||!rear.length)throw Error("Keep the planes at least 0.05 m from the ends.");
  const start:Anchor={x,y:left?.y??a.y,tanL:left?.tanL??a.angle,tanR:0,
    curvL:left?.curvL??clamp(a.k,-100,100),curvR:0,locked:false};
  const end:Anchor={x:y+delta,y:right?.y??b.y,tanL:0,tanR:right?.tanR??b.angle,
    curvL:0,curvR:right?.curvR??clamp(b.k,-100,100),locked:false};
  if(delta<0){
    start.y=(start.y+end.y)/2;start.curvR=end.curvR;start.tanR=end.tanR;
  }
  // Release links that used to point into removed material.
  if(front.at(-1)!.motion==="next")front.at(-1)!.motion="free";
  if(rear[0].motion==="previous")rear[0].motion="free";
  const next=[...front,start,...(delta>0?[end]:[]),...rear];
  if(next.length>32)throw Error("The cut would exceed 32 points on a guide.");
  for(let i=0;i<next.length-1;i++){
    const u=next[i],v=next[i+1];
    const d=i>=front.length+(delta>0?1:0)?delta:0;
    const l=u.x-d,r=v.x-d;
    const old=g.spans.find(s=>s.poles[0].x<=l+1e-8&&s.poles.at(-1)!.x>=r-1e-8);
    const inherited=!!u.piece;
    delete u.piece;
    if(!old||delta>0&&u===start)continue;
    const cutL=!close(l,old.poles[0].x),cutR=!close(r,old.poles.at(-1)!.x);
    if(!cutL&&!cutR&&!inherited&&u!==start&&v!==start&&u!==end)continue;
    let q=old.poles;
    if(cutL)q=split(q,l,false);
    if(cutR)q=split(q,r,true);
    // Different cross sections are joined by re-fairing the two neighbours.
    if(!close(q[0].y,u.y)||!close(q.at(-1)!.y,v.y))continue;
    if(q.length===6)q=elevate(elevate(q));
    const poles=q.map(p=>shifted(p,d));
    poles[0]={x:u.x,y:u.y};poles[7]={x:v.x,y:v.y};
    u.piece={shape:spanShape(u,v),poles};
  }
  return next;
}

function spliceStations(old:Station[],op:Operation) {
  const {x,delta}=op,y=after(op),laws=exponents.map(k=>law(old,k));
  const [nWidth,nUpper,nLower]=laws.map(f=>clamp((f(x)+f(y))/2,.6,6));
  const at={x,nWidth,nUpper,nLower,sym:nWidth===nUpper&&nUpper===nLower};
  const front=old.filter(p=>p.x<x-.049998).map(p=>({...p}));
  const next:Station[]=[...front,at,...(delta>0?[shifted(at,delta)]:[]),
    ...old.filter(p=>p.x>y+.049998).map(p=>shifted(p,delta))];
  if(next.length>24||next.some(p=>p.x>250))throw Error("A cut allows up to 24 shape stations with X up to 250 m.");
  for(const [i,p] of next.entries()) {
    delete p.seconds;
    if(!next[i+1])continue;
    const d=i<front.length?0:delta;
    p.seconds=laws.map(f=>delta>0&&p===at?[0,0]:f.seconds(p.x-d,next[i+1].x-d));
  }
  return next;
}

function spliceProfiles(d:Profiles,op:Operation) {
  const [a,b]=domain(d);
  d.noseBlendLength??=(b-a)/20;
  for(const k of keys) {
    if(k==="maxWidth"&&d.autoWidth)continue;
    d[k]=spliceGuide(d[k],op);
    constrain(d[k]);
  }
  d.sections=spliceStations(d.sections,op);
  d.params.stationX=op.x+Math.max(0,op.delta)/2;
  normalizeEnds(d);syncWidthGuide(d);
}
function spliceCircular(d:Design,op:Operation) {
  const {x,delta}=op,y=after(op);
  function sample(at:number){
    let lo=0,hi=1;
    for(let i=0;i<38;i++){
      const m=(hi+lo)/2;
      if(guide(d,m).x<at)lo=m;else hi=m;
    }
    return guide(d,(hi+lo)/2);
  }
  const a=sample(x),b=sample(y);
  const p={x,y:(a.y+b.y)/2,z:(a.z+b.z)/2,r:(a.r+b.r)/2,w:1};
  const n=delta>0?Math.min(d.degree,Math.floor(delta/.05)):0;
  const front=d.points.filter(q=>q.x<x-.049998),back=d.points.filter(q=>q.x>y+.049998).map(q=>shifted(q,delta));
  if(front.at(-1)?.motion==="next")front.at(-1)!.motion="free";
  if(back[0]?.motion==="previous")back[0].motion="free";
  d.points=[...front,p,...Array.from({length:n},(_,i)=>shifted(p,delta*(i+1)/n)),...back];
  if(d.points.length<4||d.points.length>24)throw Error("A circular loft requires 4 to 24 controls after cutting.");
}
function spliceLayout({layout:l,cabin:c,outfit:o}:Assembly,op:Operation) {
  const {x,delta}=op,y=after(op);
  for(const f of l.floors){
    f.start=shift(f.start,op);f.end=shift(f.end,op);
    if(f.end<=f.start)throw Error("This removes an entire deck. Move the planes or turn off layout adjustment.");
  }
  l.frames=l.frames.filter(p=>p.x<x||p.x>=y);
  const objects=[...l.frames,...c.doors,...o.items,...o.hatches,l.bulkhead,o.pilot,o.pilot?.second,
    o.aft,o.aft?.door,o.aft?.ramp];
  for(const p of objects)if(p)p.x=shift(p.x,op);
  // A block crossing the cut is split by row, retaining any partial last row.
  const blocks:Block[]=[];
  for(const b of c.blocks){
    const n=abreast(b),nrows=rows(b);
    const index=(at:number)=>clamp(Math.ceil((at-b.start)/b.pitch-1e-9),0,nrows);
    const first=index(x),last=index(y);
    if(first)blocks.push({...b,count:Math.min(b.count,n*first)});
    if(last<nrows)blocks.push({...b,start:b.start+last*b.pitch+delta,count:b.count-n*last});
  }
  if(blocks.length>limits.blocks)throw Error("Splitting the rows would exceed the seating block limit.");
  c.blocks=blocks;if(!blocks.length)c.filled=false;
}

// Work on a copy. Invalid cuts never leave half a fuselage in the studio.
export function changeLength(source:Assembly,op:Operation) {
  const {x,delta}=op;
  const [a,b]=source.profile?domain(source.profile):[0,source.design.points.at(-1)!.x];
  if(!Number.isFinite(x)||!Number.isFinite(delta)||Math.abs(delta)<.049999||
    x<a+.049999||after(op)>b-.049999)throw Error("Keep planes inside the body with 0.05 m minimum spacing.");
  if(b+delta>(source.profile?250:40)||b+delta-a<(source.profile?1:2))throw Error("Resulting body length is outside the loft limits.");
  const {profile,design,layout,cabin,outfit}=source;
  const next=structuredClone({profile,design,layout,cabin,outfit});
  if(next.profile)spliceProfiles(next.profile,op);else spliceCircular(next.design,op);
  if(op.carry)spliceLayout(next,op);
  return next;
}
