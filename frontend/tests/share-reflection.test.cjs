const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {orientationQuaternion:q,orientationInput:input}=require('../share-reflection.js');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} ≠ ${b}`);

test('neutral pose, pitch/roll, clamping and screen rotation',()=>{
  const neutral=q({alpha:128,beta:65,gamma:-12});
  let result=input(neutral,neutral);near(result.x,0);near(result.y,0);
  const flat=q({alpha:0,beta:0,gamma:0});
  result=input(q({alpha:0,beta:0,gamma:12.5}),flat);near(result.x,.5);near(result.y,0);
  result=input(q({alpha:0,beta:12.5,gamma:0}),flat);near(result.y,.5);
  result=input(q({alpha:0,beta:12.5,gamma:0}),flat,90);near(result.x,.5);near(result.y,0);
  result=input(q({alpha:0,beta:0,gamma:12.5}),flat,90);near(result.x,0);near(result.y,-.5);
  result=input(q({alpha:0,beta:75,gamma:65}),flat);assert.ok(Math.abs(result.x)<=1&&Math.abs(result.y)<=1);
});
test('wraparound and alternate Euler representations remain continuous',()=>{
  let result=input(q({alpha:0,beta:-179,gamma:0}),q({alpha:0,beta:179,gamma:0}));near(result.y,.08);
  result=input(q({alpha:180,beta:100,gamma:-175}),q({alpha:0,beta:80,gamma:5}));near(result.x,0);near(result.y,0);
  assert.equal(q({alpha:0,beta:null,gamma:0}),null);
  assert.equal(q({alpha:0,beta:0,gamma:NaN}),null);
  assert.ok(q({alpha:null,beta:0,gamma:0}));
});

class Target {
  constructor(){this.events=new Map();}
  addEventListener(type,fn){if(!this.events.has(type))this.events.set(type,new Set());this.events.get(type).add(fn);}
  removeEventListener(type,fn){this.events.get(type)?.delete(fn);}
  fire(type,event={}){for(const fn of [...(this.events.get(type)||[])])fn(event);}
  count(type){return type?this.events.get(type)?.size||0:[...this.events.values()].reduce((sum,set)=>sum+set.size,0);}
}
function fixture({permission='granted',secure=true,reduced=false,requiresPermission=true}={}){
  const targets=[],frames=new Map(),timers=new Map(),messages=[];let sequence=0,requests=0,disconnected=0;
  const createTarget=()=>{const target=new Target();targets.push(target);return target;};
  const createElement=()=>Object.assign(createTarget(),{
    style:{setProperty(key,value){this[key]=value;}},classList:{toggle(){}},attrs:{},children:[],
    setAttribute(key,value){this.attrs[key]=value;},appendChild(child){this.children.push(child);},remove(){this.removed=true;},
    getContext(){return null;},getBoundingClientRect(){return {left:0,top:0,right:300,bottom:447,width:300,height:447};}
  });
  const win=createTarget(),doc=createTarget(),media=createTarget(),orientation=createTarget();
  Object.assign(media,{matches:reduced});
  Object.assign(orientation,{angle:0});
  Object.assign(win,{screen:{orientation},isSecureContext:secure,devicePixelRatio:2,matchMedia:query=>query.includes('reduced-motion')?media:{matches:true},
    requestAnimationFrame(fn){const id=++sequence;frames.set(id,fn);return id;},cancelAnimationFrame(id){frames.delete(id);},
    DeviceOrientationEvent:{requestPermission(){requests++;return typeof permission==='function'?permission():Promise.resolve(permission);}},
    ResizeObserver:class{observe(){}disconnect(){disconnected++;}}
  });
  if(!requiresPermission)delete win.DeviceOrientationEvent.requestPermission;
  Object.assign(doc,{defaultView:win,createElement,hidden:false});
  const host=createElement();
  Object.assign(host,{ownerDocument:doc,clientWidth:300,clientHeight:447,clientLeft:0,clientTop:0,querySelector(selector){return selector==='.share-card-vector'?{}:null;}});
  const context=vm.createContext({window:win,console,Float32Array,
    setTimeout(fn,ms){const id=++sequence;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);}});
  vm.runInContext(fs.readFileSync(__dirname+'/../share-reflection.js','utf8'),context);
  const controller=win.MeowShareReflection.mount(host,message=>messages.push(message));
  return {win,doc,media,orientation,host,frames,timers,messages,controller,targets,
    get inputMode(){return host.children.at(-1).attrs['data-motion-input'];},get requests(){return requests;},get disconnected(){return disconnected;},
    async click(){host.fire('click',{pointerType:'touch'});await new Promise(setImmediate);},
    settle(){for(let i=0;frames.size&&i<300;i++){const batch=[...frames];frames.clear();for(const [,fn]of batch)fn(i*16+1);}assert.equal(frames.size,0);},
    expire(){const batch=[...timers.values()];timers.clear();batch.forEach(({fn})=>fn());}};
}
test('iOS permission is requested by tapping the card only, neutral reading enables sensor, disposal releases everything',async()=>{
  const f=fixture();assert.equal(f.requests,0);assert.equal(f.win.count('deviceorientation'),0);
  await f.click();assert.equal(f.requests,1);assert.equal(f.inputMode,'waiting');
  f.win.fire('deviceorientation',{beta:null,gamma:null});assert.equal(f.inputMode,'waiting');
  f.win.fire('deviceorientation',{alpha:30,beta:65,gamma:4});assert.equal(f.inputMode,'sensor');
  assert.equal(f.timers.size,0);f.win.fire('deviceorientation',{alpha:35,beta:72,gamma:9});f.settle();
  f.controller.dispose();assert.equal(f.win.count('deviceorientation'),0);assert.equal(f.frames.size,0);assert.equal(f.timers.size,0);
  assert.equal(f.targets.reduce((sum,t)=>sum+t.count(),0),0);assert.equal(f.disconnected,1);assert.equal(f.host.children[0].removed,true);
});
test('denied permission, insecure origin and missing readings retain pointer fallback',async()=>{
  for(const options of [{permission:'denied'},{secure:false},{}]){
    const f=fixture(options);await f.click();if(!Object.keys(options).length)f.expire();
    assert.equal(f.inputMode,'pointer');assert.equal(f.win.count('deviceorientation'),0);assert.equal(f.messages.length,options.permission==='denied'?1:0);
    f.host.fire('pointermove',{isPrimary:true,clientX:275,clientY:200});f.settle();assert.notEqual(f.host.children[0].style['--reflection-x'],'50%');f.controller.dispose();
  }
});
test('late permission results cannot re-enable a disposed or cancelled controller',async()=>{
  for(const cancel of ['dispose','reduced-motion']){
    let resolve;const f=fixture({permission:()=>new Promise(r=>resolve=r)});await f.click();
    if(cancel==='dispose')f.controller.dispose();else {f.media.matches=true;f.media.fire('change');}
    resolve('granted');await new Promise(setImmediate);assert.equal(f.win.count('deviceorientation'),0);assert.equal(f.timers.size,0);f.controller.dispose();
  }
});
test('background pauses input; resume and rotation establish a new neutral; reduced motion disables animation',async()=>{
  const f=fixture();await f.click();f.win.fire('deviceorientation',{alpha:0,beta:60,gamma:0});
  f.doc.hidden=true;f.doc.fire('visibilitychange');assert.equal(f.win.count('deviceorientation'),0);assert.equal(f.frames.size,0);
  f.doc.hidden=false;f.doc.fire('visibilitychange');assert.equal(f.win.count('deviceorientation'),1);
  f.win.fire('deviceorientation',{alpha:20,beta:50,gamma:20});f.settle();near(parseFloat(f.host.children[0].style['--reflection-x']),50);
  f.orientation.angle=90;f.orientation.fire('change');f.win.fire('deviceorientation',{alpha:40,beta:40,gamma:30});f.settle();near(parseFloat(f.host.children[0].style['--reflection-y']),50);
  f.win.fire('pagehide');assert.equal(f.win.count('deviceorientation'),0);f.win.fire('pageshow');assert.equal(f.win.count('deviceorientation'),1);
  f.media.matches=true;f.media.fire('change');assert.equal(f.win.count('deviceorientation'),0);assert.equal(f.frames.size,0);assert.equal(f.host.children[0].hidden,true);f.controller.dispose();
});

test('browsers without permission prompts start automatically; denied permission is not requested repeatedly',async()=>{
 const automatic=fixture({requiresPermission:false});
 assert.equal(automatic.requests,0);assert.equal(automatic.win.count('deviceorientation'),1);
 automatic.win.fire('deviceorientation',{alpha:0,beta:60,gamma:0});assert.equal(automatic.inputMode,'sensor');automatic.controller.dispose();
 const denied=fixture({permission:'denied'});await denied.click();await denied.click();assert.equal(denied.requests,1);assert.equal(denied.messages.length,1);denied.controller.dispose();
});
