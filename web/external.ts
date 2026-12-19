import {byId,clamp} from "./model";
import type {Dragger} from "./draggers";
import {identity,maxPlanes,readModel,type Plane,type Reference} from "./reference";
import {colours,cutOBJ,equation,placement} from "./referenceGeometry";

type Hooks={
  show:(models:Reference[],focus?:number)=>void;activate:()=>void;
  busy:(s?:string)=>void;error:(s:string)=>void;record:(fn:()=>void)=>void;
  download:(ext:string,data:Blob,name:string)=>void;
};
const field=(id:string)=>byId<HTMLInputElement>(id);
const numberKeys=Object.keys(identity) as (keyof typeof identity)[];
const rounded=(x:number)=>Number(x.toPrecision(10));
const valid=(v:number,limit=1e6)=>Number.isFinite(v)&&Math.abs(v)<=limit;

export function referencePanel(h:Hooks) {
  let models:Reference[]=[],index=0,loading=false;
  const tree=byId<HTMLDetailsElement>("modelTree"),choice=byId<HTMLSelectElement>("refChoice");
  const list=byId("modelList"),planes=byId("refPlanes"),all=field("allModels");
  const current=()=>models[index];
  function updateValues(r:Reference){
    for(const k of numberKeys) field("ref"+k).value=String(rounded(r[k]));
  }
  function apply(next:Reference[]=[],active=0,fit=false) {
    models=next;index=clamp(active,0,Math.max(0,next.length-1));
    const r=current();
    byId("refEdit").hidden=byId("referenceControls").hidden=tree.hidden=!r;
    byId("refEmpty").hidden=!!r;
    byId("modelCount").textContent=String(models.length);
    all.checked=models.every(v=>v.visible);
    all.indeterminate=!all.checked&&models.some(v=>v.visible);
    const scroll=list.scrollTop;
    list.replaceChildren();choice.replaceChildren();
    for(const [i,v] of models.entries()){
      choice.add(new Option(v.name,String(i)));
      const row=document.createElement("div"),show=document.createElement("input"),pick=document.createElement("button");
      row.className="treeItem"+(i===index?" active":"");
      show.type="checkbox";show.checked=v.visible;show.setAttribute("aria-label","Show "+v.name);
      show.onchange=()=>change({visible:show.checked},i);
      pick.textContent=pick.title=v.name;pick.setAttribute("aria-pressed",String(i===index));
      pick.style.setProperty("--model",colours[i%colours.length]);
      pick.onclick=()=>{if(index!==i)apply(models,i);h.activate();};
      pick.ondblclick=fitModel;
      row.append(show,pick);list.append(row);
    }
    list.scrollTop=scroll;
    if(r) {
      choice.selectedIndex=index;
      byId("referenceName").textContent=(r.indices.length/3).toLocaleString()+" tri";
      field("refVisible").checked=r.visible;
      updateValues(r);
      planes.replaceChildren(...r.planes.map(planeRow));
      byId<HTMLButtonElement>("refAddPlane").disabled=r.planes.length>=maxPlanes;
    } else planes.replaceChildren();
    h.show(models,fit?index:undefined);
  }

  function change(patch:Partial<Reference>,i=index,fit=false){
    h.record(()=>apply(models.map((r,j)=>i===j?{...r,...patch}:r),index,fit));
  }
  function fitModel(){
    if(!current().visible) change({visible:true},index,true);
    else h.show(models,index);
  }
  function planeRow(p:Plane,i:number){
    const row=document.createElement("div");
    row.className="refPlane";
    row.innerHTML='<div class="row"><input type="checkbox" class="switch" aria-label="Enable plane">'+
      '<select aria-label="Plane normal"><option value="x">X</option><option value="y">Y</option><option value="z">Z</option><option value="custom">Oblique</option></select>'+
      '<button class="outline" title="Reverse kept side"></button><button class="icon" title="Remove plane">×</button></div>'+
      '<div class="row"><label>Position (m)</label><div class="input"><input type="number" step=".1" aria-label="Plane position"></div></div>'+
      '<div class="fields"><label>Azimuth (°)<div class="input"><input type="number" step="1"></div></label>'+
      '<label>Elevation (°)<div class="input"><input type="number" step="1"></div></label></div>';
    const [on,at,yaw,pitch]=row.querySelectorAll("input"),axis=row.querySelector("select")!;
    const [flip,remove]=row.querySelectorAll("button");
    const edit=(patch:Partial<Plane>)=>change({planes:current().planes.map((v,j)=>i===j?{...v,...patch}:v)});
    on.checked=p.enabled;on.onchange=()=>edit({enabled:on.checked});
    axis.value=p.axis;
    axis.onchange=()=>{
      const next=axis.value as Plane["axis"];
      // Start a new normal through the model. Reusing the X distance
      // for a Y or Z cut often hides the entire aircraft.
      const [a,b,c]=equation({...p,axis:next,positive:true});
      const [x,y,z]=placement(current()).pivot;
      edit({axis:next,at:Number((a*x+b*y+c*z).toFixed(6))});
    };
    flip.textContent=p.positive?"Keep ≥":"Keep ≤";flip.onclick=()=>edit({positive:!p.positive});
    remove.onclick=()=>change({planes:current().planes.filter((_,j)=>i!==j)});
    row.querySelector<HTMLElement>(".fields")!.hidden=p.axis!=="custom";
    for(const [input,key] of [[at,"at"],[yaw,"yaw"],[pitch,"pitch"]] as const){
      input.value=String(rounded(p[key]));
      input.onchange=()=>{const v=input.valueAsNumber;if(valid(v,1e9))edit({[key]:v});else input.value=String(p[key]);};
    }
    return row;
  }
  byId("refAddPlane").onclick=()=>{
    const r=current(),i=r.planes.length%3;
    if(r.planes.length>=maxPlanes)return;
    const axis=(["x","y","z"] as const)[i];
    change({planes:[...r.planes,{axis,at:Number(placement(r).pivot[i].toFixed(6)),enabled:true,positive:true,yaw:45,pitch:0}]});
    planes.lastElementChild?.scrollIntoView({block:"nearest"});
  };
  byId("importModel").onclick=byId("treeImport").onclick=byId("addModel").onclick=()=>field("modelFile").click();
  field("modelFile").onchange=async()=>{
    const files=Array.from(field("modelFile").files??[]);field("modelFile").value="";
    if(!files.length||loading)return;
    const added:Reference[]=[],failures:string[]=[];
    loading=true;h.error("");
    try {
      for(const file of files) {
        h.busy("Reading "+file.name+"…");
        try{added.push(await readModel(file));}
        catch(e){failures.push(file.name+" · "+(e as Error).message);}
      }
      if(added.length){
        tree.open=true;h.activate();
        h.record(()=>apply([...models,...added],models.length+added.length-1,true));
        list.scrollTop=list.scrollHeight;
      }
      if(failures.length)h.error(failures.join(" / "));
    }finally{loading=false;h.busy();}
  };
  choice.onchange=()=>apply(models,choice.selectedIndex);
  field("refOnly").onchange=()=>h.show(models);
  all.onchange=()=>h.record(()=>apply(models.map(r=>({...r,visible:all.checked})),index));
  field("refVisible").onchange=()=>change({visible:field("refVisible").checked});
  byId("refRemove").onclick=()=>h.record(()=>apply(models.filter((_,i)=>i!==index),index));
  byId("refReset").onclick=()=>change(identity,index,true);
  byId("refFit").onclick=fitModel;
  byId("refSave").onclick=()=>{
    try {h.error("");h.download("obj",cutOBJ(current()),current().name.replace(/\.[^.]+$/,"")+"-cut");}
    catch(e){h.error((e as Error).message);}
  };
  for(const k of numberKeys) field("ref"+k).onchange=()=>{
    const n=field("ref"+k).valueAsNumber,r=current(),scale=k.startsWith("s");
    if(n===r[k])return;
    if(valid(n)&&(!scale||n>=1e-8&&n<=100000))change({[k]:n},index,k==="scale");
    else updateValues(r);
  };
  function draggers():Dragger[]{
    const r=current(),i=index;
    if(!r?.visible)return [];
    const point=placement(r).pivot;
    return (["x","y","z"] as const).map((k,j):Dragger=>{
      const axis=j as 0|1|2;
      const label=k.toUpperCase(),rotation=rotate;
      const key=rotation?({x:"rx",y:"ry",z:"rz"} as const)[k]:k;
      return {point,axis,rotation,label:(rotation?"↻ ":"")+label,color:["#ff8585","#71e1ad","#81bdff"][j],
        name:(rotation?"Rotate model around ":"Move model along ")+label,
        offset:rotation?[[58,18],[-54,34],[-12,-56]][j] as [number,number]:[[54,16],[-50,29],[-10,-48]][j] as [number,number],
        move:delta=>{
          if(models[i]?.positions!==r.positions)return;
          const value=Number(clamp(r[key]+delta,-1e6,1e6).toFixed(rotation?2:4));
          if(value===models[i][key])return;
          models=models.slice();models[i]={...r,[key]:value};
          updateValues(models[i]);h.show(models);
        }};
    });
  }
  let rotate=false;
  for(const b of document.querySelectorAll<HTMLButtonElement>("[data-ref-tool]"))b.onclick=()=>{
    rotate=b.dataset.refTool==="rotate";
    for(const el of document.querySelectorAll("[data-ref-tool]"))el.classList.toggle("selected",el===b);
    h.show(models);
  };
  return {apply,read:()=>models,active:()=>index,draggers,refresh:()=>h.show(models)};
}
