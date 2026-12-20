import {byId,clamp,pointName} from "./model";
import {colors,type Key} from "./profiles";

type Label={x:number;y:number;index:number;key?:Key};
export const prefixes={crown:"C",keel:"K",width:"W",maxWidth:"M"};
export function pointLabels(c:CanvasRenderingContext2D,points:Label[]){
  if(!byId<HTMLInputElement>("pointLabels").checked)return;
  const w=c.canvas.clientWidth,h=c.canvas.clientHeight;
  const boxes:{x:number;y:number}[]=[];
  c.save();
  c.font="11px Plex, monospace";c.textAlign="center";c.textBaseline="middle";
  c.setLineDash([]);c.lineWidth=1;
  for(const p of points){
    if(p.x<0||p.x>w||p.y<0||p.y>h)continue;
    const colour=p.key?colors[p.key]:colors.crown;
    const tag=(p.key?prefixes[p.key]+" ":"")+pointName(p.index);
    const dir=p.key==="keel"||p.key==="maxWidth"?1:-1;
    let x=0,y=0;
    for(let i=0;i<36;i++){
      const way=i%2?-dir:dir;
      x=clamp(p.x+([0,47,-47][Math.floor(i/2)%3]),25,w-25);
      y=clamp(p.y+way*(22+Math.floor(i/6)*19),65,h-30);
      if(!boxes.some(b=>Math.abs(x-b.x)<45&&Math.abs(y-b.y)<18)&&
        !points.some(q=>Math.abs(x-q.x)<25&&Math.abs(y-q.y)<14))break;
    }
    boxes.push({x,y});
    c.strokeStyle=colour;c.beginPath();c.moveTo(p.x,p.y);c.lineTo(x,y);c.stroke();
    c.beginPath();c.arc(p.x,p.y,2,0,Math.PI*2);c.fillStyle=colour;c.fill();
    c.beginPath();c.roundRect(x-21,y-8,42,16,4);c.fillStyle="#101821f0";c.fill();
    c.fillStyle=colour;c.fillText(tag,x,y);
  }
  c.restore();
}
