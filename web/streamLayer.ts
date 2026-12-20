import {Mesh,Scene,ShaderMaterial,VertexData} from "./vendor/babylon.js";
import {distance,type Point} from "./streamlines";

// A screen-space ribbon keeps the lines readable as the user zooms. The
// underlying wall is depth-tested so the opposite side stays hidden.
const vertexSource=`
  precision highp float;
  attribute vec3 position,normal;
  attribute vec2 uv;
  uniform mat4 worldViewProjection;
  uniform float width,height,bias,perspective;
  varying float edge;
  void main() {
    vec4 p=worldViewProjection*vec4(position,1.);
    vec2 viewport=vec2(width,height);
    vec4 dir=worldViewProjection*vec4(normal,0.);
    vec2 tangent=(dir.xy-dir.w*p.xy/p.w)*viewport;
    tangent/=max(length(tangent),0.000001);
    vec2 delta=uv.x*vec2(-tangent.y,tangent.x)+uv.y*tangent;
    p.xy+=2.*delta/viewport*p.w;
    // Perspective depth varies as 1/w. Scale the offset by its local
    // derivative so rear streamlines stay behind the wall.
    p.z-=max(2.e-6,perspective>0.?bias*perspective/(p.w*p.w):bias)*p.w;
    edge=uv.y==0.?uv.x:0.;
    gl_Position=p;
  }`;
const fragmentSource=`
  precision highp float;
  varying float edge;
  void main(){
    gl_FragColor=vec4(mix(vec3(1.,1.,.96),vec3(.04,.10,.17),smoothstep(.42,1.08,abs(edge))),1.);
  }`;

export function streamLayer(scene:InstanceType<typeof Scene>) {
  const mat=new ShaderMaterial("Near-wall flow",scene,{vertexSource,fragmentSource},{
    attributes:["position","normal","uv"],uniforms:["worldViewProjection","width","height","bias","perspective"]});
  mat.backFaceCulling=false;mat.disableDepthWrite=true;
  scene.setRenderingAutoClearDepthStencil(1,false);
  let mesh:InstanceType<typeof Mesh>|undefined;
  function viewport(w:number,h:number,pixels:number,depth:number,near=0) {
    mat.setFloat("width",Math.max(1,w));mat.setFloat("height",Math.max(1,h));
    mat.setFloat("bias",2.4/(depth*pixels));
    mat.setFloat("perspective",near*(near+depth));
  }
  function draw(paths:Point[][],length:number) {
    mesh?.dispose();mesh=undefined;
    if(!paths.length) return;
    const positions:number[]=[],normals:number[]=[],uv:number[]=[],indices:number[]=[];
    const vertex=(p:Point,a:Point,b:Point,side:number,along:number)=>{
      positions.push(...p);
      normals.push(b[0]-a[0],b[2]-a[2],b[1]-a[1]);
      uv.push(side,along);
    };
    for(let i=0;i<paths.length;i++) {
      const path=paths[i],start=positions.length/3;
      for(let j=0;j<path.length;j++) {
        const [x,y,z]=path[j],a=path[Math.max(0,j-1)],b=path[Math.min(path.length-1,j+1)];
        vertex([x,z,y],a,b,-1.12,0);vertex([x,z,y],a,b,1.12,0);
        const k=start+j*2;
        if(j>0) indices.push(k-2,k-1,k,k,k-1,k+1);
      }
      // Paths run upstream to downstream, including local flow reversal.
      // Stagger the arrows between neighbouring curves.
      const spacing=length*.24;
      let next=spacing*(.55+(i*.618034)%1*.76);
      for(let j=1;j<path.length;j++) {
        const a=path[j-1],b=path[j],d=distance(a,b);
        while(d>0&&next<=d) {
          const t=next/d;
          const p:Point=[a[0]+t*(b[0]-a[0]),a[2]+t*(b[2]-a[2]),a[1]+t*(b[1]-a[1])];
          const k=positions.length/3;
          vertex(p,a,b,0,5);vertex(p,a,b,-3.3,-4);vertex(p,a,b,3.3,-4);
          indices.push(k,k+1,k+2);next+=spacing;
        }
        next-=d;
      }
    }
    const geometry=new VertexData();
    geometry.positions=positions;geometry.indices=indices;geometry.normals=normals;geometry.uvs=uv;
    mesh=new Mesh("Surface streamlines",scene);
    geometry.applyToMesh(mesh);mesh.material=mat;mesh.isPickable=false;
    mesh.renderingGroupId=1;
  }
  return {draw,viewport,visible:(show:boolean)=>mesh?.setEnabled(show)};
}
