const test=require('node:test');
const assert=require('node:assert/strict');
const ClipPreview=require('../clip-preview.js');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function harness({fallback=false,fetcher,resumer,navigator,mediaPlay}={}){
 const events=[],sources=[],audios=[],calls=[];let decodes=0;
 class Context {
  state='suspended';destination={};
  resume(){if(resumer)return resumer(this);this.state='running';return Promise.resolve();}
  async decodeAudioData(bytes){decodes++;return {bytes};}
  createBufferSource(){const source={connect(){},disconnect(){},start(){source.started=true;},stop(){source.stopped=true;}};sources.push(source);return source;}
  close(){return Promise.resolve();}
 }
 class Audio {
  constructor(url){this.src=url;audios.push(this);}
  load(){this.loaded=true;}pause(){this.paused=true;}play(){this.paused=false;return mediaPlay?mediaPlay(this):Promise.resolve();}
  setAttribute(key,value){this[key]=value;}removeAttribute(key){delete this[key];}
 }
 const environment={navigator,AudioContext:fallback?undefined:Context,Audio,AbortController,fetch:(url,options)=>{
  calls.push({url,options});return fetcher?fetcher(url,options):Promise.resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});
 }};
 const player=new ClipPreview({environment,onStart:id=>events.push(['start',id]),onStop:()=>events.push(['stop']),onError:()=>events.push(['error'])});
 player.setClips(Array.from({length:40},(_,i)=>({id:String(i),url:'/clip/'+i})));
 return {player,events,sources,audios,calls,get decodes(){return decodes;}};
}
test('warmup deduplicates concurrent loads; replays reuse one decoded buffer',async()=>{
 const h=harness();await Promise.all([h.player.warm(['0','1','0']),h.player.warm(['0'])]);
 assert.equal(h.calls.length,2);assert.equal(h.decodes,2);
 await h.player.play('0');h.player.stop();await h.player.play('0');
 assert.equal(h.calls.length,2);assert.equal(h.decodes,2);assert.equal(h.sources.length,2);
 assert.ok(h.sources[0].stopped);assert.equal(h.sources[0].onended,null);
});
test('a slow earlier tap cannot play over a newer tap',async()=>{
 const gate=deferred();const h=harness({fetcher:url=>url.endsWith('/0')?gate.promise:Promise.resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)})});
 const old=h.player.play('0');await h.player.play('1');gate.resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});
 assert.equal(await old,false);assert.deepEqual(h.events.filter(e=>e[0]==='start'),[['start','1']]);
});
test('navigation or drag cancels playback while decoding is pending',async()=>{
 const gate=deferred();const h=harness({fetcher:()=>gate.promise});const pending=h.player.play('0');h.player.stop();
 gate.resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});assert.equal(await pending,false);assert.equal(h.sources.length,0);
});
test('a pending context resume cannot restart playback after stop',async()=>{
 const gate=deferred();const h=harness({resumer:()=>gate.promise});const pending=h.player.play('0');h.player.stop();gate.resolve();
 assert.equal(await pending,false);assert.equal(h.sources.length,0);
});
test('replacing the upload aborts requests and rejects old session buffers',async()=>{
 const gate=deferred();const h=harness({fetcher:()=>gate.promise});const pending=h.player.play('0');h.player.setClips([{id:'0',url:'/new'}]);
 assert.equal(h.calls[0].options.signal.aborted,true);gate.resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});
 assert.equal(await pending,false);assert.equal(h.player.entries.get('0').buffer,null);assert.ok(!h.events.some(e=>e[0]==='error'));
});
test('stale ended and error callbacks do not clear the current note',async()=>{
 const h=harness();await h.player.play('0');const oldEnded=h.sources[0].onended;await h.player.play('1');oldEnded();assert.equal(h.player.current,'1');
 h.sources[1].onended();assert.equal(h.player.current,null);
 const gate=deferred();const h2=harness({fetcher:url=>url.endsWith('/0')?gate.promise:Promise.resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)})});
 const old=h2.player.play('0');await h2.player.play('1');gate.reject(new Error('late failure'));await old;
 assert.equal(h2.player.current,'1');assert.ok(!h2.events.some(e=>e[0]==='error'));
});
test('failed fetches may be retried on the next tap',async()=>{
 let fail=true;const h=harness({fetcher:async()=>{if(fail)throw new Error('offline');return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};}});
 assert.equal(await h.player.play('0'),false);assert.deepEqual(h.events.at(-1),['error']);fail=false;
 assert.equal(await h.player.play('0'),true);assert.equal(h.calls.length,2);
});
test('decoded LRU stays bounded and retains the playing clip',async()=>{
 const h=harness();await h.player.play('0');for(let i=1;i<40;i+=12)await h.player.warm(Array.from({length:12},(_,j)=>String(i+j)));
 assert.ok([...h.player.entries.values()].filter(e=>e.buffer).length<=24);assert.ok(h.player.entries.get('0').buffer);
});
test('each warmup caps its batch and concurrent fetches',async()=>{
 let active=0,max=0;const h=harness({fetcher:async()=>{active++;max=Math.max(max,active);await new Promise(r=>setImmediate(r));active--;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};}});
 await h.player.warm(Array.from({length:40},(_,i)=>String(i)));assert.equal(h.calls.length,12);assert.ok(max<=3);
});
test('HTMLAudio fallback reuses its element and plays in the tap call',async()=>{
 const h=harness({fallback:true});await h.player.warm(['0']);const pending=h.player.play('0');assert.equal(h.audios[0].paused,false);await pending;
 h.player.stop();await h.player.play('0');assert.equal(h.audios.length,1);assert.equal(h.calls.length,0);
});
test('unlock handles synchronous permission failure; click retries resume',async()=>{
 let fail=true;const h=harness({resumer:context=>{if(fail)throw new Error('gesture needed');context.state='running';return Promise.resolve();}});
 await h.player.unlock();fail=false;assert.equal(await h.player.play('0'),true);
});

