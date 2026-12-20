import "./profiles.js";
import {assert} from "./assert.js";
import {encode,decode} from "../web/vendor/msgpack.js";
import {NullEngine,Scene} from "../web/vendor/babylon.js";
import {initial,alignPoints,validMotion,removePoint,canX,canY} from "../web/model";
import {bodyOf,ring,readLayout,structure,halfChord,interiorObj,dome,inscribed,inside,linerRing} from "../web/airframe";
import {preset,evaluator,combLength,constrain,rateGap,moveClosedTip} from "../web/profiles";
import {defaultAft,surfaceTriangles,cutPanels,panelsFor,snapHinges,area,splitZ,rotate,assemblyObj} from "../web/aft";
import {opening,columns,example,readCabin,plan,validateBlock,cabinWidth,suggestBlock,suggestDoor,blockColor,limits as cabinLimits} from "../web/cabin";
import {routePassengers,pose,seated} from "../web/passengers";
import {cabinView} from "../web/cabinView";
import {panicSound} from "../web/panic";
import {emptyOutfit,createItem,inspectFit,readOutfit,loadOf,units,ramp} from "../web/outfit";
import {limitsAt,windshield} from "../web/sight";
import {fluid,edges,sectionEdges,sectionPolygons,outline,boxBounds,defaults,meshSettings} from "../web/flow";
import {variable} from "../web/cfdView";
import {defaultWings,readWings,wingData} from "../web/wings";
import {surfaceFlow,wallOwners} from "../web/streamlines";
import {layers} from "../web/renderLayers";
import {readModel,readReference} from "../web/reference";
import {placement,cutOBJ} from "../web/referenceGeometry";
import {drawingSVG} from "../web/technical";
import {changeLength} from "../web/length";
import {moveEnd,setNose,curvatureRate} from "../web/profiles";
import {readSpheres,instances} from "../web/payload";
import {setProjection} from "../web/projection";
import {planeZ,readTailstrike} from "../web/tailstrike";
import {ArcRotateCamera,Vector3} from "../web/vendor/babylon.js";

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-5,`${x} differs from ${y}`);
const ev=evaluator(preset("transport"));
{
  const gear=readTailstrike({enabled:true,x:21.3,y:-1.7,z:-3.6,pitch:10,bank:7,bankPitch:12});
  const rad=Math.PI/180;
  for(const rotated of [false,true])near(planeZ(gear,rotated,gear.x,gear.y),gear.z);
  near(planeZ(gear,false,gear.x+10,5),gear.z+10*Math.tan(10*rad));
  near(planeZ(gear,true,gear.x+10,gear.y+3),gear.z+10*Math.tan(12*rad)+3*Math.tan(7*rad)/Math.cos(12*rad));
  near(planeZ({...gear,bank:-7},true,27,gear.y-1),planeZ(gear,true,27,gear.y+1));
  assert.throws(()=>readTailstrike({...gear,bank:90}));
  assert.throws(()=>readTailstrike({...gear,pitch:NaN}));
}
{
  const centre={x:12,y:0,z:.9,r:.12,symmetric:true};
  const points=readSpheres([centre,{...centre,y:-1.3},{x:7,y:.5,z:.3,r:.08}]);
  const drawn=instances(points);
  assert.deepEqual(drawn.map(p=>[p.index,p.y,p.mirror]),[[0,0,false],[1,-1.3,false],[1,1.3,true],[2,.5,false]]);
  assert.equal(points.length,3);
  assert.throws(()=>readSpheres([{...centre,symmetric:1}]));
  const engine=new NullEngine(),scene=new Scene(engine),origin=new Vector3(15,1,0);
  const c=new ArcRotateCamera("switch",-Math.PI/2,Math.PI/2,10,Vector3.Zero(),scene);
  setProjection(c,origin,30,20,2,1,true,32);
  assert.equal(c.mode,1);
  near(c.orthoRight-c.orthoLeft,30);
  near(c.orthoTop-c.orthoBottom,20);
  setProjection(c,origin,30,20,2,1,false,32);
  assert.equal(c.mode,0);
  near(2*c.radius*Math.tan(c.fov/2),20);
  near(c.target.x,17);near(c.target.y,2);
  setProjection(c,origin,30,20,2,1,true,32);
  near(c.target.x,15);near(c.target.y,1);
  scene.dispose();engine.dispose();
  console.log("Passed payload reflection and matched camera scale checks.");
}
{
  const d=preset("transport");
  setNose(d,false,1/.65,3);setNose(d,true,1/.85,3);
  const e=evaluator(d);
  for(const [key,angle,k] of [["crown",90,-1/.65],["keel",-90,1/.65],["width",90,-1/.85]]){
    const span=e.curves[key].spans[0];
    near(span.at(0).angle,angle);near(span.at(0).k,k);
    near(curvatureRate(span.poles,false),0);
  }
  d.baseHeight=.35;d.baseWidth=.32;
  moveEnd(d,"keel",false,41,1);
  moveEnd(d,"width",false,42,1.2);
  for(const key of ["crown","keel","width"])near(d[key].at(-1).x,42);
  near(d.width.at(-1).y,.16);near(d.crown.at(-1).y,1.35);
  const layout={floors:[{start:4,end:29,z:0}],frames:[{x:14,height:.1}],bulkhead:{x:30,rise:1}};
  const cabin={doors:[],blocks:[{start:9,width:.45,aisles:[.45],pattern:"2+2",pitch:1,count:39,deck:0}],filled:false};
  const source={profile:preset("transport"),layout,cabin,design:initial(),outfit:emptyOutfit()};
  const long=changeLength(source,{x:12,delta:3,carry:true});
  const restored=changeLength(long,{x:12,delta:-3,carry:true});
  near(long.layout.floors[0].end,32);near(long.layout.frames[0].x,17);
  near(long.layout.bulkhead.x,33);near(long.cabin.blocks[1].start,15);near(long.cabin.blocks[1].count,27);
  near(restored.layout.floors[0].end,29);near(restored.layout.frames[0].x,14);
  const shorten=changeLength(source,{x:12,delta:-3,carry:true});
  assert.equal(shorten.layout.frames.length,0);near(shorten.cabin.blocks[1].count,15);
  assert.equal(source.layout.frames.length,1);near(source.layout.floors[0].end,29);
  assert.throws(()=>changeLength(source,{x:38,delta:3,carry:true}));
  const stretched=evaluator(long.profile),original=evaluator(restored.profile);
  for(const x of [0,.5,2,8,11,12,16,19,21,30,37.6]){
    for(const k of ["h","w","z","nUpper","nLower","nWidth"]){
      near(stretched.dimensions(x>12?x+3:x)[k],ev.dimensions(x)[k]);
      near(original.dimensions(x)[k],ev.dimensions(x)[k]);
      near(stretched.dimensions(13.5)[k],ev.dimensions(12)[k]);
    }
  }
  for(const profile of [d,long.profile,restored.profile,shorten.profile,
    changeLength(source,{x:3,delta:1,carry:false}).profile]){
    const r=await fetch("/api/preview",{method:"POST",headers:{"Content-Type":"application/msgpack"},body:encode(profile)});
    const surface=decode(new Uint8Array(await r.arrayBuffer()));
    assert.equal(r.status,200,surface.error);
    near(surface.length,profile.width.at(-1).x);
    assert.ok(surface.positions.every(Number.isFinite));
  }
  for(const [op,profile] of [["step",long.profile],["mesh",shorten.profile]]){
    const r=await fetch("/api/"+op,{method:"POST",headers:{"Content-Type":"application/msgpack"},
      body:encode({...profile,domain:"surface",size:.55})});
    const output=decode(new Uint8Array(await r.arrayBuffer()));
    assert.equal(r.status,200,output.error);
    assert.ok(output.file.length>10000);
  }
  console.log("Passed nose G3, base locks, insert, remove, OCC preview, STEP and surface meshing.");
}
{
  const d=preset("transport"),p=d.maxWidth.find(p=>p.x===18.8);
  d.autoWidth=false;p.y=.55;
  const body=bodyOf({profile:d,design:initial()}),s=body.at(p.x),section=evaluator(d).section(p.x);
  near(s.w,1.98);near(s.z,.55);near(s.up,1.5);near(s.down,2.5);
  near(halfChord(s,.55),1.98);near(halfChord(s,2.05),0);near(halfChord(s,-1.95),0);
  near(ring(s)[32][2],2.05);near(ring(s)[96][2],-1.95);
  near(section.ring[0].y,.55);near(section.ring[48].y,2.05);near(section.ring[144].y,-1.95);
  assert.ok(inside(s,0,-1.90)&&!inside(s,0,2.06));
  assert.ok(inscribed(s)<=1.5);
  const cap=dome(body,{x:p.x,clearance:.1,rise:.5});
  near(cap.at(p.x)[32][2],s.z+cap.radius);
  p.y=5;
  assert.ok(evaluator(d).dimensions(p.x).limited);
  console.log("Passed maximum breadth, asymmetric sections and clearance checks.");
}
{
  const shape=preset("transport"),p=shape.crown[2];
  Object.assign(p,{continuity:3,adapt:"left",tanL:12,curvL:.1,tanR:0,curvR:0});
  assert.deepEqual(constrain(shape.crown),[]);
  near(rateGap(shape.crown,2),0);
  for(const s of evaluator(shape).curves.crown.spans[2].samples) near(s.y,p.y);
  Object.assign(p,{adapt:"right",tanL:7,curvL:.04});
  constrain(shape.crown);
  near(p.tanR,7);near(p.curvR,.04);near(rateGap(shape.crown,2),0);
}
{
  const pts=preset("transport").crown;
  pts[0].motion=pts[1].motion="next";pts[3].motion="previous";
  pts[2].y=1.55;constrain(pts);
  for(const p of pts.slice(0,4)) near(p.y,1.55);
  assert.ok(!validMotion(pts,0,"previous")&&!validMotion(pts,2,"next"));
  assert.ok(canX("next")&&!canY("previous"));
  pts[1].motion="free";pts[2].y+=.4;constrain(pts);
  near(pts[0].y,1.55);near(pts[3].y,1.95);
  removePoint(pts,2);assert.equal(pts[2].motion,"free");
  const circular=initial().points;
  Object.assign(circular[1],{motion:"next",alignAxis:"z",alignSign:-1});
  Object.assign(circular[2],{motion:"next",alignAxis:"y",alignSign:1});
  alignPoints(circular);
  near(circular[1].z-circular[1].r,circular[2].z-circular[2].r);
  near(circular[2].y+circular[2].r,circular[3].y+circular[3].r);
  const decks=[{start:0,end:10,z:-.5}];
  assert.deepEqual(readLayout({decks,frames:[],bulkhead:null}).floors,decks);
  console.log("Passed neighbour links, release, cyclic link prevention and deck import checks.");
}
for(const density of [8,16,32,64,128]) {
  const teeth=ev.curves.crown.spans[0].teeth(density);
  assert.equal(teeth.length,density+1);near(teeth[0].x,0);near(teeth.at(-1).x,1.8);
}
near(combLength(0,2,true),0);
near(combLength(-.01,2,true),-2*Math.log10(2));
near(combLength(.04,1.5,false),.06);
assert.ok(combLength(.01,1,true)>combLength(.01,1,false));
const engine=new NullEngine(),scene=new Scene(engine),render=layers(scene);
for(const profile of ["transport","bizjet","cargo",null]) {
  const body=bodyOf({profile:profile?preset(profile):null,design:initial()});
  const x=body.b/2,s=body.at(x);
  const design={floors:[{start:0,end:body.b,z:s.z},{start:x/2,end:x*1.5,z:s.z-s.h/3}],
    frames:[{x,height:.12}],bulkhead:{x:.8*body.b,rise:.05*body.b}};
  const layout=readLayout(JSON.parse(JSON.stringify(design)));
  assert.deepEqual(design,layout);
  near(halfChord(s,s.z),s.w);
  near(halfChord(s,s.z+s.h),0);
  near(halfChord(s,s.z-s.h-.01),0);
  const outer=ring(s),inner=ring(s,.12);
  for(let i=0;i<outer.length;i++) near(Math.hypot(outer[i][1]-inner[i][1],outer[i][2]-inner[i][2]),.12);
  const parts=structure(body,layout);
  const withBeam=structure(body,{...layout,floors:[{...layout.floors[0],thickness:.22}]});
  const under=withBeam.find(s=>s.under);
  assert.match(interiorObj(withBeam),/deck_1_underside/);
  for(const [x,y,z] of under.traces.flat()) {
    near(z,s.z-.22);
    const row=body.at(x);near(Math.abs(y-row.y),halfChord(row,z));
  }
  assert.equal(parts.length,4);
  const obj=interiorObj(parts).trim().split("\n");
  assert.equal(obj.filter(row=>row.startsWith("o ")).length,4);
  const verts=obj.filter(row=>row.startsWith("v ")).length;
  const faces=obj.filter(row=>row.startsWith("f "));
  assert.equal(faces.length,parts.reduce((sum,p)=>sum+p.indices.length/3,0));
  assert.ok(faces.every(line=>line.split(" ").slice(1).every(i=>Number(i)>0&&Number(i)<=verts)));
  for(const part of parts) {
    assert.ok(part.positions.length>0&&part.positions.every(Number.isFinite));
    assert.ok(part.indices.length>0&&part.indices.every(i=>i>=0&&i<part.positions.length/3));
    if(part.kind==="floor") for(const [x,y,z] of part.traces.flat()) {
      const row=body.at(x);
      near(Math.abs(y-row.y),halfChord(row,z));
      near(z,layout.floors[part.index].z);
    }
  }
  const cap=dome(body,layout.bulkhead);
  near(parts.at(-1).traces[0].at(-1)[0],layout.bulkhead.x+cap.depth);
  assert.ok(cap.depth<=cap.radius);
  layout.bulkhead.clearance=.05;
  layout.bulkhead.rise=10;
  const hemisphere=dome(body,layout.bulkhead);
  near(hemisphere.radius,inscribed(hemisphere.s)-.05);
  near(hemisphere.depth,hemisphere.radius);
  for(const trace of structure(body,layout).at(-1).traces.slice(0,4))
    for(const [x,y,z] of trace) near(Math.hypot(x-hemisphere.s.x,y-hemisphere.s.y,z-hemisphere.s.z),hemisphere.radius);
  layout.bulkhead.rise=0;
  const flat=structure(body,layout).at(-1);
  assert.ok(flat.positions.every((v,i)=>i%3||v===layout.bulkhead.x));
  render.structure(parts,{kind:"frame",index:0},0);
  assert.equal(scene.meshes.length,4);
  assert.ok(scene.meshes.every(m=>m.getTotalVertices()>0));
}
assert.throws(()=>readLayout({floors:[],frames:[{height:-1,x:4}],bulkhead:null}));
const box={upstream:8,downstream:16,width:18,height:12};
const bounds=boxBounds(0,37.6,box),wire=outline(bounds);
assert.equal(wire.indices.length,24);
const xyz=new Float32Array([0,0,0,1,0,0,0,1,0,1,1,1]),tet=new Uint32Array([0,1,2,3]);
assert.equal(edges(tet,4,4).length,12);
assert.equal(sectionEdges({xyz,tet},0,.5).indices.length,8);
assert.equal(sectionEdges({xyz,tet},2,.5).indices.length,6);
assert.equal(sectionEdges({xyz,tet},0,2).indices.length,0);
{
  const sections=sectionPolygons({xyz,tet:new Uint32Array([0,1,2,1,0,1,2,3])},2,.5);
  assert.equal(sections.cells.length,1);
  assert.equal(sections.cells[0],1);
  assert.equal(sections.offsets[1],3);
  assert.equal(sectionPolygons({xyz,tet},2,1).cells.length,0);
  assert.equal(sectionPolygons({xyz,tet},2,0).cells.length,1);
  const f={p:new Float32Array([2]),U:new Float32Array([3,-4,0]),cp:new Float32Array([.25])};
  assert.equal(variable(f,"speed",true,4,1.5)[0],5);
  assert.equal(variable(f,"uy",true,4,1.5)[0],-4);
  assert.equal(variable(f,"cp",true,4,1.5)[0],.25);
  assert.equal(variable(f,"pressure",true,4,1.5)[0],3);
  assert.equal(variable(f,"pressure",false,4,1.5)[0],3);
  const T=new Float32Array([288.15]);
  near(variable({...f,T},"mach",true,238,1.225)[0],5/Math.sqrt(1.4*287.05*288.15));
  assert.equal(variable({...f,T},"temperature",true,238,1.225),T);
  const wings=defaultWings();
  assert.ok(!wings.wing.enabled);
  assert.deepEqual(readWings(wings),wings);
  assert.throws(()=>readWings({...wings,fin:{...wings.fin,tip:0}}));
  for(const name of ["wing","tail","fin"]) {
    const w=wings[name],fin=name==="fin",data=wingData(w,fin);
    assert.ok(data.normals.every(Number.isFinite));
    const span=data.positions.filter((_,i)=>i%3===(fin?1:2));
    near(Math.max(...span)-Math.min(...span),w.span);
  }
  assert.throws(()=>meshSettings({...defaults(),xcalibre:{...defaults().xcalibre,compressible:true,mach:1.3}}));
}
console.log("Passed aircraft layout, frame, bulkhead, comb and tetrahedral section checks.");

