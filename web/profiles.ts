import {alignPoints,clamp,fine,canX,canY,type Motion} from "./model";
import PRESETS from "./presets.json";

export type Tailstrike={enabled:boolean;x:number;y:number;z:number;pitch:number;bank:number;bankPitch:number};
export type PayloadSphere={x:number;y:number;z:number;r:number;symmetric?:boolean};
export type Profiles = Omit<typeof PRESETS.transport,Key|"sections"> & Record<Key,Anchor[]> & {sections:Station[];payloadSpheres?:PayloadSphere[];tailstrike?:Tailstrike;noseBlendLength?:number;autoWidth?:boolean;baseHeight?:number;baseWidth?:number};
export type Key = "crown"|"keel"|"width"|"maxWidth";
export type Adapt="both"|"left"|"right";
export type Anchor = (typeof PRESETS.transport)["crown"][number] & {motion?:Motion;continuity?:number;adapt?:Adapt;radiusFixed?:boolean;piece?:{shape:string;poles:Point[]}};
export type Station = (typeof PRESETS.transport)["sections"][number] & {seconds?:number[][]};
export type Exponent = "nWidth"|"nUpper"|"nLower";
export type ProfileState = {profile:Profiles|null; key:Key; anchor:number; station:number};
export type Point = {x:number; y:number};
export type Sample = Point & {nx:number; ny:number; k:number; angle:number};
export const combLength=(k:number,scale:number,log:boolean)=>
  scale*(log ? Math.sign(k)*Math.log10(1+100*Math.abs(k)) : k);
export const envelopeKeys:Key[]=["crown","keel","width"];
export const keys:Key[]=[...envelopeKeys,"maxWidth"];
export const exponents:Exponent[]=["nWidth","nUpper","nLower"];
export const colors={crown:"#bcf669",keel:"#62c5fa",width:"#4fdfbd",maxWidth:"#ffa278",station:"#bf96ff",slice:"#ffd36e"};
export const domain=(d:Profiles)=>[Math.max(...envelopeKeys.map(k=>d[k][0].x)),Math.min(...envelopeKeys.map(k=>d[k].at(-1)!.x))];
export function canDeleteAnchor(d:Profiles,k:Key,i:number) {
  return i>0&&i<d[k].length-1;
}

// A nose radius belongs to one projection. Both outgoing curves point aft,
// so their geometric curvatures agree with opposite signs in side view.
export function setNose(d:Profiles,plan:boolean,k:number,level:number) {
  for(const key of (plan?["width"]:["crown","keel"]) as Key[]) {
    const p=d[key][0],sign=key==="keel"?-1:1;
    p.tanL=p.tanR=90*sign;
    p.curvL=p.curvR=-sign*Math.min(100,Math.abs(k));
    p.continuity=level===3?3:2;p.locked=true;
    delete p.adapt;
  }
}
export function normalizeEnds(d:Profiles) {
  const c=d.crown[0],k=d.keel[0],w=d.width[0];
  const guides=envelopeKeys.map(key=>d[key]);
  if(!d.autoWidth&&d.maxWidth)guides.push(d.maxWidth);
  const x=Math.min(...guides.map(g=>g[0].x)),tail=Math.max(...guides.map(g=>g.at(-1)!.x));
  c.y=k.y=(c.y+k.y)/2;w.y=0;
  for(const g of guides) {
    g[0].x=x;g.at(-1)!.x=tail;
    if(g[0].motion==="next")g[0].motion="free";
  }
  setNose(d,false,(Math.abs(c.curvR)+Math.abs(k.curvR))/2,c.continuity??2);
  setNose(d,true,w.curvR,w.continuity??2);
  if(!d.autoWidth&&d.maxWidth)d.maxWidth[0].y=c.y;
}
export function endMotion(d:Profiles,key:Key,first:boolean) {
  const pts=envelopeKeys.map(k=>d[k].at(first?0:-1)!);
  const paired=first||d.baseHeight!==undefined;
  return {x:pts.every(p=>canX(p.motion)),y:key==="width"?!first&&d.baseWidth===undefined&&canY(pts[2].motion):
    paired?canY(pts[0].motion)&&canY(pts[1].motion):canY(d[key].at(-1)!.motion)};
}
export function moveEnd(d:Profiles,key:Key,first:boolean,x:number,y:number) {
  const guides=envelopeKeys.map(k=>d[k]);
  if(!d.autoWidth&&d.maxWidth)guides.push(d.maxWidth);
  const [a,b]=domain(d),allowed=endMotion(d,key,first);
  const [high,low,width]=guides.map(g=>g.at(first?0:-1)!);
  if(allowed.x) {
    const lo=first?-50:Math.max(a+1,...guides.map(g=>g.at(-2)!.x+.05));
    const hi=first?Math.min(b-1,...guides.map(g=>g[1].x-.05)):250;
    for(const g of guides)g.at(first?0:-1)!.x=fine(clamp(x,lo,hi));
  }
  if(!allowed.y)return;
  if(first)high.y=low.y=fine(clamp(y,-20,20));
  else if(key==="width")width.y=fine(clamp(y,0,20));
  else if(d.baseHeight!==undefined) {
    const height=d.baseHeight;
    const prev=low.y;
    low.y=fine(clamp(y-(key==="crown"?height:0),-20,20-height));
    high.y=low.y+height;
    if(!d.autoWidth)d.maxWidth.at(-1)!.y+=low.y-prev;
  } else if(key==="crown")high.y=fine(clamp(y,low.y,20));
  else low.y=fine(clamp(y,-20,high.y));
}


