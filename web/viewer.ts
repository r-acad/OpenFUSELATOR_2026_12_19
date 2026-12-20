import {Engine, Scene, ArcRotateCamera, Mesh, VertexData, ShaderMaterial,
  Matrix, Vector3, Vector4, Color3, Color4, CreateLineSystem} from "./vendor/babylon.js";
import { byId, resize, type Design, type Surface, type MeshResult } from "./model";
import {pointLabels} from "./pointLabels";
import { combLength,keys, type Profiles, type Evaluation } from "./profiles";
import {payloadLayer} from "./payload";
import {externalLayer,layers} from "./renderLayers";
import {draggers} from "./draggers";
import {limitsAt} from "./sight";
import {cabinView} from "./cabinView";
import {bounds as aftBounds} from "./aft";
import type {Plan} from "./cabin";
import type {Pose} from "./passengers";
import {slideFor} from "./passengers";
import type {Reference} from "./reference";
import {parts,wingData,type Wings} from "./wings";

const vertexSource = `
  precision highp float;
  attribute vec3 position;
  attribute vec3 normal;
  attribute vec2 uv;
  attribute vec2 uv2;
  varying float K;
  uniform mat4 worldViewProjection;
  varying vec3 pos;
  varying vec3 N;
  varying vec2 tex;
  void main() {
    pos=position;
    N=normal;
    tex=uv;
    K=uv2.x;
    gl_Position=worldViewProjection*vec4(position,1.);
  }
`;

const common = `
  precision highp float;
  varying vec3 pos;
  varying vec3 N;
  varying vec2 tex;
  uniform vec3 eye;
  uniform float selected, rings, mode, ratio, lengthX;
  uniform float originX;
  float band(float distance, float width) {
    return 1.-smoothstep(max(0.,width-.55),width+.55,distance);
  }
  float gridline(float coord, float width) {
    float stepSize=max(fwidth(coord),0.00001);
    return band(abs(fract(coord+.5)-.5)/stepSize,width)*(1.-smoothstep(.20,.5,stepSize));
  }
`;

