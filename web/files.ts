// Called directly from clicks so native dialogs have transient user activation.
// Only the handle explicitly chosen by the user can be written.
const filters={id:"fuselator",types:[{description:"Fuselator study",accept:{"application/json":[".json"]}}]};
type Pickers={
  showSaveFilePicker?:(options:typeof filters & {suggestedName:string})=>Promise<FileSystemFileHandle>;
  showOpenFilePicker?:(options:typeof filters)=>Promise<FileSystemFileHandle[]>;
};
const pickers=window as Window & Pickers;
export async function saveStudy(name:string,data:string,fallback:()=>void,report:(s:string)=>void) {
  try {
    if(!pickers.showSaveFilePicker){
      const response=await fetch("/api/save-study",{method:"POST",headers:{"Content-Type":"application/json"},body:data});
      if(response.status===501){fallback();return;}
      if(response.status===422)throw Error("Choose a filename ending in .json.");
      if(!response.ok)throw Error("Check folder permissions or choose another folder.");
      return;
    }
    const suggestedName=name.replace(/[\\/:*?"<>|]/g,"_")+".json";
    const file=await pickers.showSaveFilePicker({...filters,suggestedName});
    const stream=await file.createWritable();
    await stream.write(data);
    await stream.close();
  } catch(e) {
    if((e as Error).name!=="AbortError")report("Could not save this study. "+(e as Error).message);
  }
}
export async function openStudy(load:(file:File)=>Promise<void>,fallback:()=>void,report:(s:string)=>void) {
  if(!pickers.showOpenFilePicker){fallback();return;}
  try {
    const [handle]=await pickers.showOpenFilePicker(filters);
    if(handle)await load(await handle.getFile());
  } catch(e) {
    if((e as Error).name!=="AbortError")report("Could not open this study. "+(e as Error).message);
  }
}
