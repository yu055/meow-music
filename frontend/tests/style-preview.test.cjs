const test=require('node:test');
const assert=require('node:assert/strict');
const StylePreview=require('../style-preview.js');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const response=()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});
const settings=(extra={})=>({style:'rnb',bpm:82,accompanimentVolume:60,voiceVolume:100,clips:[{id:'2'},{id:'0'}],...extra});

function harness({fetcher,resumer,navigator,mediaPlay,native=false}={}) {
  const calls=[],states=[],errors=[],sources=[],audios=[],mediaCalls=[],blobs=new Map(),revoked=[],timers=new Map();let clock=0,resumes=0,blobId=0;
  class Context {
    state='suspended';destination={};currentTime=0;
    resume(){resumes++;if(resumer)return resumer(this);this.state='running';return Promise.resolve();}
    async decodeAudioData(bytes){return {bytes};}
    createBufferSource(){const node={connect(){},disconnect(){},start(){node.started=true;},stop(){node.stopped=true;}};sources.push(node);return node;}
    createGain(){return {connect(){},disconnect(){},gain:{value:1,setValueAtTime(){},linearRampToValueAtTime(){},cancelScheduledValues(){}}};}
    close(){return Promise.resolve();}
  }
  class Audio {
    paused=true;src='';
    constructor(){audios.push(this);}
    setAttribute(){}
    load(){}
    removeAttribute(name){if(name==='src')this.src='';}
    pause(){this.paused=true;}
    play(){this.paused=false;mediaCalls.push({src:this.src,loop:this.loop,muted:this.muted,volume:this.volume});
      return mediaPlay?mediaPlay(this):Promise.resolve();}
  }
  const environment={AudioContext:Context,AbortController,navigator,
    ...(native?{Audio,Blob,URL:{createObjectURL(blob){const url='blob:audio-'+(++blobId);blobs.set(url,blob);return url;},
      revokeObjectURL(url){revoked.push(url);blobs.delete(url);}}}:{}),
    setTimeout(fn,ms){const id=++clock;timers.set(id,{fn,ms});return id;},clearTimeout(id){timers.delete(id);},
    fetch(url,options){calls.push({url,options});return fetcher?fetcher(url,options):Promise.resolve(response());},
  };
  const player=new StylePreview({environment,onState:s=>states.push(s),onError:e=>errors.push(e)});
  player.setSession('abcdef123456');
  const debounce=()=>{for(const [id,timer] of timers)if(timer.ms<1000){timers.delete(id);timer.fn();}};
  return {player,calls,states,errors,sources,audios,mediaCalls,blobs,revoked,debounce,get resumes(){return resumes;}};
}

test('tap unlocks audio before asynchronous render and replays cached settings without a request',async()=>{
  const h=harness();h.player.play(settings());
  assert.equal(h.resumes,1);assert.deepEqual(h.states.at(-1),{styleId:'rnb',loading:true});
  const url=new URL(h.calls[0].url,'https://meow.test');
  assert.equal(url.pathname,'/preview/abcdef123456');
  assert.equal(url.searchParams.get('genre'),'rb');assert.equal(url.searchParams.get('keep'),'0,2');
  assert.equal(url.searchParams.get('voice_volume'),'100');
  await settle();assert.deepEqual(h.states.at(-1),{styleId:'rnb',loading:false});
  h.player.stop();h.player.play(settings());await settle();
  assert.equal(h.calls.length,1);assert.equal(h.sources.length,2);
});

test('rapid switches serialize requests and skip intermediate styles; stale results never play',async()=>{
  const old=deferred();const h=harness({fetcher:()=>h.calls.length===1?old.promise:Promise.resolve(response())});
  h.player.play(settings());h.player.play(settings({style:'folk'}));h.player.play(settings({style:'rock',bpm:118}));
  assert.equal(h.calls.length,1);old.resolve(response());await settle();
  assert.equal(h.calls.length,2);assert.match(h.calls[1].url,/genre=rock/);
  assert.deepEqual(h.states.filter(s=>s.styleId&&!s.loading).map(s=>s.styleId),['rock']);
});

test('slider input is debounced, uses current volumes and tempo, and preserves per-style isolation',async()=>{
  const h=harness();h.player.play(settings());await settle();
  h.player.update(settings({voiceVolume:90}));h.player.update(settings({voiceVolume:70}));
  h.player.update(settings({voiceVolume:20,accompanimentVolume:35,bpm:87}));
  assert.equal(h.calls.length,1);assert.ok(h.sources[0].stopped);
  h.debounce();await settle();
  assert.equal(h.calls.length,2);
  const url=new URL(h.calls[1].url,'https://meow.test');
  assert.equal(url.searchParams.get('voice_volume'),'20');
  assert.equal(url.searchParams.get('accompaniment_volume'),'35');assert.equal(url.searchParams.get('bpm'),'87');
  h.player.update(settings({style:'rock',bpm:118}));h.debounce();await settle();assert.equal(h.calls.length,2);
  h.player.stop();h.player.update(settings({voiceVolume:0}));h.debounce();assert.equal(h.calls.length,2);
});

