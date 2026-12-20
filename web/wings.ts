import {byId} from "./model";
import {VertexData} from "./vendor/babylon.js";

export const parts=["wing","tail","fin"] as const;
type Part=typeof parts[number];
const limits={
  x:["Root LE X (m)",-300,300],z:["Root LE Z (m)",-100,100],
  span:["Full span (m)",.1,300],sweep:["LE sweep (°)",-65,75],
  root:["Root chord (m)",.05,100],tip:["Tip chord (m)",.05,100],
  incidence:["Incidence (°)",-20,20],dihedral:["Dihedral (°)",-35,45],thick:["Thickness (%)",5,30]
} as const;
type Key=keyof typeof limits;
type Planform=Record<Key,number>&{enabled:boolean};
export type Wings=Record<Part,Planform>;
const attributes=Object.keys(limits) as Key[];
const transport:Wings={
  "wing": {
    "enabled": true,
    "x": 12.3,
    "z": -0.85,
    "span": 34,
    "root": 6.25,
    "tip": 1.55,
    "sweep": 28,
    "thick": 12,
    "incidence": 2,
    "dihedral": 5
  },
  "tail": {
    "enabled": true,
    "x": 30.8,
    "z": 0.85,
    "span": 12.8,
    "root": 3.85,
    "tip": 1.3,
    "sweep": 31,
    "thick": 10,
    "incidence": 0,
    "dihedral": 6
  },
  "fin": {
    "enabled": true,
    "x": 28.9,
    "z": 1,
    "span": 7.8,
    "root": 5.6,
    "tip": 1.65,
    "sweep": 36,
    "thick": 11,
    "incidence": 0,
    "dihedral": 0
  }
};
const rad=Math.PI/180;
export function defaultWings(a=0,b=37.6) {
  const scale=(b-a)/37.6,copy=structuredClone(transport);
  for(const name of parts) {
    const w=copy[name];w.enabled=false;
    for(const k of ["x","z","span","root","tip"] as const) {
      const [,min,max]=limits[k];
      w[k]=Math.max(min,Math.min(max,Number((scale*w[k]+(k==="x"?a:0)).toFixed(3))));
    }
  }
  return copy;
}

export function readWings(raw?:Wings,a=0,b=37.6) {
  if(raw==null) return defaultWings(a,b);
  for(const n of parts) {
    const w=raw[n];
    if(!w||typeof w.enabled!=="boolean"||!attributes.every(k=>{
      const [,min,max]=limits[k];
      return Number.isFinite(w[k])&&w[k]>=min&&w[k]<=max;
    })) throw Error("Invalid wing or tail settings");
  }
  return raw;
}

// Match the cosine-spaced NACA 00xx interpolation stations in Wings.jl.
function station(w:Planform,fin:boolean,side:number,i:number,sign:number) {
    const d=Math.abs(side)*w.span/(fin?1:2),c=side?w.tip:w.root;
    const t=Math.sin(Math.PI*i/64)**2;
    const h=sign*w.thick*.05*(.2969*Math.sqrt(t)-.126*t-.3516*t*t+.2843*t**3-.1036*t**4);
    const x=w.x+d*Math.tan(rad*w.sweep),s=Math.sin(rad*w.incidence),b=Math.cos(rad*w.incidence);
    if(fin) return [x+c*t,w.z+d,c*h,t];
    return [x+c*(t*b+h*s),w.z+d*Math.tan(rad*w.dihedral)+c*(h*b-t*s),side*d,t];
}

// Each tapered half is the convex hull of its two airfoil sections.
type P={x:number;y:number};
export function outlines(wings:Wings|undefined,side:boolean) {
  const paths:P[][]=[];
  if(!wings||(byId("wingsPanel").hidden&&!byId<HTMLInputElement>("wingContours").checked)) return paths;
  for(const name of parts) {
    const w=wings[name],fin=name==="fin";
    if(!w.enabled) continue;
    for(const dir of side||fin?[1]:[-1,1]) {
      const points:P[]=[];
      for(const row of [0,dir]) for(const sign of [-1,1]) for(let i=0;i<=32;i++) {
        const [x,z,y]=station(w,fin,row,i,sign);
        points.push({x,y:side?z:y});
      }
      function half(points:P[]) {
        const p:P[]=[];
        for(const c of points) {
          while(p.length>=2) {
            const a=p[p.length-2],b=p[p.length-1];
            if((b.x-a.x)*(c.y-a.y)>(b.y-a.y)*(c.x-a.x)) break;
            p.pop();
          }
          p.push(c);
        }
        return p.slice(0,-1);
      }
      points.sort((a,b)=>a.x-b.x||a.y-b.y);
      paths.push([...half(points),...half(points.reverse())]);
    }
  }
  return paths;
}

