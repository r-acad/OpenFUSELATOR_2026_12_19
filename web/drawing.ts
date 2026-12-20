import {canX,canY,clamp,fine,round,linked,validMotion,type Control,type Motion} from "./model";
import {continuity,setNose,setRadius,type Profiles,type Key,type Anchor,type RadiusSide} from "./profiles";

const docks=new Set<()=>void>();
export const dockDrawings=()=>{for(const dock of docks) dock();};
const views=new Map<string,{read:()=>number[];restore:(pos?:number[])=>void}>();
export const drawingState=()=>Object.fromEntries(Array.from(views,([key,v])=>[key,v.read()]));
export function restoreDrawings(data?:Record<string,number[]>) {
  for(const [key,v] of views) v.restore(data?.[key]);
}
export const gridStep=(scale:number,px:number)=>
  [.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,20,50,100].find(v=>v*scale>=px)??100;

export function inspectionLine(c:CanvasRenderingContext2D,x:number,h:number) {
  c.save();
  c.strokeStyle="#ffd36e";c.lineWidth=1.35;
  c.setLineDash([4,4]);c.beginPath();c.moveTo(x,60);c.lineTo(x,h-25);c.stroke();c.setLineDash([]);
  c.fillStyle="#392e19";c.beginPath();c.roundRect(x-11,h-33,22,15,4);c.fill();c.stroke();
  c.beginPath();c.moveTo(x-7,h-26);c.lineTo(x+7,h-26);
  for(const dir of [-1,1]) {
    c.moveTo(x+dir*4,h-29);c.lineTo(x+dir*7,h-26);c.lineTo(x+dir*4,h-23);
  }
  c.stroke();c.restore();
}

