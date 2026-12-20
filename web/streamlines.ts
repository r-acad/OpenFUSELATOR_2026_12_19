// The stationary wall has zero velocity. Use the tangential component of
// the adjacent finite-volume velocity to approximate limiting streamlines.
export type Point=[number,number,number];
type VectorArray=Float32Array|Float64Array;
const at=(a:VectorArray,i:number):Point=>[a[3*i],a[3*i+1],a[3*i+2]];
const minus=(p:Point,q:Point):Point=>[p[0]-q[0],p[1]-q[1],p[2]-q[2]];
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Point,b:Point):Point=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const combine=(a:Point,b:Point,c:Point,w:Point):Point=>[
  w[0]*a[0]+w[1]*b[0]+w[2]*c[0],w[0]*a[1]+w[1]*b[1]+w[2]*c[1],w[0]*a[2]+w[1]*b[2]+w[2]*c[2]];
const advance=(a:Point,v:Point,t:number):Point=>[a[0]+t*v[0],a[1]+t*v[1],a[2]+t*v[2]];

// Bucket wall triangles by their smallest node ID. Only tetrahedra with
// three or four wall nodes can own a face. Avoid a map of all volume faces.
export function wallOwners(nodes:number,wall:Uint32Array,tet:Uint32Array) {
  const count=wall.length/3,owner=new Int32Array(count).fill(-1);
  const surface=new Uint8Array(nodes),head=new Int32Array(nodes).fill(-1),next=new Int32Array(count);
  for(let f=0;f<count;f++) {
    const a=wall[3*f],b=wall[3*f+1],c=wall[3*f+2],key=Math.min(a,b,c);
    surface[a]=surface[b]=surface[c]=1;
    next[f]=head[key];head[key]=f;
  }
  function match(a:number,b:number,c:number,cell:number) {
    for(let f=head[Math.min(a,b,c)];f>=0;f=next[f]) {
      const i=wall[3*f],j=wall[3*f+1],k=wall[3*f+2];
      if((a===i||a===j||a===k)&&(b===i||b===j||b===k)&&(c===i||c===j||c===k))
        owner[f]=owner[f]===-1?cell:-2;
    }
  }
  for(let t=0;t<tet.length;t+=4) {
    const a=tet[t],b=tet[t+1],c=tet[t+2],d=tet[t+3];
    if(surface[a]+surface[b]+surface[c]+surface[d]<3) continue;
    if(surface[a]&&surface[b]&&surface[c]) match(a,b,c,t/4);
    if(surface[a]&&surface[b]&&surface[d]) match(a,b,d,t/4);
    if(surface[a]&&surface[c]&&surface[d]) match(a,c,d,t/4);
    if(surface[b]&&surface[c]&&surface[d]) match(b,c,d,t/4);
  }
  return owner;
}

