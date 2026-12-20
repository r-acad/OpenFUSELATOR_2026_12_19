import type {ArcRotateCamera,Vector3} from "./vendor/babylon.js";

// Preserve the scale at the orbit centre when switching projection. At
// close range narrow the field of view to keep the near skin in front.
export function setProjection(camera:InstanceType<typeof ArcRotateCamera>,center:InstanceType<typeof Vector3>,
    w:number,h:number,panX:number,panY:number,parallel:boolean,span:number){
  camera.mode=parallel?1:0;
  if(parallel){
    camera.target.copyFrom(center);
    camera.orthoLeft=panX-w/2;camera.orthoRight=panX+w/2;
    camera.orthoBottom=panY-h/2;camera.orthoTop=panY+h/2;
    camera.radius=span*2;camera.minZ=span*.001;camera.maxZ=span*6;
    return;
  }
  const {alpha:a,beta:b}=camera;
  const r=Math.max(span*.85,h/(2*Math.tan(.38/2)));
  camera.radius=r;camera.fov=2*Math.atan(h/(2*r));
  camera.minZ=r*.001;camera.maxZ=r+3*span;
  camera.target.set(center.x-Math.sin(a)*panX-Math.cos(b)*Math.cos(a)*panY,
    center.y+Math.sin(b)*panY,center.z+Math.cos(a)*panX-Math.cos(b)*Math.sin(a)*panY);
}
