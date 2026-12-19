import {clamp,round} from "./model";
import {halfChord,type Body,type Floor} from "./airframe";
import type {Report} from "./outfit";
import type {AftView} from "./aft";

// Minimum clear width and height in inches, 14 CFR 25.807(a).
// https://www.law.cornell.edu/cfr/text/14/25.807
export const exitTypes={A:[42,72],B:[32,72],C:[30,48],I:[24,48],II:[20,44],III:[20,36],IV:[19,26]};
export type DoorType=keyof typeof exitTypes;
export type Side=-1|1;
export type Door={deck:number;type:DoorType;side:Side|0;x:number;z:number;sillLock?:boolean};
export type Block={deck:number;pattern:string;aisles:number[];width:number;pitch:number;start:number;offsetY?:number;count:number};
export type CabinTarget={kind:"block"|"service";index:number};
// Shared by the plan, elevation, block selector and Babylon seat upholstery.
const fabrics=Array.from({length:40},(_,i)=>{
  const first=[0x61b4ff,0xffb358,0xbd8bff,0x44d6bd,0xff80ad,0xe0df57,0x7890ff,0xb7e47e];
  if(i<first.length)return first[i];
  const hue=i*137.508/60;
  const channel=(k:number)=>Math.round(147+89*Math.max(-1,Math.min(1,Math.abs((hue+k)%6-3)-2)));
  return channel(0)*65536+channel(4)*256+channel(2);
});
export const blockColor=(i:number)=>fabrics[i%fabrics.length];
export const blockHex=(i:number)=>"#"+blockColor(i).toString(16).padStart(6,"0");
export type Cabin={doors:Door[];blocks:Block[];filled:boolean};
export const emptyCabin=():Cabin=>({doors:[],blocks:[],filled:false});
export const limits={doors:20,blocks:40,seats:1200};
export const opening=(type:DoorType)=>({w:exitTypes[type][0]*.0254,h:exitTypes[type][1]*.0254});
export const totalSeats=(c:Cabin)=>c.blocks.reduce((n,b)=>n+b.count,0);
export const groups=(pattern:string)=>pattern.split("+").map(Number);
export const abreast=(b:Block)=>groups(b.pattern).reduce((a,v)=>a+v,0);
export const rows=(b:Block)=>Math.ceil(b.count/abreast(b));
export const lastRow=(b:Block)=>b.start+(rows(b)-1)*b.pitch;
export const gap=(b:Block,i:number)=>b.aisles[i]??b.aisles[0];
export const cabinWidth=(b:Block)=>abreast(b)*b.width+groups(b.pattern).slice(1).reduce((s,_,i)=>s+gap(b,i),0);
export const doorSides=(d:Door):Side[]=>d.side?[d.side]:[-1,1];
export function suggestDoor(body:Body,f:Floor,deck:number,c:Cabin,prior?:Door):Door {
  const doors=c.doors.filter(d=>d.deck===deck),blocks=c.blocks.filter(b=>b.deck===deck);
  const types:DoorType[]=prior?[prior.type]:["B","C","III"];
  for(const type of types) {
    const {w,h}=opening(type);
    const a=Math.max(body.a,f.start)+w/2+.12,b=Math.min(body.b,f.end)-w/2-.12;
    if(b<a) continue;
    const candidates=Array.from({length:61},(_,i)=>round(a+(b-a)*i/60)).filter(x=>
      [-.5,0,.5].every(t=>{
        const s=body.at(x+w*t);return halfChord(s,f.z+h)>.25&&halfChord(s,f.z)>.30;
      }));
    const score=(x:number)=>Math.min(...doors.map(d=>Math.abs(d.x-x)),b-a)
      -(blocks.some(q=>x+w/2>q.start-.3&&x-w/2<lastRow(q)+.3)?b-a+1:0);
    if(candidates.length) return {deck,x:candidates.sort((a,b)=>score(b)-score(a))[0],type,z:f.z+h/2,side:prior?.side??-1};
  }
  const type=prior?.type??"III";
  return {deck,x:round((f.start+f.end)/2),z:f.z+opening(type).h/2,type,side:prior?.side??-1};
}