export function surfaceFlow(xyz:Float32Array,wall:Uint32Array,tet:Uint32Array,U:Float32Array,inlet:number) {
  const n=xyz.length/3,owner=wallOwners(n,wall,tet);
  const velocity=new Float64Array(xyz.length),area=new Float64Array(n);
  // Opposite corners identify both the shared edge and the next face.
  const across=new Int32Array(wall.length).fill(-1),edges=new Map<number,number>();
  for(let f=0;f<owner.length;f++) {
    if(owner[f]<0) continue;
    const ids=wall.subarray(3*f,3*f+3);
    const a=at(xyz,ids[0]),b=at(xyz,ids[1]),c=at(xyz,ids[2]);
    const normal=cross(minus(b,a),minus(c,a)),weight=Math.hypot(...normal);
    if(!weight) continue;
    const v=at(U,owner[f]),tangent=advance(v,normal,-dot(normal,v)/(weight*weight));
    for(let j=0;j<3;j++) {
      const i=ids[j],p=ids[(j+1)%3],q=ids[(j+2)%3];
      area[i]+=weight;
      for(let d=0;d<3;d++) velocity[i*3+d]+=weight*tangent[d];
      const key=Math.min(p,q)*n+Math.max(p,q),other=edges.get(key);
      if(other===undefined) edges.set(key,3*f+j);
      else if(other>=0) {
        across[other]=3*f+j;across[3*f+j]=other;edges.set(key,-1);
      }
    }
  }
  edges.clear();
  for(let i=0;i<n;i++) if(area[i]>0) for(let d=0;d<3;d++) velocity[3*i+d]/=area[i];

  // Integrate in barycentric coordinates so no segment can leave the skin.
  // Midpoint steps are clipped at the first crossed edge, then the two
  // shared vertex weights are transferred exactly to the neighbouring face.
  function trace(face:number,start:Point,sign:number,maxLength:number) {
    const points:Point[]=[],visited=new Set<number>();
    let w=start,travel=0;
    while(!visited.has(face)&&travel<maxLength) {
      visited.add(face);
      const ids=wall.subarray(3*face,3*face+3);
      const A=at(xyz,ids[0]),B=at(xyz,ids[1]),C=at(xyz,ids[2]);
      const u=at(velocity,ids[0]),v=at(velocity,ids[1]),s=at(velocity,ids[2]);
      const e=minus(B,A),g=minus(C,A),ee=dot(e,e),gg=dot(g,g),eg=dot(e,g),det=ee*gg-eg*eg;
      if(det<=1e-14*ee*gg) break;
      function derivative(h:Point):Point {
        const flow=combine(u,v,s,h),a=dot(flow,e),b=dot(flow,g);
        const j=(a*gg-b*eg)/det,k=(b*ee-a*eg)/det;
        if(j*a+k*b<=1e-12*inlet*inlet) return [0,0,0];
        return [-sign*(j+k),sign*j,sign*k];
      }
      let pos=combine(A,B,C,w),exit=-1;
      if(!points.length) points.push(pos);
      for(let step=0;step<12;step++) {
        const grad=derivative(w);
        let dt=Infinity;
        for(let i=0;i<3;i++) {
          if(grad[i]<0) dt=Math.min(dt,-w[i]/grad[i]);
          if(grad[i]!==0) dt=Math.min(dt,.45/Math.abs(grad[i]));
        }
        if(!(dt>0&&Number.isFinite(dt))) break;
        const mid=derivative(advance(w,grad,dt/2));
        if(mid.every(x=>x===0)) break;
        for(let i=0;i<3;i++) if(mid[i]<0&&-w[i]/mid[i]<=dt) {dt=-w[i]/mid[i];exit=i;}
        w=advance(w,mid,dt);
        // A decelerating midpoint step can approach an edge asymptotically.
        // Snap before the remaining displacement rounds to zero in world space.
        if(exit<0) for(let i=0;i<3;i++) if(mid[i]<0&&w[i]<1e-10) {exit=i;break;}
        if(exit>=0) {
          w[exit]=0;
          w[(exit+2)%3]=1-w[(exit+1)%3];
        }
        const next=combine(A,B,C,w),length=distance(pos,next);
        if(length>0) {points.push(next);travel+=length;}
        pos=next;
        if(exit>=0||!length) break;
      }
      if(exit<0) break;
      const opposite=across[3*face+exit];
      if(opposite<0) break;
      face=Math.floor(opposite/3);
      const shared:Point=[0,0,0];
      for(let i=0;i<3;i++) {
        const j=ids.indexOf(wall[3*face+i]);
        if(j>=0) shared[i]=w[j];
      }
      w=shared;
    }
    return points;
  }

  // Seed equal arc-length intervals along the actual section of wall triangles.
  function lines(x:number,count:number,length:number) {
    const ring:{face:number;a:Point;b:Point;p:Point;q:Point;size:number;angle:number}[]=[];
    let perimeter=0,cy=0,cz=0;
    for(let face=0;face<owner.length;face++) {
      if(owner[face]<0) continue;
      const i=3*face,X=xyz[3*wall[i]],Y=xyz[3*wall[i+1]],Z=xyz[3*wall[i+2]];
      if(x<=Math.min(X,Y,Z)||x>Math.max(X,Y,Z)) continue;
      const corners=[at(xyz,wall[i]),at(xyz,wall[i+1]),at(xyz,wall[i+2])] as const;
      const cuts:Point[]=[];
      for(let j=0;j<3;j++) {
        const k=(j+1)%3,p=corners[j][0],q=corners[k][0];
        if((p<x)===(q<x)) continue;
        const w:Point=[0,0,0];w[k]=(x-p)/(q-p);w[j]=1-w[k];cuts.push(w);
      }
      const p=combine(...corners,cuts[0]),q=combine(...corners,cuts[1]),size=distance(p,q);
      if(size<=1e-10*length) continue;
      ring.push({face,a:cuts[0],b:cuts[1],p,q,size,angle:0});
      perimeter+=size;cy+=size*(p[1]+q[1])/2;cz+=size*(p[2]+q[2])/2;
    }
    if(!ring.length) return [];
    // The aft section and nose can be well above or below the global X axis.
    cy/=perimeter;cz/=perimeter;
    for(const segment of ring) {
      const {p,q}=segment;
      segment.angle=Math.atan2(p[2]+q[2]-2*cz,p[1]+q[1]-2*cy);
      if((p[1]-cy)*(q[2]-cz)<(p[2]-cz)*(q[1]-cy))
        [segment.a,segment.b]=[segment.b,segment.a];
    }
    ring.sort((a,b)=>a.angle-b.angle);
    const paths:Point[][]=[];
    let k=0,base=0;
    for(let j=0;j<count;j++) {
      const offset=(j+.5)*perimeter/count;
      while(k<ring.length-1&&base+ring[k].size<offset) base+=ring[k++].size;
      const {face,a,b,size}=ring[k];
      const t=Math.max(1e-6,Math.min(1-1e-6,(offset-base)/size));
      const seed=advance(a,minus(b,a),t);
      const back=trace(face,seed,-1,2*length),forward=trace(face,seed,1,2*length);
      const path=back.reverse().concat(forward.slice(1));
      if(path.length>1) paths.push(path);
    }
    return paths;
  }
  return {lines,trace};
}
