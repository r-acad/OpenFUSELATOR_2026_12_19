import {below,dome,halfChord,inside,type Body,type Layout,type Slice} from "./airframe";
import type {Plan} from "./cabin";
import {fixedSeat,windshield,type Pilot,type PilotSeat,type Station} from "./sight";
import {readAft,type Aft} from "./aft";

// X length, base width, widest span and height in metres. The lower
// bevels approximate the ULD contours. Y always locates the base centre.
// https://www.anacargo.jp/en/int/specification/cm_container.html
// https://www.lufthansa-cargo.com/documents/d/guest/bup-training-manual
export const units={
  AKH:{label:"LD3-45",l:1.534,base:1.562,w:2.438,h:1.143},
  AKE:{label:"LD3",l:1.534,base:1.562,w:2.007,h:1.626},
  ALF:{label:"LD6",l:1.534,base:3.175,w:4.064,h:1.626},
  AMP:{label:"LD9",l:2.438,base:3.175,w:3.175,h:1.626}
};
export type Unit=keyof typeof units;
export type Service="Toilet"|"Galley";
export type Item={kind:Unit|Service;deck:number;x:number;y:number;flip:boolean;l:number;w:number;h:number};
export type Hatch={deck:number;side:-1|0|1;x:number;sill:number;w:number;h:number;open:boolean;length:number;angle:number};
export type Outfit={items:Item[];hatches:Hatch[];pilot:Pilot|null;offset:number;aft?:Aft};
export type Load=Item & {z:number;profile:[number,number][];left:number;right:number;issues:string[]};
export type Portal=Hatch & {z:number;y:number;issues:string[];center:number};
export type Report={loads:Load[];doors:Portal[];stations:Station[];offset:number;issues:string[]};
export const emptyOutfit=():Outfit=>({items:[],hatches:[],pilot:null,offset:.06});
export const isUnit=(key:string):key is Unit=>Object.hasOwn(units,key);
export function createItem(kind:Item["kind"],deck:number,x:number,y:number):Item {
  const {l,w,h}=isUnit(kind)?units[kind]:kind==="Toilet"?{l:1.1,w:.95,h:1.95}:{l:1.6,w:.64,h:1.9};
  return {kind,deck,x,y,l,w,h,flip:false};
}
export function readOutfit(raw:unknown,layout:Layout):Outfit {
  if(raw==null) return emptyOutfit();
  const o=raw as Outfit;
  const valid=(n:number,lo=-1000,hi=1000)=>Number.isFinite(n)&&n>=lo&&n<=hi;
  const part=(s:{deck:number;x:number})=>Number.isInteger(s.deck)&&!!layout.floors[s.deck]&&valid(s.x);
  const p=o.pilot;
  const seat=(s:PilotSeat & {height?:number})=>valid(s.x)&&valid(s.y)&&
    valid(s.cushion??.5,.15,1.3)&&(s.stature!=null?valid(s.stature,1.2,2.3):valid(s.height,.5,2.5));
  if(!valid(o.offset,0,2)||!Array.isArray(o.items)||o.items.length>180||!Array.isArray(o.hatches)||o.hatches.length>8||
    o.items.some(s=>!part(s)||!valid(s.y)||typeof s.flip!=="boolean"||
      (!isUnit(s.kind)&&s.kind!=="Toilet"&&s.kind!=="Galley")||
      !valid(s.l,.1,15)||!valid(s.w,.1,15)||!valid(s.h,.1,10))||
    o.hatches.some(d=>!part(d)||![-1,0,1].includes(d.side)||!valid(d.sill,0,10)||!valid(d.w,.3,15)||
      !valid(d.h,.3,10)||!valid(d.angle,0,70)||!valid(d.length,.3,20)||typeof d.open!=="boolean")||
    o.hatches.filter(d=>!d.side).length+(o.aft?1:0)>1||
    (p!==null&&(!part(p)||!seat(p)||typeof p.pair!=="boolean"||(p.second&&!seat(p.second))||
      !valid(p.divide??40,20,85)||!valid(p.extraUp??0,0,30)||!valid(p.extraDown??0,0,30)||!valid(p.extraIn??0,0,25))))
    throw Error("Invalid interior equipment");
  const aft=readAft(o.aft,layout.floors);
  return {items:o.items.map(s=>isUnit(s.kind)?{...createItem(s.kind,s.deck,s.x,s.y),flip:s.flip}:s),
    hatches:o.hatches,pilot:p?{deck:p.deck,...fixedSeat(p),pair:p.pair,
      ...(p.extraUp!=null?{extraUp:p.extraUp}:{}),...(p.extraDown!=null?{extraDown:p.extraDown}:{}),
      ...(p.extraIn!=null?{extraIn:p.extraIn}:{}),...(p.divide!=null?{divide:p.divide}:{}),
      ...(p.second?{second:fixedSeat(p.second)}:{})}:null,offset:o.offset,...(aft?{aft}:{})};
}
export function loadOf(s:Item,z:number):Load {
  const base=isUnit(s.kind)?units[s.kind].base:s.w,extra=s.w-base;
  const a=s.y-base/2,b=s.y+base/2;
  const left=a-extra*(s.kind==="AKE"?Number(s.flip):.5),right=b+extra*(s.kind==="AKE"?Number(!s.flip):.5);
  const profile:[number,number][]=[[a,z],[b,z]];
  if(right>b) profile.push([right,z+right-b]);
  profile.push([right,z+s.h],[left,z+s.h]);
  if(left<a) profile.push([left,z+a-left]);
  return {...s,z,left,right,profile,issues:[]};
}
export function ramp(d:Portal) {
  const angle=d.angle*Math.PI/180;
  const end=d.x+Math.cos(angle)*d.length;
  return {end,tip:d.z-Math.sin(angle)*d.length,upper:d.x+Math.max(.35,d.h*.65),top:d.z+d.h*1.17};
}
export function passengerFits(s:Slice,y:number,z:number,offset:number,standing=0,duck=0) {
  const top=z+1.33+.39*standing-.9*duck;
  return [-1,1].every(k=>inside(s,y+k*.115,top,offset)&&inside(s,y+k*.23,top-.29,offset));
}