export function suggestBlock(body:Body,f:Floor,deck:number,c:Cabin,prior?:Block):Block {
  const existing=c.blocks.filter(b=>b.deck===deck);
  const aft=Math.max(f.start,...existing.map(lastRow));
  let b:Block;
  if(prior) b={...prior,start:round(aft+prior.pitch*2),aisles:prior.aisles.slice()};
  else {
    try {b=example(body,f,deck).blocks[0];}
    catch {b={deck,pattern:"1+1",width:.4,pitch:.79,aisles:[.45],start:round(f.start+(f.end-f.start)*.2),count:2};}
    b.count=Math.min(b.count,abreast(b)*6);
  }
  b.count=Math.min(limits.seats-totalSeats(c),b.count,abreast(b)*Math.max(1,Math.floor((f.end-b.start-.28)/b.pitch)+1));
  return b;
}
export function validateBlock(b:Block) {
  if(typeof b.pattern!=="string"||!/^\d(?:\+\d){1,4}$/.test(b.pattern)||groups(b.pattern).some(n=>n<1))
    return "Use 2–5 groups of 1–9 seats, for example 3+3 or 2+3+2.";
  if(!Array.isArray(b.aisles)||![1,groups(b.pattern).length-1].includes(b.aisles.length)||
      b.aisles.some(n=>!Number.isFinite(n)||n<.25||n>4))
    return "Enter one aisle width or one per gap, from 0.25 to 4 m.";
  if(!Number.isFinite(b.width)||b.width<.32||b.width>1.2) return "Use a seat width from 0.32 to 1.20 m.";
  if(!Number.isFinite(b.pitch)||b.pitch<.6||b.pitch>4) return "Use a row pitch from 0.60 to 4 m.";
  if(!Number.isFinite(b.start)||Math.abs(b.start)>1000) return "Enter a first row X coordinate.";
  if(b.offsetY!==undefined&&(!Number.isFinite(b.offsetY)||Math.abs(b.offsetY)>30)) return "Use a lateral offset from −30 to 30 m.";
  if(!Number.isInteger(b.count)||b.count<1||b.count>limits.seats) return "Enter a positive whole number of seats (up to 1,200).";
  return "";
}

export function readCabin(value:unknown,floors:Floor[]):Cabin {
  if(value==null) return emptyCabin();
  const c=value as Cabin;
  const deck=(n:number)=>Number.isInteger(n)&&n>=0&&n<floors.length;
  if(!Array.isArray(c.doors)||!Array.isArray(c.blocks)||c.doors.length>limits.doors||c.blocks.length>limits.blocks||
     c.doors.some(d=>!deck(d.deck)||![-1,0,1].includes(d.side)||!Object.hasOwn(exitTypes,d.type)||
       !Number.isFinite(d.x)||!Number.isFinite(d.z)||Math.abs(d.x)>1000||Math.abs(d.z)>100||
       (d.sillLock!=null&&typeof d.sillLock!=="boolean"))||
     c.blocks.some(b=>!deck(b.deck)||validateBlock(b))||totalSeats(c)>limits.seats)
    throw Error("Invalid cabin layout");
  for(const d of c.doors) if(d.sillLock) d.z=floors[d.deck].z+opening(d.type).h/2;
  return {doors:c.doors,blocks:c.blocks,filled:c.filled===true};
}

export type Seat={x:number;y:number;z:number;width:number;deck:number;block:number;row:number;column:number;fits:boolean;clash?:boolean};
export type Exit=Omit<Door,"side">&{side:Side;y:number;w:number;h:number;index:number;fits:boolean;center:number};
export type Plan={seats:Seat[];exits:Exit[];warnings:string[];floors:Floor[];body:Body;ground:number;slides?:boolean;
  fit?:Report;selectedLoad?:number;selectedHatch?:number;liner?:boolean;aft?:AftView};
export function columns(b:Block) {
  const result:number[]=[];
  let y=(b.offsetY??0)-cabinWidth(b)/2;
  for(const [i,n] of groups(b.pattern).entries()) {
    if(i) y+=gap(b,i-1);
    for(let k=0;k<n;k++) {result.push(y+b.width/2);y+=b.width;}
  }
  return result;
}

