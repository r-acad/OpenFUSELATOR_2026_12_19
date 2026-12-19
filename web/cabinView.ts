import {type Scene,ShaderMaterial,Mesh,VertexData} from "./vendor/babylon.js";
import {halfChord} from "./airframe";
import {blockColor,type CabinTarget,type Plan,type Exit,type Seat} from "./cabin";
import {slideFor,type Pose} from "./passengers";
import {aftAssembly,cockpit,equipment,lining,rearDoor} from "./outfitView";

const vertexSource=`
  precision highp float;
  attribute vec3 position;
  attribute vec4 color;
  uniform mat4 worldViewProjection;
  varying vec4 paint;
  varying vec3 pos;
  void main() {
    pos=position;paint=color;
    gl_Position=worldViewProjection*vec4(position,1.);
  }`;
const fragmentSource=`
  precision highp float;
  varying vec4 paint;
  varying vec3 pos;
  uniform float clipX,deck,liner,roof;
  void main() {
    if(pos.x<clipX || (deck>=0. && abs(paint.w-deck)>.1)) discard;
    if(liner>.5 && pos.y>roof) discard;
    vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
    float light=.60+.46*abs(dot(n,normalize(vec3(-.25,.84,-.43))));
    float alpha=liner>1.5?(paint.r>.5?.61:.29):liner>.5?.24:1.;
    gl_FragColor=vec4(paint.rgb*light,alpha);
  }`;

// Positions are calculated in aircraft XYZ and packed in Babylon's XZY.
// The passenger batch reuses its index, color and vertex buffers each frame.
export class Batch {
  pos:number[]=[];col:number[]=[];idx:number[]=[];
  stream?:Float32Array;
  cursor=0;
  deck=0;
  vertex(x:number,y:number,z:number,rgb:number) {
    if(this.stream) {
      this.stream[this.cursor++]=x;this.stream[this.cursor++]=z;this.stream[this.cursor++]=y;
    } else {
      this.pos.push(x,z,y);
      this.col.push((rgb>>16)/255,((rgb>>8)&255)/255,(rgb&255)/255,this.deck);
    }
  }
  quad(a:number,b:number,c:number,d:number) {this.idx.push(a,b,c,a,c,d);}
  box(x:number,y:number,z:number,length:number,width:number,height:number,color:number,lean=0) {
    const n=this.pos.length/3;
    for(const k of [-1,1]) for(const j of [-1,1]) for(const i of [-1,1])
      this.vertex(x+i*length/2+lean*k,y+j*width/2,z+k*height/2,color);
    this.quad(n,n+1,n+3,n+2);this.quad(n+4,n+6,n+7,n+5);
    this.quad(n,n+4,n+5,n+1);this.quad(n+2,n+3,n+7,n+6);
    this.quad(n,n+2,n+6,n+4);this.quad(n+1,n+5,n+7,n+3);
  }
  mesh(scene:Scene,name:string,mat:ShaderMaterial,dynamic=false) {
    if(!this.pos.length) return;
    const m=new Mesh(name,scene),v=new VertexData();
    v.positions=new Float32Array(this.pos);v.colors=new Float32Array(this.col);v.indices=this.idx;
    v.applyToMesh(m,dynamic);m.material=mat;m.isPickable=false;
    if(dynamic) {this.stream=v.positions;m.alwaysSelectAsActiveMesh=true;}
    this.pos=[];this.col=[];this.idx=[];
    return m;
  }
}
function chair(q:Batch,s:Seat,chosen:boolean) {
  const {x,y,z,width}=s;
  q.deck=s.deck;
  const color=blockColor(s.block);
  const fabric=s.fits&&!s.clash?color:0xe66662;
  q.box(x,y,z+.2,.19,width*.5,.4,0x414f68);
  q.box(x,y,z+.425,.41,width*.91,.105,fabric);
  q.box(x+.186,y,z+.76,.084,width*.92,.66,fabric,.027);
  q.box(x+.194,y,z+1.025,.116,width*.7,.135,chosen&&s.fits&&!s.clash?0xf2f9ff:color,.008);
  q.box(x+.02,y-width*.45,z+.62,.33,.027,.04,0x92abbe);
}