// Blend into the automatic midline over the first 5% of the body.
// The quintic's first two derivatives vanish at both ends.
function noseBlend(t:number) {
  t=clamp(t,0,1);
  return t**3*(10+t*(-15+6*t));
}
export function preset(name:keyof typeof PRESETS) {
  const d=structuredClone(PRESETS[name]) as Profiles;
  normalizeEnds(d);syncWidthGuide(d);
  return d;
}

// Seed handles from the same nose blend and midline as the automatic loft.
// Selecting the guide leaves the shape unchanged until a handle is edited.
export function syncWidthGuide(d:Profiles) {
  const [a,b]=domain(d);
  if(d.maxWidth&&!d.autoWidth) {
    d.maxWidth[0].tanL=d.maxWidth[0].tanR=0;
    d.maxWidth.at(-1)!.x=b;
    if(d.maxWidth[1].x-a>=.049999)d.maxWidth[0].x=a;
    for(const i of [0,-1]) {
      const top=d.crown.at(i)!,bottom=d.keel.at(i)!;
      if(top.x===bottom.x&&top.y===bottom.y&&top.x===d.width.at(i)!.x){
        const p=d.maxWidth.at(i)!,next=d.maxWidth.at(i===0?1:-2)!;
        if((i===0?next.x-top.x:top.x-next.x)>=.049999) {
          p.x=top.x;p.y=top.y;
        }
      }
    }
    return;
  }
  const top=guideCurve(d.crown),bottom=guideCurve(d.keel);
  const nose=(top.atX(a).y+bottom.atX(a).y)/2;
  const mid=(x:number)=>nose+((top.atX(x).y+bottom.atX(x).y)/2-nose)*noseBlend((x-a)/(d.noseBlendLength??(b-a)/20));
  const xs=[a,b,fine((a+b)/2)];
  for(const key of envelopeKeys)for(const {x} of d[key]) {
    if(xs.length<24&&x>a&&x<b&&xs.every(v=>Math.abs(x-v)>=Math.max(.06,(b-a)*.024)))xs.push(x);
  }
  const dx=Math.min(.01,(b-a)*.001);
  d.autoWidth=true;
  d.maxWidth=xs.sort((x,y)=>x-y).map(x=>{
    const lo=Math.max(a,x-dx),hi=Math.min(b,x+dx);
    const angle=x===a?0:fine(Math.atan2(mid(hi)-mid(lo),hi-lo)*180/Math.PI);
    return {x,y:fine(mid(x)),tanL:angle,tanR:angle,curvL:0,curvR:0,locked:true};
  });
}

export function moveClosedTip(d:Profiles,key:Key,index:number,x:number,y:number) {
  if(index!==0||key==="maxWidth")return false;
  moveEnd(d,key,true,x,y);return true;
}