test('leaving during render or debounce prevents sound and extra requests',async()=>{
  const gate=deferred();const h=harness({fetcher:()=>gate.promise});h.player.play(settings());h.player.stop();
  gate.resolve(response());await settle();assert.equal(h.sources.length,0);assert.deepEqual(h.states.at(-1),{});
  h.player.play(settings());await settle();h.player.update(settings({bpm:87}));h.player.stop();h.debounce();await settle();
  assert.equal(h.calls.length,1);
});

test('changed retained clips and new uploads invalidate stale playback/cache identities',async()=>{
  const gate=deferred();const h=harness({fetcher:()=>h.calls.length===1?gate.promise:Promise.resolve(response())});
  h.player.play(settings());h.player.setSession('222222222222');h.player.play(settings());gate.resolve(response());await settle();
  assert.equal(h.calls.length,2);assert.match(h.calls[1].url,/222222222222/);assert.equal(h.sources.length,1);
  h.player.play(settings({clips:[{id:'2'}]}));await settle();assert.equal(h.calls.length,3);
});

test('network failure clears loading and permits retry; late failures do not stop a newer choice',async()=>{
  let fail=true;const h=harness({fetcher:async()=>{if(fail)throw new Error('offline');return response();}});
  h.player.play(settings());await settle();assert.deepEqual(h.states.at(-1),{});assert.equal(h.errors.length,1);
  fail=false;h.player.play(settings());await settle();assert.equal(h.sources.length,1);
  const gate=deferred();const next=harness({fetcher:()=>next.calls.length===1?gate.promise:Promise.resolve(response())});
  next.player.play(settings());next.player.play(settings({style:'rock'}));gate.reject(new Error('old failure'));await settle();
  assert.equal(next.errors.length,0);assert.equal(next.states.at(-1).styleId,'rock');
});

test('a suspended mobile audio context requests a new gesture and never reports silent playback',async()=>{
  const h=harness({resumer:()=>Promise.resolve()});h.player.play(settings());await settle();
  assert.equal(h.sources.length,0);assert.match(h.errors[0],/再次点击/);assert.deepEqual(h.states.at(-1),{});
});

test('ended callbacks cannot clear a newer audition and decoded cache stays bounded',async()=>{
  const h=harness();h.player.play(settings());await settle();const oldEnded=h.sources[0].onended;
  h.player.play(settings({bpm:87}));await settle();oldEnded();assert.equal(h.player.active.params.bpm,87);
  for(let bpm=90;bpm<110;bpm++){h.player.play(settings({bpm}));await settle();}
  assert.equal(h.player.cache.size,8);h.sources.at(-1).onended();assert.equal(h.player.active,null);
  assert.deepEqual(h.states.at(-1),{});
});

test('one composition stays fixed across auditions and controls; only completed generation advances that style',async()=>{
  const h=harness();
  const first=h.player.normalize(settings());
  const rock=h.player.normalize(settings({style:'rock'}));
  assert.equal(h.player.normalize(settings({bpm:87,voiceVolume:50})).variation,first.variation);
  h.player.play(settings());await settle();h.player.stop();h.player.play(settings());await settle();
  assert.equal(h.calls.length,1);
  h.player.advance('rnb',first.variation);
  assert.equal(h.player.normalize(settings()).variation,(first.variation+1)%0x80000000);
  assert.equal(h.player.normalize(settings({style:'rock'})).variation,rock.variation);
  h.player.play(settings());await settle();assert.equal(h.calls.length,2);
  assert.notEqual(new URL(h.calls[0].url,'https://test').searchParams.get('variation'),
                  new URL(h.calls[1].url,'https://test').searchParams.get('variation'));
});

test('successful variations continue across new uploads and page reloads without adding controls',()=>{
  const saved=new Map();
  const environment={clearTimeout(){},localStorage:{getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)}};
  const first=new StylePreview({environment});first.setSession('first');
  const version=first.variationFor('march');
  first.advance('march',version);
  first.setSession('second');
  assert.equal(first.variationFor('march'),(version+1)%0x80000000);
  const reload=new StylePreview({environment});reload.setSession('third');
  assert.equal(reload.variationFor('march'),(version+1)%0x80000000);
  reload.advance('march',version);
  assert.equal(reload.variationFor('march'),(version+1)%0x80000000);
});