function portal(q:Batch,p:Plan,e:Exit,selected:boolean) {
  q.deck=e.deck;
  const color=!e.fits?0xff565d:selected?0xffed91:0xff9c49;
  // A rounded rim sampled on the two signed half-chords of the skin.
  const base=q.pos.length/3;
  const steps=10,cornerSteps=5;
  for(let corner=0;corner<4;corner++) {
    for(let i=0;i<steps+cornerSteps;i++) {
      for(const inset of [-.025,.035]) {
        const w=e.w/2-inset,h=e.h/2-inset,r=.10-inset;
        const t=Math.min(1,i/cornerSteps),a=(corner+t)*Math.PI/2;
        const dx=(corner===0||corner===3?1:-1)*(w-r),dz=(corner<2?1:-1)*(h-r);
        const along=Math.max(0,i-cornerSteps)/steps;
        const x=e.x+dx*(corner%2?1:1-2*along)+r*Math.cos(a);
        const z=e.z+dz*(corner%2?1-2*along:1)+r*Math.sin(a);
        const s=p.body.at(x);
        q.vertex(x,s.y+e.side*(halfChord(s,z)+.024),z,color);
      }
    }
  }
  const stop=q.pos.length/3;
  for(let i=base;i<stop;i+=2) {
    const j=i+2===stop?base:i+2;
    q.quad(i,i+1,j+1,j);
  }
}

function slide(q:Batch,p:Plan,e:Exit) {
  const ramp=slideFor(p,e);if(!ramp) return;
  const {x,y,z,endY,ground,w}=ramp;
  q.deck=e.deck;
  function slab(a:number,b:number,y0:number,z0:number,y1:number,z1:number,thick:number,rgb:number) {
    const n=q.pos.length/3;
    for(const [v,h] of [[y0,z0],[y1,z1]]) for(const x0 of [a,b]) for(const u of [h-thick,h]) q.vertex(x0,v,u,rgb);
    for(const [i,j] of [[0,1],[1,3],[3,2],[2,0]]) q.quad(n+i,n+j,n+j+4,n+i+4);
    q.quad(n,n+1,n+3,n+2);q.quad(n+4,n+6,n+7,n+5);
  }
  slab(x-w/2,x+w/2,ramp.sillY,z,y,z,.16,0xffc526);
  slab(x-w/2,x+w/2,y,z,endY,ground,.17,0xffdf26);
  for(const sign of [-1,1]) {
    const u=x+sign*w/2;
    slab(u-.08,u+.08,y,z+.17,endY,ground+.12,.29,0xffb908);
  }
}
const cloth=[0xff815c,0x44d9c4,0xffcb59,0x9497ff,0xe778ad,0x65bbff,0x9fe879];
const skin=[0xf6c29d,0xc0815b,0x975e49,0xffd5aa,0xd19a75];
const ringX=[1,.5,-.5,-1,-.5,.5],ringY=[0,.866,.866,0,-.866,-.866];
// Each segment is a tapered hexagonal cylinder in a local sagittal plane.
// The head uses three latitude rings. All passengers share a single draw.
function passenger(q:Batch,pose:Pose,s:Seat,id:number) {
  if(q.stream&&pose.out) {
    q.stream.fill(0,q.cursor,q.cursor+personFloats);
    q.cursor+=personFloats;return;
  }
  q.deck=s.deck;
  const {standing:u,stride:g,duck}=pose;
  const ca=Math.cos(pose.angle),sa=Math.sin(pose.angle),shirt=cloth[(id*3+s.row)%cloth.length],face=skin[(id*7+s.column)%skin.length];
  const sliding=pose.sliding,slope=pose.slope??0;
  const hip=sliding?.115:.51+.39*u+.035*Math.abs(g)-duck*.47;
  const torso=.57-duck*.31,lean=sliding?-.11:.04+u*.06+duck*.13;
  const point=(x:number,y:number,z:number,c:number)=>q.vertex(pose.x+ca*x-sa*y,pose.y+sa*x+ca*y,pose.z+z,c);
  function circle(x:number,y:number,z:number,a:number,b:number,r:number,width:number,c:number) {
    for(let i=0;i<6;i++) point(x+r*a*ringX[i],y+width*ringY[i],z+r*b*ringX[i],c);
  }
  function join(n:number) {
    if(q.stream) return;
    for(let i=0;i<6;i++) {const j=(i+1)%6;q.quad(n+i,n+j,n+j+6,n+i+6);}
  }
  function tube(x:number,z:number,xx:number,zz:number,y:number,r:number,r2:number,c:number,wide=1) {
    const length=Math.hypot(xx-x,zz-z)||1,a=(zz-z)/length,b=(x-xx)/length,n=q.pos.length/3;
    circle(x,y,z,a,b,r,r*wide,c);circle(xx,y,zz,a,b,r2,r2*wide,c);join(n);
    if(!q.stream) for(let j=1;j<5;j++) q.idx.push(n,n+j,n+j+1,n+6,n+j+7,n+j+6);
  }
  tube(0,hip-.035,lean,hip+torso,0,.113,.124,shirt,1.34);
  const head=hip+torso+.128-duck*.12;
  const n=q.pos.length/3;
  circle(lean+.016,0,head-.146,1,0,.073,.073,face);
  circle(lean+.019,0,head,1,0,.117,.11,face);
  circle(lean+.016,0,head+.121,1,0,.064,.06,face);
  join(n);join(n+6);
  if(!q.stream) for(let j=1;j<5;j++) q.idx.push(n+12,n+12+j,n+13+j);
  for(const sign of [-1,1]) {
    const swing=sign*g;
    const ky=.081*sign,ay=sign*Math.min(.188,s.width*.405);
    const knee=.36*(1-u)+.06*u+.21*swing+.12*duck;
    const kneeZ=sliding?hip-knee*slope+.07:hip-(.04+.39*u)+.115*Math.max(0,swing)+duck*.14;
    const foot=sliding?.76:.37*(1-u)+.36*swing-.06*u,footZ=sliding?Math.max(.07-foot*slope,(pose.ground??pose.z)-pose.z+.055):.065+.19*Math.max(0,-swing);
    tube(0,hip,knee,kneeZ,ky,.083,.073,0x35415c);
    tube(knee,kneeZ,foot,footZ,ky,.072,.052,0x263044);
    const elbow=sliding?.15:lean+.055*(1-u)-.21*swing;
    tube(lean,hip+torso-.05,elbow,hip+torso-.30,ay,.064,.049,shirt);
    tube(elbow,hip+torso-.30,elbow+.21,hip+torso-.36-.14*swing,ay,.049,.043,face);
  }
}
const personFloats=(9*12+18)*3;

