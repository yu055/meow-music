/* Real cat + accompaniment auditions. One request at a time, latest settings win. */
(() => {
'use strict';
class StylePreview {
  constructor({environment=globalThis,onState=()=>{},onError=()=>{},debounceMs=350}={}) {
    this.env=environment;this.onState=onState;this.onError=onError;this.debounceMs=debounceMs;
    this.session=null;this.epoch=0;this.serial=0;this.context=null;this.active=null;
    this.desired=null;this.inflight=false;this.timer=null;this.source=null;this.gain=null;
    this.cache=new Map();this.variations=new Map();this.disposed=false;
  }
  setSession(session) {this.stop();this.session=session;++this.epoch;this.cache.clear();}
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
    // Resume synchronously inside the original tap/input gesture, before fetch.
    try {
      if(!this.context){
        const Context=this.env.AudioContext||this.env.webkitAudioContext;
        if(!Context)throw new Error('当前浏览器不支持试听，请使用 Safari 或 Chrome');
        this.context=new Context({latencyHint:'interactive'});
      }
      job.resumed=Promise.resolve(this.context.state==='running'?undefined:this.context.resume());
      job.resumed.catch(error=>this.fail(job,error));
    } catch(error){this.fail(job,error);return;}
    if(delay)this.timer=this.env.setTimeout(()=>{job.ready=true;this.pump();},delay);
    else this.pump();
  }
  current(job) {return !this.disposed&&this.active===job&&this.serial===job.ticket;}
  remember(key,buffer) {
    this.cache.delete(key);this.cache.set(key,buffer);
    while(this.cache.size>8)this.cache.delete(this.cache.keys().next().value);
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
      const buffer=await this.context.decodeAudioData(bytes);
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
    this.onError(error?.name==='AbortError'?'试听准备超时，请重试':error?.message||'试听暂时无法播放，请重试');
  }
  dispose() {this.stop();this.disposed=true;++this.epoch;this.cache.clear();this.context?.close().catch(()=>{});}
}
if(typeof window!=='undefined')window.MeowStylePreview=StylePreview;
if(typeof module!=='undefined'&&module.exports)module.exports=StylePreview;
})();
