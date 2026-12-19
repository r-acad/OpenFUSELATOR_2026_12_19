// Short, wordless cries. Each contour gives the duration, pitch in Hz at
// equally spaced points, and the two strongest vowel resonances.
const voices = [
  {seconds:1.04, pitch:[325,535,586,554,562,495,308], vowel:[970,1560]},
  {seconds: .63, pitch:[205,341,353,282,181],         vowel:[780,1180]},
  {seconds:1.36, pitch:[290,407,422,375,476,493,458,326,258], vowel:[810,1830]},
  {seconds: .79, pitch:[391,584,655,591,464,335],     vowel:[1080,1710]},
  {seconds:1.18, pitch:[185,292,319,308,283,248,158], vowel:[740,1090]},
  {seconds: .48, pitch:[337,496,436,291],             vowel:[870,1460]},
  {seconds: .91, pitch:[239,367,396,349,364,203],     vowel:[760,1670]},
  {seconds:1.49, pitch:[354,472,490,544,568,521,543,434,276], vowel:[1020,1520]},
];
const rate=24000,tau=2*Math.PI;

// A damped resonator models one formant of the vocal tract.
function formant(hz:number,width:number) {
  const r=Math.exp(-Math.PI*width/rate);
  let a=0,prev=0,older=0;
  return {
    tune:(scale:number)=>{a=2*r*Math.cos(tau*hz*scale/rate);},
    sample:(x:number)=>{
      const y=(1-r)*x+a*prev-r*r*older;
      older=prev;prev=y;return y;
    }
  };
}

function cry(index:number) {
  const {seconds,pitch,vowel}=voices[index];
  const dry=new Float32Array(Math.round(seconds*rate));
  const low=formant(vowel[0],155),mid=formant(vowel[1],200),high=formant(2600+vowel[0]*.36,340);
  const noise=()=>Math.random()*2-1;
  let phase=0,jitter=0,rough=1,last=0;
  for(let i=0;i<dry.length;i++) {
    const t=i/rate,u=t/seconds,k=u*(pitch.length-1),j=Math.floor(k);
    const f=pitch[j]+(pitch[j+1]-pitch[j])*(k-j);
    const open=Math.min(1,t/.09,(seconds-t)/.22);
    if(i%64===0) {
      low.tune(.7+.3*open);mid.tune(.93+.07*open);high.tune(1);
    }
    phase+=f*(1+jitter+.025*Math.sin(tau*(5.2+index*.24)*t))/rate;
    if(phase>=1) {phase--;jitter=.034*noise();rough=1+.28*noise();}
    // Slow opening and abrupt closure of the vocal folds, plus breath.
    const pulse=phase<.5 ? .32*Math.sin(tau*phase) : phase<.66 ? -Math.sin(Math.PI*(phase-.5)/.32) : 0;
    const source=pulse*rough+noise()*(.13+.28*(1-open));
    const x=source-last;last=source;
    const y=low.sample(x)+.7*mid.sample(x)+.36*high.sample(x);
    const envelope=Math.min(1,t/.045,(seconds-t)/.19)*(1+.12*Math.sin(tau*9*t));
    dry[i]=Math.tanh(7*y)*envelope;
  }
  // Bake short, scattered cabin reflections into each cached clip.
  const samples=new Float32Array(dry.length+Math.ceil(rate*.24));
  samples.set(dry);
  for(let n=1;n<32;n++) {
    const delay=Math.round(rate*(n+.45*noise())*.0075);
    const gain=(n%2?1:-1)*.26*Math.exp(-n/10);
    for(let i=0;i<dry.length;i++) samples[i+delay]+=gain*dry[i];
  }
  let peak=0;
  for(const sample of samples) peak=Math.max(peak,Math.abs(sample));
  // Four overlapping sources stay below full scale even at maximum volume.
  for(let i=0;i<samples.length;i++) samples[i]*=.24/peak;
  return samples;
}

export function panicSound() {
  let ctx:AudioContext|undefined,bus:GainNode|undefined,next=0,index=0,level=0;
  const buffers:AudioBuffer[]=[];
  const playing=new Set<AudioBufferSourceNode>();

  function fade() {
    if(!ctx||!bus) return;
    const now=ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(0,now,.008);
    for(const source of playing) source.stop(now+.04);
    playing.clear();bus=undefined;next=0;
  }
  function stop() {level=0;fade();}
  // Called directly from a click or slider gesture, never on page load.
  function volume(value:number) {
    if(!value) {stop();return;}
    if(typeof AudioContext==="undefined") return;
    try {ctx??=new AudioContext();} catch {return;}
    if(ctx.state!=="running") void ctx.resume().catch(()=>stop());
    level=value;
    bus?.gain.setTargetAtTime(level,ctx.currentTime,.015);
  }
  function update(moving:number) {
    if(!ctx||!level||ctx.state!=="running") return;
    if(!moving) {fade();return;}
    const now=ctx.currentTime;
    if(now<next||playing.size>=Math.min(4,moving)) return;
    if(!bus) {
      bus=ctx.createGain();bus.gain.value=level;bus.connect(ctx.destination);
    }
    // Use real time so changing the animation speed preserves vocal pitch.
    next=now+(.85+Math.random()*.6)/Math.min(4,Math.sqrt(moving));
    index=(index+1+Math.floor(Math.random()*(voices.length-1)))%voices.length;
    if(!buffers[index]) {
      const data=cry(index);
      buffers[index]=ctx.createBuffer(1,data.length,rate);
      buffers[index].getChannelData(0).set(data);
    }
    const source=ctx.createBufferSource();
    source.buffer=buffers[index];
    source.playbackRate.value=.91+.18*Math.random();
    if(ctx.createStereoPanner) {
      const pan=ctx.createStereoPanner();
      pan.pan.value=1.3*(Math.random()-.5);
      source.connect(pan).connect(bus);
    } else source.connect(bus);
    playing.add(source);
    source.onended=()=>{playing.delete(source);source.disconnect();};
    source.start();
  }
  return {volume,update,stop};
}