// Studio lighting and antialiased parametric lines, independent of tessellation.
// Use the same piecewise-linear sight limits as the windshield sampling.
const sightLimits=[-120,-95,-80,-70,-40,-30,10,20].map(az=>{
  const {up,down}=limitsAt(az);
  return {az,v:"vec2("+up.toFixed(5)+","+down.toFixed(5)+")"};
});
const glazing=sightLimits.slice(1).map(({az,v},i)=>{
  const a=sightLimits[i];
  return "if(az<="+az+".0) return mix("+a.v+","+v+",(az-("+a.az+".0))/"+(az-a.az)+".0);";
}).join("\n");
const paint = common + `
  varying float K;
  uniform float kRange, guideLines, cut, advanced, opacity;
  uniform float stations[24],showStations;
  uniform vec4 pilotA,pilotB;
  uniform vec3 coverage;
  vec2 limits(float az) {
    ${glazing}
    return ${sightLimits.at(-1)!.v};
  }
  bool windowAt(vec4 pilot) {
    if(pilot.w==0.) return false;
    vec3 d=pos-pilot.xyz;
    float az=degrees(atan(d.z*pilot.w,-d.x));
    if(az< -120. || az>coverage.z) return false;
    vec2 span=limits(az)+coverage.xy;
    float el=degrees(atan(d.y,length(d.xz)));
    return el<=span.x && el>=-span.y;
  }
  uniform float roof,doorCount;
  uniform vec4 doorBounds[28],rearGate;
  uniform vec3 aftLo,aftHi;
  uniform vec2 doorSide[28];
  vec3 heat(float v) {
    float t=sqrt(min(1.,abs(v)));
    vec3 neutral=vec3(.85,.89,.87);
    vec3 mid=v<0.?vec3(.17,.72,.91):vec3(1.,.68,.22);
    vec3 endColor=v<0.?vec3(.12,.22,.71):vec3(.81,.12,.19);
    return mix(mix(neutral,mid,min(1.,2.*t)),endColor,max(0.,2.*t-1.));
  }
  void main() {
    if(cut>.5 && pos.x<selected) discard;
    if(mode<1.5) {
      if(pos.y>roof) discard;
      if(windowAt(pilotA)||windowAt(pilotB)) discard;
      if(all(greaterThanEqual(pos,aftLo))&&all(lessThanEqual(pos,aftHi))) discard;
      if(pos.x>rearGate.x && abs(pos.z-rearGate.y)<rearGate.z && pos.y<rearGate.w) discard;
      for(int i=0;i<28;i++) {
        if(float(i)>=doorCount) break;
        if(doorSide[i].x*(pos.z-doorSide[i].y)<0.) continue;
        vec2 d=abs(pos.xy-doorBounds[i].xy)-doorBounds[i].zw+.10;
        if(length(max(d,vec2(0.)))<.10) discard;
      }
    }
    vec3 n=normalize(N), v=normalize(eye-pos);
    float up=n.y;
    float facing=abs(dot(v,n));
    vec3 base=mix(vec3(.135,.19,.26), vec3(.73,.79,.86), smoothstep(-.4,.84,up));
    base+=vec3(.09,.115,.14)*smoothstep(.48,1.,-up);
    base+=vec3(.08,.084,.085)*max(0.,dot(n,normalize(vec3(-.6,.6,-.65))));
    vec3 refl=reflect(-v,n);
    float key=dot(n,normalize(vec3(-.18,.82,-.6)));
    base+=vec3(.106,.11,.12)*pow(max(0.,key),19.);
    base+=vec3(.089,.092,.096)*exp(-pow(abs(refl.y-.77)*9.,2.));
    base+=vec3(.10,.14,.18)*exp(-pow(abs(refl.y+.83)*10.,2.));
    base+=vec3(.21,.26,.31)*pow(1.-facing,3.);
    float iso=max(gridline(tex.x*12.,.40*ratio), gridline(tex.y*max(rings-1.,1.),.48*ratio));
    float ring=band(abs(pos.x-selected)/max(.000001,fwidth(pos.x)),1.28*ratio);
    float glow=band(abs(pos.x-selected)/max(.000001,fwidth(pos.x)),3.6*ratio);
    float station=0.;
    if(advanced>.5 && showStations>.5 && mode<1.5 && tex.x>-.5) {
      float nearest=1000.;
      for(int i=0;i<24;i++) nearest=min(nearest,abs(pos.x-stations[i]));
      station=band(nearest/max(.000001,fwidth(pos.x)),1.2*ratio);
    }
    if(mode>3.5) {
      float stripes=sin(dot(refl,normalize(vec3(.4,.96,.16)))*36.);
      float aa=max(.04,fwidth(stripes)*.5);
      base=mix(vec3(.045,.069,.11),vec3(.89,.94,.98),smoothstep(-aa,aa,stripes));
    } else if(mode>2.5) {
      base=heat(K/kRange)*(.84+.16*facing);
    } else if(mode>1.5) {
      vec3 bary=vec3(tex,1.-tex.x-tex.y);
      vec3 dist=bary/max(fwidth(bary),vec3(.000001));
      float edge=band(min(dist.x,min(dist.y,dist.z)),.43*ratio);
      base=mix(base,vec3(.07,.12,.17),edge*.86);
    } else {
      if(mode>.5) {
        if(max(max(iso,ring),station)<.14) discard;
        base=mix(vec3(.25,.33,.41),vec3(.83,.88,.92),iso);
      } else if(rings>0. && tex.x>-.5) {
        base=mix(base,vec3(.09,.14,.2),iso*.56);
      }
      if(tex.x>-.5) {
        if(advanced>.5) {
          base=mix(base,vec3(1.,.04,.78),station);
          if(guideLines>.5) {
            float guide=gridline(tex.x*4.,.95*ratio);
            vec3 color=abs(tex.x-.25)<.1?vec3(.73,.97,.41):
                       abs(tex.x-.75)<.1?vec3(.35,.76,.98):vec3(.18,.85,.66);
            base=mix(base,color,guide);
          }
        }
      }
    }
    if(tex.x>-.5 && (mode<1.5 || cut>.5)) {
      vec3 accent=advanced>.5?vec3(1.,.78,.23):vec3(.75,1.,.32);
      base=mix(base,accent,glow*.19);
      base=mix(base,accent,ring);
    }
    float lineAlpha=max(station,ring)*.82;
    gl_FragColor=vec4(base,mode>1.5 && mode<2.5?1.:mode<1.5?max(lineAlpha,opacity):opacity);
  }
`;
const floor = common + `
  void main() {
    float unit=lengthX/12.;
    vec2 p=(pos.xz-vec2(originX,0.))/unit;
    float fade=1.-smoothstep(3.,19.,length(p-vec2(6.,0.)));
    float minor=max(gridline(p.x*2.,.40*ratio),gridline(p.y*2.,.40*ratio));
    float major=max(gridline(p.x*.5,.48*ratio),gridline(p.y*.5,.48*ratio));
    vec3 color=vec3(.55,.65,.76);
    float alpha=(minor*.085+major*.10)*fade;
    float axis=band(abs(p.y)/max(fwidth(p.y),.00001),.65*ratio);
    if (axis>.1) {color=vec3(.86,.43,.45);alpha=axis*.29*fade;}
    axis=band(abs(p.x)/max(fwidth(p.x),.00001),.65*ratio);
    if (axis>.1) {color=vec3(.41,.8,.58);alpha=axis*.28*fade;}
    vec2 q=(p-vec2(5.,0.))/vec2(5.3,1.3);
    float shadow=exp(-dot(q,q)*1.25)*.52;
    float a=alpha+shadow;
    gl_FragColor=vec4(color*alpha/max(.00001,a),a);
  }
`;

// Julia uses Z up. Babylon uses Y up in a left-handed scene.
function swapAxes(coords:number[]) {
  const dst=new Float32Array(coords);
  for(let i=0;i<dst.length;i+=3) {
    dst[i+1]=coords[i+2]; dst[i+2]=coords[i+1];
  }
  return dst;
}