// Each guide span is a quintic Bezier segment. Match the reference handle
// lengths and monotonicity constraints used in Julia's compute_span_quintic.
function controls(a:Anchor,b:Anchor) {
  const dx=b.x-a.x, len=Math.hypot(dx,b.y-a.y);
  function pair(p:Anchor,sign:number,angle:number,k:number) {
    const c=Math.cos(angle*Math.PI/180), s=Math.sin(angle*Math.PI/180);
    let d=.65*len;
    if(Math.abs(k)>1e-6) d=Math.min(d,Math.sqrt(1.8*len/Math.abs(k)));
    if(sign===1&&Math.abs(angle)===90&&continuity(p)===3&&k)d=Math.min(d,Math.sqrt(2*dx/Math.abs(k)));
    if(sign*k*s>1e-9 && c>1e-3) d=Math.min(d,3.8*c/Math.abs(k*s));
    for(let i=0;i<18 && Math.max(d*c/5,2*d*c/5-sign*k*d*d*s/20)>.47*dx;i++) d*=.74;
    d=Math.max(d,1e-4*len);
    const x1=clamp(d*c/5,0,.48*dx), x2=clamp(2*d*c/5-sign*k*d*d*s/20,x1,.49*dx);
    return [{x:p.x+sign*x1,y:p.y+sign*d*s/5},{x:p.x+sign*x2,y:p.y+sign*2*d*s/5+k*d*d*c/20}];
  }
  return [a,...pair(a,1,a.tanR,a.curvR),...pair(b,-1,b.tanL,b.curvL).reverse(),b];
}

function derivative(q:Point[]) {
  const degree=q.length-1;
  return q.slice(1).map((p,i)=>({x:degree*(p.x-q[i].x),y:degree*(p.y-q[i].y)}));
}
export const continuity=(p:Anchor)=>p.continuity??(p.locked?2:0);
export type RadiusSide="left"|"right"|"both";
export function setRadius(p:Anchor,side:RadiusSide,radius:number,sign:number) {
  if(!(radius>=.01)||![-1,1].includes(sign))throw Error("Minimum radius is 0.01 m.");
  const k=sign/radius;
  if(side!=="right")p.curvL=k;
  if(side!=="left")p.curvR=k;
  if(continuity(p)>=2&&p.curvL!==p.curvR){p.continuity=1;p.locked=false;}
  if(continuity(p)===3)p.radiusFixed=true;
  else delete p.radiusFixed;
}
const balanced=(p:Anchor)=>!!p.radiusFixed&&(!p.adapt||p.adapt==="both");
export function follows(p:Anchor,side:"L"|"R",curvature=false) {
  return continuity(p)>=(curvature?2:1)&&p.adapt===(side==="L"?"left":"right");
}
// Signed curvature derivative with respect to arc length. Two adjacent
// quintics generally have different parameter speeds.
export function curvatureRate(q:Point[],end:boolean) {
  const v=derivative(q),a=derivative(v),j=derivative(a);
  const V=v.at(end?-1:0)!,A=a.at(end?-1:0)!,J=j.at(end?-1:0)!;
  const s=V.x*V.x+V.y*V.y;
  return (V.x*J.y-V.y*J.x)/(s*s)-3*(V.x*A.y-V.y*A.x)*(V.x*A.x+V.y*A.y)/(s*s*s);
}
export function elevate(q:Point[]) {
  const n=q.length;
  return [q[0],...q.slice(1).map((b,j)=>{
    const t=(j+1)/n,a=q[j];return {x:t*a.x+(1-t)*b.x,y:t*a.y+(1-t)*b.y};
  }),q.at(-1)!];
}
// Degree elevation leaves the original curve unchanged. On the follower
// only, the third pole controls the curvature rate without changing G0–G2
// or any derivative through G3 at the opposite end of the span.
export function spanShape(a:Anchor,b:Anchor) {
  return JSON.stringify([a.x,a.y,a.tanR,a.curvR,continuity(a),b.x,b.y,b.tanL,b.curvL,continuity(b)]);
}
function spanPoles(pts:Anchor[],i:number) {
  const a=pts[i],b=pts[i+1],q=controls(a,b);
  if(a.piece&&a.piece.shape===spanShape(a,b))return a.piece.poles;
  const start=i>0&&continuity(a)===3&&(a.adapt==="right"||balanced(a));
  const end=i+2<pts.length&&continuity(b)===3&&(b.adapt==="left"||balanced(b));
  const nose=i===0&&continuity(a)===3&&Math.abs(a.tanR)===90;
  if(!start&&!end&&!nose) return q;
  const elevated=elevate(elevate(q));
  function match(atEnd:boolean,target:number) {
    const v=derivative(q).at(atEnd?-1:0)!,speed2=v.x*v.x+v.y*v.y;
    const factor=balanced(atEnd?b:a) ? .5 : 1;
    const dy=factor*(target-curvatureRate(q,atEnd))*speed2**2/((atEnd?-210:210)*v.x);
    if(Number.isFinite(dy)&&Math.abs(dy)<4*Math.hypot(b.x-a.x,b.y-a.y)) elevated[atEnd?4:3].y+=dy;
  }
  // At a vertical nose the initial acceleration has no Y component.
  // Set X''' = 0 on both branches to give zero dκ/ds through the join.
  if(nose)elevated[3].x=3*elevated[2].x-2*elevated[0].x;
  if(start) match(false,curvatureRate(controls(pts[i-1],a),true));
  if(end) match(true,curvatureRate(controls(b,pts[i+2]),false));
  return elevated;
}
export function rateGap(pts:Anchor[],i:number) {
  return curvatureRate(spanPoles(pts,i-1),true)-curvatureRate(spanPoles(pts,i),false);
}
// G3 consumes the shared curvature as a degree of freedom. Revisit
// adjacent joins after each sweep because their endpoint jets interact.
export function constrain(pts:Anchor[]) {
  alignPoints(pts);
  const solved:number[]=[];
  pts.forEach((p,i)=>{
    const level=continuity(p);
    if(level>0) {if(p.adapt==="right") p.tanR=p.tanL;else p.tanL=p.tanR;}
    if(level>1) {if(p.adapt==="right") p.curvR=p.curvL;else p.curvL=p.curvR;}
    if(level===3&&i>0&&i<pts.length-1) solved.push(i);
  });
  for(let pass=0;pass<18;pass++) {
    let done=true;
    for(const i of solved) {
      if(pts[i].radiusFixed||pts[i].adapt&&pts[i].adapt!=="both") continue;
      const p=pts[i],k=p.curvR,f=rateGap(pts,i);
      if(Math.abs(f)<1e-7) continue;
      done=false;
      const value=(n:number)=>{p.curvL=p.curvR=n;return rateGap(pts,i);};
      const eps=1e-5*(1+Math.abs(k)),slope=(value(k+eps)-value(k-eps))/(2*eps);
      let next=k;
      if(Math.abs(slope)>1e-12) {
        const step=clamp(-f/slope,-100-k,100-k);
        for(let fraction=1;fraction>.001;fraction*=.5) {
          if(Math.abs(value(k+step*fraction))<Math.abs(f)) {next=k+step*fraction;break;}
        }
      }
      value(next);
    }
    if(done) break;
  }
  pts.forEach((p,i)=>{
    if(p.piece&&(!pts[i+1]||spanShape(p,pts[i+1])!==p.piece.shape))delete p.piece;
  });
  return solved.filter(i=>!(Math.abs(rateGap(pts,i))<1e-5));
}
const choose=[[1,3,3,1],[1,4,6,4,1],[1,5,10,10,5,1],[1,6,15,20,15,6,1],[1,7,21,35,35,21,7,1]];
function bezier(q:Point[],t:number) {
  let x=0,y=0;
  const n=q.length-1;
  for(let i=0;i<=n;i++) {
    const b=choose[n-3][i]*(1-t)**(n-i)*t**i;
    x+=b*q[i].x; y+=b*q[i].y;
  }
  return {x,y};
}