export function drawOutlines(paths:P[][],c:CanvasRenderingContext2D,X:(v:number)=>number,Y:(v:number)=>number) {
  c.save();
  const light=byId<HTMLInputElement>("lightBackground").checked;
  c.fillStyle=light?"#2882bf20":"#62c7f32b";c.strokeStyle=light?"#1874a8":"#65ccf9";c.lineWidth=1.25;
  for(const path of paths) {
    c.beginPath();
    for(const p of path) c.lineTo(X(p.x),Y(p.y));
    c.closePath();c.fill();c.stroke();
  }
  c.restore();
}

// Independent caps and upper/lower skins keep the trailing edge sharp.
export function wingData(w:Planform,fin:boolean) {
  const data=new VertexData(),positions:number[]=[],indices:number[]=[],uv:number[]=[],normals:number[]=[];
  const point=(side:number,i:number,sign:number)=>{
    const [x,z,y,t]=station(w,fin,side,i,sign);
    positions.push(x,z,y);
    // Negative U excludes these patches from fuselage-only guides.
    uv.push(t-3,side*.5+.5);
  };
  function strip(side:number,sign:number) {
    const start=positions.length/3,cap=!sign;
    for(let i=0;i<=32;i++) {
      if(cap) {point(side,i,1);point(side,i,-1);}
      else {point(0,i,sign);point(side,i,sign);}
      if(i) {
        const j=start+2*i;
        const forward=cap?side>0:side*sign>0;
        if(forward!==fin) indices.push(j-2,j,j-1,j,j+1,j-1);
        else indices.push(j-2,j-1,j,j,j-1,j+1);
      }
    }
  }
  for(const side of fin?[1]:[-1,1]) for(const sign of [1,-1,0]) strip(side,sign);
  VertexData.ComputeNormals(positions,indices,normals);
  data.positions=positions;data.indices=indices;data.normals=normals;data.uvs=uv;
  data.uvs2=new Float32Array(uv.length);
  return data;
}

export function wingPanel(state:{wings:Wings},edit:(action:()=>void)=>void) {
  const fields=byId("wingFields"),picker=byId<HTMLSelectElement>("wingPart");
  const part=()=>picker.value as Part;
  const toggle=byId<HTMLInputElement>("wingEnabled");
  const controls={} as Record<Key,HTMLInputElement>;
  for(const k of attributes) {
    const [label,min,max]=limits[k];
    const wrap=document.createElement("label");
    wrap.innerHTML='<span>'+label+'</span><div class="input"><input type="number" step="any" required></div>';
    const el=controls[k]=wrap.querySelector("input")!;
    el.id="wing-"+k;el.min=String(min);el.max=String(max);
    el.onchange=()=>{
      if(el.reportValidity()) edit(()=>{state.wings[part()][k]=el.valueAsNumber;});
    };
    fields.append(wrap);
  }
  picker.onchange=refresh;
  toggle.onchange=()=>edit(()=>{state.wings[part()].enabled=toggle.checked;});
  byId("wingAll").onclick=()=>edit(()=>{for(const n of parts) state.wings[n].enabled=true;});
  byId("wingNone").onclick=()=>edit(()=>{for(const n of parts) state.wings[n].enabled=false;});
  function refresh() {
    const w=state.wings[part()],fin=part()==="fin";
    toggle.checked=w.enabled;
    for(const k of attributes) {
      const el=controls[k],parent=el.closest("label")!;
      parent.hidden=fin&&(k==="dihedral"||k==="incidence");
      el.value=String(w[k]);
      if(k==="span") parent.firstElementChild!.textContent=fin?"Height (m)":"Full span (m)";
    }
    const area=w.span*(w.root+w.tip)/2;
    byId("wingStats").textContent=area.toFixed(2)+" m² gross  ·  AR "+(w.span*w.span/area).toFixed(2);
    byId("wingStatus").textContent=parts.filter(n=>state.wings[n].enabled).length+" of 3 enabled";
  }
  return refresh;
}