function surfaceData(s:Surface) {
  const {rows,cols}=s, data=new VertexData();
  const xyz=Array.from(swapAxes(s.positions)), normals=Array.from(swapAxes(s.normals));
  const uv:number[]=[], uv2:number[]=[], indices:number[]=[];
  for(let i=0;i<rows;i++) for(let j=0;j<cols;j++) {
    uv.push(j/(cols-1),i/(rows-1));
    const k=i*cols+j;
    uv2.push(s.gaussian[k],0);
    if(i>0 && j>0) indices.push(k-cols-1,k-cols,k,k-cols-1,k,k-1);
  }
  for(const start of [0,(rows-1)*cols]) {
    if(Math.hypot(xyz[start*3+1]-xyz[(start+(cols-1)/2)*3+1],
        xyz[start*3+2]-xyz[(start+(cols-1)/2)*3+2])<1e-6) continue;
    const first=xyz.length/3;
    for(let i=start;i<start+cols-1;i++) {
      xyz.push(xyz[i*3],xyz[i*3+1],xyz[i*3+2]);
      normals.push(start===0?-1:1,0,0); uv.push(-1,-1);
      uv2.push(0,0);
    }
    // A fan from the center also works for concave Lamé end caps.
    const mid=start+(cols-1)/2;
    xyz.push(xyz[start*3],(xyz[start*3+1]+xyz[mid*3+1])/2,(xyz[start*3+2]+xyz[mid*3+2])/2);
    normals.push(start===0?-1:1,0,0);uv.push(-1,-1);uv2.push(0,0);
    for(let i=0;i<cols-1;i++) {
      indices.push(first+cols-1,first+i,first+(i+1)%(cols-1));
    }
  }
  data.positions=xyz; data.normals=normals; data.uvs=uv; data.uvs2=uv2; data.indices=indices;
  return data;
}

function triangleData(result:MeshResult) {
  const data=new VertexData(), xyz=swapAxes(result.positions);
  const {indices}=result, normals=new Float32Array(xyz.length);
  VertexData.ComputeNormals(xyz,indices,normals);
  // The wall of the fluid has the opposite orientation to the solid.
  const sign=result.cells ? -1 : 1;
  const vertices=new Float32Array(indices.length*3), n=new Float32Array(vertices.length);
  const uv=new Float32Array(indices.length*2);
  for(let i=0;i<indices.length;i++) {
    for(let j=0;j<3;j++) {
      vertices[3*i+j]=xyz[3*indices[i]+j]; n[3*i+j]=sign*normals[3*indices[i]+j];
    }
    if(i%3!==2) uv[2*i+i%3]=1;
  }
  data.positions=vertices; data.normals=n; data.uvs=uv; data.uvs2=new Float32Array(uv.length);
  data.indices=Uint32Array.from(indices,(_,i)=>i);
  return data;
}