export function guideCurve(points:Anchor[]) {
  const spans=points.slice(1).map((b,i)=>{
    const poles=spanPoles(points,i), first=derivative(poles), second=derivative(first);
    function at(t:number):Sample {
      const p=bezier(poles,t), v=bezier(first,t), a=bezier(second,t);
      const ds=Math.max(1e-12,Math.hypot(v.x,v.y));
      const k=(v.x*a.y-v.y*a.x)/(ds**3);
      return {...p,k,nx:-v.y/ds,ny:v.x/ds,angle:Math.atan2(v.y,v.x)*180/Math.PI};
    }
    // Keep both one-sided values at a join. Never draw across a break.
    const samples=Array.from({length:129},(_,j)=>at(j/128));
    const teeth=(density:number)=>samples.filter((_,j)=>j%(128/density)===0);
    return {poles,at,samples,teeth};
  });
  function atX(x:number) {
    if(x<=points[0].x)return spans[0].at(0);
    if(x>=points.at(-1)!.x)return spans.at(-1)!.at(1);
    const span=spans.find(s=>s.poles.at(-1)!.x>=x)??spans.at(-1)!;
    let lo=0, hi=1;
    for(let i=0;i<32;i++) {
      const t=(lo+hi)/2;
      if(bezier(span.poles,t).x<x) lo=t; else hi=t;
    }
    return span.at((lo+hi)/2);
  }
  return {spans,atX};
}

