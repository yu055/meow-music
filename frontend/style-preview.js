/* Real cat + accompaniment auditions. One request at a time, latest settings win. */
(() => {
'use strict';
class StylePreview {
  constructor({environment=globalThis,onState=()=>{},onError=()=>{},debounceMs=350}={}) {
    this.env=environment;this.onState=onState;this.onError=onError;this.debounceMs=debounceMs;
    this.session=null;this.epoch=0;this.serial=0;this.context=null;this.active=null;
    this.desired=null;this.inflight=false;this.timer=null;this.source=null;this.gain=null;
    this.cache=new Map();this.variations=new Map();this.disposed=false;
    // Use the same native media route on iOS, Android and desktop browsers.
    // A style audition is an MP3 track, not a latency-critical instrument.
    this.useMediaPlayback=typeof this.env.Audio==='function';
    this.audio=null;this.silenceUrl=null;
  }
  setSession(session) {this.stop();this.session=session;++this.epoch;this.clearCache();}
  variationFor(style) {
    if(!this.variations.has(style)){
      let stored=null;
      try {stored=this.env.localStorage?.getItem('meow.arrangement.next.'+style);} catch {}
      const version=typeof stored==='string'&&/^\d+$/.test(stored)?Number(stored):NaN;
      this.variations.set(style,Number.isInteger(version)&&version>=0&&version<0x80000000
        ?version:Math.floor(Math.random()*0x80000000));
    }
    return this.variations.get(style);
  }
  advance(style,completed) {
    if(this.variationFor(style)!==completed)return;
    const next=(completed+1)%0x80000000;
    this.variations.set(style,next);
    // Remember only successful creations, including the next upload or visit.
    try {this.env.localStorage?.setItem('meow.arrangement.next.'+style,String(next));} catch {}
  }
  normalize(settings) {
    const style=typeof settings.style==='object'?settings.style.id:settings.style;
    const clips=[...new Set((settings.clips||[]).filter(c=>!c.removed).map(c=>String(c.id)))].sort((a,b)=>Number(a)-Number(b));
    return {style,genre:style==='rnb'?'rb':style,keep:clips.join(','),bpm:settings.bpm,
      accompaniment_volume:settings.accompanimentVolume??60,voice_volume:settings.voiceVolume??100,
      variation:this.variationFor(style)};
  }
  key(params) {return JSON.stringify([this.session,params]);}
  play(settings) {
    this.stop();
    if(!this.session||this.disposed)return;
    const params=this.normalize(settings);
    if(!params.keep)return;
    this.schedule(params,0);
  }
  update(settings) {
    if(!this.active)return;
    const params=this.normalize(settings);
    if(params.style!==this.active.params.style||this.key(params)===this.active.key)return;
    this.schedule(params,this.debounceMs);
  }
  schedule(params,delay) {
    const ticket=++this.serial;
    this.stopSource();this.env.clearTimeout(this.timer);
    const job={params,key:this.key(params),session:this.session,epoch:this.epoch,ticket,ready:delay===0};
    this.active=job;this.desired=job;
    this.onState({styleId:params.style,loading:true});
    // iOS Web Audio may run silently. Keep a single native media element
    // unlocked in the input gesture while the server renders the real MP3.
    if(this.useMediaPlayback){
      try {
        this.prepareMedia();
        if(!delay&&this.cache.has(job.key)){
          this.desired=null;this.start(job,this.cache.get(job.key));return;
        }
        this.audio.loop=true;this.audio.src=this.silenceUrl;this.audio.load();
        job.resumed=Promise.resolve(this.audio.play()).then(()=>{
          if(this.current(job)&&this.audio.paused)throw new Error('请再次点击曲风开始试听');
        });
        job.resumed.catch(error=>this.fail(job,error));
      }catch(error){this.fail(job,error);return;}
    }else{
      // Resume synchronously inside the original tap/input gesture, before fetch.
      try {
        if(!this.context){
          const Context=this.env.AudioContext||this.env.webkitAudioContext;
          if(!Context)throw new Error('当前浏览器不支持试听，请使用 Safari 或 Chrome');
          this.context=new Context({latencyHint:'interactive'});
          this.context.onstatechange=()=>{if(this.source&&this.context.state!=='running')this.stop();};
        }
        job.resumed=Promise.resolve(this.context.state==='running'?undefined:this.context.resume());
        job.resumed.catch(error=>this.fail(job,error));
      } catch(error){this.fail(job,error);return;}
    }
    if(delay)this.timer=this.env.setTimeout(()=>{job.ready=true;this.pump();},delay);
    else this.pump();
  }
  current(job) {return !this.disposed&&this.active===job&&this.serial===job.ticket;}
  prepareMedia() {
    try{const session=this.env.navigator?.audioSession;if(session)session.type='playback';}catch{}
    if(!this.audio){
      this.audio=new this.env.Audio();this.audio.preload='auto';
      this.audio.setAttribute?.('playsinline','');
    }
    this.audio.muted=false;this.audio.volume=1;
    if(!this.silenceUrl){
      // Valid 100 ms, 8 kHz PCM WAV. It only primes the playback channel;
      // loading UI remains visible until the real audition starts.
      const wav=new ArrayBuffer(1644),view=new DataView(wav);
      const text=(at,value)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i));};
      text(0,'RIFF');view.setUint32(4,1636,true);text(8,'WAVE');text(12,'fmt ');
      view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
      view.setUint32(24,8000,true);view.setUint32(28,16000,true);view.setUint16(32,2,true);
      view.setUint16(34,16,true);text(36,'data');view.setUint32(40,1600,true);
      this.silenceUrl=this.env.URL.createObjectURL(new this.env.Blob([wav],{type:'audio/wav'}));
    }
  }
  release(buffer) {if(this.useMediaPlayback)this.env.URL.revokeObjectURL(buffer);}
  clearCache() {for(const buffer of this.cache.values())this.release(buffer);this.cache.clear();}
  remember(key,buffer) {
    const previous=this.cache.get(key);if(previous&&previous!==buffer)this.release(previous);
    this.cache.delete(key);this.cache.set(key,buffer);
    while(this.cache.size>8){const first=this.cache.keys().next().value;this.release(this.cache.get(first));this.cache.delete(first);}
  }
  async pump() {
    const job=this.desired;
    if(!job||!job.ready||!this.current(job))return;
    if(this.cache.has(job.key)) {
      this.desired=null;
      try {await job.resumed;this.start(job,this.cache.get(job.key));} catch(error){this.fail(job,error);}
      return;
    }
    if(this.inflight)return;
    this.inflight=true;
    const abort=new this.env.AbortController();
    const timeout=this.env.setTimeout(()=>abort.abort(),60000);
    try {
      const {style,...query}=job.params;
      const response=await this.env.fetch('/preview/'+encodeURIComponent(job.session)+'?'+new URLSearchParams(query),
        {method:'POST',signal:abort.signal});
      if(!response.ok){
        const info=await response.json().catch(()=>({}));
        throw new Error(typeof info.detail==='string'?info.detail:'试听暂时无法生成，请重试');
      }
      const bytes=await response.arrayBuffer();
      // Don't retain or decode old uploads after a session has changed.
      if(this.disposed||job.epoch!==this.epoch)return;
      if(!bytes.byteLength)throw new Error('试听音频为空，请重试');
      const buffer=this.useMediaPlayback
        ?this.env.URL.createObjectURL(new this.env.Blob([bytes],{type:'audio/mpeg'}))
        :await this.context.decodeAudioData(bytes);
      if(this.disposed||job.epoch!==this.epoch){this.release(buffer);return;}
      this.remember(job.key,buffer);
      await job.resumed;
      if(this.current(job)){this.desired=null;this.start(job,buffer);}
    } catch(error){this.fail(job,error);}
    finally {
      this.env.clearTimeout(timeout);this.inflight=false;
      if(this.desired&&this.desired!==job)this.pump();
    }
  }
  start(job,buffer) {
    if(!this.current(job))return;
    if(this.useMediaPlayback){
      this.remember(job.key,buffer);
      const audio=this.audio;
      audio.loop=false;audio.src=buffer;audio.muted=false;audio.volume=1;
      audio.onended=()=>{if(this.current(job))this.stop();};
      audio.onerror=()=>this.fail(job,new Error('试听音频无法播放，请重试'));
      // Source replacement also queues pause events; those must not cancel
      // the new track. Only a real interruption of started playback stops UI.
      audio.onpause=()=>{if(this.current(job)&&job.started&&audio.paused)this.stop();};
      audio.load();
      // Cached retries call play here synchronously in the new tap, even if
      // Safari rejected the first start after an asynchronous render.
      Promise.resolve(audio.play()).then(()=>{
        if(!this.current(job))return;
        if(audio.paused)throw new Error('请再次点击曲风开始试听');
        job.started=true;
        this.onState({styleId:job.params.style,loading:false});
      }).catch(error=>this.fail(job,error));
      return;
    }
    if(this.context.state!=='running')throw new Error('请再次点击曲风开始试听');
    this.remember(job.key,buffer);
    const source=this.context.createBufferSource(),gain=this.context.createGain();
    source.buffer=buffer;source.connect(gain);gain.connect(this.context.destination);
    gain.gain.setValueAtTime(0,this.context.currentTime);
    gain.gain.linearRampToValueAtTime(1,this.context.currentTime+.015);
    source.onended=()=>{
      source.disconnect();gain.disconnect();
      if(this.current(job)){this.source=null;this.gain=null;this.active=null;this.onState({});}
    };
    this.source=source;this.gain=gain;
    source.start(0);this.onState({styleId:job.params.style,loading:false});
  }
  stopSource() {
    if(this.audio){
      this.audio.onended=null;this.audio.onerror=null;this.audio.onpause=null;
      this.audio.pause();this.audio.removeAttribute('src');this.audio.load();
    }
    if(!this.source)return;
    const source=this.source,gain=this.gain,now=this.context.currentTime;
    this.source=null;this.gain=null;
    try {
      gain.gain.cancelScheduledValues(now);gain.gain.setValueAtTime(gain.gain.value,now);
      gain.gain.linearRampToValueAtTime(0,now+.02);source.stop(now+.025);
    } catch {source.disconnect();gain.disconnect();}
  }
  stop() {
    ++this.serial;this.env.clearTimeout(this.timer);this.timer=null;this.desired=null;
    this.stopSource();
    if(this.active){this.active=null;this.onState({});}
    // Let a running render finish; queue only the newest request behind it.
  }
  fail(job,error) {
    if(!this.current(job))return;
    this.stop();
    this.onError(error?.name==='AbortError'?'试听准备超时，请重试':error?.name==='NotAllowedError'
      ?'请再次点击曲风开始试听':error?.message||'试听暂时无法播放，请重试');
  }
  dispose() {
    this.stop();this.disposed=true;++this.epoch;this.clearCache();
    if(this.silenceUrl){this.env.URL.revokeObjectURL(this.silenceUrl);this.silenceUrl=null;}
    this.audio=null;this.context?.close().catch(()=>{});
  }
}
if(typeof window!=='undefined')window.MeowStylePreview=StylePreview;
if(typeof module!=='undefined'&&module.exports)module.exports=StylePreview;
})();
