import {assert} from "./assert.js";
import {preset,evaluator,keys,envelopeKeys,exponents,moveClosedTip,setRadius,constrain,rateGap,canDeleteAnchor,syncWidthGuide} from "../web/profiles";
import samples from "./profile_samples.json";
for(const name of ["transport","bizjet","cargo"]) {
  const design=preset(name),ev=evaluator(design);
  assert.equal(design.maxWidth[0].tanR,0);
  assert.ok(Math.abs(ev.dimensions(1e-5).z-ev.dimensions(0).z)<1e-8);
  assert.ok(!canDeleteAnchor(design,"maxWidth",0)&&canDeleteAnchor(design,"maxWidth",1));
  const custom=preset(name);
  custom.autoWidth=false;custom.maxWidth[0].tanR=23;syncWidthGuide(custom);
  assert.equal(evaluator(custom).curves.maxWidth.spans[0].at(0).angle,0);
  const moved=preset(name);
  assert.ok(moveClosedTip(moved,"keel",0,-1,.3));
  assert.deepEqual(envelopeKeys.map(k=>[moved[k][0].x,moved[k][0].y]),[[-1,.3],[-1,.3],[-1,0]]);
  assert.ok(moveClosedTip(moved,"width",0,-2,1));
  assert.equal(moved.width[0].y,0);
  assert.equal(moved.crown[0].y,.3);
  assert.equal(moveClosedTip(moved,"crown",1,3,1),false);
  assert.equal(moveClosedTip(moved,"crown",moved.crown.length-1,42,1),false);
  for(const key of keys) {
    ev.curves[key].spans.forEach((s,i)=>{
      for(const t of [0,1]) {
        const p=design[key][i+t],q=s.at(t),side=t?"L":"R";
        assert.ok(Math.abs(q.angle-p["tan"+side])<1e-6);
        assert.ok(Math.abs(q.k-p["curv"+side])<1e-6);
        assert.equal(q.x,p.x);
        assert.equal(q.y,p.y);
      }
    });
  }
  for(const station of design.sections) {
    const section=ev.section(station.x);
    for(const k of exponents) assert.ok(Math.abs(section[k]-station[k])<1e-10);
  }
  assert.equal(samples[name].length,15);
  for(const [x,...expected] of samples[name]) {
    const s=ev.section(x);
    [s.w,s.h,s.z,s.nWidth,s.nUpper,s.nLower].forEach((value,i)=>
      assert.ok(Math.abs(value-expected[i])<1e-8, name+" changed at X "+x));
  }
}
console.log("Passed editor guide and section checks for all three presets.");
{
  const d=preset("transport"),p=d.crown[2];
  p.continuity=3;p.adapt="both";
  setRadius(p,"both",40,-1);
  assert.deepEqual(constrain(d.crown),[]);
  assert.ok(Math.abs(rateGap(d.crown,2))<1e-6);
  const spans=evaluator(d).curves.crown.spans;
  for(const sample of [spans[1].at(1),spans[2].at(0)])assert.ok(Math.abs(sample.k+.025)<1e-8);
  setRadius(p,"left",10,1);constrain(d.crown);
  assert.equal(p.continuity,1);assert.equal(p.curvL,.1);assert.equal(p.curvR,-.025);
  setRadius(p,"right",Infinity,1);constrain(d.crown);
  assert.equal(p.curvL,.1);assert.equal(p.curvR,0);
  assert.throws(()=>setRadius(p,"both",0,1));
}