export function cabinView(scene:Scene) {
  const mat=new ShaderMaterial("Cabin colors",scene,{vertexSource,fragmentSource},{
    attributes:["position","color"],uniforms:["worldViewProjection","deck","clipX","liner","roof"]
  });
  mat.backFaceCulling=false;mat.setFloat("deck",-1).setFloat("clipX",-1e6).setFloat("liner",0).setFloat("roof",1e6);
  const shell=new ShaderMaterial("Inner hull",scene,{vertexSource,fragmentSource},{
    attributes:["position","color"],uniforms:["worldViewProjection","deck","clipX","liner","roof"],needAlphaBlending:true
  });
  shell.backFaceCulling=false;shell.disableDepthWrite=true;
  shell.setFloat("deck",-1).setFloat("clipX",-1e6).setFloat("liner",1).setFloat("roof",1e6);
  const glass=new ShaderMaterial("Windshield and frame",scene,{vertexSource,fragmentSource},{
    attributes:["position","color"],uniforms:["worldViewProjection","deck","clipX","liner","roof"],needAlphaBlending:true
  });
  glass.backFaceCulling=false;glass.disableDepthWrite=true;
  glass.setFloat("deck",-1).setFloat("clipX",-1e6).setFloat("liner",2).setFloat("roof",1e6);
  let liner:Mesh|undefined,windows:Mesh|undefined;
  let aftMesh:Mesh|undefined,fixed:Mesh|undefined,people:Mesh|undefined,batch=new Batch(),plan:Plan|undefined;
  const items:{start:number;end:number;index:number}[]=[];
  let seatFaces=0,personFaces=0;
  // Faces in each batch follow the same order as the plan. Keep a single
  // draw call for every seat and still identify the block under the pointer.
  function pick(x:number,y:number,deck:number) {
    if(!visible||!plan)return;
    const hit=scene.pick(x,y,m=>m===fixed||m===people);
    if(!hit?.pickedPoint||hit.faceId<0)return;
    const face=hit.faceId,unit=hit.pickedMesh===people?personFaces:seatFaces;
    const s=unit?plan.seats[Math.floor(face/unit)]:undefined;
    let target:CabinTarget|undefined;
    if(s&&s.deck===deck)target={kind:"block",index:s.block};
    else if(hit.pickedMesh===fixed){
      const item=items.find(r=>face>=r.start&&face<r.end);
      if(item&&plan.fit?.loads[item.index].deck===deck)target={kind:"service",index:item.index};
    }
    if(target)return {target,point:hit.pickedPoint};
  }
  let visible=true;
  function show(value:boolean) {
    visible=value;aftMesh?.setEnabled(visible);fixed?.setEnabled(visible);people?.setEnabled(visible);liner?.setEnabled(visible);windows?.setEnabled(visible);
  }
  function set(p:Plan,poses:Pose[],door:number,block:number) {
    fixed?.dispose();people?.dispose();people=undefined;
    if(!p.liner||!p.fit||p.body!==plan?.body||p.fit.offset!==plan?.fit?.offset) {
      liner?.dispose();liner=undefined;
    }
    if(!liner&&p.liner&&p.fit&&p.fit.offset>0) {
      const sheet=new Batch();lining(sheet,p.body,p.fit.offset);liner=sheet.mesh(scene,"Interior hull",shell);
    }
    plan=p;
    const q=new Batch();
    p.seats.forEach(s=>chair(q,s,s.block===block));
    seatFaces=p.seats.length?q.idx.length/(3*p.seats.length):0;
    p.exits.forEach(e=>portal(q,p,e,e.index===door));
    if(p.slides) p.exits.forEach(e=>slide(q,p,e));
    items.length=0;
    p.fit?.loads.forEach((l,i)=>{
      const start=q.idx.length/3;
      equipment(q,l,i===p.selectedLoad);
      if(l.kind==="Toilet"||l.kind==="Galley")items.push({start,end:q.idx.length/3,index:i});
    });
    p.fit?.doors.forEach((d,i)=>{
      if(!d.side) rearDoor(q,d,i===p.selectedHatch);
      else portal(q,p,{...d,z:d.z+d.h/2,index:i,fits:!d.issues.length,side:d.side,type:"A"},i===p.selectedHatch);
    });
    const glazing=new Batch();
    p.fit?.stations.forEach(s=>cockpit(q,s,glazing));
    windows?.dispose();windows=glazing.mesh(scene,"Windshields",glass);
    if(windows) windows.alphaIndex=1;

    setAft(p.aft);
    fixed=q.mesh(scene,"Seats and doors",mat);
    batch=new Batch();
    poses.forEach((v,i)=>{
      passenger(batch,v,p.seats[i],i);
      if(v.out) batch.pos.fill(0,batch.pos.length-personFloats);
    });
    personFaces=poses.length?batch.idx.length/(3*poses.length):0;
    people=batch.mesh(scene,"Passengers",mat,true);
    show(visible);
  }
  function setAft(aft:Plan["aft"]) {
    aftMesh?.dispose();aftMesh=undefined;
    if(!aft)return;
    const q=new Batch();
    aftAssembly(q,aft);
    aftMesh=q.mesh(scene,"Aft ramp and door",mat);
    aftMesh?.setEnabled(visible);
  }
  function animate(poses:Pose[]) {
    const stream=batch.stream;
    if(!people||!stream||!plan) return;
    batch.cursor=0;
    for(let i=0;i<poses.length;i++) {
      passenger(batch,poses[i],plan.seats[i],i);
    }
    people.updateVerticesData("position",stream,false,false);
  }
  return {set,setAft,animate,show,pick,clip:(x:number)=>{for(const m of [mat,shell,glass]) m.setFloat("clipX",x);},
    focus:(n:number,z=1e6)=>{mat.setFloat("deck",n);shell.setFloat("roof",z);glass.setFloat("deck",n).setFloat("roof",z);}};
}