// The actual interactive view moves between documents. Selection, undo,
// drag capture and model updates keep using the same controller.
export function drawing(section:HTMLElement,draw:()=>void,insert:(e:PointerEvent)=>void) {
  const canvas=section.querySelector("canvas")!,bar=section.querySelector(".viewhead")!;
  const expand=bar.querySelector<HTMLButtonElement>(".expand")!;
  const popup=document.createElement("button"),reset=document.createElement("button");
  const add=document.createElement("button");
  add.className="addPoint";add.textContent="+ Point";add.title="Place a control point in this drawing";
  bar.insertBefore(add,expand);
  const marquee=document.createElement("div");marquee.className="zoomWindow";marquee.hidden=true;section.append(marquee);
  let box:{id:number;x:number;y:number}|undefined;
  const arm=(value:boolean)=>{
    section.classList.toggle("placingPoint",value);
    add.setAttribute("aria-pressed",String(value));add.textContent=value?"Cancel":"+ Point";
  };
  arm(false);
  add.onclick=()=>{arm(!section.classList.contains("placingPoint"));canvas.focus();};
  canvas.tabIndex=0;
  canvas.title="Drag empty space to zoom · Double-click to fit · Right-drag to pan";
  section.addEventListener("keydown",e=>{
    if(e.key==="Escape") {arm(false);box=undefined;marquee.hidden=true;}
  });
  section.addEventListener("pointerdown",e=>{
    if(e.target!==canvas||e.button!==0||!section.classList.contains("placingPoint")) return;
    e.stopImmediatePropagation();arm(false);insert(e);
  },true);
  popup.className="icon popDrawing";popup.title="Pop out in a new tab";popup.setAttribute("aria-label",popup.title);
  popup.textContent="↗";reset.className="zoomReset";reset.title="Fit drawing";reset.hidden=true;
  bar.insertBefore(reset,expand);bar.insertBefore(popup,expand);
  let zoom=1,tx=0,ty=0;
  let pan:{id:number;x:number;y:number}|undefined;
  let preview:HTMLCanvasElement|undefined;
  const resetZoom=()=>{zoom=1;tx=ty=0;reset.hidden=true;arm(false);draw();};
  function showZoom() {
    reset.textContent=zoom.toFixed(1)+"× · Fit";reset.hidden=false;draw();
  }
  views.set(section.id,{
    read:()=>[zoom,tx/(canvas.clientWidth||1),ty/(canvas.clientHeight||1)],
    restore:pos=>{
      if(!Array.isArray(pos)||pos.length!==3||!pos.every(Number.isFinite)||pos[0]<1||pos[0]>80||
        Math.abs(pos[1])>160||Math.abs(pos[2])>160||!canvas.clientWidth) {resetZoom();return;}
      [zoom,tx,ty]=[pos[0],pos[1]*canvas.clientWidth,pos[2]*canvas.clientHeight];
      if(zoom===1&&!tx&&!ty) resetZoom();else showZoom();
    }
  });
  function scale(x:number,y:number,v:number) {
    const next=clamp(v,1,80),ratio=next/zoom;
    tx=x-(x-tx)*ratio;ty=y-(y-ty)*ratio;zoom=next;
    if(next===1) {resetZoom();return;}
    showZoom();
  }
  reset.onclick=resetZoom;
  canvas.addEventListener("wheel",e=>{
    if(e.ctrlKey||e.metaKey) return;
    if(canvas.ownerDocument===document&&!section.classList.contains("max")&&!e.altKey&&zoom===1) return;
    e.preventDefault();scale(e.offsetX,e.offsetY,zoom*Math.exp(-clamp(e.deltaY,-180,180)*.002));
  },{passive:false});
  canvas.oncontextmenu=e=>e.preventDefault();
  // Editors and structure tools capture their own drags first. Only the
  // remaining left-button drags on the canvas draw a zoom rectangle.
  section.addEventListener("pointerdown",e=>{
    if(e.target!==canvas||e.button!==0||canvas.hasPointerCapture(e.pointerId)||pan||box) return;
    box={id:e.pointerId,x:e.offsetX,y:e.offsetY};canvas.setPointerCapture(e.pointerId);
  });
  section.addEventListener("pointermove",e=>{
    if(box?.id!==e.pointerId) return;
    e.stopImmediatePropagation();
    const w=Math.abs(box.x-e.offsetX),h=Math.abs(box.y-e.offsetY);
    marquee.hidden=Math.max(w,h)<4;
    Object.assign(marquee.style,{left:Math.min(box.x,e.offsetX)+"px",top:Math.min(box.y,e.offsetY)+"px",
      width:w+"px",height:h+"px"});
  },true);
  canvas.addEventListener("pointerup",e=>{
    if(box?.id!==e.pointerId) return;
    const {x,y}=box;box=undefined;marquee.hidden=true;
    const dx=Math.abs(x-e.offsetX),dy=Math.abs(y-e.offsetY);
    if(dx<6||dy<6) return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const ratio=clamp(zoom*Math.min((w-32)/dx,(h-70)/dy),1,80)/zoom;
    tx=w/2-((x+e.offsetX)/2-tx)*ratio;
    ty=h/2+12-((y+e.offsetY)/2-ty)*ratio;
    zoom*=ratio;showZoom();
  });
  section.addEventListener("pointerdown",e=>{
    if(e.target!==canvas||e.button===0) return;
    e.preventDefault();e.stopImmediatePropagation();
    pan={id:e.pointerId,x:e.clientX-tx,y:e.clientY-ty};
    canvas.setPointerCapture(e.pointerId);
  },true);
  section.addEventListener("pointermove",e=>{
    if(pan&&e.pointerId===pan.id) {
      e.stopImmediatePropagation();tx=e.clientX-pan.x;ty=e.clientY-pan.y;
      reset.hidden=false;reset.textContent="Fit";draw();
    }
  },true);
  canvas.addEventListener("lostpointercapture",()=>{pan=box=undefined;marquee.hidden=true;});
  popup.onclick=()=>{
    const child=window.open("","_blank");
    if(!child) {window.alert("Allow pop-ups for Fuselator to open a drawing tab.");return;}
    if(section.classList.contains("max")) expand.click();
    const doc=child.document,title=bar.querySelector("h3")!.textContent!;
    doc.title=title+" · Fuselator";
    const style=doc.createElement("link");style.rel="stylesheet";style.href=new URL("/app.css",location.href).href;
    doc.head.append(style);doc.body.className="detached"+(document.body.classList.contains("advanced")?" advanced":"");
    const place=document.createElement("div");place.className="view dockPreview";
    preview=document.createElement("canvas");
    const back=document.createElement("button");back.textContent="Return "+title.toLowerCase()+" here";
    place.append(preview,back);section.replaceWith(place);doc.body.append(section);
    const tools=doc.createElement("div");tools.className="drawingTools";
    tools.innerHTML='<span>Drag to zoom · Double-click background to fit · Right-drag to pan · Double-click a point to constrain</span><button>Undo</button><button>−</button><button>+</button><button>Fit</button><button>Return to model</button>';
    doc.body.append(tools);
    const [undo,minus,plus,fit,close]=tools.querySelectorAll("button");
    const mainUndo=document.getElementById("undo") as HTMLButtonElement;
    const syncUndo=()=>{undo.disabled=mainUndo.disabled;undo.title=mainUndo.title;};
    const watchUndo=new MutationObserver(syncUndo);
    watchUndo.observe(mainUndo,{attributes:true,attributeFilter:["disabled","title"]});
    syncUndo();undo.onclick=()=>mainUndo.click();
    const centered=(n:number)=>scale(canvas.clientWidth/2,canvas.clientHeight/2,zoom*n);
    minus.onclick=()=>centered(1/1.35);plus.onclick=()=>centered(1.35);fit.onclick=resetZoom;
    function restore() {
      if(!docks.delete(dock)) return;
      watchUndo.disconnect();
      preview=undefined;place.replaceWith(section);resetZoom();
      window.removeEventListener("focus",recover);
    }
    function dock() {restore();if(!child!.closed) child!.close();}
    function recover() {if(child!.closed) restore();}
    window.addEventListener("focus",recover);
    child.addEventListener("pagehide",restore,{once:true});
    child.addEventListener("resize",resetZoom);
    doc.addEventListener("keydown",ev=>{
      if(doc.querySelector("dialog[open]")) return;
      if(ev.key.toLowerCase()==="f") resetZoom();
      if((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==="z") {
        ev.preventDefault();document.getElementById(ev.shiftKey?"redo":"undo")!.click();
      }
    });
    docks.add(dock);back.onclick=close.onclick=dock;style.onload=resetZoom;resetZoom();
  };
  return {
    fit:resetZoom,
    setFull:(full:boolean)=>{add.disabled=full;if(full) arm(false);},
    snap:(v:number)=>zoom>=8?fine(v):zoom>1?Math.round(v*1000)/1000:round(v),
    transform:(x:number,y:number,sx:number,sy:number)=>[x*zoom+tx,y*zoom+ty,sx*zoom,sy*zoom],
    mirror:()=>{
      const light=document.body.classList.contains("lightViews");
      section.classList.toggle("lightView",light);
      if(!preview) return;
      preview.parentElement?.classList.toggle("lightView",light);
      preview.width=canvas.width;preview.height=canvas.height;
      preview.getContext("2d")?.drawImage(canvas,0,0);
    }
  };
}

export function marker(c:CanvasRenderingContext2D,x:number,y:number,m?:Motion) {
  if(!m||m==="free") return;
  c.save();c.strokeStyle="#ffe192";c.lineWidth=1.6;c.beginPath();
  if(!canX(m)) {c.moveTo(x,y-8);c.lineTo(x,y+8);}
  if(!canY(m)) {c.moveTo(x-8,y);c.lineTo(x+8,y);}
  if(linked(m)) {
    const d=m==="previous"?-1:1;
    c.moveTo(x+d*5,y-3);c.lineTo(x+d*9,y);c.lineTo(x+d*5,y+3);
  }
  c.stroke();c.restore();
}

export function constraintDialog(canvas:HTMLElement,pts:Control[]|Anchor[],i:number,name:string,apply:(fn:()=>void)=>void,axis?:"y"|"z",sign=1,editRadius=false,drop?:()=>void,guide?:{profile:Profiles;key:Key}) {
  const p=pts[i],join="tanL" in p&&i>0&&i<pts.length-1;
  const nose=guide&&guide.key!=="maxWidth"&&i===0;
  const base=i===pts.length-1&&guide?.key!=="maxWidth";
  const plan=guide?guide.key==="width":axis==="y";
  const gap=plan?"baseWidth":"baseHeight";
  const span=()=>"r" in p?2*p.r:plan?2*p.y:guide!.profile.crown.at(-1)!.y-guide!.profile.keel.at(-1)!.y;
  const doc=canvas.ownerDocument,dialog=doc.createElement("dialog");
  dialog.className="constraint";
  dialog.innerHTML='<form method="dialog"><div class="grouphead"></div><p>Allowed movement in the drawing</p>'+
    '<select aria-label="Movement"><option value="free">Free</option><option value="horizontal">Fix Horizontal · move along X only</option><option value="vertical">Fix Vertical · move vertically only</option><option value="fixed">Fix completely</option><option value="previous">Align with previous</option><option value="next">Align with next</option></select>'+
    '<p>Alignment follows the neighbouring point vertically. Choose Free to unlink. Endpoints and circular links limit the available choices.</p>'+
    (base?'<label class="row"><input type="checkbox" class="baseLock">Keep base '+(plan?"width":"height")+' fixed · '+Number(span().toFixed(4))+' m</label><p>All tail points share X. '+(plan&&guide?'The two sides mirror about the centerline.':'Drag either point to move the pair.')+'</p>':"")+
    (nose?'<p>Vertical tangent · '+(plan?'Mirrored left and right sides':'Crown and keel')+'</p><select aria-label="Continuity"><option value="2">G2 · Match curvature</option><option value="3">G3 · Match curvature rate</option></select>':
    join?'<p>Continuity through the anchor</p><select aria-label="Continuity"><option value="0">G0 · Independent sides</option><option value="1">G1 · Tangent</option><option value="2">G2 · Tangent and curvature</option><option value="3">G3 · Match curvature rate</option></select>'+
      '<p>Which side adapts?</p><select aria-label="Adapt side"><option value="both">Both sides</option><option value="left">Adapt left · keep right</option><option value="right">Adapt right · keep left</option></select><p>Left is toward the nose. Keep the straight side to preserve a cylindrical span. If G3 cannot be met, G2 is retained.</p>':
      '<p>'+("tanL" in p?"Continuity requires a span on both sides.":"This NURBS control point is not a span join. Continuity follows the spline degree and knot multiplicity.")+'</p>')+
    ("tanL" in p?'<fieldset class="radiusEdit"><legend>Radius of curvature</legend>'+
      '<select aria-label="Radius side" class="radiusSide"><option value="">Keep current radii</option><option value="both">Both sides</option><option value="left">Left only</option><option value="right">Right only</option></select>'+
      '<div class="row"><label class="input"><input aria-label="Radius in metres" type="number" min=".01" step="any" required placeholder="Radius"><small>m</small></label>'+
      '<select aria-label="Bend direction" class="bend"><option value="1">Positive (+)</option><option value="-1">Negative (−)</option><option value="0">Straight (∞)</option></select></div>'+
      '<small class="radiusHint"></small></fieldset>':"")+
    '<div class="dialogfoot"><button type="button" class="deletePoint">Delete point</button><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="save">Apply</button></div></form>';
  const remove=dialog.querySelector<HTMLButtonElement>(".deletePoint")!;
  remove.disabled=!drop;
  remove.title=drop?"Remove this point · Undo restores it":"This endpoint or minimum point count is required";
  remove.onclick=()=>{dialog.close();drop?.();};
  dialog.querySelector(".grouphead")!.textContent=name+" · Constraints";
  const [motion,level,adapt]=dialog.querySelectorAll("select");
  for(const opt of motion.options) opt.disabled=!validMotion(pts,i,opt.value as Motion);
  motion.value=p.motion??"free";
  const lock=dialog.querySelector<HTMLInputElement>(".baseLock");
  if(lock) {
    lock.checked="r" in p?!!p.fixedDiameter:guide!.profile[gap]!==undefined;
    const sync=()=>{
      if(lock.checked&&linked(motion.value as Motion))motion.value="free";
      motion.options[4].disabled=lock.checked||!validMotion(pts,i,"previous");
    };
    lock.onchange=sync;sync();
  }
  if(nose&&"tanL" in p) {
    level.value=String(continuity(p));motion.options[5].disabled=true;
  }
  const target=dialog.querySelector<HTMLSelectElement>(".radiusSide");
  const radius=dialog.querySelector<HTMLInputElement>(".radiusEdit input")!;
  const bend=dialog.querySelector<HTMLSelectElement>(".bend")!;
  function hint() {
    if(!target||!("tanL" in p))return;
    if(nose){
      dialog.querySelector(".radiusHint")!.textContent="The radius applies to both sides of this view. The tangent stays vertical. Minimum 0.01 m.";
      return;
    }
    const side=target.value;
    const split=join&&Number(level.value)>=2&&side&&side!=="both";
    dialog.querySelector(".radiusHint")!.textContent=split?
      "Unequal radii will switch this join to G1 and keep the common tangent.":
      (join&&level.value==="3"&&side==="both"?"G3 will keep this radius and adjust the curvature rate.":
      "Positive bends upward with increasing X. Negative bends downward. Minimum 0.01 m.");
  }
  if(join&&"tanL" in p) {
    level.value=String(continuity(p));adapt.value=p.adapt??"both";
    const sync=()=>{adapt.disabled=level.value==="0";hint();};level.onchange=sync;sync();
  }
  if(target&&"tanL" in p){
    target.options[1].disabled=!join;target.options[2].disabled=i===0;target.options[3].disabled=i===pts.length-1;
    if(editRadius&&(i===0?p.curvR:i===pts.length-1?p.curvL:p.curvL||p.curvR))target.value=join?"both":i===0?"right":"left";
    if(nose){
      target.options[1].disabled=false;target.options[2].disabled=target.options[3].disabled=true;
      target.value=p.curvR||editRadius?"both":"";
      bend.hidden=true;radius.parentElement!.style.flex="1";
    }
    const enable=()=>{
      bend.disabled=!target.value;
      radius.disabled=!target.value||bend.value==="0";hint();
    };
    const seed=()=>{
      const k=target.value==="left"?p.curvL:target.value==="right"?p.curvR:p.curvL||p.curvR;
      bend.value=k<0?"-1":"1";
      radius.value=k?String(+Math.abs(1/k).toPrecision(10)):"";
      enable();
    };
    target.onchange=seed;bend.onchange=enable;seed();
  }
  // Commit before the next browser frame, including in a detached drawing.
  const form=dialog.querySelector("form")!;
  form.onsubmit=e=>{
    if((e.submitter as HTMLButtonElement)?.value==="save") apply(()=>{
      p.motion=motion.value as Motion;
      if(lock){
        if("r" in p)p.fixedDiameter=lock.checked;
        else if(guide){
          if(lock.checked){
            guide.profile[gap]=span();
            if(!plan)for(const g of [guide.profile.crown,guide.profile.keel]){
              if(linked(g.at(-1)!.motion))g.at(-1)!.motion="free";
            }
          } else delete guide.profile[gap];
        }
      }
      if("r" in p) {
        if(linked(p.motion)) {p.alignAxis=axis;p.alignSign=sign;}
        else {delete p.alignAxis;delete p.alignSign;}
      }
      if(join&&"tanL" in p) {p.continuity=Number(level.value);p.locked=p.continuity>=2;p.adapt=adapt.value as Anchor["adapt"];}
      if("tanL" in p){
        if(continuity(p)!==3)delete p.radiusFixed;
        if(nose)setNose(guide.profile,plan,target?.value?1/radius.valueAsNumber:p.curvR,Number(level.value));
        else if(target?.value)setRadius(p,target.value as RadiusSide,bend.value==="0"?Infinity:radius.valueAsNumber,Number(bend.value)||1);
      }
    });
  };
  dialog.onclose=()=>dialog.remove();
  if(radius)radius.onkeydown=e=>{
    if(e.key==="Enter"){e.preventDefault();form.requestSubmit(form.querySelector("button.primary"));}
  };
  doc.body.append(dialog);dialog.showModal();
  if(editRadius&&radius){radius.focus();radius.select();}
}