export function viewer() {
  const canvas=byId<HTMLCanvasElement>("viewport"), overlay=byId<HTMLCanvasElement>("overlay");
  const engine=new Engine(canvas,true,{alpha:true, stencil:false, preserveDrawingBuffer:false});
  const scene=new Scene(engine);
  const extra=layers(scene);
  const cabin=cabinView(scene);
  scene.clearColor=new Color4(0,0,0,0);
  scene.skipPointerMovePicking=true;
  const camera=new ArcRotateCamera("orbit",-2.15,1.21,17,new Vector3(5,0,0),scene);
  const normalLayers=camera.layerMask;
  const tools=draggers(scene,camera);
  camera.fov=.38; camera.minZ=.025; camera.maxZ=1000;
  camera.wheelDeltaPercentage=.011; camera.pinchDeltaPercentage=.004;
  camera.inertia=.7; camera.panningInertia=.65; camera.lowerRadiusLimit=.3; camera.upperRadiusLimit=1500;
  camera.maxZ=2500;
  camera.attachControl(false,true,2);
  canvas.oncontextmenu=e=>e.preventDefault();
  const shader=(code:string, blend=false)=> {
    const mat=new ShaderMaterial(blend?"grid":"hull",scene,{vertexSource, fragmentSource:code},{
      attributes:["position","normal","uv","uv2"],
      uniforms:["worldViewProjection","eye","selected","rings","mode","ratio","lengthX","originX",
                "stations","showStations","pilotA","pilotB","coverage","advanced","guideLines","cut","kRange","opacity","roof","doorCount","doorBounds","doorSide","rearGate","aftLo","aftHi"],
      needAlphaBlending:blend,
    });
    mat.backFaceCulling=false;
    return mat;
  };
  const material=shader(paint), gridMaterial=shader(floor,true);
  let wingKey="";
  const foils:Mesh[]=[];
  function wings(settings:Wings) {
    const key=JSON.stringify(settings);
    if(wingKey===key) return;
    wingKey=key;
    for(const mesh of foils) mesh.dispose();
    foils.length=0;
    for(const name of parts) {
      if(!settings[name].enabled) continue;
      const mesh=new Mesh(name,scene);
      wingData(settings[name],name==="fin").applyToMesh(mesh);
      mesh.material=material;mesh.setEnabled(mode!=="Mesh"&&mode!=="Gaussian");
      foils.push(mesh);
    }
    if(hull&&fitted&&!boxFit) fit();
  }
  material.setFloat("doorCount",0).setFloat("roof",1e6).setVector4("rearGate",new Vector4(1e6,0,0,0));
  const field=(id:string)=>byId<HTMLInputElement>(id);
  const stationSwitch=field("stations3d"),stationButton=byId("stationToggle");
  function stationVisibility() {
    material.setFloat("showStations",Number(stationSwitch.checked));
    stationButton.setAttribute("aria-pressed",String(stationSwitch.checked));
  }
  stationSwitch.oninput=stationVisibility;
  stationButton.onclick=()=>{stationSwitch.checked=!stationSwitch.checked;stationVisibility();};
  stationVisibility();
  const ground=new Mesh("Ground grid",scene);
  ground.layerMask|=externalLayer;
  const plane=new VertexData();
  plane.positions=[-800,0,-800,800,0,-800,800,0,800,-800,0,800];
  plane.uvs=[0,0,0,1,1,1,1,0]; plane.indices=[0,1,2,0,2,3];
  plane.normals=[0,1,0,0,1,0,0,1,0,0,1,0];
  plane.applyToMesh(ground); ground.material=gridMaterial; ground.position.y=-1.85;
  ground.alphaIndex=-2;
  let hull:Mesh|undefined, triangles:Mesh|undefined;
  let len=12, sections=17, cameraName="Perspective", mode="Shaded", fitted=true;
  let ratio=1, origin=0, kBase=.1,selected=0;
  let comb:ReturnType<typeof CreateLineSystem>|undefined;
  let boxBounds:number[]|undefined,boxFit=false;
  let roofHeight=1e6;
  let visibleSkin=(p:Vector3)=>true;
  let lo:number[]=[],hi:number[]=[];
  function aftLimits(aft:Plan["aft"]) {
    [lo,hi]=aft?aftBounds(aft.design):[[1e6,1e6,1e6],[-1e6,-1e6,-1e6]];
    material.setVector3("aftLo",new Vector3(lo[0],lo[2],lo[1])).setVector3("aftHi",new Vector3(hi[0],hi[2],hi[1]));

  }
  function setCabin(p:Plan,poses:Pose[],door:number,block:number) {
    ground.position.y=p.ground;
    cabin.set(p,poses,door,block);
    const pilots=p.fit?.stations.filter(s=>s.front)??[];
    for(const [i,name] of ["pilotA","pilotB"].entries()) {
      const s=pilots[i];
      material.setVector4(name,s?new Vector4(s.eye[0],s.eye[2],s.eye[1],s.right?-1:1):new Vector4(0,0,0,0));
    }
    material.setVector3("coverage",Vector3.FromArray(pilots[0]?.coverage??[0,0,0]));
    aftLimits(p.aft);
    const bounds:number[]=[],sides:number[]=[];
    for(let i=0;i<p.exits.length;i++) {
      const e=p.exits[i];
      const both=p.exits[i+1]?.index===e.index;
      if(both) i++;
      if(!e.fits) continue;
      bounds.push(e.x,e.z,e.w/2,e.h/2);
      sides.push(both?0:e.side,e.center);
    }
    let gate=[1e6,0,0,0];
    for(const d of p.fit?.doors??[]) {
      if(!d.open) continue;
      if(!d.side) gate=[d.x,d.y,d.w/2,d.z+d.h];
      else {bounds.push(d.x,d.z+d.h/2,d.w/2,d.h/2);sides.push(d.side,d.center);}
    }
    material.setVector4("rearGate",Vector4.FromArray(gate));
    visibleSkin=({x,y:z,z:y})=>{
      if(z>roofHeight||(x>gate[0]&&Math.abs(y-gate[1])<gate[2]&&z<gate[3])) return false;
      if(x>=lo[0]&&x<=hi[0]&&y>=lo[1]&&y<=hi[1]&&z>=lo[2]&&z<=hi[2]) return false;
      for(let i=0;i<bounds.length;i+=4) {
        if(sides[i/2]*(y-sides[i/2+1])<0) continue;
        if(Math.hypot(Math.max(0,Math.abs(x-bounds[i])-bounds[i+2]+.1),Math.max(0,Math.abs(z-bounds[i+1])-bounds[i+3]+.1))<.1) return false;
      }
      return true;
    };
    material.setFloat("doorCount",bounds.length/4);
    if(bounds.length) material.setArray4("doorBounds",bounds).setArray2("doorSide",sides);
  }
  function roof(height:number,deck:number) {
    roofHeight=height;
    material.setFloat("roof",height);extra.roof(height);cabin.focus(deck,height);
  }
  function opacity() {
    tools.invalidate();
    const enabled=field("translucent").checked,el=field("opacity");
    field("seeThrough").checked=enabled;
    byId("alphaControls").hidden=!enabled;
    byId("opacityLabel").textContent=el.value+"%";
    el.style.setProperty("--pct",100*(el.valueAsNumber-5)/85+"%");
    material.alpha=enabled&&mode!=="Mesh"?el.valueAsNumber/100:1;
    material.setFloat("opacity",material.alpha);
  }
  field("translucent").oninput=field("opacity").oninput=opacity;
  field("seeThrough").oninput=()=>{field("translucent").checked=field("seeThrough").checked;opacity();};
  opacity();
  const probe=byId("probe");
  let labelProfile:Profiles|null=null,labelEval:Evaluation|undefined,labelsDirty=true;
  let circular:Design|undefined;
  function profiles(d:Profiles|null,ev?:Evaluation,simple?:Design) {
    circular=simple;
    labelProfile=d;labelEval=ev;labelsDirty=true;
    comb?.dispose(false,true); comb=undefined;
    extra.clip(d&&field("cut").checked?selected:-1e6);
    cabin.clip(d&&field("cut").checked?selected:-1e6);
    material.setFloat("advanced",d?1:0).setFloat("guideLines",field("guides3d").checked?1:0)
      .setFloat("cut",d&&field("cut").checked?1:0)
      .setFloats("stations",Array.from({length:24},(_,i)=>d?.sections[i]?.x??-2000));
    if(!d||!ev||!field("comb3d").checked) return;
    const lines:Vector3[][]=[];
    const scale=field("combScale").valueAsNumber,log=field("combLog").checked;
    const density=2**field("combDensity").valueAsNumber;
    for(const key of keys) for(const sign of key==="width"||key==="maxWidth"?[1,-1]:[1]) {
      if(key==="maxWidth"&&d.autoWidth)continue;
      for(const span of ev.curves[key].spans) {
        const tips:Vector3[]=[];
        for(const p of span.teeth(density)) {
          const {z,w}=ev.dimensions(p.x);
          const world=(x:number,y:number)=>key==="width"?new Vector3(x,z,sign*y):new Vector3(x,y,key==="maxWidth"?sign*w:0);
          const length=combLength(p.k,scale,log);
          const tip=world(p.x-length*p.nx,p.y-length*p.ny);
          lines.push([world(p.x,p.y),tip]);tips.push(tip);
        }
        lines.push(tips);
      }
    }
    comb=CreateLineSystem("Guide curvature",{lines},scene);
    comb.color=new Color3(1,.50,.75);
    comb.isPickable=false;
    comb.setEnabled(mode!=="Mesh"&&!field("cut").checked&&roofHeight===1e6);
  }
  function kLegend() {
    const slider=field("kScale"), limit=kBase*2**slider.valueAsNumber;
    slider.style.setProperty("--pct",100*(slider.valueAsNumber+3)/6+"%");
    byId("negative").textContent="−"+limit.toPrecision(3);
    byId("positive").textContent="+"+limit.toPrecision(3);
    material.setFloat("kRange",limit);
  }
  field("kScale").oninput=kLegend;
  canvas.addEventListener("pointermove",e=>{
    probe.hidden=true;
    if(mode!=="Gaussian" || !hull || e.buttons || camera.layerMask===externalLayer) return;
    const hit=scene.pick(e.offsetX,e.offsetY,m=>m===hull);
    const p=hit.pickedPoint,k=hit.getTextureCoordinates("uv2")?.x;
    if(!p||k==null||(field("cut").checked && document.body.classList.contains("advanced") && p.x<selected)) return;
    probe.textContent="X "+p.x.toFixed(2)+" m  ·  K "+k.toPrecision(4)+" m⁻²";
    probe.style.left=Math.max(8,Math.min(e.offsetX+12,canvas.clientWidth-250))+"px";
    probe.style.top=Math.max(5,e.offsetY-35)+"px";probe.hidden=false;
  });
  canvas.addEventListener("pointerleave",()=>probe.hidden=true);
  function display(next:string) {
    labelsDirty=true;
    tools.invalidate();
    mode=next;
    extra.display(next);cabin.show(next==="Shaded"||next==="Wireframe");opacity();
    byId("mode").textContent=next;
    hull?.setEnabled(next!=="Mesh"); triangles?.setEnabled(next==="Mesh"&&field("wall").checked);
    for(const foil of foils) foil.setEnabled(next!=="Mesh"&&next!=="Gaussian");
    byId("meshStats").hidden=next!=="Mesh";
    material.setFloat("mode",["Shaded","Wireframe","Mesh","Gaussian","Zebra"].indexOf(next));
    byId("legend").hidden=next!=="Gaussian";probe.hidden=true;
    comb?.setEnabled(next!=="Mesh"&&!field("cut").checked&&roofHeight===1e6);
    updateLines();
  }
  function updateLines() {
    material.setFloat("rings",byId<HTMLInputElement>("lines").checked||mode==="Wireframe"?sections:0);
  }
  function fit(view=cameraName,domain=boxFit) {
    const [alpha,beta]=view==="Perspective"?[-2.15,1.21]:view==="Top"?[-Math.PI/2,.001]:
                       view==="Front"?[-Math.PI,Math.PI/2]:[-Math.PI/2,Math.PI/2];
    const bounds=hull?.getBoundingInfo().boundingBox;
    const extent=bounds?.extendSize, center=bounds?.center;
    const diameter=extent ? Math.max(extent.y,extent.z)*2:3;
    const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
    let distance=Math.max((view==="Front"?diameter:len)*1.16/Math.max(.25,aspect),
      diameter*1.76+(view==="Perspective"?len*.107:0))/(2*Math.tan(camera.fov/2));
    const targetX=view==="Perspective"&&!field("parallel").checked?len*(.5-.105*len/distance):len/2;
    boxFit=domain&&!!boxBounds;
    if(boxFit&&boxBounds) {
      const [x,y,z,X,Y,Z]=boxBounds;
      const dx=X-x,dy=Y-y,dz=Z-z;
      const width=Math.abs(Math.sin(alpha))*dx+Math.abs(Math.cos(alpha))*dy;
      const depth=Math.abs(Math.cos(alpha))*dx+Math.abs(Math.sin(alpha))*dy;
      const height=Math.abs(Math.cos(beta))*depth+Math.sin(beta)*dz;
      distance=Math.max(width/Math.max(.1,aspect),height)*.63/Math.tan(camera.fov/2)+Math.hypot(dx,dy,dz)/2;
      camera.setTarget(new Vector3((x+X)/2,(z+Z)/2,(y+Y)/2));
    } else if(foils.length&&bounds) {
      const boxes=[bounds,...foils.map(f=>f.getBoundingInfo().boundingBox)];
      const lo=bounds.minimum.clone(),hi=bounds.maximum.clone();
      for(const b of boxes) {lo.minimizeInPlace(b.minimum);hi.maximizeInPlace(b.maximum);}
      const target=lo.add(hi).scale(.5);
      camera.setTarget(target);
      const half=Math.tan(camera.fov/2);
      distance=0;
      for(const b of boxes) for(const p of b.vectors) {
        const {x,y,z}=p.subtract(target),h=x*Math.cos(alpha)+z*Math.sin(alpha);
        const width=Math.abs(x*Math.sin(alpha)-z*Math.cos(alpha));
        const height=Math.abs(y*Math.sin(beta)-h*Math.cos(beta));
        const depth=h*Math.sin(beta)+y*Math.cos(beta);
        distance=Math.max(distance,depth+1.12*Math.max(width/Math.max(.1,aspect),height)/half);
      }
    } else camera.setTarget(new Vector3(origin+targetX,center?.y??0,center?.z??0));
    camera.maxZ=Math.max(2500,distance*6);
    camera.upperRadiusLimit=camera.maxZ*.75;
    camera.minZ=Math.max(.025,distance/20000);
    camera.alpha=alpha; camera.beta=beta; camera.radius=distance;
    camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
    cameraName=view;
    caption(view);
    fitted=true;
  }
  function surface(s:Surface, count:number) {
    const refit=!hull || len!==s.length || origin!==s.origin;
    origin=s.origin;kBase=s.scale;kLegend();
    hull?.dispose(); len=s.length; sections=count;
    hull=new Mesh("OpenCASCADE loft",scene);
    surfaceData(s).applyToMesh(hull);
    hull.material=material;
    gridMaterial.setFloat("lengthX",len).setFloat("originX",origin);
    display(mode==="Mesh"?"Shaded":mode);
    if(refit) fit();
  }
  function showMesh(data?:MeshResult) {
    extra.setResult(data);
    triangles?.dispose(); triangles=undefined;
    if(data) {
      triangles=new Mesh("Body triangles",scene);
      triangleData(data).applyToMesh(triangles); triangles.material=material;
    }
    display(data?"Mesh":mode==="Mesh"?"Shaded":mode);
  }
  function axes() {
    const {w,h,c}=resize(overlay);
    const x=w<500?40:58,y=h-(w<500?38:52), radius=w<500?22:30;
    const transform=camera.getViewMatrix();
    c.font="600 11px Inter"; c.textAlign="center"; c.textBaseline="middle";
    const axes:[string,string,Vector3][]=[
      ["X","#ff7b82",Vector3.Right()],["Y","#77db9a",Vector3.Forward()],["Z","#79afff",Vector3.Up()]
    ];
    for(const [name,color,axis] of axes) {
      const d=Vector3.TransformNormal(axis,transform);
      if (Math.hypot(d.x,d.y)<0.2) continue;
      c.beginPath(); c.moveTo(x,y); c.lineTo(x+d.x*radius,y-d.y*radius); c.strokeStyle=color; c.lineWidth=1.7; c.stroke();
      c.beginPath(); c.arc(x+d.x*radius,y-d.y*radius,2.4,0,Math.PI*2); c.fillStyle=color; c.fill();
      c.fillText(name,x+d.x*(radius+12),y-d.y*(radius+12));
    }
    c.fillStyle="#e0e6ea"; c.beginPath(); c.arc(x,y,3,0,Math.PI*2); c.fill();
    if(field("pointLabels").checked&&camera.layerMask!==externalLayer&&mode!=="Mesh"){
      const entries:Parameters<typeof pointLabels>[1]=[];
      function label(at:InstanceType<typeof Vector3>,index:number,key?:typeof keys[number]){
        const v=Vector3.TransformCoordinates(at,scene.getTransformMatrix());
        if(v.z>=-1&&v.z<=1)entries.push({key,index,x:(1+v.x)*w/2,y:(1-v.y)*h/2});
      }
      circular?.points.forEach((p,index)=>label(new Vector3(p.x,p.z+p.r,p.y),index));
      if(labelProfile&&labelEval)for(const key of keys){
        if(key==="maxWidth"&&labelProfile.autoWidth)continue;
        for(const [index,p] of labelProfile[key].entries()){
          const dim=labelEval.dimensions(p.x);
          const at=key==="width"||key==="maxWidth"?new Vector3(p.x,dim.z,dim.w):new Vector3(p.x,p.y,0);
          label(at,index,key);
        }
      }
      pointLabels(c,entries);
    }
  }
  new ResizeObserver(()=>{
    ratio=Math.min(window.devicePixelRatio || 1,2);
    engine.setHardwareScalingLevel(1/ratio);
    engine.resize();
    material.setFloat("ratio",ratio); gridMaterial.setFloat("ratio",ratio);
    if(fitted && canvas.clientWidth) fit();
  }).observe(canvas);
  let click:{id:number;x:number;y:number}|undefined;
  canvas.addEventListener("pointerdown",e=>{
    fitted=false;
    click=e.button===0&&e.isPrimary?{id:e.pointerId,x:e.clientX,y:e.clientY}:undefined;
  });
  canvas.addEventListener("pointermove",e=>{
    if(click&&Math.hypot(click.x-e.clientX,click.y-e.clientY)>4) click=undefined;
  });
  canvas.addEventListener("pointercancel",()=>click=undefined);
  canvas.addEventListener("pointerup",e=>{
    if(!click||click.id!==e.pointerId) return;
    const start=click;click=undefined;
    if(camera.layerMask===externalLayer)return;
    const mesh=mode==="Mesh"?triangles:hull;
    if(!mesh?.isEnabled()||Math.hypot(start.x-e.clientX,start.y-e.clientY)>4) return;
    const visible=(p:Vector3)=>(!document.body.classList.contains("advanced")||!field("cut").checked||p.x>=selected)&&
      (!(mode==="Shaded"||mode==="Wireframe")||visibleSkin(p));
    let hit=scene.pick(e.offsetX,e.offsetY,m=>m===mesh||foils.includes(m)&&m.isEnabled());
    // Shader cuts don't remove triangles from Babylon's picking geometry.
    if(hit.pickedPoint&&!visible(hit.pickedPoint)) {
      hit=scene.pick(e.offsetX,e.offsetY,m=>m===mesh||foils.includes(m)&&m.isEnabled(),false,camera,(a,b,c,ray)=>{
        const q=ray.intersectsTriangle(a,b,c);
        return !!q&&visible(ray.origin.add(ray.direction.scale(q.distance)));
      });
    }
    if(!hit.pickedPoint) return;
    const {alpha,beta,radius}=camera;
    camera.setTarget(hit.pickedPoint.clone());
    camera.alpha=alpha;camera.beta=beta;camera.radius=radius;
    camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
    camera.inertialPanningX=camera.inertialPanningY=0;
    fitted=boxFit=false;
  });
  canvas.addEventListener("wheel",()=>{fitted=false;});

  byId("fit").onclick=()=>fit("Perspective");
  field("lines").onchange=()=>{field("isoLines").checked=field("lines").checked;updateLines();};
  field("isoLines").onchange=()=>{field("lines").checked=field("isoLines").checked;updateLines();};
  function showGround(on:boolean){
    ground.setEnabled(on);
    field("showGround").checked=field("externalGround").checked=on;
    byId("grid").setAttribute("aria-pressed",String(on));
    tools.invalidate();
  }
  byId("grid").onclick=()=>{
    field("showGround").checked=!ground.isEnabled();
    field("showGround").dispatchEvent(new Event("change"));
  };
  let preset=cameraName;
  function caption(name:string) {
    preset=name;
    byId("cameraName").textContent=field("parallel").checked?(name==="Perspective"?"Parallel":name+" · Parallel"):name;
  }
  function projection(){
    camera.mode=field("parallel").checked?1:0;
    caption(preset);
    tools.invalidate();
  }
  field("parallel").onchange=projection;
  document.querySelectorAll<HTMLElement>("[data-camera]").forEach(b=>b.onclick=()=>fit(b.dataset.camera!));
  document.querySelectorAll<HTMLElement>("[data-mode]").forEach(b=>b.onclick=()=>display(b.dataset.mode!));
  let previous=Matrix.Zero();
  const replay=byId<HTMLDialogElement>("shapeReplay");
  engine.runRenderLoop(()=>{
    if(!canvas.clientWidth||replay?.open) return;
    camera.panningSensibility=canvas.clientHeight*2.6/camera.radius;
    if(camera.mode===1){
      const h=camera.radius*Math.tan(camera.fov/2),w=h*canvas.clientWidth/Math.max(1,canvas.clientHeight);
      camera.orthoLeft=-w;camera.orthoRight=w;camera.orthoTop=h;camera.orthoBottom=-h;
    }
    material.setVector3("eye",camera.mode===1?camera.position.subtract(camera.target).normalize().scale(1e6):camera.position);
    scene.render();
    const moved=!previous.equals(scene.getTransformMatrix())||overlay.width!==Math.round(overlay.clientWidth*ratio);
    tools.update(moved,mode!=="Mesh");
    if(moved||labelsDirty) {
      labelsDirty=false;previous.copyFrom(scene.getTransformMatrix()); axes();
    }
  });
  function snapshot() {
    return {alpha:camera.alpha,beta:camera.beta,radius:camera.radius,target:camera.target.asArray(),
      mode:mode==="Mesh"?"Shaded":mode,cameraName:preset,parallel:field("parallel").checked,
      grid:ground.isEnabled()};
  }
  function restore(v:ReturnType<typeof snapshot>) {
    if(!Array.isArray(v?.target)||v.target.length!==3||![...v.target,v.alpha,v.beta,v.radius].every(x=>Number.isFinite(x)&&Math.abs(x)<1e6)||v.radius<.3) return;
    if(["Shaded","Wireframe","Gaussian","Zebra"].includes(v.mode)) display(v.mode);
    if(["Perspective","Side","Top","Front"].includes(v.cameraName)) cameraName=v.cameraName;
    preset=["Cabin","Reference","Evacuation"].includes(v.cameraName)?v.cameraName:cameraName;
    field("parallel").checked=v.parallel===true;projection();
    camera.setTarget(Vector3.FromArray(v.target));camera.alpha=v.alpha;camera.beta=v.beta;
    camera.maxZ=Math.max(2500,v.radius*6);camera.upperRadiusLimit=camera.maxZ*.75;camera.radius=v.radius;
    camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
    camera.inertialPanningX=camera.inertialPanningY=0;
    if(typeof v.grid==="boolean"&&v.grid!==ground.isEnabled()) byId("grid").click();

    fitted=boxFit=false;
  }
  function cabinHit(x:number,y:number,deck:number) {
    if((mode!=="Shaded"&&mode!=="Wireframe")||
       (roofHeight===1e6&&material.alpha>=1&&hull?.isEnabled()))return;
    const hit=cabin.pick(x,y,deck);if(!hit)return;
    const {point,target}=hit;
    if(field("cut").checked&&point.x<selected)return;
    // Intersect the pointer ray with the horizontal plane through the grab.
    // In a side-on view, project onto a vertical plane and allow only X.
    const matrix=Matrix.Identity();
    const ray=(u:number,v:number)=>scene.createPickingRay(u,v,matrix,camera);
    const axis=Math.abs(ray(x,y).direction.y)>.12?"y":"z";
    return {target,delta:(u:number,v:number)=>{
      const {origin,direction}=ray(u,v);
      if(Math.abs(direction[axis])<1e-5)return;
      const t=(point[axis]-origin[axis])/direction[axis];
      if(t<=0)return;
      return {dx:origin.x+t*direction.x-point.x,dy:axis==="y"?origin.z+t*direction.z-point.z:0};
    }};
  }
  return {showGround,labels:()=>{labelsDirty=true;},surface,wings,showMesh,profiles,payload:payloadLayer(scene),tailPlanes:extra.tailPlanes,structure:extra.structure,tools,snapshot,restore,cabinHit,planes:extra.planes,
    reference:(models:Reference[],focus?:number,isolate=false)=>{
      labelsDirty=true;camera.layerMask=isolate&&models.length?externalLayer:normalLayers;
      tools.invalidate();
      const sphere=extra.showReference(models,focus);
      tools.update(false,mode!=="Mesh");
      if(!sphere) return;
      const distance=Math.max(.31,1.12*sphere.radiusWorld/Math.sin(camera.fov/2)*Math.max(1,canvas.clientHeight/canvas.clientWidth));
      camera.setTarget(sphere.centerWorld.clone());camera.maxZ=Math.max(2500,6*distance);
      camera.upperRadiusLimit=camera.maxZ*.75;camera.radius=distance;
      camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
      fitted=boxFit=false;caption("Reference");
    },
    evacuationCamera:(p:Plan)=>{
      const slides=p.exits.map(e=>slideFor(p,e)).filter(s=>!!s);
      if(!slides.length) return;
      const low=Math.min(...slides.map(s=>s.endY)),w=Math.max(...slides.map(s=>Math.abs(s.y)));
      const mid=(p.body.a+p.body.b)/2,aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
      camera.setTarget(new Vector3(mid,p.ground/2,(low+w)/2));
      camera.alpha=-Math.PI/2;camera.beta=.72;
      camera.radius=Math.max((p.body.b-p.body.a+1)/aspect,w-low+Math.abs(p.ground)*.68+2)*.62/Math.tan(camera.fov/2);
      camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
      caption("Evacuation");fitted=boxFit=false;
    },
    setCabin,setAft:(a:Plan["aft"])=>{aftLimits(a);cabin.setAft(a);},animate:cabin.animate,
    roof:(height:number,deck:number)=>{
      roof(height,deck);comb?.setEnabled(mode!=="Mesh"&&!field("cut").checked&&height===1e6);
    },
    cabinCamera:(start:number,end:number,z:number)=>{
      display("Shaded");
      const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
      const radius=Math.max((end-start+1)*1.17/Math.max(.25,aspect),7.4)/(2*Math.tan(camera.fov/2));
      camera.setTarget(new Vector3((start+end)/2,z+.5,0));
      camera.alpha=-Math.PI/2;camera.beta=.64;camera.radius=radius;
      camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
      fitted=false;boxFit=false;caption("Cabin");
    },
    select:(x:number)=>{
      tools.invalidate();
      selected=x;material.setFloat("selected",x);
      extra.clip(document.body.classList.contains("advanced")&&field("cut").checked?x:-1e6);
      cabin.clip(document.body.classList.contains("advanced")&&field("cut").checked?x:-1e6);
    },
    reveal:()=>{field("translucent").checked=true;display("Shaded");},
    shape:()=>{if(mode==="Mesh") display("Shaded");},
    domain:(bounds?:number[],refit=false)=>{
      const changed=boxBounds?.join()!==bounds?.join();
      boxBounds=bounds;extra.domain(bounds);
      if(refit||(changed&&boxFit)) fit(cameraName,!!bounds);
    },
    fitBody:()=>fit(cameraName,false),
    flow:(outer:boolean,cells:string,value:number)=>{
      display("Mesh");extra.showFlow(outer,cells,value);
    }
  };
}
