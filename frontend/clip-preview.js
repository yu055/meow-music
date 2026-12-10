/* Short cat-call playback: preload/decode near the visible score, then reuse buffers. */
(() => {
'use strict';
class ClipPreview {
  constructor({environment=globalThis,onStart=()=>{},onStop=()=>{},onError=()=>{}}={}) {
    this.env=environment;this.onStart=onStart;this.onStop=onStop;this.onError=onError;
    this.entries=new Map();this.context=null;this.source=null;this.current=null;
    this.serial=0;this.epoch=0;this.clock=0;this.disposed=false;this.contextAttempted=false;
    const navigator=this.env.navigator;
    // iOS Web Audio can advance silently under the silent switch or an
    // interrupted audio session. Use its media playback route for review taps.
    this.useMediaPlayback=/iPhone|iPad|iPod/i.test(navigator?.userAgent||'')
      ||(navigator?.platform==='MacIntel'&&navigator?.maxTouchPoints>1);
  }
  getContext() {
    if(this.useMediaPlayback)return null;
    if(!this.contextAttempted){
      this.contextAttempted=true;
      const Context=this.env.AudioContext||this.env.webkitAudioContext;
      try{if(Context){
        this.context=new Context({latencyHint:'interactive'});
        this.context.onstatechange=()=>{if(this.source&&this.context.state!=='running')this.stop();};
      }}catch{}
    }
    return this.context;
  }
  setClips(clips) {
    this.stop();++this.epoch;
    for(const entry of this.entries.values()){entry.abort?.abort();this.releaseAudio(entry);}
    this.entries.clear();
    for(const {id,url} of clips)if(url)this.entries.set(String(id),{id:String(id),url,buffer:null,promise:null,used:0,audio:null});
  }
  unlock() {
    this.configureSession();
    const context=this.getContext();
    // The click handler retries resume; a touch-down may precede iOS user activation.
    try{if(context&&context.state!=='running')return Promise.resolve(context.resume()).catch(()=>{});}catch{}
    return Promise.resolve();
  }
  configureSession() {
    if(!this.useMediaPlayback)return;
    try{const session=this.env.navigator?.audioSession;if(session)session.type='playback';}catch{}
  }
  releaseAudio(entry) {
    const audio=entry.audio;if(!audio)return;
    audio.onended=null;audio.onerror=null;audio.pause();
    if(audio.removeAttribute){audio.removeAttribute('src');audio.load();}
    entry.audio=null;
  }
  prepareAudio(entry) {
    entry.used=++this.clock;
    if(!entry.audio){
      entry.audio=new this.env.Audio(entry.url);entry.audio.preload='auto';
      entry.audio.muted=false;entry.audio.volume=1;
      entry.audio.setAttribute?.('playsinline','');entry.audio.load();
    }
    this.prune();
    return entry.audio;
  }
  load(entry) {
    entry.used=++this.clock;
    if(entry.buffer)return Promise.resolve(entry.buffer);
    if(entry.promise)return entry.promise;
    const context=this.getContext();
    if(!context){this.prepareAudio(entry);return Promise.resolve(null);}
    const epoch=this.epoch;entry.abort=new this.env.AbortController();
    entry.promise=this.env.fetch(entry.url,{signal:entry.abort.signal,cache:'force-cache'})
      .then(response=>{if(!response.ok)throw new Error('Preview request failed');return response.arrayBuffer();})
      .then(bytes=>context.decodeAudioData(bytes))
      .then(buffer=>{
        if(this.disposed||epoch!==this.epoch)throw new Error('Preview session changed');
        entry.buffer=buffer;this.prune();return buffer;
      }).finally(()=>{entry.promise=null;entry.abort=null;});
    return entry.promise;
  }
  prune() {
    const decoded=[...this.entries.values()].filter(entry=>entry.buffer).sort((a,b)=>a.used-b.used);
    const victims=decoded.filter(entry=>entry.id!==this.current);
    for(let excess=decoded.length-24;excess>0&&victims.length;excess--)victims.shift().buffer=null;
    const media=[...this.entries.values()].filter(entry=>entry.audio).sort((a,b)=>a.used-b.used);
    const mediaVictims=media.filter(entry=>entry.id!==this.current);
    for(let excess=media.length-12;excess>0&&mediaVictims.length;excess--)this.releaseAudio(mediaVictims.shift());
  }
  warm(ids) {
    const epoch=this.epoch,queue=[...new Set(ids)].slice(0,12);
    const worker=async()=>{
      while(queue.length&&epoch===this.epoch&&!this.disposed){
        const entry=this.entries.get(String(queue.shift()));
        if(entry)try{await this.load(entry);}catch{}
      }
    };
    return Promise.all([worker(),worker(),worker()]);
  }
  play(id) {
    this.stop();
    const entry=this.entries.get(String(id));if(!entry||this.disposed)return Promise.resolve(false);
    const ticket=this.serial;this.current=entry.id;
    this.configureSession();
    const context=this.getContext();
    const failed=()=>{if(ticket===this.serial){this.stop();this.onError();}return false;};
    if(!context){
      const audio=this.prepareAudio(entry);
      try{audio.currentTime=0;}catch{}
      audio.muted=false;audio.volume=1;
      audio.onended=()=>{if(ticket===this.serial)this.stop();};
      audio.onerror=failed;
      // Call play in the tap gesture, before awaiting anything (mobile media policy).
      try{return Promise.resolve(audio.play()).then(()=>{
        if(ticket!==this.serial)return false;
        if(audio.paused)return failed();
        this.onStart(entry.id);return true;
      },failed);}catch{return Promise.resolve(failed());}
    }
    let resumed;
    try{resumed=context.state==='running'?Promise.resolve():context.resume();}catch{return Promise.resolve(failed());}
    return Promise.all([resumed,this.load(entry)]).then(([,buffer])=>{
      if(ticket!==this.serial||this.disposed)return false;
      if(context.state!=='running')return failed();
      const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);
      source.onended=()=>{if(ticket===this.serial)this.stop();};
      this.source=source;source.start(0);this.onStart(entry.id);return true;
    }).catch(failed);
  }
  stop() {
    ++this.serial;
    if(this.source){this.source.onended=null;try{this.source.stop();}catch{}this.source.disconnect();this.source=null;}
    const audio=this.entries.get(this.current)?.audio;
    if(audio){audio.onended=null;audio.onerror=null;audio.pause();}
    if(this.current!==null){this.current=null;this.onStop();}
  }
  dispose() {
    if(this.disposed)return;this.setClips([]);this.disposed=true;
    this.context?.close().catch(()=>{});
  }
}
if(typeof window!=='undefined')window.MeowClipPreview=ClipPreview;
if(typeof module!=='undefined'&&module.exports)module.exports=ClipPreview;
})();
