import {byId,pointName,type Design} from "./model";
import {keys,domain,type Profiles} from "./profiles";
import {prefixes} from "./pointLabels";

// Keep the original value alongside the label. Snapping must not round an
// imported control point or create a persistent dependency on that point.
export function stationSnap(state:{profile:Profiles|null;design:Design},inspect:(x:number)=>void){
  const dialog=byId<HTMLDialogElement>("snapDialog");
  const select=byId<HTMLSelectElement>("snapChoice");
  const titles={crown:"Crown",keel:"Keel",width:"Half-breadth",maxWidth:"Max width height"};
  function open(){
    if(dialog.open)return;
    const d=state.profile,[lo,hi]=d?domain(d):[0,state.design.points.at(-1)!.x];
    select.replaceChildren();
    function group(title:string,points:{x:number}[],name:(i:number)=>string){
      if(!points.length)return;
      const opt=document.createElement("optgroup");opt.label=title;
      points.forEach(({x},i)=>{
        const item=new Option(name(i)+"  ·  "+x+" m",String(x));
        item.disabled=x<lo||x>hi;
        opt.append(item);
      });
      select.append(opt);
    }
    if(d){
      group("Payload constraints",d.payloadSpheres??[],i=>"Sphere "+(i+1));
      for(const key of keys){
        if(key==="maxWidth"&&d.autoWidth)continue;
        group(titles[key],d[key],i=>prefixes[key]+" "+pointName(i));
      }
      group("Shape stations",d.sections,i=>"Station S"+(i+1));
    }else group("Control points",state.design.points,pointName);
    dialog.returnValue="";
    dialog.showModal();select.focus();
  }
  dialog.onclose=()=>{if(dialog.returnValue==="snap"&&select.value)inspect(Number(select.value));};
  byId("snapSlice").onclick=byId("sliceXLabel").ondblclick=open;
  return open;
}