test('iPhone Safari uses unmuted media playback in the tap, despite available but silent Web Audio',async()=>{
 const session={type:'auto'};
 const h=harness({navigator:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 Version/17.6 Mobile/15E148 Safari/604.1',audioSession:session},resumer:()=>{throw new Error('Web Audio must not be used on iOS');}});
 await h.player.warm(['0']);
 const pending=h.player.play('0');
 assert.equal(h.audios[0].paused,false);assert.equal(h.audios[0].muted,false);assert.equal(h.audios[0].volume,1);
 assert.equal(session.type,'playback');assert.equal(h.events.some(e=>e[0]==='start'),false);
 assert.equal(await pending,true);assert.deepEqual(h.events.at(-1),['start','0']);
 assert.equal(h.player.context,null);assert.equal(h.calls.length,0);
});
test('iPad desktop identification and older Safari without Audio Session use the media route',async()=>{
 for(const navigator of [{userAgent:'Mozilla/5.0 (Macintosh)',platform:'MacIntel',maxTouchPoints:5},{userAgent:'iPhone'}]){
  const h=harness({navigator});assert.equal(await h.player.play('0'),true);assert.equal(h.audios.length,1);assert.equal(h.sources.length,0);
 }
 const h=harness({navigator:{userAgent:'Macintosh',platform:'MacIntel',maxTouchPoints:0}});
 assert.equal(await h.player.play('0'),true);assert.equal(h.sources.length,1);
});
test('media start waits for real play success and failed or cancelled starts never animate',async()=>{
 const gate=deferred();const h=harness({navigator:{userAgent:'iPhone'},mediaPlay:()=>gate.promise});
 const pending=h.player.play('0');assert.equal(h.events.some(e=>e[0]==='start'),false);
 h.player.stop();gate.resolve();assert.equal(await pending,false);
 const failed=harness({navigator:{userAgent:'iPhone'},mediaPlay:()=>Promise.reject(new Error('NotAllowedError'))});
 assert.equal(await failed.player.play('0'),false);assert.deepEqual(failed.events.at(-1),['error']);
 assert.equal(failed.events.some(e=>e[0]==='start'),false);
 const paused=harness({navigator:{userAgent:'iPhone'},mediaPlay:audio=>{audio.paused=true;return Promise.resolve();}});
 assert.equal(await paused.player.play('0'),false);assert.equal(paused.events.some(e=>e[0]==='start'),false);
});
test('media errors and old ended callbacks cannot leave fake playback or cancel a later note',async()=>{
 const h=harness({navigator:{userAgent:'iPhone'}});await h.player.play('0');const oldEnd=h.audios[0].onended;
 await h.player.play('1');oldEnd();assert.equal(h.player.current,'1');
 h.audios[1].onerror();assert.equal(h.player.current,null);assert.deepEqual(h.events.at(-1),['error']);
});
test('native preload is bounded, keeps current note, and releases resources when upload changes',async()=>{
 const h=harness({navigator:{userAgent:'iPhone'}});await h.player.play('0');const first=h.audios[0];
 for(let i=1;i<40;i+=12)await h.player.warm(Array.from({length:12},(_,j)=>String(i+j)));
 assert.ok([...h.player.entries.values()].filter(e=>e.audio).length<=12);
 assert.equal(h.player.entries.get('0').audio,first);
 h.player.setClips([{id:'0',url:'/new.wav'}]);assert.equal(first.src,undefined);assert.equal(first.paused,true);
 await h.player.play('0');assert.equal(h.audios.at(-1).src,'/new.wav');
});
test('blocked Audio Session property gracefully falls back to native playback',async()=>{
 const navigator={userAgent:'iPhone',get audioSession(){throw new Error('Unsupported');}};
 const h=harness({navigator});await h.player.unlock();assert.equal(await h.player.play('0'),true);
});
test('a Web Audio resume that remains suspended cannot report audible playback',async()=>{
 const h=harness({resumer:()=>Promise.resolve()});assert.equal(await h.player.play('0'),false);
 assert.equal(h.sources.length,0);assert.equal(h.events.some(e=>e[0]==='start'),false);assert.deepEqual(h.events.at(-1),['error']);
});
test('an interrupted active Web Audio session clears the note animation',async()=>{
 const h=harness();await h.player.play('0');h.player.context.state='interrupted';h.player.context.onstatechange();
 assert.equal(h.player.current,null);assert.deepEqual(h.events.at(-1),['stop']);assert.ok(h.sources[0].stopped);
});
