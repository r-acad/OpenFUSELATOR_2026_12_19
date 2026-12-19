import type {Body,Frame,Point3,Slice} from "./airframe";
import {inside} from "./airframe";

export type PilotSeat={x:number;y:number;cushion:number;stature:number};
// Migrate the old independent eye height to the equivalent seated stature.
export function fixedSeat(s:PilotSeat & {height?:number}):PilotSeat {
  const cushion=s.cushion??.5;
  const stature=s.stature??Math.min(2.3,Math.max(1.2,((s.height??1.3)-cushion)*1.75/.8));
  return {x:s.x,y:s.y,cushion:Math.max(.25,cushion),stature};
}
export type Pilot=PilotSeat & {deck:number;pair:boolean;second?:PilotSeat;extraUp?:number;extraDown?:number;extraIn?:number;divide?:number};
export function mirror(p:PilotSeat):PilotSeat {
  return {...fixedSeat(p),y:-p.y};
}
export type WindowPatch={grid:Point3[][];width:number;height:number;run:number;area:number};
export type Station={deck:number;seat:Point3;eye:Point3;right:boolean;front?:WindowPatch;side?:WindowPatch;frames:number[];
  coverage:[number,number,number];scale:number;
  torso:Point3;seatWidth:number;seatLength:number;cushion:number;forward?:Point3[]};

// FAA AC 25.773-1 §4c. Azimuth positive toward the other pilot.
// https://www.faa.gov/documentlibrary/media/advisory_circular/ac_25_773-1.pdf
export function limitsAt(az:number) {
  const up=az< -80?35+(az+80)/2:az<=-40?35:35-(az+40)/3;
  const down=az< -95?27+(az+95)*12/25:az<=-70?27:az< -30?17-(az+30)/4:az<=10?17:17-(az-10)*.7;
  return {up,down};
}

function triangle(a:Point3,b:Point3,c:Point3) {
  const [u,v,w]=b.map((x,i)=>x-a[i]),[p,q,r]=c.map((x,i)=>x-a[i]);
  return .5*Math.hypot(v*r-w*q,w*p-u*r,u*q-v*p);
}
function patch(grid:Point3[][]):WindowPatch {
  const points=grid.flat();
  function extent(i:number) {
    const values=points.map(v=>v[i]);
    return Math.max(...values)-Math.min(...values);
  }
  let area=0;
  for(let i=1;i<grid.length;i++) for(let j=1;j<grid[i].length;j++) {
    const a=grid[i-1][j-1],b=grid[i-1][j],c=grid[i][j],d=grid[i][j-1];
    area+=triangle(a,b,c)+triangle(a,c,d);
  }
  return {grid,area,width:extent(1),height:extent(2),run:extent(0)};
}

// Linear interpolation of a dense table keeps ray marching independent of
// the cost of the editable guide curves. Stop at the first exterior hit.
const table=new WeakMap<Body,Slice[]>();
export function windshield(body:Body,frames:Frame[],pilot:Pilot,z:number):Station[] {
  const count=600,step=(body.b-body.a)/count;
  const slices=table.get(body)??Array.from({length:count+1},(_,i)=>body.at(body.a+i*step));
  table.set(body,slices);
  function contains(x:number,y:number,z:number) {
    if(x<=body.a||x>=body.b) return false;
    const k=(x-body.a)/step,i=Math.min(count-1,Math.floor(k)),t=k-i;
    const s=slices[i],b=slices[i+1];
    const blend=(key:keyof Slice)=>s[key]+t*(b[key]-s[key]);
    return inside({x,y:blend("y"),z:blend("z"),w:blend("w"),h:blend("h"),
      nWidth:blend("nWidth"),nUpper:blend("nUpper"),nLower:blend("nLower")},y,z);
  }
  const rings=frames.filter(f=>f.x>=body.a&&f.x<=body.b).map(f=>({...f,s:body.at(f.x)}));
  const result:Station[]=[];
  for(const spec of pilot.pair?[pilot,pilot.second??mirror(pilot)]:[pilot]) {
    const seat:Point3=[spec.x,spec.y,z];
    const {stature,cushion}=fixedSeat(spec),scale=stature/1.75;
    const eye:Point3=[spec.x-.12*scale,spec.y,z+cushion+.80*scale];
    const right=seat[1]>0;
    const station:Station={deck:pilot.deck,seat,eye,right,frames:[],
      coverage:[pilot.extraUp??0,pilot.extraDown??0,20+(pilot.extraIn??0)],
      torso:[seat[0],seat[1],eye[2]-.32*scale],scale,
      seatWidth:.51,seatLength:.49,cushion};
    result.push(station);
    if(!contains(...eye)) continue;
    const rad=Math.PI/180;
    const blocked=new Set<number>();
    function hit(az:number,el:number):Point3 {
      const dx=-Math.cos(az*rad),dy=(right?-1:1)*Math.sin(az*rad),dz=Math.tan(el*rad);
      const at=(d:number):Point3=>[eye[0]+d*dx,eye[1]+d*dy,eye[2]+d*dz];
      let lo=0,hi=.04;
      while(contains(...at(hi))) {lo=hi;hi+=Math.min(.16,.04+hi*.06);}
      for(let j=0;j<15;j++) {
        const mid=(lo+hi)/2;
        if(contains(...at(mid))) lo=mid;else hi=mid;
      }
      for(const f of rings) {
        const d=(f.x-eye[0])/dx;
        if(d>0&&d<=hi&&!inside(f.s,eye[1]+dy*d,eye[2]+dz*d,f.height)) blocked.add(f.x);
      }
      return at(hi);
    }
    const grid:Point3[][]=[];
    const split=-(pilot.divide??40),end=20+(pilot.extraIn??0);
    const angles=new Set<number>([split,end]);
    for(let az=-120;az<end;az+=2.5) angles.add(az);
    const ordered=Array.from(angles).sort((a,b)=>a-b);
    for(const az of ordered) {
      const base=limitsAt(Math.min(20,az)),up=base.up+(pilot.extraUp??0),down=base.down+(pilot.extraDown??0);
      const row=Array.from({length:17},(_,j)=>hit(az,-down+(up+down)*j/16));
      if(az===0) station.forward=row;
      grid.push(row);
    }
    const index=ordered.indexOf(split);
    station.front=patch(grid.slice(index));station.side=patch(grid.slice(0,index+1));
    station.frames=[...blocked];
  }
  return result;
}
