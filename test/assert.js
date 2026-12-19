// Minimal assertions for the browser checks.
function ok(condition,message="Assertion failed") {
  if(!condition) throw new Error(message);
}
function same(a,b) {
  if(Object.is(a,b)) return true;
  if(!a||!b||typeof a!=="object"||typeof b!=="object"||Object.getPrototypeOf(a)!==Object.getPrototypeOf(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}
export const assert={
  ok,
  equal(a,b,message) {ok(Object.is(a,b),message??`Expected ${b}, received ${a}`);},
  notEqual(a,b) {ok(!Object.is(a,b),"Expected different values");},
  match(s,re) {ok(re.test(s),"Missing match for "+re);},
  deepEqual(a,b) {if(!same(a,b)) throw new Error(JSON.stringify(a)+" differs from "+JSON.stringify(b));},
  throws(fn) {try {fn();} catch {return;} throw new Error("Expected an exception");}
};
