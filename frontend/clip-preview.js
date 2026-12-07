/* Short cat-call playback: preload/decode near the visible score, then reuse buffers. */
(() => {
'use strict';
class ClipPreview {
  constructor({environment=globalThis,onStart=()=>{},onStop=()=>{},onError=()=>{}}={}) {
    this.env=environment;this.onStart=onStart;this.onStop=onStop;this.onError=onError;
    this.entries=new Map();this.context=null;this.source=null;this.current=null;
    this.serial=0;this.epoch=0;this.clock=0;this.disposed=false;this.contextAttempted=false;
  }
  getContext() {
    if(!this.contextAttempted){
      this.contextAttempted=true;
      const Context=this.env.AudioContext||this.env.webkitAudioContext;
      try{if(Context)this.context=new Context({latencyHint:'interactive'});}catch{}
    }
    return this.context;
  }
  setClips(clips) {
    this.stop();++this.epoch;
    for(const entry of this.entries.values()){entry.abort?.abort();entry.audio?.pause();}
    this.entries.clear();
    for(const {id,url} of clips)if(url)this.entries.set(String(id),{id:String(id),url,buffer:null,promise:null,used:0,audio:null});
  }
  unlock() {
    const context=this.getContext();
    // The click handler retries resume; a touch-down may precede iOS user activation.
    try{if(context&&context.state!=='running')return Promise.resolve(context.resume()).catch(()=>{});}catch{}
    return Promise.resolve();
  }
  prepareAudio(entry) {
    if(!entry.audio){entry.audio=new this.env.Audio(entry.url);entry.audio.preload='auto';entry.audio.load();}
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
    const context=this.getContext();
    const failed=()=>{if(ticket===this.serial){this.stop();this.onError();}return false;};
    if(!context){
      const audio=this.prepareAudio(entry);audio.currentTime=0;
      audio.onended=()=>{if(ticket===this.serial)this.stop();};
      // Call play in the tap gesture, before awaiting anything (mobile media policy).
      try{return Promise.resolve(audio.play()).then(()=>{if(ticket!==this.serial)return false;this.onStart(entry.id);return true;},failed);}catch{return Promise.resolve(failed());}
    }
    let resumed;
    try{resumed=context.state==='running'?Promise.resolve():context.resume();}catch{return Promise.resolve(failed());}
    return Promise.all([resumed,this.load(entry)]).then(([,buffer])=>{
      if(ticket!==this.serial||this.disposed)return false;
      const source=context.createBufferSource();source.buffer=buffer;source.connect(context.destination);
      source.onended=()=>{if(ticket===this.serial)this.stop();};
      this.source=source;source.start(0);this.onStart(entry.id);return true;
    }).catch(failed);
  }
  stop() {
    ++this.serial;
    if(this.source){this.source.onended=null;try{this.source.stop();}catch{}this.source.disconnect();this.source=null;}
    const audio=this.entries.get(this.current)?.audio;
    if(audio){audio.onended=null;audio.pause();}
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
