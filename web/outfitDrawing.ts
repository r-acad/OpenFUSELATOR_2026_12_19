import {byId,resize} from "./model";
import {below,halfChord,halfHeight,linerRing,ring,type Layout,type Point3} from "./airframe";
import {isUnit,ramp,type Load} from "./outfit";
import {limitsAt} from "./sight";
import type {Plan} from "./cabin";
import type {DrawStructure} from "./layout";

const tone=(l:Load)=>l.issues.length?"#ff686e":isUnit(l.kind)?"#55cadb":l.kind==="Toilet"?"#caa4ff":"#ffba61";
export function sectionView(p:Plan,layout:Layout,x:number,index:number,deck:number) {
  const {c,w,h}=resize(byId("loadSection"));
  if(!w||!h||!p.fit) return;
  const s=p.body.at(x),loads=p.fit.loads.filter(l=>Math.abs(l.x-x)<=l.l/2+.0001);
  const pts=loads.flatMap(l=>l.profile);
  const k=Math.min((w-26)/(2*Math.max(s.w,.2,...pts.map(([y])=>Math.abs(y-s.y)))),
    (h-16)/(2*Math.max(s.h,.2,...pts.map(([,z])=>Math.abs(z-(s.mid??s.z))))));
  const X=(y:number)=>w/2+(y-s.y)*k,Y=(z:number)=>h/2-(z-(s.mid??s.z))*k;
  function outline(arr:Point3[]) {
    arr.forEach(([,y,z],i)=>i?c.lineTo(X(y),Y(z)):c.moveTo(X(y),Y(z)));c.closePath();
  }
  c.strokeStyle="#263443";c.lineWidth=1;
  for(let i=-6;i<=6;i++) {
    c.beginPath();c.moveTo(X(s.y+i*.5),0);c.lineTo(X(s.y+i*.5),h);
    c.moveTo(0,Y(s.z+i*.5));c.lineTo(w,Y(s.z+i*.5));c.stroke();
  }
  c.beginPath();outline(ring(s));c.strokeStyle="#c7d7e5";c.stroke();
  for(const f of layout.frames) if(Math.abs(x-f.x)<.005) {
    c.beginPath();outline(ring(s));outline(ring(s,f.height));c.fillStyle="#ffa450aa";c.fill("evenodd");
  }
  c.beginPath();outline(linerRing(s,p.fit.offset));c.setLineDash([3,3]);c.strokeStyle="#69dcdc";c.stroke();c.setLineDash([]);
  for(const f of layout.floors) if(x>=f.start&&x<=f.end) {
    for(const z of f.thickness?[f.z,below(f)]:[f.z]) {
      const r=halfChord(s,z);
      c.beginPath();c.moveTo(X(s.y-r),Y(z));c.lineTo(X(s.y+r),Y(z));c.strokeStyle=f===layout.floors[deck]?"#51ef85":"#4cded2";c.lineWidth=z===f.z?2:1;c.stroke();
    }
  }
  for(const seat of p.seats) if(Math.abs(seat.x-x)<.25) {
    c.fillStyle=seat.fits&&!seat.clash?"#6298df88":"#ff706c";
    c.fillRect(X(seat.y-seat.width*.43),Y(seat.z+1.09),k*seat.width*.86,k*.7);
  }
  for(const l of loads) {
    c.beginPath();outline(l.profile.map(([y,z])=>[x,y,z]));
    c.fillStyle=tone(l)+"55";c.fill();c.strokeStyle=tone(l);c.lineWidth=l===p.fit.loads[index]?2:1;c.stroke();
    c.textAlign="center";c.fillStyle="#ebf6ff";c.font="10px Plex,monospace";
    c.fillText(l.kind,X((l.left+l.right)/2),Y(l.z+l.h*.55)+3,k*l.w-.5);
  }
  c.textAlign="left";c.fillStyle="#99adc4";c.font="10px Plex,monospace";c.fillText("YZ",9,15);
}
export function sightDiagram() {
  const {c,w,h}=resize(byId("sightDiagram"));
  if(!w||!h) return;
  const X=(a:number)=>25+(a+120)/140*(w-38),Y=(v:number)=>10+(40-v)/72*(h-33);
  for(const [a,b,color] of [[-120,-40,"#447ca4"],[-40,20,"#46bdd8"]] as const) {
    c.beginPath();
    for(let i=a;i<=b;i++) c.lineTo(X(i),Y(limitsAt(i).up));
    for(let i=b;i>=a;i--) c.lineTo(X(i),Y(-limitsAt(i).down));
    c.closePath();c.fillStyle=color+"77";c.strokeStyle=color;c.fill();c.stroke();
  }
  c.fillStyle="#adc4df";c.font="10px Plex,monospace";c.strokeStyle="#879cb688";
  c.beginPath();c.moveTo(X(0),7);c.lineTo(X(0),h-19);c.moveTo(22,Y(0));c.lineTo(w-7,Y(0));c.stroke();
  c.fillText("+35",2,Y(35)+2);c.fillText("−27",2,Y(-27)+3);
  c.fillText("120° out",X(-120),h-7);c.fillText("40°",X(-40)-8,h-7);c.fillText("20° in",w-43,h-7);
  c.fillStyle="#f1fbff";c.fillText("SIDE",X(-92),Y(5));c.fillText("FRONT",X(-31),Y(5));
}

