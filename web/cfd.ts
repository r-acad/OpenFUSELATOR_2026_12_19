import {byId, request} from "./model";
import {showResults,type ResultData} from "./cfdView";
import type {Solver} from "./flow";

type Run={id:string;name:string;caseId:string};
type Status={state:string;phase:string;elapsed:number;threads:number;solver:Solver};
const key="fuselator.cfd";
const button=(id:string)=>byId<HTMLButtonElement>("cfd"+id);

export function cfdPanel(options:{
  error:(msg:string)=>void;
  download:(ext:string,bytes:Uint8Array,name:string)=>void;
  enabled:()=>boolean;
  solver:()=>Solver;
  caseId:()=>string|undefined;
  name:()=>string;
  generate:()=>Promise<void>;
}) {
  const status=byId("cfdStatus"),file=byId<HTMLInputElement>("cfdFile");
  let job:Run|undefined,data:ResultData|undefined,source="",message="";
  let busy=false,running=false,solved=false,failed=false;
  function refresh() {
    const ready=options.enabled();
    const solver=options.solver();
    byId<HTMLSelectElement>("cfdSolver").disabled=busy;
    button("Run").disabled=!ready||busy||byId<HTMLButtonElement>("buildMesh").disabled;
    button("Run").hidden=running;
    button("Open").disabled=busy;
    button("Cancel").hidden=!running;
    button("View").hidden=!solved;
    button("Log").hidden=!job||(!running&&!failed);
    button("Save").hidden=button("Download").hidden=!job||!solved;
    status.textContent=message||(ready?
      (options.caseId()?"Ready to solve with "+solver+".":solver==="SU2"?
        "Run CFD builds the mesh. Julia downloads SU2 on first use if needed.":
        "Run CFD builds the mesh first. Julia sets up XCALibre on the first run."):
      "Choose External flow and enable "+solver+" case to run.");
    if(job&&job.caseId!==options.caseId()&&(running||solved)) status.textContent+=" · Different mesh from current design";
    status.classList.toggle("running",running);
    status.classList.toggle("failed",failed);
  }
  function view() {
    if(data) showResults(data,source);
  }
  async function loadRun(open:boolean) {
    if(!job) return;
    data=await request<ResultData>("cfd/result",{id:job.id});
    const s=data.summary;
    message=s.solver+" · "+source+" · "+s.iterations+" iterations · "+(s.iterations===s.limit?"Limit reached":"Solved");
    refresh();
    if(open) view();
  }
  function failure(e:unknown) {
    options.error((e as Error).message);
    busy=running=false;
    failed=true;
    message=(e as Error).message;
    refresh();
  }
  async function monitor(open:boolean) {
    let misses=0;
    while(job&&running) {
      let state:Status;
      try {
        state=await request<Status>("cfd/status",{id:job.id});
        misses=0;
      } catch(e) {
        if(++misses>=3) throw e;
        await new Promise(resolve=>setTimeout(resolve,2000));
        continue;
      }
      message=(state.phase.includes(state.solver)?"":state.solver+" · ")+state.phase+" · "+Math.floor(state.elapsed/60)+"m "+state.elapsed%60+"s";
      running=["running","cancelling"].includes(state.state);
      if(running) message+=" · "+state.threads+" CPU thread"+(state.threads===1?"":"s");
      busy=running;
      failed=state.state==="failed";
      solved=state.state==="complete";
      refresh();
      if(solved) {
        message="Reading surface and volume fields…";
        busy=true;refresh();
        await loadRun(open&&!byId("meshForm").hidden&&!document.querySelector("dialog[open]"));
        busy=false;refresh();
      } else if(!running) sessionStorage.removeItem(key);
      else await new Promise(resolve=>setTimeout(resolve,1500));
    }
  }
  button("Run").onclick=async()=>{
    if(!byId<HTMLFormElement>("meshForm").reportValidity()||busy) return;
    options.error("");
    busy=true;failed=solved=false;job=data=undefined;
    sessionStorage.removeItem(key);
    try {
      if(!options.caseId()) {
        message="Generating the CFD mesh…";refresh();
        await options.generate();
        byId("cfdPanel").scrollIntoView({block:"nearest"});
      }
      const caseId=options.caseId();
      if(!caseId) {busy=false;message="";refresh();return;}
      message=options.solver()==="SU2"?"Preparing native SU2. The first download may take a minute…":"Starting XCALibre…";refresh();
      source=options.name();
      const {id}=await request<{id:string}>("cfd/start",{id:caseId});
      job={id,name:source,caseId};running=true;
      sessionStorage.setItem(key,JSON.stringify(job));
      await monitor(true);
    } catch(e) {failure(e);}
  };
  button("Cancel").onclick=async()=>{
    if(!job) return;
    try {await request("cfd/cancel",{id:job.id});}
    catch(e) {options.error((e as Error).message);}
  };
  button("View").onclick=async()=>{
    try {if(data) view();else await loadRun(true);}
    catch(e) {options.error((e as Error).message);}
  };
  async function save(log=false) {
    if(!job||(!log&&button("Save").disabled)) return;
    const {id,name}=job;
    const buttons=[button("Save"),button("Download")];
    const captions=buttons.map(b=>b.lastChild!.textContent);
    if(!log) for(const b of buttons) {
      b.disabled=true;b.lastChild!.textContent="Preparing ZIP…";
    }
    try {
      const {file}=await request<{file:Uint8Array}>(log?"cfd/log":"cfd/download",{id});
      options.download(log?"log":"zip",file,name+(log?"-solver":"-solved"));
    } catch(e) {
      if(byId<HTMLDialogElement>("cfdDialog").open) byId<HTMLDialogElement>("cfdDialog").close();
      options.error((e as Error).message);
    } finally {
      if(!log) buttons.forEach((b,i)=>{b.disabled=false;b.lastChild!.textContent=captions[i];});
    }
  }
  button("Save").onclick=button("Download").onclick=()=>save();
  button("Log").onclick=()=>save(true);
  button("Open").onclick=()=>file.click();
  file.onchange=async()=>{
    const archive=file.files?.[0];
    file.value="";
    if(!archive||busy) return;
    options.error("");
    const previous=message;
    busy=true;message="Opening numerical results…";refresh();
    try {
      data=await request<ResultData>("cfd/open",archive);
      job=undefined;sessionStorage.removeItem(key);
      source=archive.name;
      message=data.summary.solver+" · Opened "+source+" · Saved case";
      solved=true;failed=false;refresh();view();
    } catch(e) {message=previous;options.error((e as Error).message);}
    finally {busy=false;refresh();}
  };
  const last=sessionStorage.getItem(key);
  if(last) {
    job=JSON.parse(last) as Run;source=job.name;
    running=busy=true;
    monitor(false).catch(e=>{sessionStorage.removeItem(key);failure(e);});
  }
  return {refresh};
}