{
  // Two wall triangles at z=0 with owner cells listed in reverse order.
  const points=new Float32Array([0,-1,0, 1,-1,0, 1,1,0, 0,1,0, .5,0,1]);
  const wall=new Uint32Array([0,1,2, 0,2,3]),cells=new Uint32Array([3,4,0,2, 4,2,1,0]);
  assert.deepEqual([...wallOwners(5,wall,cells)],[1,0]);
  const field=(ux,uy,uz)=>surfaceFlow(points,wall,cells,new Float32Array([ux,uy,uz,ux,uy,uz]),10);
  const paths=field(8,0,3).lines(.4,12,1);
  assert.equal(paths.length,12);
  for(const path of paths) {
    near(path[0][0],0);near(path.at(-1)[0],1);
    for(let i=0;i<path.length;i++) {
      near(path[i][2],0);near(path[i][1],path[0][1]);
      if(i) assert.ok(path[i][0]>=path[i-1][0]);
    }
  }
  const reverse=field(-3,0,0).lines(.4,4,1);
  near(reverse[0][0][0],1);near(reverse[0].at(-1)[0],0);
  const diagonal=field(1,1,0).lines(.4,6,1);
  for(const path of diagonal) for(const [x,y] of path) near(y-x,path[0][1]-path[0][0]);
  assert.equal(field(0,0,1).lines(.4,4,1).length,0);
  assert.equal(field(0,0,0).lines(.4,4,1).length,0);
  assert.equal(field(1,0,0).lines(2,4,1).length,0);
  assert.equal(surfaceFlow(points,wall,new Uint32Array(),new Float32Array(),10).lines(.4,4,1).length,0);
    // Fine, offset strip with varying speed. A midpoint can approach an
    // edge to within less than one representable world-space displacement.
    const strip=[],skin=[],tets=[],vel=[];
    for(let i=0;i<=128;i++) {
      const x=150+i/128,j=i*2;
      strip.push(x,0,0,x,.01,0);
      if(i===128) break;
      skin.push(j,j+2,j+3,j,j+3,j+1);
      tets.push(j,j+2,j+3,258,j,j+3,j+1,258);
      vel.push(10+Math.sin(i),0,0,10+Math.cos(i),0,0);
    }
    strip.push(150.5,.005,1);
    const fine=surfaceFlow(new Float32Array(strip),new Uint32Array(skin),new Uint32Array(tets),new Float32Array(vel),10);
    const tracks=fine.lines(150.401,8,1);
    assert.equal(tracks.length,8);
    for(const track of tracks) {
      near(track[0][0],150);near(track.at(-1)[0],151);
    }
  console.log("Passed streamline face ownership, tangency, crossing, reversal and stagnation checks.");
}