test('unavailable or corrupt local storage does not prevent generation or advancing in this visit',()=>{
  for(const stored of ['bad','2147483648','-1','',null]){
    const player=new StylePreview({environment:{localStorage:{getItem:()=>stored}}});
    const version=player.variationFor('march');
    assert.ok(Number.isInteger(version)&&version>=0&&version<0x80000000);
  }
  const player=new StylePreview({environment:{clearTimeout(){},get localStorage(){throw new Error('denied');}}});
  const version=player.variationFor('march');player.advance('march',version);player.setSession('new');
  assert.equal(player.variationFor('march'),(version+1)%0x80000000);
});

test('iPhone, iPad, Android Chrome, Samsung, WeChat and desktop use native unmuted media before render',async()=>{
  for(const navigator of [
    {userAgent:'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.0 Safari/604.1',audioSession:{type:'auto'}},
    {userAgent:'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15',platform:'MacIntel',maxTouchPoints:5},
    {userAgent:'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/131.0 Mobile Safari/537.36'},
    {userAgent:'Mozilla/5.0 (Linux; Android 14; SM-S928B) SamsungBrowser/27.0'},
    {userAgent:'Mozilla/5.0 (Linux; Android 14) MicroMessenger/8.0.54'},
    {userAgent:'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'},
    {userAgent:'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0'},
  ]){
    const gate=deferred();const h=harness({native:true,navigator,fetcher:()=>{
      assert.equal(h.mediaCalls.length,1,'native playback must start in the gesture before fetch');return gate.promise;
    },resumer:()=>{throw new Error('Must not use Web Audio for a track');}});
    h.player.play(settings());
    assert.deepEqual(h.states.at(-1),{styleId:'rnb',loading:true});
    const prime=h.mediaCalls[0];assert.equal(prime.loop,true);assert.equal(prime.muted,false);assert.equal(prime.volume,1);
    const wav=new DataView(await h.blobs.get(prime.src).arrayBuffer());
    assert.equal(wav.getUint32(24,true),8000);assert.equal(wav.getUint32(40,true),1600);
    assert.equal(wav.byteLength,1644);assert.equal(wav.getInt16(44,true),0);
    if(navigator.audioSession)assert.equal(navigator.audioSession.type,'playback');
    gate.resolve(response());await settle();
    assert.equal(h.audios.length,1);assert.equal(h.mediaCalls.length,2);assert.equal(h.mediaCalls[1].loop,false);
    assert.equal(h.blobs.get(h.mediaCalls[1].src).type,'audio/mpeg');
    assert.deepEqual(h.states.at(-1),{styleId:'rnb',loading:false});assert.equal(h.player.context,null);
    h.player.stop();assert.equal(h.audios[0].paused,true);assert.equal(h.audios[0].src,'');
  }
});

test('cached media is replayed inside the new tap, with no await or extra render',async()=>{
  const h=harness({native:true});h.player.play(settings());await settle();
  const track=h.mediaCalls.at(-1).src;h.player.stop();
  h.player.play(settings());
  assert.equal(h.mediaCalls.at(-1).src,track);assert.equal(h.mediaCalls.at(-1).loop,false);
  assert.equal(h.mediaCalls.length,3);assert.equal(h.calls.length,1);assert.equal(h.audios.length,1);
  await settle();assert.equal(h.errors.length,0);
});

test('slow native play only shows playing after the actual MP3 starts; stop cancels pending success',async()=>{
  const gate=deferred();const h=harness({native:true,mediaPlay:audio=>audio.loop?Promise.resolve():gate.promise});
  h.player.play(settings());await settle();assert.equal(h.states.at(-1).loading,true);
  h.player.stop();gate.resolve();await settle();assert.deepEqual(h.states.at(-1),{});
  assert.equal(h.audios[0].paused,true);assert.equal(h.states.filter(s=>s.styleId&&!s.loading).length,0);
});

test('a blocked async start clears animation and next tap can play the already rendered track',async()=>{
  let blocked=true;const h=harness({native:true,mediaPlay:audio=>{
    if(!audio.loop&&blocked){audio.paused=true;return Promise.reject(Object.assign(new Error('blocked'),{name:'NotAllowedError'}));}
    return Promise.resolve();
  }});
  h.player.play(settings());await settle();assert.deepEqual(h.states.at(-1),{});assert.match(h.errors[0],/再次点击/);
  assert.equal(h.player.cache.size,1);blocked=false;h.player.play(settings());
  assert.equal(h.audios[0].paused,false);assert.equal(h.mediaCalls.at(-1).loop,false);
  await settle();assert.deepEqual(h.states.at(-1),{styleId:'rnb',loading:false});assert.equal(h.calls.length,1);
});

test('native playback never claims success if play resolves but media remains paused',async()=>{
  const h=harness({native:true,mediaPlay:audio=>{if(!audio.loop)audio.paused=true;return Promise.resolve();}});
  h.player.play(settings());await settle();assert.deepEqual(h.states.at(-1),{});assert.match(h.errors[0],/再次点击/);
});