// Natural cubic interpolation in X, equivalent to the server's B-spline solve.
export function law(stations:Station[],key:Exponent) {
  const x=stations.map(s=>s.x), v=stations.map(s=>s[key]), n=x.length;
  const h=x.slice(1).map((xi,i)=>xi-x[i]);
  const m=Array(n).fill(0) as number[], l=m.slice();
  for(let i=1;i<n-1;i++) {
    const pivot=2*(h[i]+h[i-1])-h[i-1]*l[i-1];
    l[i]=h[i]/pivot;
    m[i]=(6*((v[i+1]-v[i])/h[i]-(v[i]-v[i-1])/h[i-1])-h[i-1]*m[i-1])/pivot;
  }
  for(let i=n-2;i>0;i--) m[i]-=l[i]*m[i+1];
  const coeff=(i:number)=>stations[i].seconds?.[exponents.indexOf(key)]??[m[i],m[i+1]];
  function value(pos:number){
    if(pos<=x[0]) return v[0];
    if(pos>=x[n-1]) return v[n-1];
    const i=x.findIndex(t=>t>=pos)-1;
    const b=(pos-x[i])/h[i],a=1-b;
    const [u,w]=coeff(i);
    return clamp(a*v[i]+b*v[i+1]+((a**3-a)*u+(b**3-b)*w)*h[i]**2/6,.35,12);
  }
  // Recover the original cubic on a retained subinterval after a cut.
  value.seconds=(lo:number,hi:number)=>{
    const mid=(lo+hi)/2;
    if(mid<=x[0]||mid>=x[n-1])return [0,0];
    const i=x.findIndex(t=>t>=mid)-1,[a,b]=coeff(i);
    return [lo,hi].map(at=>a+(b-a)*(at-x[i])/h[i]);
  };
  return value;
}
export function evaluator(d:Profiles) {
  const curves={crown:guideCurve(d.crown),keel:guideCurve(d.keel),width:guideCurve(d.width),
    maxWidth:guideCurve(d.maxWidth??d.crown)};
  const [width,upper,lower]=exponents.map(k=>law(d.sections,k));
  const [start,stop]=domain(d);
  const nose=(curves.crown.atX(start).y+curves.keel.atX(start).y)/2;
  function dimensions(x:number) {
    const top=curves.crown.atX(x).y, bottom=curves.keel.atX(x).y;
    const w=Math.max(0,curves.width.atX(x).y), h=Math.max(0,(top-bottom)/2), mid=(top+bottom)/2;
    const requested=d.autoWidth||!d.maxWidth? nose+(mid-nose)*noseBlend((x-start)/(d.noseBlendLength??(stop-start)/20)):curves.maxWidth.atX(x).y;
    const z=clamp(requested,mid-.98*h,mid+.98*h);
    const nWidth=width(x),nUpper=upper(x),nLower=lower(x);
    return {x,w,h,z,mid,up:Math.max(0,top-z),down:Math.max(0,z-bottom),limited:Math.abs(z-requested)>1e-6,nWidth,nUpper,nLower};
  }
  function section(x:number) {
    const dim=dimensions(x),{w,z,up,down,nWidth,nUpper,nLower}=dim;
    const power=(v:number,n:number)=>Math.abs(v)<1e-12 ? 0 : Math.sign(v)*Math.abs(v)**(2/n);
    const ring=Array.from({length:192},(_,i)=>{
      const t=i*Math.PI/96;
      return {x:w*power(Math.cos(t),nWidth),y:z+(i<96?up:down)*power(Math.sin(t),i<96?nUpper:nLower)};
    });
    const area=Math.abs(ring.reduce((a,p,i)=>{
      const next=ring[(i+1)%ring.length]; return a+p.x*next.y-p.y*next.x;
    },0)/2);
    return {...dim,ring,area};
  }
  let line:(Point & {limited:boolean})[]|undefined;
  function breadthLine() {
    if(line)return line;
    const [a,b]=domain(d);
    const xs=Array.from({length:321},(_,i)=>a+(b-a)*i/320);
    for(const p of d.maxWidth??[])if(p.x>a&&p.x<b)xs.push(p.x);
    line=xs.sort((x,y)=>x-y).map(x=>{
      const {z,limited}=dimensions(x);
      return {x,y:z,limited};
    });
    return line;
  }
  return {curves,section,dimensions,breadthLine};
}
export type Evaluation=ReturnType<typeof evaluator>;
export type CrossSection=ReturnType<Evaluation["section"]>;