const interior=cabinView(scene);
{
  const shape=preset("transport"),points=shape.crown,p=points[2];
  p.continuity=1;p.tanL=9;p.tanR=2;p.curvL=.1;p.curvR=0;
  constrain(points);near(p.tanL,p.tanR);assert.notEqual(p.curvL,p.curvR);
  p.continuity=2;constrain(points);near(p.curvL,p.curvR);
  p.continuity=3;assert.deepEqual(constrain(points),[]);near(rateGap(points,2),0);
  p.x+=.7;assert.deepEqual(constrain(points),[]);near(rateGap(points,2),0);
  shape.width[0].motion="fixed";moveClosedTip(shape,"crown",0,-1,.3);near(points[0].x,0);
  const a={deck:0,x:1,l:6,y:0,z:-1,w:2,h:1.75,side:.15,top:.25,split:0,tilt:9,
    ramp:{x:1,z:-1,angle:-35},door:{x:2,z:1,angle:26}};
  const tris=[[[0,0,-2],[9,0,-2],[9,0,2]],[[0,0,-2],[9,0,2],[0,0,2]]];
  const panels=cutPanels(tris,a),sum=t=>t.reduce((n,f)=>n+area(f),0);
  near(sum(panels.skin),24);near(sum(panels.ramp),6);near(sum(panels.door),6);
  for(const key of ["door","ramp"]) for(const face of panels[key]) {
    near(area(face),area(face.map(v=>rotate(v,a[key]))));
    for(const [x,y,z] of face) assert.ok((z-splitZ(a,x))*(key==="door"?1:-1)>=-1e-8);
  }
  assert.deepEqual(rotate([1,.5,-1],a.ramp),[1,.5,-1]);
  assert.match(assemblyObj(a,panels),/o skin[\s\S]+o ramp[\s\S]+o door/);
  assert.throws(()=>readOutfit({...emptyOutfit(),aft:{...a,side:-1}},{floors:[{}]}));
  assert.deepEqual(readOutfit({...emptyOutfit(),aft:a},{floors:[{}]}).aft,a);
  console.log("Passed spherical bulkhead, guide constraints, plane partition and rotation checks.");
}
near(opening("A").w,1.0668);near(opening("B").h,1.8288);near(opening("III").w,.508);
for(const name of ["transport","bizjet","cargo",null]) {
  const body=bodyOf({profile:name?preset(name):null,design:initial()}),s=body.at(body.b/2);
  const f={start:body.b*.1,end:body.b*.81,z:Math.round((s.z-.26*s.h)*100)/100};
  const c=example(body,f,0),p=plan(body,[f],c),run=routePassengers(p);
  const manual={doors:[],blocks:[],filled:true};
  manual.doors.push(suggestDoor(body,f,0,manual));
  manual.blocks.push(suggestBlock(body,f,0,manual));
  const first=plan(body,[f],manual);
  assert.equal(first.warnings.length,0,name+": "+first.warnings.join(" "));
  assert.equal(routePassengers(first).blocked,0,name);
  console.log(name??"circular",p.seats.length,"seats,",p.exits.length,"exits,",run.blocked,"unrouted",p.warnings);
  assert.deepEqual(readCabin(JSON.parse(JSON.stringify(c)),[f]),c);
  assert.equal(p.warnings.length,0);
  assert.equal(p.exits.length,4);
  assert.equal(run.blocked,0);
  p.fit=inspectFit(p,{floors:[f],frames:[],bulkhead:null},emptyOutfit());
  assert.equal(routePassengers(p).blocked,0,name+" with liner");
  assert.ok(run.duration>0);
  const passengersAt=time=>p.seats.map((s,i)=>pose(s,run.routes[i],p.exits,time));
  assert.ok(passengersAt(0).every(q=>q.standing===0&&!q.out));
  assert.ok(passengersAt(run.duration).every(q=>q.out));
  assert.ok(passengersAt(1).every(q=>q.standing>0||q.sliding));
  assert.ok(run.routes.some(r=>r.launch-r.start>r.length/r.speed+1));
  for(const r of run.routes) {
    assert.ok(r.points.length>=4);
    assert.ok(p.exits[r.exit].fits);
    assert.equal(p.exits[r.exit].side,-1);
    assert.ok(r.start<.4&&r.launch<r.end);
    const mid=pose(p.seats[r.seat],r,p.exits,(r.launch+r.end)/2);
    assert.ok(mid.sliding&&!mid.out&&mid.z>p.ground&&mid.z<r.slide.z);
    near(pose(p.seats[r.seat],r,p.exits,r.end).z,p.ground);
    assert.equal(p.seats[r.seat].deck,p.exits[r.exit].deck);
    const door=r.points.at(-2);
    near(door[0],p.exits[r.exit].x);near(door[1],p.exits[r.exit].y);
    for(let i=1;i<r.points.length-2;i++) {
      const a=r.points[i],b=r.points[i+1];
      for(const seat of p.seats) {
        const dx=Math.abs(seat.x-Math.max(Math.min(a[0],b[0]),Math.min(seat.x,Math.max(a[0],b[0]))));
        const dy=Math.abs(seat.y-Math.max(Math.min(a[1],b[1]),Math.min(seat.y,Math.max(a[1],b[1]))));
        assert.ok(dx>.20||dy>seat.width*.46,"route crosses seat");
      }
    }
  }
  interior.set(p,p.seats.map(seated),0,0);
  const mesh=scene.meshes.find(m=>m.name==="Passengers");
  assert.equal(mesh.getTotalVertices(),126*p.seats.length);
  const startPos=mesh.getVerticesData("position").slice();
  interior.animate(passengersAt(run.duration*.4));
  assert.ok(mesh.getVerticesData("position").every(Number.isFinite));
  assert.ok(mesh.getVerticesData("position").some((x,i)=>x!==startPos[i]));
  interior.animate(passengersAt(run.duration));
  assert.ok(mesh.getVerticesData("position").every(v=>v===0));
  interior.set(p,passengersAt(run.duration),-1,-1);
  assert.ok(scene.meshes.find(m=>m.name==="Passengers").getVerticesData("position").every(v=>v===0));
  interior.set({...p,seats:[],exits:[]},[],-1,-1);
}
// Capture the scheduled clips without using an audio device.
{
  const saved=globalThis.AudioContext,sources=[];
  let audio;
  globalThis.AudioContext=class {
    constructor(){audio=this;this.state="running";this.currentTime=0;}
    createGain(){return {gain:{setTargetAtTime(){},cancelScheduledValues(){}},connect(){}};}
    createBuffer(channels,length,rate){
      const samples=new Float32Array(length);
      return {duration:length/rate,getChannelData:()=>samples};
    }
    createBufferSource(){
      return {playbackRate:{},connect(){},start(){sources.push(this);},stop(t){this.end=t;},disconnect(){}};
    }
  };
  try {
    const sound=panicSound();
    sound.volume(0);sound.update(156);assert.equal(audio,undefined);
    sound.volume(.3);sound.update(0);assert.equal(sources.length,0);
    for(let i=0;i<6;i++) {sound.update(156);audio.currentTime+=.4;}
    assert.equal(sources.length,4);
    assert.notEqual(sources[0].buffer,sources[1].buffer);
    for(const {buffer} of sources) {
      const data=buffer.getChannelData(0);
      assert.ok(buffer.duration>.4&&buffer.duration<2);
      assert.ok(data.every(x=>Math.abs(x)<=.25)&&data.some(x=>Math.abs(x)>.1));
      near(data[0],0);near(data.at(-1),0);
    }
    sound.stop();sound.update(156);
    assert.ok(sources.every(s=>s.end<=audio.currentTime+.05));
    assert.equal(sources.length,4);
    sound.volume(.3);sound.update(1);assert.equal(sources.length,5);
    sound.volume(0);assert.ok(sources.at(-1).end<=audio.currentTime+.05);
  } finally {
    if(saved) globalThis.AudioContext=saved;else delete globalThis.AudioContext;
  }
  console.log("Passed passenger cry waveform, mixing, mute and restart checks.");
}
{
  const body={a:0,b:25,at:x=>({x,y:0,z:0,w:2,h:2,nWidth:2,nLower:2,nUpper:2})};
  const f={start:1,end:23,z:-.6},layout={floors:[f],frames:[],bulkhead:null};
  const cabin={doors:[],blocks:[],filled:false},o=emptyOutfit();
  const buildPlan=()=>{
    const p=plan(body,layout.floors,cabin);
    p.fit=inspectFit(p,layout,o);return p;
  };
  near(linerRing(body.at(7),.12)[0][1],1.88);
  assert.ok(inside(body.at(7),1.879,0,.12)&&!inside(body.at(7),1.881,0,.12));
  assert.deepEqual(readOutfit(null,layout),emptyOutfit());
  for(const kind of Object.keys(units)){
    const item=createItem(kind,0,9,0),load=loadOf(item,f.z);
    near(load.right-load.left,units[kind].w);
    near(load.profile[1][0]-load.profile[0][0],units[kind].base);
    near(Math.max(...load.profile.map(q=>q[1])),f.z+units[kind].h);
  }
  const item=createItem("AKE",0,10,0);item.flip=true;
  assert.ok(-loadOf(item,0).left>loadOf(item,0).right);
  o.items.push(item);
  assert.deepEqual(buildPlan().fit.issues,[]);
  layout.frames.push({x:10.73,height:.6});
  assert.match(buildPlan().fit.issues.join(" "),/frame 1/);
  layout.frames[0].x=10.8;
  assert.deepEqual(buildPlan().fit.issues,[]);
  o.offset=.45;
  assert.match(buildPlan().fit.issues.join(" "),/inner hull/);
  o.offset=.05;
  o.items.push(createItem("Toilet",0,10,.6),createItem("Galley",0,14,0));
  assert.ok(buildPlan().fit.loads.slice(0,2).every(t=>t.issues.length));
  layout.floors.push({start:6,end:13,z:.8});
  assert.match(buildPlan().fit.issues.join(" "),/overhead/);
  layout.floors.pop();
  o.hatches.push({deck:0,x:17,side:-1,w:2,h:1.75,sill:.07,open:true,length:4,angle:30},
    {deck:0,x:22,side:0,w:2,h:1.75,sill:0,open:true,length:4,angle:30});
  o.pilot={deck:0,x:4,y:-.45,cushion:.45,stature:1.75,pair:true};
  const legacy={deck:0,x:4,y:-.45,cushion:.45,dx:-.12,dy:0,height:1.25,pair:true};
  assert.deepEqual(readOutfit({...o,pilot:legacy},layout).pilot,o.pilot);
  const installed=buildPlan();
  near(ramp(installed.fit.doors[1]).tip,f.z-2);
  near(installed.fit.doors[0].z,f.z+.07);
  assert.deepEqual(readOutfit(JSON.parse(JSON.stringify(o)),layout),o);
  assert.throws(()=>readOutfit({...o,items:[{...item,deck:4}]},layout));
  assert.throws(()=>readOutfit({...o,hatches:[o.hatches[1],o.hatches[1]]},layout));
  assert.throws(()=>readOutfit({...o,offset:-.1},layout));
  assert.deepEqual(limitsAt(-120),{up:15,down:15});
  assert.deepEqual(limitsAt(-70),{up:35,down:27});
  assert.deepEqual(limitsAt(-30),{up:35-10/3,down:17});
  assert.deepEqual(limitsAt(20),{up:15,down:10});
  const [pilot,copilot]=installed.fit.stations;
  near(pilot.eye[0],3.88);near(pilot.eye[2],.65);
  near(pilot.front.area,copilot.front.area);
  assert.ok(pilot.front.area>0&&pilot.side.run>0);
  for(const [x,y,z] of pilot.front.grid.flat()) assert.ok(x<.001||Math.abs(Math.hypot(y,z)-2)<.0001);
  const high=windshield(body,[],{...o.pilot,stature:2},f.z)[0];
  assert.notEqual(high.front.height,pilot.front.height);
  const second={x:4.2,y:.53,cushion:.57,stature:1.925};
  const crew={...o.pilot,second,extraUp:6,extraDown:2,extraIn:4,divide:47};
  const [lhs,rhs]=windshield(body,[],crew,f.z);
  near(rhs.eye[0],4.068);near(rhs.eye[2],.85);near(rhs.seatWidth,.51);
  assert.notEqual(lhs.front.area,pilot.front.area);
  assert.deepEqual(readOutfit({...o,pilot:crew},layout).pilot,crew);
  assert.equal(windshield(body,[],{...o.pilot,y:5},f.z)[0].front,undefined);
  interior.set({...installed,liner:true},[],-1,-1);
  for(const name of ["Interior hull","Seats and doors","Windshields"]) {
    const m=scene.meshes.find(m=>m.name===name);
    assert.ok(m.getTotalVertices()>100&&m.getVerticesData("position").every(Number.isFinite));
  }
  interior.set({...installed,fit:undefined},[],-1,-1);
  assert.ok(!scene.meshes.some(m=>m.name==="Windshields"));
  assert.ok(!scene.meshes.some(m=>m.name==="Interior hull"));
  const original=example(body,f,0);
  Object.assign(cabin,original);o.pilot=null;o.items=[];o.offset=.95;
  assert.ok(buildPlan().seats.some(s=>s.clash));
  o.offset=.04;
  const clear=buildPlan(),r=routePassengers(clear);
  assert.equal(r.blocked,0);
  o.items.push({...createItem("Galley",0,13,0),l:11,w:4});
  assert.ok(routePassengers(buildPlan()).blocked>0);
  console.log("Passed ULD, frame, interior hull, equipment, ramp and cockpit checks.");
}
const wide=bodyOf({profile:preset("cargo"),design:initial()});
const decks=[{start:5,end:31,z:-1.3},{start:6,end:27,z:.6}];
const double={deck:0,pattern:"2+3+2",width:.46,pitch:.8,aisles:[.42,.51],start:10,count:19};
near(cabinWidth(double),4.15);
assert.equal(columns(double).length,7);
near(columns(double)[2]-columns(double)[1],.46+.42);
near(columns(double)[5]-columns(double)[4],.46+.51);
assert.ok(validateBlock({...double,pattern:"2++2"}));
assert.ok(validateBlock({...double,aisles:[.4,.4,.4]}));
const blocks=[double,{...double,start:17,deck:1,pattern:"3+3",aisles:[.5],count:30}];
const singleDoor={type:"A",side:-1,deck:0,x:8,z:-.3856};
const cabin={blocks,doors:[singleDoor],filled:true};
const mixed=plan(wide,decks,cabin);
assert.equal(new Set(Array.from({length:cabinLimits.blocks},(_,i)=>blockColor(i))).size,cabinLimits.blocks);
assert.ok(validateBlock({...double,offsetY:Infinity}));
const moved=readCabin({...cabin,blocks:[{...double,start:11,offsetY:.15},blocks[1]]},decks);
const shifted=plan(wide,decks,moved);
for(const [i,s] of shifted.seats.entries()){
  near(s.x-mixed.seats[i].x,s.block?0:1);
  near(s.y-mixed.seats[i].y,s.block?0:.15);
  near(s.z,mixed.seats[i].z);
}
assert.equal(routePassengers({...mixed,ground:50}).blocked,49);
assert.equal(routePassengers({...mixed,exits:mixed.exits.filter(e=>e.side===1)}).blocked,49);
assert.equal(mixed.seats.length,49);
assert.equal(mixed.seats.filter(s=>s.block===0&&s.row===2).length,5);
assert.equal(routePassengers(mixed).blocked,30);
assert.throws(()=>readCabin(cabin,decks.slice(0,1)));
assert.equal(routePassengers(plan(wide,decks,{...cabin,doors:[]})).blocked,49);
assert.equal(routePassengers(plan(wide,decks,{...cabin,doors:[{...singleDoor,z:20}]})).blocked,49);
console.log("Passed cabin, door, seating, route and animation checks.");