// Moving a container or editing a seating block does not change sightlines.
const sightCache=new WeakMap<Body,{key:string;stations:Station[]}>();
function pilotViews(body:Body,layout:Layout,pilot:Pilot|null) {
  if(!pilot) return [];
  const z=layout.floors[pilot.deck].z,key=JSON.stringify([pilot,z,layout.frames]);
  const prev=sightCache.get(body);
  if(prev?.key===key) return prev.stations;
  const stations=windshield(body,layout.frames,pilot,z);
  sightCache.set(body,{key,stations});
  return stations;
}
export function inspectFit(p:Plan,layout:Layout,o:Outfit):Report {
  const {floors,frames,bulkhead}=layout,{body}=p,{offset,pilot}=o;
  const bulkEnd=bulkhead?bulkhead.x+dome(body,bulkhead).depth:0;
  const loads=o.items.map(i=>loadOf(i,floors[i.deck].z)),issues:string[]=[];
  const stations=pilotViews(body,layout,pilot);
  const cache=new Map<number,Slice>();
  function section(x:number) {
    if(!cache.has(x)) cache.set(x,body.at(x));
    return cache.get(x)!;
  }
  const rings=frames.map((f,i)=>({...f,i})).filter(f=>f.x>=body.a&&f.x<=body.b);
  const label=(i:number)=>loads[i].kind+" "+(i+1);
  function checks(a:number,b:number) {
    const n=Math.max(2,Math.min(96,Math.ceil((b-a)/.12)));
    return Array.from({length:n+1},(_,i)=>section(a+(b-a)*i/n));
  }
  function within(a:number,b:number,s:number) {return s>=a-1e-6&&s<=b+1e-6;}
  for(const [i,l] of loads.entries()) {
    const a=l.x-l.l/2,b=l.x+l.l/2,f=floors[l.deck];
    if(a<Math.max(body.a,f.start)||b>Math.min(body.b,f.end)) l.issues.push("off deck");
    const points=l.profile.flatMap(([y,z],j)=>{
      const [u,v]=l.profile[(j+1)%l.profile.length];
      return Array.from({length:5},(_,k)=>[y+(u-y)*k/5,z+(v-z)*k/5]);
    });
    const clears=(s:Slice,d:number)=>points.every(([y,z])=>inside(s,y,z,d));
    if(!checks(a,b).every(s=>clears(s,offset))) l.issues.push("inner hull");
    for(const f of rings) if(within(a,b,f.x)&&!clears(section(f.x),f.height))
      l.issues.push("frame "+(f.i+1)+" at X "+f.x.toFixed(2));
    for(const [j,g] of floors.entries()) if(g.z>l.z&&below(g)<l.z+l.h&&g.end>a&&g.start<b)
      l.issues.push("deck "+(j+1)+" overhead");
    if(bulkhead&&b>=bulkhead.x&&a<=bulkEnd) l.issues.push("bulkhead zone");
    for(let j=0;j<i;j++) {
      const t=loads[j];
      if(Math.abs(l.x-t.x)<(l.l+t.l)/2-1e-6&&l.left<t.right-1e-6&&l.right>t.left+1e-6&&l.z<t.z+t.h&&t.z<l.z+l.h) {
        l.issues.push(label(j));t.issues.push(label(i));
      }
    }
    if(p.exits.some(e=>e.deck===l.deck&&e.x+e.w/2>a&&e.x-e.w/2<b&&
      (e.side<0?l.left<e.y+.55:l.right>e.y-.55))) l.issues.push("exit clearance");
  }
  const missed=new Map<number,Map<string,number>>();
  for(const seat of p.seats) {
    const {x,y,z,width,block}=seat;
    const reasons=new Set<string>();
    const pass=(s:Slice,d:number)=>passengerFits(s,y,z,d)&&[-1,1].every(sign=>
      inside(s,y+sign*width*.47,z+.05,d)&&inside(s,y+sign*width*.47,z+1.09,d));
    if(![x-.2,x,x+.23].every(t=>pass(section(t),offset))) reasons.add("inner hull");
    for(const f of rings) if(within(x-.45,x+.25,f.x)&&!pass(section(f.x),f.height)) reasons.add("frame "+(f.i+1));
    if(floors.some(f=>f.z>z&&below(f)<z+1.33&&within(f.start,f.end,x))) reasons.add("overhead deck");
    for(const [j,l] of loads.entries()) {
      if(l.deck!==seat.deck||l.left>=y+width/2||l.right<=y-width/2||l.x-l.l/2>=x+.25||l.x+l.l/2<=x-.46) continue;
      const name="seating block "+(block+1);
      if(!l.issues.includes(name)) l.issues.push(name);
      reasons.add(label(j));
    }
    seat.clash=reasons.size>0;
    if(seat.clash) {
      if(!missed.has(block)) missed.set(block,new Map());
      const map=missed.get(block)!;
      for(const why of reasons) map.set(why,(map.get(why)??0)+1);
    }
  }
  for(const [i,map] of missed) for(const [why,n] of map)
    issues.push("Block "+(i+1)+" · "+n+" seat / passenger clashes with "+why+".");
  for(const station of stations) {
    const [x,y,z]=station.seat,[ex,ey,ez]=station.eye;
    const name=station.right?"Right pilot":"Left pilot",floor=floors[station.deck];
    if(!within(floor.start+station.seatLength/2,floor.end-station.seatLength/2,x)||
      ![-1,1].every(k=>inside(section(x),y+k*station.seatWidth/2,z,offset))) issues.push(name+" is off the deck.");
    if(station.cushion+.35>ez-z) issues.push(name+" eye too close to the cushion.");
    if(floors.some(f=>f.z>z&&below(f)<ez+.12*station.scale&&within(f.start,f.end,x))) issues.push(name+" intersects the deck above.");
    if(station.cushion<.5*station.scale-.01) issues.push(name+" feet below deck.");
    if(!station.front||!inside(section(ex),ey,ez,offset)) issues.push(name+" eye outside the inner hull.");
    if(station.frames.length) issues.push(name+" view crosses frames at X "+station.frames.map(x=>x.toFixed(2)).join(", ")+".");
    if(p.seats.some(s=>s.deck===station.deck&&Math.abs(s.x-x)<.6&&Math.abs(s.y-y)<.5)) issues.push(name+" overlaps seating.");
    for(const l of loads) if(l.deck===station.deck&&Math.abs(x-l.x)<l.l/2+.3&&y>l.left-.27&&y<l.right+.27) l.issues.push(name);
  }
  if(stations.length===2&&Math.abs(stations[0].seat[1]-stations[1].seat[1])<(stations[0].seatWidth+stations[1].seatWidth)/2&&
     Math.abs(stations[0].seat[0]-stations[1].seat[0])<(stations[0].seatLength+stations[1].seatLength)/2) issues.push("Pilot seats overlap.");
  for(const [i,l] of loads.entries()) if(l.issues.length) issues.push(label(i)+" · "+l.issues.join(", ")+".");
  const doors=o.hatches.map((d,i):Portal=>{
    const f=floors[d.deck],z=f.z+d.sill,s=section(d.x);
    const fault:string[]=[],rear=!d.side;
    const a=d.x-(rear?0:d.w/2),b=d.x+(rear?0:d.w/2);
    if(a<Math.max(body.a,f.start)||b>Math.min(body.b,f.end)) fault.push("off deck");
    if(checks(a,b).some(t=>Math.min(halfChord(t,z),halfChord(t,z+d.h))<(rear?d.w/2:.02))) fault.push("outside skin");
    for(const r of rings) if(within(a,b,r.x)) fault.push("frame "+(r.i+1));
    if(rear&&bulkhead&&bulkEnd>=d.x) fault.push("bulkhead aft of hinge");
    if(p.exits.some(e=>e.side===d.side&&e.deck===d.deck&&Math.abs(d.x-e.x)<(d.w+e.w)/2&&
      z<e.z+e.h/2&&z+d.h>e.z-e.h/2)) fault.push("passenger door");
    if(o.hatches.slice(0,i).some(e=>e.side===d.side&&Math.abs(d.x-e.x)<(d.w+e.w)/2&&
      z<floors[e.deck].z+e.sill+e.h&&z+d.h>floors[e.deck].z+e.sill)) fault.push("cargo door overlap");
    if(fault.length) issues.push("Cargo door "+(i+1)+" · "+fault.join(", ")+".");
    return {...d,z,y:s.y+d.side*halfChord(s,z+d.h/2),center:s.y,issues:fault};
  });
  return {loads,doors,stations,offset,issues};
}