test('rapid native switches retain serialized rendering, debounce sliders and ignore obsolete audio/events',async()=>{
  const gate=deferred();const h=harness({native:true,fetcher:()=>h.calls.length===1?gate.promise:Promise.resolve(response())});
  h.player.play(settings());h.player.play(settings({style:'folk'}));h.player.play(settings({style:'rock',bpm:118}));
  assert.equal(h.calls.length,1);gate.resolve(response());await settle();
  assert.equal(h.calls.length,2);assert.deepEqual(h.states.filter(s=>s.styleId&&!s.loading).map(s=>s.styleId),['rock']);
  const oldEnded=h.audios[0].onended,oldError=h.audios[0].onerror,oldPause=h.audios[0].onpause;
  h.player.update(settings({style:'rock',bpm:120}));h.player.update(settings({style:'rock',bpm:128,voiceVolume:70,accompanimentVolume:35}));
  oldEnded();oldError();oldPause();h.debounce();await settle();
  assert.equal(h.calls.length,3);assert.match(h.calls[2].url,/bpm=128/);assert.match(h.calls[2].url,/voice_volume=70/);
  assert.match(h.calls[2].url,/accompaniment_volume=35/);assert.equal(h.errors.length,0);assert.equal(h.audios.length,1);
  h.player.update(settings({style:'folk',bpm:90}));h.debounce();assert.equal(h.calls.length,3);
});

test('media error, ended and external interruption clear playback; queued source pause does not',async()=>{
  for(const event of ['onerror','onended','onpause']){
    const h=harness({native:true});h.player.play(settings());await settle();
    h.audios[0].onpause();assert.ok(h.player.active,'queued source pause while playing is harmless');
    if(event==='onpause')h.audios[0].paused=true;
    h.audios[0][event]();assert.equal(h.player.active,null);assert.deepEqual(h.states.at(-1),{});
    assert.equal(h.errors.length,event==='onerror'?1:0);
  }
});

test('native cache URLs are bounded and released on new uploads/disposal, including pending renders',async()=>{
  const h=harness({native:true});
  for(let bpm=90;bpm<102;bpm++){h.player.play(settings({bpm}));await settle();}
  assert.equal(h.player.cache.size,8);assert.equal(h.blobs.size,9);assert.equal(h.revoked.length,4);
  h.player.setSession('new');assert.equal(h.blobs.size,1);assert.equal(h.audios[0].paused,true);
  h.player.dispose();assert.equal(h.blobs.size,0);
  const gate=deferred();const old=harness({native:true,fetcher:()=>gate.promise});
  old.player.play(settings());old.player.dispose();gate.resolve(response());await settle();
  assert.equal(old.blobs.size,0);assert.equal(old.mediaCalls.length,1);assert.equal(old.errors.length,0);
});

test('new upload during native render does not retain or play old session audio',async()=>{
  const gate=deferred();const h=harness({native:true,fetcher:()=>h.calls.length===1?gate.promise:Promise.resolve(response())});
  h.player.play(settings());h.player.setSession('222222222222');h.player.play(settings());gate.resolve(response());await settle();
  assert.equal(h.calls.length,2);assert.match(h.calls[1].url,/222222222222/);assert.equal(h.player.cache.size,1);
  assert.equal(h.blobs.size,2);assert.equal(h.mediaCalls.filter(c=>!c.loop).length,1);
});

test('older or restricted browsers can play without the Audio Session API',async()=>{
  const navigator={get audioSession(){throw new Error('not allowed');}};
  const h=harness({native:true,navigator});h.player.play(settings());await settle();
  assert.equal(h.errors.length,0);assert.equal(h.states.at(-1).loading,false);
});

test('native network failure or empty MP3 stops the silent primer and reports the error',async()=>{
  for(const fetcher of [async()=>{throw new Error('offline');},async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)})]){
    const h=harness({native:true,fetcher});h.player.play(settings());await settle();
    assert.equal(h.audios[0].paused,true);assert.equal(h.audios[0].src,'');assert.equal(h.errors.length,1);
    assert.deepEqual(h.states.at(-1),{});assert.equal(h.player.cache.size,0);
  }
});

test('late native play rejection cannot cancel a newer audition',async()=>{
  const gate=deferred();let starts=0;const h=harness({native:true,mediaPlay:audio=>{
    if(!audio.loop&&++starts===1)return gate.promise;return Promise.resolve();
  }});
  h.player.play(settings());await settle();h.player.play(settings({style:'rock'}));await settle();
  gate.reject(Object.assign(new Error('old source replaced'),{name:'AbortError'}));await settle();
  assert.equal(h.errors.length,0);assert.equal(h.states.at(-1).styleId,'rock');assert.equal(h.audios[0].paused,false);
});