{
  const obj=await readModel(new File(["v 0 0 0\nv 1 0 0\nv 1 0 1\nv 0 0 1\nf -4/1 -3/2 -2/3 -1/4"],"a.obj"));
  assert.deepEqual(obj.indices,[0,1,2,0,2,3]);
  const legacy=readReference({positions:obj.positions,indices:obj.indices,name:"legacy",scale:.001,x:1,y:0,z:0,visible:true});
  near(placement(legacy).transform(1,0,0)[0],1.001);
  assert.deepEqual(legacy.planes,[]);
  assert.throws(()=>readReference({...obj,sx:-1}));
  const placed={...obj,x:3,y:2,z:5,sx:2,sy:4,sz:6,rz:90};
  const m=placement(placed);
  assert.deepEqual(m.pivot,[4,2,8]);
  m.transform(1,0,1).forEach((v,i)=>near(v,[4,3,11][i]));
  const y={axis:"y",at:2,positive:true,enabled:true,yaw:0,pitch:0};
  const oblique={...y,axis:"custom",yaw:0,pitch:90,at:8,positive:false};
  const cut={...placed,planes:[y,oblique]};
  const part=await readModel(new File([cutOBJ(cut)],"cut.obj"));
  const ys=part.positions.filter((_,i)=>i%3===1),zs=part.positions.filter((_,i)=>i%3===2);
  near(Math.min(...ys),2);near(Math.max(...ys),3);
  near(Math.min(...zs),5);near(Math.max(...zs),8);
  assert.throws(()=>cutOBJ({...placed,planes:[{...y,at:9}]}));
  assert.deepEqual(obj.indices,[0,1,2,0,2,3]);
  const stl=await readModel(new File(["solid\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendsolid"],"a.STL"));
  const binary=new ArrayBuffer(134);
  new DataView(binary).setUint32(80,1,true);
  new Float32Array(binary,96,9).set(stl.positions);
  assert.deepEqual((await readModel(new File([binary],"b.stl"))).positions,stl.positions);
  const gltf={asset:{version:"2.0"},buffers:[{byteLength:36}],bufferViews:[{buffer:0,byteLength:36}],
    accessors:[{type:"VEC3",componentType:5126,count:3,bufferView:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],scenes:[{nodes:[0]}],
    nodes:[{translation:[1,2,3],children:[1]},{mesh:0,scale:[2,2,2]}]};
  let doc=JSON.stringify(gltf);
  while(doc.length%4)doc+=" ";
  const glb=await readModel(new File([new Uint32Array([0x46546c67,2,28+doc.length+36,doc.length,0x4e4f534a]),doc,
    new Uint32Array([36,0x004e4942]),new Float32Array(stl.positions)],"part.glb"));
  assert.deepEqual(glb.positions,[1,-3,2,3,-3,2,1,-3,4]);
  console.log("Passed OBJ faces, ASCII and binary STL, and hierarchical GLB import checks.");
}

{
  for(const name of ["transport","cargo"]) {
    const profile=preset(name),body=bodyOf({profile,design:initial()});
    const res=await fetch(new URL("/api/preview",location.href),{method:"POST",
      headers:{"Content-Type":"application/msgpack"},body:encode(profile)});
    const surface=decode(new Uint8Array(await res.arrayBuffer()));
    assert.equal(res.status,200,surface.error);
    const a=defaultAft(body,{start:5.5,end:27,z:-.70},0);
    const panels=panelsFor(surface,a);
    snapHinges(a,panels);
    const sum=faces=>faces.reduce((n,f)=>n+area(f),0);
    near(sum(surfaceTriangles(surface)),sum(panels.skin)+sum(panels.door)+sum(panels.ramp));
    assert.ok(sum(panels.door)>.1&&sum(panels.ramp)>.1);
    console.log("Cut",name,"ramp and door",sum(panels.ramp),sum(panels.door),"hinges",a.ramp,a.door);
    a.ramp.angle=-35;a.door.angle=48;
    const cad=await fetch(new URL("/api/aft-step",location.href),{method:"POST",
      headers:{"Content-Type":"application/msgpack"},body:encode({...profile,aft:a,part:"assembly",guides:true})});
    const output=decode(new Uint8Array(await cad.arrayBuffer()));
    assert.equal(cad.status,200,output.error);
    const step=new TextDecoder().decode(output.file);
    assert.ok(step.startsWith("ISO-10303-21")&&step.includes("ADVANCED_FACE")&&!step.includes("MANIFOLD_SOLID_BREP"));
    assert.equal(step.match(/GEOMETRIC_CURVE_SET\(/g)?.length,7);
    const v=plan(body,[],{doors:[],blocks:[],filled:false});
    const svg=drawingSVG(surface,{floors:[],frames:[],bulkhead:null},{...v,aft:{panels,design:a}},profile.sections.map(s=>s.x),"A&B");
    assert.ok(svg.includes("A&amp;B")&&svg.includes("stroke-dasharray")&&!svg.includes("NaN"));
    if(name==="transport"){
      const stepRef=await readModel(new File([output.file],"assembly.step"));
      assert.ok(stepRef.indices.length>30);
    }
    interior.set({...v,aft:{panels,design:a,helpers:true,payload:true}},[],-1,-1);
    assert.ok(scene.meshes.find(m=>m.name==="Aft ramp and door").getVerticesData("position").every(Number.isFinite));
    interior.set(v,[],-1,-1);
    assert.ok(!scene.meshes.some(m=>m.name==="Aft ramp and door"));
  }
  const response=await fetch(new URL("/api/mesh",location.href),{
    method:"POST",headers:{"Content-Type":"application/msgpack"},
    body:encode({...preset("transport"),domain:"external",size:.42,box,xcalibre:defaults().xcalibre})
  });
  const result=decode(new Uint8Array(await response.arrayBuffer()));
  assert.equal(response.status,200,result.error);
  assert.ok(result.casefile instanceof Uint8Array && result.casefile[0]===80 && result.casefile[1]===75);
  assert.equal(result.quality.cells,result.cells);
  assert.equal(result.quality.patches.body,result.triangles);
  assert.ok(result.quality.min_volume>0 && result.quality.min_sicn>0);
  assert.deepEqual(meshSettings({domain:"external",size:.42,box:null}),defaults());
  assert.equal(meshSettings({...defaults(),solver:"SU2"}).solver,"SU2");
  assert.equal(meshSettings({...defaults(),solver:undefined}).solver,"XCALibre");
  assert.throws(()=>meshSettings({...defaults(),solver:"unknown"}));
  const half={...defaults(),symmetry:true};
  assert.equal(meshSettings(half).symmetry,true);
  for(const beta of [-2,1e-10]) assert.equal(meshSettings({...half,xcalibre:{...half.xcalibre,beta}}).symmetry,false);
  assert.throws(()=>meshSettings({...half,xcalibre:{...half.xcalibre,alpha:90}}));
  assert.equal(boxBounds(0,37.6,box,true)[1],0);
  assert.throws(()=>meshSettings({...defaults(),xcalibre:{...defaults().xcalibre,nu:-1}}));
  const mesh=fluid(result);
  assert.deepEqual(mesh.bounds,bounds);
  assert.equal(mesh.tet.length,result.cells*4);
  assert.equal(mesh.xyz.length,result.nodes*3);
  assert.ok(mesh.tet.every(i=>i<result.nodes));
  render.setResult(result);render.display("Mesh");render.domain(bounds);
  render.showFlow(true,"all",0);
  assert.equal(scene.meshes.filter(m=>m.isEnabled()).length,5);
  for(let axis=0;axis<3;axis++) {
    const value=axis===0?18.5:0;
    const cut=sectionEdges(mesh,axis,value);
    assert.ok(cut.indices.length>100);
    assert.ok(cut.points.every((v,i)=>Number.isFinite(v)&&(i%3!==axis||Math.abs(v-value)<1e-5)));
    render.showFlow(true,String(axis),value);
    assert.equal(scene.meshes.filter(m=>m.isEnabled()).length,5);
    console.log("Slice",axis,"segments",cut.indices.length/2);
  }
  render.domain();render.setResult();
  assert.ok(scene.meshes.every(m=>!m.isEnabled()));
  console.log("Checked live Gmsh result and Babylon mesh layers",result.cells,"tetrahedra",result.nodes,"nodes.");
  const halfResponse=await fetch(new URL("/api/mesh",location.href),{
    method:"POST",headers:{"Content-Type":"application/msgpack"},
    body:encode({...preset("transport"),domain:"external",size:.5,box,symmetry:true,alpha:4})
  });
  const cutModel=decode(new Uint8Array(await halfResponse.arrayBuffer()));
  assert.equal(halfResponse.status,200,cutModel.error);
  const halfMesh=fluid(cutModel);
  assert.ok(halfMesh.symmetry.length>0&&halfMesh.symmetry.every(i=>halfMesh.xyz[3*i+1]===0));
  const plane=sectionPolygons(halfMesh,1,0);
  assert.equal(plane.cells.length,halfMesh.symmetry.length/3);
  render.setResult(cutModel);render.showFlow(true,"1",0);
  assert.ok(scene.meshes.some(m=>m.name==="symmetry"&&m.isEnabled()));
  render.setResult();
  console.log("Checked XZ field cut and symmetry triangles",plane.cells.length);
}
engine.dispose();