export function drawOutfit(p:Plan,active:boolean,deck:number,load:number,hatch:number,showHull:boolean,
  ...[c,side,X,Y]:Parameters<DrawStructure>) {
  const report=p.fit;
  if(!report) return;
  c.save();
  c.font="10px Plex,monospace";c.textAlign="center";c.textBaseline="middle";
  const V=(q:Point3)=>Y(q[side?2:1]);
  if(showHull&&report.offset>0) {
    c.setLineDash([4,3]);c.strokeStyle="#76f1ed";c.lineWidth=1;
    for(const k of [-1,1]) {
      c.beginPath();
      for(let j=0;j<=140;j++) {
        const s=p.body.at(p.body.a+(p.body.b-p.body.a)*j/140);
        c.lineTo(X(s.x),Y((side?s.z:s.y)+k*Math.max(0,(side?halfHeight(s,k>0):s.w)-report.offset)));
      }
      c.stroke();
    }
    c.setLineDash([]);
  }
  function rect(a:number,b:number,u:number,v:number,color:string,chosen:boolean,title:string) {
    const x=X(a),y=Y(v),w=X(b)-x,h=Y(u)-y;
    c.lineWidth=chosen?2:1.2;c.fillStyle=color+(chosen?"85":"55");c.strokeStyle=chosen?"#ffe990":color;
    c.fillRect(x,y,w,h);c.strokeRect(x,y,w,h);
    if(active&&w>15&&Math.abs(h)>10) {c.fillStyle="#f5fbff";c.fillText(title,x+w/2,y+h/2,w-3);}
  }
  for(const [i,l] of report.loads.entries()) {
    if(active&&l.deck!==deck) continue;
    rect(l.x-l.l/2,l.x+l.l/2,side?l.z:l.left,side?l.z+l.h:l.right,tone(l),i===load,l.kind);
  }
  for(const [i,d] of report.doors.entries()) {
    if(active&&d.deck!==deck) continue;
    const color=d.issues.length?"#ff6565":"#ffc274";
    if(d.side) rect(d.x-d.w/2,d.x+d.w/2,side?d.z:d.y-.06,side?d.z+d.h:d.y+.06,color,i===hatch,"C"+(i+1));
    else {
      const r=ramp(d);
      if(!side) rect(d.x,d.open?r.end:d.x+.07,d.y-d.w/2,d.y+d.w/2,color,i===hatch,"RAMP");
      else {
        c.strokeStyle=color;c.lineWidth=i===hatch?3:2;c.beginPath();
        if(d.open) c.moveTo(X(r.end),Y(r.tip));
        c.lineTo(X(d.x),Y(d.z));c.lineTo(X(d.x),Y(d.z+d.h));
        if(d.open) c.lineTo(X(r.upper),Y(r.top));
        c.stroke();
      }
    }
  }
  for(const station of report.stations) {
    if(active&&station.deck!==deck) continue;
    const [x,y,z]=station.seat,e=station.eye;
    const {seatLength:l,seatWidth:w,cushion:h,torso:[tx,ty,tz],scale}=station;
    rect(x-l/2,x+l/2,side?z:y-w/2,side?z+h:y+w/2,"#6998bd",false,"");
    c.save();c.lineCap="round";c.strokeStyle="#71bdd6b0";c.lineWidth=Math.max(2,.24*scale*Math.abs(X(1)-X(0)));
    c.beginPath();c.moveTo(X(x),Y(side?z+h+.07*scale:y));c.lineTo(X(tx),Y(side?tz+.10*scale:ty));c.stroke();
    c.fillStyle="#fac698";c.beginPath();c.arc(X(e[0]+.107*scale),Y(side?e[2]-.018*scale:e[1]),Math.max(2,.115*scale*Math.abs(X(1)-X(0))),0,2*Math.PI);c.fill();c.restore();
    for(const patch of [station.front,station.side]) {
      if(!patch) continue;
      const g=patch.grid;
      const outline=[...g[0],...g.map(row=>row.at(-1)!),...g.at(-1)!.slice().reverse(),...g.map(row=>row[0]).reverse()];
      c.beginPath();for(const a of outline) c.lineTo(X(a[0]),V(a));
      c.closePath();c.lineWidth=1;c.strokeStyle="#70ddff99";c.fillStyle="#36bdef40";c.fill();c.stroke();
      if(active) {
        c.strokeStyle="#ffc15baa";c.beginPath();
        for(const row of [g[0],g.at(-1)!]) for(const a of [row[0],row.at(-1)!]) {
          c.moveTo(X(e[0]),V(e));c.lineTo(X(a[0]),V(a));
        }
        c.stroke();
      }
    }
    c.beginPath();c.arc(X(e[0]),V(e),3.5,0,Math.PI*2);c.fillStyle="#ffe087";c.fill();
  }
  c.restore();
}
