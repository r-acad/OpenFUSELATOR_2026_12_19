import {decode} from "./vendor/msgpack.js";
import {showReplay,type Replay} from "./replay";

const payload=document.getElementById("movieData")!,start=document.getElementById("startMovie")!;
const text=payload.textContent!.trim();
payload.remove();
if(text.startsWith("<!--")){
  start.textContent="Open a study in Fuselator and select Save movie.";
}else{
  const binary=atob(text),bytes=new Uint8Array(binary.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
  const study=decode(bytes.buffer) as Replay;
  start.onclick=()=>showReplay(study,false);
  start.click();
}