export function plan(body:Body,floors:Floor[],c:Cabin,ground=-3.5):Plan {
  const seats:Seat[]=[],exits:Exit[]=[],warnings:string[]=[];
  for(const [index,d] of c.doors.entries()) {
    const floor=floors[d.deck],{w,h}=opening(d.type),s=body.at(d.x);
    const fits=d.x-w/2>=Math.max(body.a,floor.start)&&d.x+w/2<=Math.min(body.b,floor.end)&&
      [-.5,0,.5].every(t=>{
        const section=body.at(d.x+t*w);
        return halfChord(section,d.z-h/2)>.02&&halfChord(section,d.z+h/2)>.02;
      })&&d.z-h/2<=floor.z+.76&&d.z-h/2>=floor.z-.02;
    if(!fits) warnings.push("Door "+(index+1)+" misses the deck or skin. Check X and Z or use Sill to deck.");
    if(c.doors.slice(0,index).some(other=>other.deck===d.deck&&(!other.side||!d.side||d.side===other.side)
      &&Math.abs(other.x-d.x)<(opening(other.type).w+w)/2&&Math.abs(other.z-d.z)<(opening(other.type).h+h)/2))
      warnings.push("Door "+(index+1)+" overlaps another opening.");
    for(const side of doorSides(d)) exits.push({...d,index,w,h,side,fits,center:s.y,y:s.y+side*halfChord(s,d.z)});
  }
  for(const [i,b] of c.blocks.entries()) {
    const floor=floors[b.deck],offsets=columns(b);
    let remaining=b.count,miss=0;
    for(let row=0;remaining>0;row++) {
      const x=b.start+b.pitch*row,mid=body.at(x);
      const samples=[body.at(x-.2),mid,body.at(x+.23)];
      for(let j=0;j<offsets.length&&remaining>0;j++,remaining--) {
        const y=mid.y+offsets[j];
        const fits=x-.20>=Math.max(body.a,floor.start)&&x+.23<=Math.min(body.b,floor.end)&&
          samples.every(s=>Math.abs(y-s.y)+b.width*.48<=Math.min(halfChord(s,floor.z),halfChord(s,floor.z+1.02))+.001);
        seats.push({x,y,z:floor.z,width:b.width,deck:b.deck,block:i,row,column:j,fits});
        if(!fits) miss++;
      }
    }
    if(miss) warnings.push("Block "+(i+1)+" has "+miss+" seats outside the usable cross section.");
    if(c.blocks.slice(0,i).some(other=>other.deck===b.deck&&Math.min(lastRow(other),lastRow(b))+.43>Math.max(other.start,b.start)&&
      Math.abs((b.offsetY??0)-(other.offsetY??0))<(cabinWidth(b)+cabinWidth(other))/2))
      warnings.push("Block "+(i+1)+" overlaps another seating block.");
    if(exits.some(e=>e.deck===b.deck&&e.x+e.w/2>b.start-.2&&e.x-e.w/2<lastRow(b)+.23))
      warnings.push("Check door clearance beside block "+(i+1)+".");
  }
  return {seats,exits,warnings,body,floors,ground};
}

// Pick the widest contiguous portion of a floor for a new layout. This is
// used only when creating parts, so edits never silently shift a block.
export function example(body:Body,floor:Floor,deck:number):Cabin {
  const a=Math.max(body.a,floor.start),b=Math.min(body.b,floor.end);
  if(b-a<3.6) throw Error("A longer deck is needed for the example cabin.");
  const samples=Array.from({length:121},(_,i)=>{
    const x=a+(b-a)*i/120,s=body.at(x);
    return {x,w:2*Math.min(halfChord(s,floor.z),halfChord(s,floor.z+1.02)),head:(s.mid??s.z)+s.h-floor.z};
  });
  const choices:[string,number][]=[["3+3",.46],["2+2",.45],["1+2",.43],["1+1",.4]];
  for(const [pattern,width] of choices) {
    const block:Block={deck,pattern,width,aisles:[.48],pitch:.79,count:1,start:0};
    for(const type of ["B","C","III"] as DoorType[]) {
      const {h,w}=opening(type);
      let start=0,lo=0,hi=-1;
      for(let i=0;i<samples.length;i++) {
        const s=samples[i];
        if(s.w<cabinWidth(block)+.04||s.head<h+.06) start=i+1;
        else if(i-start>hi-lo) {lo=start;hi=i;}
      }
      if(hi<lo||samples[hi].x-samples[lo].x<3.6) continue;
      const front=round(samples[lo].x+w/2+.03),aft=round(samples[hi].x-w/2-.03);
      const doors:Door[]=[front,aft].map(x=>({deck,x,z:floor.z+h/2,side:0,type}));
      const first=round(front+w/2+.55);
      const n=Math.min(36,1+Math.floor((aft-w/2-.55-first)/block.pitch));
      if(n<1) continue;
      const n1=n>5?Math.floor(n/2):n;
      const blocks=[{...block,start:first,count:n1*abreast(block)}];
      if(n1<n) blocks.push({...block,start:round(first+(n1+1)*block.pitch),count:(n-n1-1)*abreast(block)});
      return {doors,blocks,filled:true};
    }
  }
  throw Error("This deck has too little space for the example. Adjust the deck or add seats manually.");
}
