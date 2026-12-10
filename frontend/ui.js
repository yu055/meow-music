/* Visual and interaction layer. Data, audio and network requests belong to the host app. */
(() => {
'use strict';
const app=document.getElementById('app'),screen=document.getElementById('screen'),fileManager=document.getElementById('file-manager');
if(!app||!screen)throw new Error('Missing MEOW MUSIC page shell');
const state={view:'intro',files:[],clips:[],style:'jazz',styleSettings:Object.create(null),tempoOffset:0,accompanimentVolume:60,voiceVolume:100,playing:false,elapsed:0,duration:0,busy:false,previewing:null,previewingStyle:null,analyzed:false,checking:false,work:null,catName:'钞钞',scoreBpm:100,loadKind:'analyze',loadStage:0,onboardStep:0,onboardReached:false};
let actionHandler=null,toastTimer,fileSequence=0,cancelNoteDrag=null,shareQRResizeObserver=null,shareReflection=null,stylePreviewLoading=false,audioDownloadBusy=false;
const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):min));
const getStyle=id=>styles.find(s=>s.id===id)||styles[0],currentStyle=()=>getStyle(state.style);
function settingsForStyle(id=state.style){return state.styleSettings[id]||(state.styleSettings[id]={tempoOffset:0,accompanimentVolume:60,voiceVolume:100});}
function activateStyle(id){state.style=id;Object.assign(state,settingsForStyle(id));}
function setStyleParameters(patch){
 const params=settingsForStyle();
 if(patch.tempoOffset!==undefined)params.tempoOffset=clamp(patch.tempoOffset,-20,20);
 if(patch.accompanimentVolume!==undefined)params.accompanimentVolume=clamp(patch.accompanimentVolume,0,100);
 if(patch.voiceVolume!==undefined)params.voiceVolume=clamp(patch.voiceVolume,0,100);
 Object.assign(state,params);
}
function styleBpm(style){return clamp(style.bpm+settingsForStyle(style.id).tempoOffset,50,180);}
function styleCaption(style){return styleBpm(style)+' BPM';}
function settings(){return {style:state.style,bpm:styleBpm(currentStyle()),...settingsForStyle()};}
function shareLink(){
 const w=state.work||{},u=new URL(location.origin+'/listen.html');
 u.searchParams.set('src',w.audioUrl||'');
 u.searchParams.set('name',w.name||state.catName||'小猫');
 u.searchParams.set('style',w.style||state.style);
 u.searchParams.set('bpm',Math.round(w.bpm??currentStyle().bpm));
 u.searchParams.set('dur',Math.round(state.duration||0));
 return u.toString();
}
async function doShare(){
 const link=shareLink(),w=state.work||{},s=getStyle(w.style||state.style);
 const data={title:'MEOW MUSIC',text:'听听「'+(w.name||state.catName)+'」的'+s.name+'小曲，你也来把猫叫变成音乐吧！',url:link};
 if(navigator.share){
  try{
   if(navigator.canShare){const file=new File([await shareBlob()],'meow-music-'+s.id+'-card.png',{type:'image/png'});if(navigator.canShare({files:[file]})){await navigator.share({...data,files:[file]});return;}}
  }catch(e){if(e.name==='AbortError')return;}
  try{await navigator.share(data);return;}catch(e){if(e.name==='AbortError')return;}
 }
 try{await navigator.clipboard.writeText(link);toast('分享链接已复制，发给朋友吧～');return;}catch(e){}
 window.prompt('复制下面的链接分享给朋友：',link);
}
function renderShareQR(){
 shareQRResizeObserver?.disconnect();shareQRResizeObserver=null;
 const el=document.getElementById('share-qr');if(!el||!window.qrcode)return;
 try{
  const qr=createShareQR();el.innerHTML=shareQRCodeSVG(el.tagName.toLowerCase()==='g'?412:76,qr);
  const svg=el.querySelector('svg'),host=el.closest('.share-poster-template')||el;
  let canvas=host.querySelector(':scope > .share-qr-preview');
  if(!canvas){canvas=document.createElement('canvas');canvas.className='share-qr-preview';canvas.setAttribute('aria-hidden','true');host.appendChild(canvas);}
  const paint=()=>{
   const rect=svg.getBoundingClientRect(),parent=host.getBoundingClientRect(),ratio=window.devicePixelRatio||1;
   if(!rect.width||!rect.height)return;
   const pixels=Math.max(qr.getModuleCount()+8,Math.floor(Math.min(rect.width,rect.height)*ratio)),cssSize=pixels/ratio;
   canvas.width=canvas.height=pixels;canvas.style.width=canvas.style.height=cssSize+'px';
   canvas.style.left=(Math.round((rect.left+(rect.width-cssSize)/2)*ratio)/ratio-parent.left-host.clientLeft)+'px';
   canvas.style.top=(Math.round((rect.top+(rect.height-cssSize)/2)*ratio)/ratio-parent.top-host.clientTop)+'px';
   drawShareQR(canvas.getContext('2d'),qr,0,0,pixels);svg.style.opacity='0';
  };
  paint();
  if(window.ResizeObserver){shareQRResizeObserver=new ResizeObserver(paint);shareQRResizeObserver.observe(host);}
 }catch(_){}
}
function emit(type,payload={}){
 try{const result=actionHandler?.({type,...payload});if(result?.catch)result.catch(()=>toast('操作未完成，请重试'));}
 catch{toast('操作未完成，请重试');}
}
function toast(message){clearTimeout(toastTimer);const el=document.getElementById('toast');el.textContent=message;el.hidden=false;toastTimer=setTimeout(()=>el.hidden=true,3000);}
function clearToast(){clearTimeout(toastTimer);document.getElementById('toast').hidden=true;}
function stopPlayback(){if(state.playing)emit('pause');state.playing=false;}
function stopPreview(){emit('stop-preview');state.previewing=null;}
function stopStylePreview(){if(state.previewingStyle)emit('stop-style-preview');state.previewingStyle=null;stylePreviewLoading=false;}
function recommendations(){return styles.slice(0,4);}
function formatTime(value){const seconds=Math.max(0,Math.floor(Number(value)||0));return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');}
function formatFileSize(bytes){if(!Number.isFinite(bytes))return'';if(bytes<1024*1024)return Math.max(1,Math.round(bytes/1024))+' KB';return (bytes/(1024*1024)).toFixed(1)+' MB';}

let styles=[
 {id:'rock',name:'摇滚',en:'ROCK',bpm:118,icon:'guitar',color:'#c76358'},
 {id:'folk',name:'民谣',en:'FOLK',bpm:92,icon:'guitar',color:'#ffda85'},
 {id:'lofi',name:'Lo-fi',en:'LO-FI',bpm:72,icon:'cup',color:'#9290c4'},
 {id:'rnb',name:'R&B',en:'R&B',bpm:86,icon:'record',color:'#f6c2b7'},
 {id:'jazz',name:'爵士',en:'JAZZ',bpm:108,icon:'sax',color:'#f5ee43'},
 {id:'classical',name:'古典',en:'CLASSICAL',bpm:84,icon:'note',color:'#fff5de'},
 {id:'march',name:'进行曲',en:'MARCH',bpm:120,icon:'drum',color:'#d44c43'}
];

/* ---- inline icons ---- */
const iconArrowUpRight='<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18 18 6M6 6h12v12"/></svg>';
const iconPlay='<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="currentColor" stroke="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14l11-7Z"/></svg>';
const iconPause='<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="currentColor" stroke="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const iconRestart='<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5v5h5M4 10a8 8 0 1 1 1 7"/></svg>';
const iconDownload='<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/></svg>';
const iconMinus='<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12h12"/></svg>';
const iconPlus='<svg class="ui-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12h12M12 6v12"/></svg>';
const iconHouse='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>';
const iconUser='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>';
const iconArrowLeft='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>';
const iconArrowRight='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
const iconUpload='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 9l5-5 5 5"/><path d="M12 4v12"/></svg>';
const iconFile='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M10 12v5M13 11v6"/></svg>';
const iconTrash='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
const pawPaths='<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>';
const catFace='<svg viewBox="0 0 100 88" aria-hidden="true"><path d="M18 38 15 8l26 17M82 38 85 8 59 25" fill="#392c2b" stroke="#211f22" stroke-width="4" stroke-linejoin="round"/><path d="m19 15 15 13-15 8Zm62 0L66 28l15 8Z" fill="#f6c2b7"/><path d="M16 44c0-22 15-31 34-31s34 9 34 31c0 25-14 40-34 40S16 69 16 44Z" fill="#e7d6c7" stroke="#211f22" stroke-width="4"/><path d="M19 40c6-16 19-22 31-22s25 6 31 22c-9-3-17-4-31-4s-22 1-31 4Z" fill="#5e4944"/><path d="M26 48c7-5 13-5 19 0M55 48c6-5 12-5 19 0" fill="none" stroke="#211f22" stroke-width="4" stroke-linecap="round"/><path d="m45 59 5 4 5-4c-2-5-8-5-10 0Z" fill="#d77a78" stroke="#211f22" stroke-width="2"/><path d="M50 63c-2 6-8 7-12 5m12-5c2 6 8 7 12 5" fill="none" stroke="#211f22" stroke-width="2.5" stroke-linecap="round"/><path d="M35 59 8 55m28 10L7 68m58-9 27-4M64 65l29 3" stroke="#211f22" stroke-width="2" stroke-linecap="round"/></svg>';

function bubbleIcon(type){
 const p={
  upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 9l5-5 5 5"/><path d="M12 4v12"/>',
  voice:'<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  note:'<circle cx="8" cy="18" r="4"/><path d="M12 18V2l7 4"/>',
  tempo:'<path d="m12 14 4-4"/><path d="M3.3 19a10 10 0 1 1 17.3 0"/>',
  style:'<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  mix:'<path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v10a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2"/>',
  play:'<path d="M6 3v18l14-9Z"/>'
 };
 return '<svg class="bubble-icon" viewBox="0 0 24 24" aria-hidden="true">'+(p[type]||p.note)+'</svg>';
}

function styleIcon(type){
 const paths={sax:'<path d="M33 8v22c0 14-24 18-24 5 0-8 12-8 12-1m12-8h8m-8-9h8m-8-9h8"/><path d="M25 5h14v6H25z" fill="#211f22"/>',note:'<path d="M21 40V11l22-6v30"/><ellipse cx="13" cy="42" rx="9" ry="6" fill="#211f22"/><ellipse cx="35" cy="36" rx="9" ry="6" fill="#211f22"/>',guitar:'<path d="M27 20L41 5l5 5-15 17c8 9 4 20-8 22-9 2-20-7-18-16 1-9 8-16 16-9z" fill="#fff5de"/><circle cx="22" cy="33" r="5" fill="#211f22"/><path d="M18 37l22-26"/>',cup:'<path d="M10 23h26v12c0 15-26 15-26 0z" fill="#fff5de"/><path d="M36 25h5c12 0 8 15-5 13M5 49h35M15 16c-7-6 7-7 0-13m13 13c-7-6 7-7 0-13"/>',record:'<circle cx="26" cy="28" r="22"/><circle cx="26" cy="28" r="12"/><circle cx="26" cy="28" r="3" fill="#211f22"/><path d="M9 19l5-7m24 30l5-7"/>',drum:'<ellipse cx="26" cy="22" rx="20" ry="8" fill="#fff5de"/><path d="M6 22v20c0 11 40 11 40 0V22M7 28l13 19 11-19 14 18M8 3l29 12M43 3L16 15"/>'};
 return '<svg class="style-icon" viewBox="0 0 52 55" fill="none" stroke="#211f22" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[type]||paths.note)+'</svg>';
}

/* ---- card animations (onboard) ---- */
function cardAnimation(type){
 if(type==='upload')return uploadAnimation();
 if(type==='note')return '<svg class="card-motion note-motion" viewBox="0 0 200 180" aria-hidden="true"><path class="staff-line" d="M25 61h150M25 77h150M25 93h150M25 109h150M25 125h150"/><g class="floating-note note-one"><path d="M78 52v55"/><ellipse cx="66" cy="110" rx="13" ry="9"/></g><g class="floating-note note-two"><path d="M137 70v55M137 70l-34 8v55"/><ellipse cx="125" cy="128" rx="13" ry="9"/><ellipse cx="91" cy="136" rx="13" ry="9"/></g></svg>';
 return '<svg class="card-motion tune-motion" viewBox="0 0 200 180" aria-hidden="true"><path d="M34 55h132M34 90h132M34 125h132"/><g class="slider-control slider-one"><circle cx="72" cy="55" r="12"/></g><g class="slider-control slider-two"><circle cx="130" cy="90" r="12"/></g><g class="slider-control slider-three"><circle cx="92" cy="125" r="12"/></g></svg>';
}
function uploadAnimation(){
 return '<svg class="card-motion upload-motion" viewBox="0 0 200 180" aria-hidden="true"><path class="folder-back" d="M30 68V51h52l13 14h74v88H30Z"/><path class="folder-front" d="M30 83c28 8 48 3 70-7 24-11 44-13 69-4v81H30Z"/><g class="upload-note"><path d="M5-24v34"/><path d="M5-24c13 5 18 12 12 23"/><ellipse cx="-4" cy="13" rx="10" ry="7"/><animateMotion dur="3s" repeatCount="indefinite" path="M178 58 C 180 48 180 38 174 32 C 155 16 125 32 101 110" calcMode="spline" keyTimes="0;0.08;0.28;0.45;0.82;1" keyPoints="0;0;0.16;0.16;1;1" keySplines=".4 0 .8 1;.22 .72 .25 1;.4 0 .8 1;.22 .72 .25 1;.4 0 .8 1"/></g></svg>';
}

/* ---- header ---- */
function headerMarkup(view){
 if(view==='intro')return '';
 if(view==='loading')return '<header class="app-header"><button class="wordmark" data-nav="home">'+catFace+'<span>MEOW MUSIC</span></button></header>';
 if(['onboard','upload','review','styles','player','share'].includes(view)){
  const left=view==='onboard'
   ?'<button class="onboard-nav-button" data-nav="home" aria-label="首页">'+iconHouse+'</button>'
   :'<button class="onboard-nav-button is-back" data-nav="back" aria-label="上一页">'+iconArrowLeft+'</button>';
  return '<header class="app-header onboard-app-header"><nav class="onboard-nav">'+left+'<span class="onboard-nav-title">MEOW MUSIC</span><button class="onboard-nav-button" aria-label="个人资料">'+iconUser+'</button></nav></header>';
 }
 return '<header class="app-header"><button class="round-icon bare" data-nav="back" aria-label="返回">'+iconArrowLeft+'</button><span class="onboard-nav-title">预览</span><span style="width:36px"></span></header>';
}

const THEME={intro:'dark',onboard:'yellow',upload:'purple',loading:'yellow',review:'yellow',styles:'red',player:'purple',listener:'red',share:'yellow'};

function render(view,options={}){
 if(state.busy&&view!=='loading'&&!options.force)return;
 if(twTimer){clearTimeout(twTimer);twTimer=null;}
 shareReflection?.dispose();shareReflection=null;shareQRResizeObserver?.disconnect();shareQRResizeObserver=null;
 cancelNoteDrag?.();stopPlayback();stopPreview();stopStylePreview();clearToast();state.view=view;
 app.className='device theme-'+(THEME[view]||'purple')+' view-'+view;
 // Match the mobile root canvas and browser toolbar tint to the active page.
 const theme=THEME[view]||'purple';
 const pageBackground=theme==='dark'?'#312659':getComputedStyle(document.documentElement).getPropertyValue('--'+theme).trim();
 document.documentElement.style.setProperty('--page-background',pageBackground);
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',pageBackground);
 document.getElementById('header-host').innerHTML=headerMarkup(view);
 const renderers={intro:introView,onboard:onboardView,upload:uploadView,loading:loadingView,review:reviewView,styles:stylesView,player:()=>playerView(false),listener:()=>playerView(true),share:shareView};
 screen.innerHTML=(renderers[view]||uploadView)();screen.scrollTop=0;wireView();
 const driftbg=document.getElementById('driftbg');if(driftbg)driftbg.style.display=view==='intro'?'':'none';
 if(view==='intro')setTimeout(()=>startTypewriter(document.getElementById('intro-tw')),120);
 if(!options.keepUrl){const next=new URL(location.href);next.hash=view;history.replaceState({view},'',next);}
}

function introView(){return '<section class="view intro-view"><h1 class="intro-title">MEOW<br>MUSIC.</h1><p class="intro-type"><span class="typewriter" id="intro-tw"></span><i class="typewriter-cursor" aria-hidden="true"></i></p><button class="pill-button" id="get-started">GET STARTED '+iconArrowUpRight+'</button></section>';}
const TW_PHRASES=['和你的猫一起谱曲','来听听小猫歌唱家的作品吧','把每一声喵都变成旋律','下一首热门单曲，由咪来唱'];
let twTimer=null;
function startTypewriter(el){
 if(!el)return;clearTimeout(twTimer);
 let pi=0,ci=0,del=false;
 const tick=()=>{
  const ph=TW_PHRASES[pi];
  if(!del){ci++;el.textContent=ph.slice(0,ci);if(ci===ph.length){del=true;twTimer=setTimeout(tick,2300);return;}twTimer=setTimeout(tick,90);return;}
  ci--;el.textContent=ph.slice(0,ci);if(ci===0){del=false;pi=(pi+1)%TW_PHRASES.length;twTimer=setTimeout(tick,350);return;}twTimer=setTimeout(tick,45);
 };
 el.textContent='';twTimer=setTimeout(tick,450);
}

function bubbleRow(){
 const bubbles=[['upload','#8d89c4'],['voice','#ce4148'],['note','#f4ef24'],['tempo','#8d89c4'],['style','#f6c2b7'],['mix','#ce4148'],['play','#f4ef24']];
 const group=g=>'<div class="onboard-bubble-group" aria-hidden="'+(g===1)+'">'+bubbles.map(([icon,color])=>'<div class="onboard-bubble-item"><div class="onboard-bubble" style="background:'+color+'">'+bubbleIcon(icon)+'</div></div>').join('')+'</div>';
 return '<div class="onboard-bubbles" aria-label="音乐制作环节"><div class="onboard-bubble-track">'+group(0)+group(1)+'</div></div>';
}
const ONBOARD_CARDS=[{id:'upload',step:'01',en:'UPLOAD',title:'上传文件',color:'#8d89c4'},{id:'note',step:'02',en:'PICK NOTES',title:'选择音符',color:'#f4ef24'},{id:'tune',step:'03',en:'TUNE IT',title:'调整参数',color:'#ce4148'}];
function onboardView(){
 const slides=ONBOARD_CARDS.map((c,i)=>{const pos=(i-state.onboardStep+3)%3,cls=pos===0?'is-active':pos===1?'is-right':'is-left';
  return '<article class="onboard-slide '+cls+'" data-card="'+i+'" '+(i===state.onboardStep?'aria-current="step"':'')+'><div class="onboard-card" style="background:'+c.color+';--card-color:'+c.color+'"><div class="onboard-card-top"><span>'+c.step+'</span><b>'+c.en+'</b></div><div class="onboard-art">'+cardAnimation(c.id)+'</div><div class="onboard-card-copy"><h2>'+c.title+'</h2></div></div></article>';}).join('');
 const dots=ONBOARD_CARDS.map((c,i)=>'<button class="'+(i===state.onboardStep?'active':'')+'" data-dot="'+i+'" aria-label="第'+(i+1)+'步：'+c.title+'"></button>').join('');
 const next=state.onboardReached?'<button class="onboard-next" id="onboard-next" aria-label="下一步，上传素材">'+iconArrowRight+'</button>':'';
 return '<section class="view onboard-view">'+bubbleRow()+'<div class="onboard-track" id="onboard-track">'+slides+'</div><div class="onboard-pager"><div class="onboard-dots">'+dots+'</div>'+next+'</div><button class="onboard-skip" id="onboard-skip">跳过介绍</button></section>';
}
function setOnboardStep(i){
 i=Math.max(0,Math.min(2,i));state.onboardStep=i;if(i===2)state.onboardReached=true;
 document.querySelectorAll('.onboard-slide').forEach(sl=>{const idx=Number(sl.dataset.card),pos=(idx-i+3)%3;sl.className='onboard-slide '+(pos===0?'is-active':pos===1?'is-right':'is-left');sl.toggleAttribute('aria-current',pos===0);});
 document.querySelectorAll('[data-dot]').forEach((d,idx)=>d.classList.toggle('active',idx===i));
 if(state.onboardReached&&!document.getElementById('onboard-next')){
  const pager=document.querySelector('.onboard-pager');
  if(pager){pager.insertAdjacentHTML('beforeend','<button class="onboard-next" id="onboard-next" aria-label="下一步，上传素材">'+iconArrowRight+'</button>');document.getElementById('onboard-next').addEventListener('click',()=>show('upload'));}
 }
}

function uploadView(){
 const hasFiles=state.files.length>0;
 const list=hasFiles?'<div class="upload-file-list" aria-label="已选择的文件">'+state.files.map((f,i)=>'<div class="upload-file-row"><span class="upload-file-icon">'+iconFile+'</span><span class="upload-file-details"><strong>'+escapeHtml(f.name)+'</strong><small>'+escapeHtml(formatFileSize(f.size))+'</small></span><button data-remove-file="'+i+'" aria-label="移除 '+escapeHtml(f.name)+'">'+iconTrash+'</button></div>').join('')+'</div>':'';
 const label=state.checking?'检查文件…':hasFiles?(state.analyzed?'查看音符':'开始分析'):'请先选择文件';
 return '<section class="view upload-view">'+
  '<svg class="upload-paw-print" viewBox="0 0 24 24" aria-hidden="true">'+pawPaths+'</svg>'+
  '<div class="upload-animation" aria-hidden="true">'+uploadAnimation()+'</div>'+
  '<input id="file-input" type="file" accept=".mp3,.wav,.m4a,.mp4,.mov" multiple hidden>'+
  '<div class="upload-sheet"><button class="upload-dropzone" id="choose-files" '+(state.checking?'disabled':'')+'><span class="upload-dropzone-icon">'+iconUpload+'</span><span><strong>点击上传含有猫叫声的音频或视频</strong><small>MP3 · WAV · M4A · MP4 · MOV</small></span></button>'+list+
  '<button class="upload-submit" id="start-analysis" '+(hasFiles&&!state.checking?'':'disabled')+'>'+label+' '+iconArrowRight+'</button></div></section>';
}

function loadingView(){const composing=state.loadKind==='compose';return '<section class="view loading-view"><h1 class="page-title">'+(composing?'生成中':'分析中')+'</h1><div class="loading-art"><img src="assets/chaochao-conductor.svg" alt="钞钞"></div><div class="loading-stages">'+(composing?['编曲','伴奏','合成']:['读取音轨','识别猫叫','提取音高']).map((n,i)=>'<span data-load-stage="'+i+'" class="'+(i<state.loadStage?'done':i===state.loadStage?'active':'')+'">'+n+'</span>').join('')+'</div><div class="progress-dots" aria-hidden="true"><i></i><i></i><i></i></div></section>';}

function staffPitch(midi){const pc=((midi%12)+12)%12,degrees=[0,0,1,1,2,3,3,4,4,5,5,6];return {degree:(Math.floor(midi/12)-1)*7+degrees[pc],sharp:[1,3,6,8,10].includes(pc)};}
function noteDuration(clip){const beats=Number.isFinite(clip.beats)&&clip.beats>0?clip.beats:clip.length*state.scoreBpm/60,types=[['sixteenth',.25],['eighth',.5],['quarter',1],['dotted-quarter',1.5],['half',2],['dotted-half',3],['whole',4]];return types.reduce((a,b)=>Math.abs(b[1]-beats)<Math.abs(a[1]-beats)?b:a)[0];}
function foldPitch(midi){let m=Math.round(midi);while(m<60)m+=12;while(m>81)m-=12;return m;}
function notePos(c,row){
 const top=76+row*150,p=staffPitch(foldPitch(c.pitch)),y=(top+72)-(p.degree-30)*9,middle=top+36,family=noteDuration(c);
 return {y,top,bottom:top+72,middle,sharp:p.sharp,asset:'note-'+family+(family==='whole'?'':y<=middle?'-down':'-up')};
}
function scorePage(clips,startIndex,rows,isLast){
 const height=rows===1?200:345,isFirst=startIndex===0,left=isFirst?15:0,right=isLast?320:335;let lines='',ledger='';
 for(let row=0;row<rows;row++){
  const top=76+row*150;
  // Adjacent scroll sections share continuous staff lines without inner bars.
  for(let l=0;l<5;l++)lines+='<path d="M'+left+' '+(top+l*18)+'H'+right+'"/>';
  if(isFirst){
   lines+='<path class="staff-start" d="M15 '+top+'v72"/>';
   lines+='<text class="staff-clef" x="17" y="'+(top+70)+'" font-family="Georgia,\'Times New Roman\',serif" font-size="104" fill="#211f22">𝄞</text>';
  }
  if(isLast)lines+='<path class="staff-end" d="M320 '+top+'v72"/>';
 }
 const notesHtml=clips.map((c,k)=>{
  const i=startIndex+k,row=Math.floor(k/3),x=(isFirst?86:54)+(k%3)*(isFirst?96:112),p=notePos(c,row),playing=state.previewing===c.id;
  if(p.y<p.top)for(let y=p.top-18;y>=p.y;y-=18)ledger+='<path d="M'+(x-20)+' '+y+'h40"/>';
  if(p.y>p.bottom)for(let y=p.bottom+18;y<=p.y;y+=18)ledger+='<path d="M'+(x-20)+' '+y+'h40"/>';
  // Crop the transparent SVG canvas; retain the original note-head position and scale.
  const whole=p.asset==='note-whole',down=p.asset.endsWith('-down'),flag=/eighth|sixteenth/.test(p.asset);
  const left=p.sharp?-18:17,right=p.asset.includes('dotted')?83:flag&&!down?87:64;
  const top=p.sharp?Math.min(78,whole||down?84:30):whole||down?84:30,bottom=down?172:p.sharp?126:117;
  const width=right-left,symbolHeight=bottom-top,scale=.82;
  const hitX=x+((left+right)/2-40)*scale,hitY=p.y+((top+bottom)/2-100)*scale;
  return '<div class="score-note '+(playing?'is-previewing':'')+'" data-clip="'+escapeHtml(c.id)+'" style="--note-x:'+x+';--note-y:'+p.y+';--hit-x:'+hitX+';--hit-y:'+hitY+';--symbol-width:'+width*scale+';--symbol-height:'+symbolHeight*scale+';--hit-width:'+(width+16)*scale+';--hit-height:'+(symbolHeight+16)*scale+'"><button class="note-play" data-play-clip="'+escapeHtml(c.id)+'" data-pitch="'+c.pitch+'" data-asset="'+p.asset+'" aria-label="试听猫叫 '+(i+1)+'" aria-pressed="'+playing+'"><svg viewBox="'+left+' '+top+' '+width+' '+symbolHeight+'" aria-hidden="true"><use href="#'+p.asset+'" width="120" height="180"/>'+(p.sharp?'<use href="#mark-sharp" x="-14" y="80" width="28" height="42"/>':'')+'</svg></button></div>';
 }).join('');
 return '<div class="score-canvas" style="aspect-ratio:335 / '+height+'"><svg class="staff-lines" viewBox="0 0 335 '+height+'" aria-hidden="true"><g class="staff-rule">'+lines+'</g><g class="ledger-rule">'+ledger+'</g></svg>'+notesHtml+'</div>';
}
function scoreMarkup(){
 const PER=6,rows=state.clips.length>3?2:1,pages=[],pageCount=Math.max(1,Math.ceil(state.clips.length/PER));
 for(let i=0;i<pageCount;i++)pages.push(scorePage(state.clips.slice(i*PER,i*PER+PER),i*PER,rows,i===pageCount-1));
 return '<div class="score" aria-label="猫叫五线谱"><div class="score-track '+(pages.length>1?'scrollable':'')+'" tabindex="0" aria-label="'+(pages.length>1?'左右滑动查看猫叫音符':'猫叫音符')+'">'+pages.join('')+'</div></div>';
}
function lowMaterialHint(count){return count>0&&count<4?'<aside class="low-material-toast" role="status"><svg class="low-material-paw" viewBox="0 0 24 24" fill="none" stroke="#211f22" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+pawPaths+'</svg><div><strong>识别到的音符较少</strong><p>建议增加含有猫叫声的素材</p></div><button id="add-meows" class="add-meows">增加素材</button></aside>':'';}

function reviewView(){const count=state.clips.length;return '<section class="view review-view">'+
 '<div class="count-sticker"><strong id="kept-count">'+count+'</strong><small>声猫叫</small></div>'+
 scoreMarkup()+
 '<div class="note-delete-slot"><p class="hint">点击音符，可以试听识别到的猫叫</p><div class="preview-status" id="preview-status" role="status"></div></div>'+
 lowMaterialHint(count)+
 '<div class="split-actions single-action"><button class="pill-button" id="choose-style" '+(count?'':'disabled')+'>下一步 '+iconArrowUpRight+'</button></div></section>';}

function volumeControls(){return '<div class="volume-controls">'+[['accompaniment','伴奏',state.accompanimentVolume],['voice','声音',state.voiceVolume]].map(([id,label,value])=>'<div class="volume-row"><label for="'+id+'-volume">'+label+'</label><input id="'+id+'-volume" type="range" min="0" max="100" step="5" value="'+value+'" aria-label="'+label+'音量"><output id="'+id+'-level" for="'+id+'-volume">'+value+'%</output></div>').join('')+'</div>';}

function stylesView(){const list=recommendations();activateStyle(list.some(s=>s.id===state.style)?state.style:list[0].id);
 return '<section class="view styles-view"><div class="style-list">'+list.map(s=>{
  return '<button class="style-card '+(s.id===state.style?'selected':'')+'" style="--card-color:'+escapeHtml(s.color)+'" data-style="'+escapeHtml(s.id)+'" aria-pressed="'+(s.id===state.style)+'">'+styleIcon(s.icon)+'<span><strong>'+escapeHtml(s.name)+'</strong>'+(s.recommended?'<em>推荐</em>':'')+'<small>'+styleCaption(s)+'</small></span><i class="style-preview-control" aria-hidden="true">'+iconPlay+'</i></button>';
 }).join('')+'</div>'+
 '<div class="tempo"><span>速度</span><button id="tempo-down" aria-label="减慢五拍" '+(state.tempoOffset<=-20?'disabled':'')+'>'+iconMinus+'</button><output id="tempo-level">'+((state.tempoOffset>0?'+':'')+state.tempoOffset)+' BPM</output><button id="tempo-up" aria-label="加快五拍" '+(state.tempoOffset>=20?'disabled':'')+'>'+iconPlus+'</button></div>'+
 volumeControls()+
 '<div class="split-actions single-action"><button class="pill-button" id="generate-selected" '+(state.clips.some(c=>!c.removed)?'':'disabled')+'>生成 '+iconArrowUpRight+'</button></div></section>';}

function recordSceneMarkup(style){
 const asset=SHARE_CARDS[style.id]||'assets/chaochao-conductor.svg';
 return '<div class="record-scene"><div class="record-stage"><div class="record"><div class="record-label has-cover"><img src="'+escapeHtml(asset)+'" alt="'+escapeHtml(style.name)+'小猫封面"></div></div><span class="record-arm" aria-hidden="true"><img class="record-paw" src="assets/record-paw.svg?v=paw-pivot-1" alt="" draggable="false"></span></div></div>';
}
function playerView(listener){const b=state.work,s=getStyle(b?.style||state.style),prog=state.duration?state.elapsed/state.duration*100:0;
 return '<section class="view player-view'+(state.playing?' is-playing':'')+(listener?' listener-view':'')+'">'+
  '<h1>'+escapeHtml(s.en)+'<br>MEOW!</h1>'+
  recordSceneMarkup(s)+
  '<input class="scrubber" type="range" id="scrubber" min="0" max="'+state.duration+'" value="'+state.elapsed+'" step=".1" aria-label="播放进度" style="--progress:'+prog+'%">'+
  '<div class="times"><span id="elapsed-time">'+formatTime(state.elapsed)+'</span><span id="duration-time">'+formatTime(state.duration)+'</span></div>'+
  '<div class="player-controls"><button id="download-audio" aria-label="下载 MP3" title="下载 MP3" '+(audioDownloadBusy||!b?.audioUrl?'disabled':'')+' aria-busy="'+audioDownloadBusy+'">'+iconDownload+'</button><button class="play" id="play-main" aria-label="'+(state.playing?'暂停':'播放')+'">'+(state.playing?iconPause:iconPlay)+'</button><button id="open-share" aria-label="分享">'+iconArrowUpRight+'</button></div>'+
  '<div class="bottom-actions">'+(listener?'<button class="pill-button" id="make-my-song">为我的猫制作 '+iconArrowUpRight+'</button>':'<button class="text-button" id="regenerate">重新生成</button>')+'</div></section>';}

const SHARE_CARDS=Object.freeze({rock:'assets/share-cards/rock-art.jpg',folk:'assets/share-cards/folk-art.jpg',jazz:'assets/share-cards/jazz-art.jpg',march:'assets/share-cards/march-art.jpg'});
const SHARE_CARD_QR=Object.freeze({x:1120,y:1975,size:412,width:1696,height:2528});
const SHARE_CARD_ART_PATH='M228 364H1478Q1530 364 1530 416V1607Q1530 1651 1486 1651H1318Q1278 1651 1278 1691V1843Q1278 1888 1233 1888H228Q177 1888 177 1837V415Q177 364 228 364Z';
const SHARE_CARD_ART=Object.freeze({x:177,y:364,width:1353,height:1524});
function shareCardSVG(style,artHref,qrMarkup=''){
 const label=style.en+' CAT',width=style.id==='march'?1080:style.id==='rock'?1000:960;
 return '<svg class="share-card-vector" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1696" height="2528" viewBox="0 0 1696 2528" role="img" aria-label="'+escapeHtml(style.name)+'小猫分享卡片">'+
 '<defs><linearGradient id="share-paper" x2=".6" y2="1"><stop stop-color="#f4f0df"/><stop offset="1" stop-color="#efeada"/></linearGradient><clipPath id="share-art-clip"><path d="'+SHARE_CARD_ART_PATH+'"/></clipPath></defs>'+
 '<rect width="1696" height="2528" rx="42" fill="url(#share-paper)"/>'+
 '<text x="166" y="300" font-family="Arial Black,Arial,sans-serif" font-size="140" font-weight="900" letter-spacing="-4" textLength="'+width+'" lengthAdjust="spacingAndGlyphs" fill="#030403">'+escapeHtml(label)+'</text>'+
 '<image href="'+escapeHtml(artHref)+'" xlink:href="'+escapeHtml(artHref)+'" x="177" y="364" width="1353" height="1524" preserveAspectRatio="xMidYMid slice" clip-path="url(#share-art-clip)"/>'+
 '<path d="'+SHARE_CARD_ART_PATH+'" fill="none" stroke="#030403" stroke-width="11"/>'+
 '<circle cx="1407" cy="1782" r="96" fill="'+escapeHtml(style.id==='rock'?'#c76358':style.id==='folk'?'#c4a056':style.id==='jazz'?'#647f8e':'#030403')+'" stroke="#030403" stroke-width="11"/>'+
 '<text x="166" y="2395" font-family="Arial Black,Arial,sans-serif" font-size="70" font-weight="900" letter-spacing="-2" textLength="615" lengthAdjust="spacingAndGlyphs" fill="#030403">MEOW MUSIC</text>'+
 '<rect x="1110" y="1964" width="428" height="428" rx="24" fill="#e9e3d3" stroke="#cdc5b6" stroke-width="10"/>'+
 '<g class="share-qr" id="share-qr" transform="translate(1120 1975)">'+qrMarkup+'</g>'+
 '</svg>';
}
function shareView(){
 const b=state.work,s=getStyle(b?.style||state.style),name=b?.name||state.catName,asset=SHARE_CARDS[s.id];
 if(!asset)return legacyShareView();
 return '<section class="view share-view"><div class="share-name"><label for="share-cat-name">小猫名字</label><input id="share-cat-name" maxlength="12" value="'+escapeHtml(name)+'" autocomplete="off"></div><div class="share-poster share-poster-template" id="share-poster">'+shareCardSVG(s,asset)+'</div><div class="share-actions"><button class="pill-button" id="share-song">分享 '+iconArrowUpRight+'</button><button class="pill-button secondary" id="save-poster">保存卡片 '+iconDownload+'</button></div></section>';
}

function legacyShareView(){const b=state.work,s=getStyle(b?.style||state.style),name=b?.name||state.catName;return '<section class="view share-view share-view-legacy"><div class="share-name"><label for="share-cat-name">小猫名字</label><input id="share-cat-name" maxlength="12" value="'+escapeHtml(name)+'" autocomplete="off"></div><div class="share-poster" id="share-poster" style="--poster-color:'+escapeHtml(s.color)+'"><span class="poster-label">MEOW MUSIC</span><h2 id="poster-title">'+escapeHtml(name)+'的<br>'+escapeHtml(s.name)+'小曲</h2><div class="poster-art"><img src="assets/chaochao-conductor.svg" alt="钞钞小指挥家"><span class="poster-style">'+escapeHtml(s.en)+'</span></div><div class="poster-bottom"><strong>'+escapeHtml(s.name)+'</strong><span>'+escapeHtml(b?.bpm??currentStyle().bpm)+' BPM</span></div><div class="poster-qr"><div class="share-qr" id="share-qr"></div><small>扫码试听<br>你也来做一首</small></div></div><div class="share-actions"><button class="pill-button" id="share-song">分享 '+iconArrowUpRight+'</button><button class="pill-button secondary" id="save-poster">保存卡片 '+iconDownload+'</button></div></section>';}

function deleteClip(id){
 const idx=state.clips.findIndex(c=>c.id===id);if(idx<0)return;
 const scoreScroll=document.querySelector('.score-track')?.scrollLeft||0,screenScroll=screen.scrollTop;
 if(state.previewing===id)stopPreview();
 const removed=state.clips.splice(idx,1);
 render('review',{keepUrl:true});
 const track=document.querySelector('.score-track');if(track)track.scrollLeft=scoreScroll;screen.scrollTop=screenScroll;
 toast('已删除一声猫叫');
 emit('clips-change',{clips:state.clips.slice(),removed});
}
function wireNoteDragging(){
 const scoreEl=document.querySelector('.score');if(!scoreEl)return;
 document.querySelectorAll('.score-note').forEach(noteEl=>{
  const btn=noteEl.querySelector('.note-play');if(!btn)return;
  let start=null,dragging=false,suppress=false,ghost=null,overlay=null,target=null;
  const suppressClick=()=>{suppress=true;setTimeout(()=>suppress=false,0);};
  const cleanup=()=>{
   const pointerId=start?.id;start=null;dragging=false;
   noteEl.classList.remove('is-dragging-note','is-pressed');ghost?.remove();overlay?.remove();ghost=overlay=target=null;
   document.body.classList.remove('is-dragging-meow');document.removeEventListener('keydown',onKey);window.removeEventListener('blur',cancel);
   if(cancelNoteDrag===cancel)cancelNoteDrag=null;
   if(pointerId!==undefined&&btn.hasPointerCapture(pointerId))btn.releasePointerCapture(pointerId);
  };
  const cancel=()=>{if(dragging)suppressClick();cleanup();};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();cancel();}};
  const contains=(r,x,y,padding=0)=>x>=r.left-padding&&x<=r.right+padding&&y>=r.top-padding&&y<=r.bottom+padding;
  const beginDrag=()=>{
   dragging=true;stopPreview();updateClipPreview();noteEl.classList.add('is-dragging-note');document.body.classList.add('is-dragging-meow');
   const svg=btn.querySelector('svg'),rect=svg.getBoundingClientRect(),appBounds=app.getBoundingClientRect();
   ghost=document.createElement('div');ghost.className='note-drag-ghost';ghost.setAttribute('aria-hidden','true');
   Object.assign(ghost.style,{left:(rect.left-appBounds.left-app.clientLeft)+'px',top:(rect.top-appBounds.top-app.clientTop)+'px',width:rect.width+'px',height:rect.height+'px'});
   ghost.appendChild(svg.cloneNode(true));app.appendChild(ghost);
   overlay=document.createElement('div');overlay.className='note-delete-overlay';
   overlay.innerHTML='<button type="button" class="note-delete-target" tabindex="-1" aria-label="拖到此处删除猫叫">'+iconTrash+'</button>';
   app.appendChild(overlay);target=overlay.querySelector('.note-delete-target');
   document.addEventListener('keydown',onKey);window.addEventListener('blur',cancel);
  };
  const moveDrag=e=>{
   const dx=e.clientX-start.x,dy=e.clientY-start.y;
   ghost.style.transform='translate3d('+dx+'px,'+dy+'px,0)';
   const appBounds=app.getBoundingClientRect(),slot=document.querySelector('.note-delete-slot').getBoundingClientRect();
   const centerY=clamp((slot.top+slot.bottom)/2,appBounds.top+64,appBounds.bottom-64);
   target.style.left=app.clientWidth/2+'px';target.style.top=(centerY-appBounds.top-app.clientTop)+'px';
   const ready=contains(target.getBoundingClientRect(),e.clientX,e.clientY,20);
   target.classList.toggle('is-ready',ready);target.setAttribute('aria-label',ready?'松手删除猫叫':'拖到此处删除猫叫');
  };
  btn.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||(e.button&&e.button!==0)||state.busy)return;
   cancelNoteDrag?.();start={x:e.clientX,y:e.clientY,id:e.pointerId,threshold:e.pointerType==='touch'?8:5};cancelNoteDrag=cancel;
   noteEl.classList.add('is-pressed');emit('unlock-preview');
   e.stopPropagation();try{btn.setPointerCapture(e.pointerId);}catch(_){}
  });
  btn.addEventListener('pointermove',e=>{
   if(!start||e.pointerId!==start.id)return;
   if(!dragging){if(Math.hypot(e.clientX-start.x,e.clientY-start.y)<start.threshold)return;beginDrag();}
   e.preventDefault();e.stopPropagation();
   moveDrag(e);
  });
  btn.addEventListener('pointerup',e=>{
   if(!start||e.pointerId!==start.id)return;
   let shouldDelete=false;
   if(dragging){
    moveDrag(e);shouldDelete=target.classList.contains('is-ready');suppressClick();e.preventDefault();e.stopPropagation();
   }
   const id=noteEl.dataset.clip;cleanup();if(shouldDelete)deleteClip(id);
  });
  btn.addEventListener('pointercancel',cancel);
  btn.addEventListener('lostpointercapture',()=>{if(start)cancel();});
  btn.addEventListener('click',e=>{if(suppress){e.preventDefault();e.stopPropagation();}},true);
 });
}
function wirePreviewCache(){
 const track=document.querySelector('.score-track');if(!track)return;
 let lastPage=-1;
 const prepare=()=>{
  const page=Math.max(0,Math.round(track.scrollLeft/(track.clientWidth||1)));
  if(page===lastPage)return;lastPage=page;
  emit('prepare-preview',{clipIds:state.clips.slice(page*6,page*6+12).map(c=>c.id)});
 };
 track.addEventListener('scroll',prepare,{passive:true});prepare();
}
function wireScoreDragging(){
 const track=document.querySelector('.score-track.scrollable');if(!track)return;let start,dragging=false,suppressClick=false;
 track.addEventListener('pointerdown',e=>{if(e.target.closest('.note-play')||e.pointerType!=='mouse'||e.button!==0)return;start={x:e.clientX,y:e.clientY,left:track.scrollLeft,id:e.pointerId};});
 track.addEventListener('pointermove',e=>{
  if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;
  if(!dragging&&(Math.abs(dx)<8||Math.abs(dx)<=Math.abs(dy)))return;
  if(!dragging){dragging=true;track.setPointerCapture(e.pointerId);track.classList.add('is-dragging');}
  e.preventDefault();track.scrollLeft=start.left-dx;
 });
 const finish=()=>{if(dragging){suppressClick=true;setTimeout(()=>suppressClick=false,0);}start=null;dragging=false;track.classList.remove('is-dragging');};
 track.addEventListener('pointerup',finish);track.addEventListener('pointercancel',finish);track.addEventListener('lostpointercapture',finish);
 track.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopPropagation();}},true);
}

async function loadShareImage(src){const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Share image unavailable'));image.src=src;});return image;}
function createShareQR(){
 if(!window.qrcode)throw new Error('QR generator unavailable');
 const qr=qrcode(0,'M');qr.addData(shareLink());qr.make();return qr;
}
function drawShareQR(ctx,qr,x,y,size){
 const count=qr.getModuleCount(),cell=Math.floor(size/(count+8));
 if(cell<1)throw new Error('QR area is too small');
 const offset=Math.floor((size-(count+8)*cell)/2)+4*cell;
 ctx.save();ctx.imageSmoothingEnabled=false;ctx.fillStyle='#fff';ctx.fillRect(x,y,size,size);ctx.fillStyle='#000';
 for(let row=0;row<count;row++)for(let col=0;col<count;col++)if(qr.isDark(row,col))ctx.fillRect(x+offset+col*cell,y+offset+row*cell,cell,cell);
 ctx.restore();
}
function shareQRCodeSVG(size=412,qr=createShareQR()){
 const count=qr.getModuleCount();size=Math.max(count+8,Math.round(size));
 const cell=Math.floor(size/(count+8)),offset=Math.floor((size-(count+8)*cell)/2)+4*cell;let path='';
 for(let row=0;row<count;row++)for(let col=0;col<count;col++)if(qr.isDark(row,col))path+='M'+(offset+col*cell)+' '+(offset+row*cell)+'h'+cell+'v'+cell+'h-'+cell+'z';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges" role="img" aria-label="扫码试听"><rect width="'+size+'" height="'+size+'" fill="#fff"/><path d="'+path+'" fill="#000"/></svg>';
}
async function shareBlob(){
 const style=getStyle(state.work?.style||state.style),asset=SHARE_CARDS[style.id];if(!asset)return legacyShareBlob();
 const art=await loadShareImage(asset),qr=createShareQR();
 const frameURL=URL.createObjectURL(new Blob([shareCardSVG(style,'')],{type:'image/svg+xml;charset=utf-8'}));
 try{
  const frame=await loadShareImage(frameURL),canvas=document.createElement('canvas');canvas.width=SHARE_CARD_QR.width;canvas.height=SHARE_CARD_QR.height;
  const ctx=canvas.getContext('2d'),g=SHARE_CARD_ART,artPath=new Path2D(SHARE_CARD_ART_PATH);ctx.drawImage(frame,0,0);
  const scale=Math.max(g.width/art.naturalWidth,g.height/art.naturalHeight),width=art.naturalWidth*scale,height=art.naturalHeight*scale;
  ctx.save();ctx.clip(artPath);ctx.drawImage(art,g.x+(g.width-width)/2,g.y+(g.height-height)/2,width,height);ctx.restore();
  ctx.strokeStyle='#030403';ctx.lineWidth=11;ctx.stroke(artPath);
  drawShareQR(ctx,qr,SHARE_CARD_QR.x,SHARE_CARD_QR.y,SHARE_CARD_QR.size);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('Export unavailable');return blob;
 }finally{URL.revokeObjectURL(frameURL);}
}
async function legacyShareBlob(){
 const b=state.work,s=getStyle(b.style),canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1440;const ctx=canvas.getContext('2d'),image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src='assets/chaochao-conductor.svg';});
 ctx.fillStyle=s.color;ctx.fillRect(0,0,1080,1440);ctx.strokeStyle='#211f22';ctx.lineWidth=9;ctx.strokeRect(28,28,1024,1384);ctx.fillStyle='#211f22';ctx.font='42px Anton,Impact,Arial';ctx.fillText('MEOW MUSIC',75,115);ctx.font='bold 66px "Noto Sans SC",sans-serif';ctx.fillText(b.name+'的',75,220,920);ctx.fillText(s.name+'小曲',75,307,920);
 ctx.fillStyle='#fff5de';ctx.beginPath();ctx.arc(540,737,310,0,Math.PI*2);ctx.fill();ctx.stroke();const artHeight=770,artWidth=artHeight*image.naturalWidth/image.naturalHeight;ctx.drawImage(image,(1080-artWidth)/2,350,artWidth,artHeight);
 ctx.save();ctx.translate(840,433);ctx.rotate(.12);ctx.fillStyle='#f6c2b7';ctx.fillRect(-100,-40,200,80);ctx.strokeRect(-100,-40,200,80);ctx.fillStyle='#211f22';ctx.font='38px Anton,Impact,Arial';ctx.textAlign='center';ctx.fillText(s.en,0,13,180);ctx.restore();
 ctx.beginPath();ctx.moveTo(75,1200);ctx.lineTo(1005,1200);ctx.stroke();ctx.fillStyle='#211f22';ctx.textAlign='left';ctx.font='bold 44px "Noto Sans SC",sans-serif';ctx.fillText(s.name,75,1270);ctx.font='34px Anton,Impact,Arial';ctx.fillText(b.bpm+' BPM',75,1330);
 if(window.qrcode){try{const qr=createShareQR(),qs=150,qx=1005-qs,qy=1222;ctx.fillStyle='#fff';ctx.fillRect(qx-12,qy-12,qs+24,qs+24);ctx.lineWidth=4;ctx.strokeStyle='#211f22';ctx.strokeRect(qx-12,qy-12,qs+24,qs+24);drawShareQR(ctx,qr,qx,qy,qs);ctx.fillStyle='#211f22';ctx.font='24px "Noto Sans SC",sans-serif';ctx.textAlign='center';ctx.fillText('扫码试听',qx+qs/2,qy+qs+40);}catch(e){}}
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('Export unavailable');return blob;
}
function downloadBlob(blob,filename){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}

function addFiles(files){
 if(state.checking||state.busy)return;
 const added=[];
 for(const file of files){
  if(!/\.(mp3|wav|m4a|mp4|mov)$/i.test(file.name))continue;
  if(state.files.some(f=>f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified))continue;
  const entry={id:'upload-'+(++fileSequence),name:file.name,size:file.size,lastModified:file.lastModified,file};state.files.push(entry);added.push(entry);
 }
 if(!added.length)return;state.clips=[];state.analyzed=false;render('upload',{keepUrl:true});
 emit('files-change',{files:state.files.slice(),added,removed:[]});
}
function removeUploadedFile(index){
 if(state.checking||state.busy||index<0||index>=state.files.length)return;
 const removed=state.files.splice(index,1);state.clips=[];state.analyzed=false;render('upload',{keepUrl:true});
 emit('files-change',{files:state.files.slice(),added:[],removed});
}
function updateClipPreview(){
 document.querySelectorAll('.score-note').forEach(el=>{const active=el.dataset.clip===state.previewing;el.classList.toggle('is-previewing',active);el.querySelector('.note-play').setAttribute('aria-pressed',String(active));});
 const status=document.getElementById('preview-status');
 if(status)status.innerHTML=state.previewing?'<span class="audio-preview-icon" role="img" aria-label="正在试听"><i></i><i></i><i></i><i></i><i></i></span>':'';
}
function updateStyleCards(){
 document.querySelectorAll('[data-style]').forEach(button=>{
  const id=button.dataset.style,active=state.previewingStyle===id,loading=active&&stylePreviewLoading,playing=active&&!loading;button.classList.toggle('selected',state.style===id);button.classList.toggle('is-auditioning',playing);button.setAttribute('aria-pressed',String(state.style===id));
  button.setAttribute('aria-busy',String(loading));button.setAttribute('aria-label',getStyle(id).name+(loading?'，正在准备试听，点击取消':playing?'，正在试听，点击停止':'，点击试听'));
  const caption=button.querySelector('small');if(caption)caption.textContent=styleCaption(getStyle(id));
  const ctrl=button.querySelector('.style-preview-control');if(ctrl)ctrl.innerHTML=loading?'<svg class="style-preview-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 12a8 8 0 1 1-8-8" stroke-linecap="round"/></svg>':playing?'<span class="audio-preview-icon"><i></i><i></i><i></i><i></i><i></i></span>':iconPlay;
 });
}
function updateStyleControls(){
 const tempo=document.getElementById('tempo-level');if(tempo)tempo.textContent=(state.tempoOffset>0?'+':'')+state.tempoOffset+' BPM';
 const down=document.getElementById('tempo-down'),up=document.getElementById('tempo-up');if(down)down.disabled=state.tempoOffset<=-20;if(up)up.disabled=state.tempoOffset>=20;
 for(const [id,key] of [['accompaniment','accompanimentVolume'],['voice','voiceVolume']]){
  const input=document.getElementById(id+'-volume'),level=document.getElementById(id+'-level');if(input)input.value=state[key];if(level)level.textContent=state[key]+'%';
 }
}
function updatePlayer(){
 const view=screen.querySelector('.player-view');if(!view)return;view.classList.toggle('is-playing',state.playing);
 const play=document.getElementById('play-main');if(play){const glyph=state.playing?'pause':'play';if(play.dataset.glyph!==glyph){play.innerHTML=state.playing?iconPause:iconPlay;play.dataset.glyph=glyph;}play.setAttribute('aria-label',state.playing?'暂停':'播放');}
 const scrubber=document.getElementById('scrubber');if(scrubber){scrubber.max=state.duration;scrubber.value=state.elapsed;scrubber.style.setProperty('--progress',(state.duration?state.elapsed/state.duration*100:0)+'%');}
 const el=document.getElementById('elapsed-time');if(el)el.textContent=formatTime(state.elapsed);
 const du=document.getElementById('duration-time');if(du)du.textContent=formatTime(state.duration);
}

const BACK={upload:'onboard',review:'upload',styles:'review',player:'styles',listener:'share',share:'player',onboard:'intro'};
function wireView(){
 document.querySelectorAll('#header-host [data-nav]').forEach(b=>b.addEventListener('click',()=>{
  if(state.busy||state.checking)return;
  show(b.dataset.nav==='home'?'intro':(BACK[state.view]||'intro'));
 }));
 wireScoreDragging();
 wireNoteDragging();
 wirePreviewCache();
 document.getElementById('get-started')?.addEventListener('click',()=>{state.onboardStep=0;state.onboardReached=false;show('onboard');});
 // onboard
 const track=document.getElementById('onboard-track');
 if(track){let sx=null;
  track.addEventListener('pointerdown',e=>{sx=e.clientX;});
  track.addEventListener('pointerup',e=>{if(sx===null)return;const d=e.clientX-sx;sx=null;if(Math.abs(d)<35)return;setOnboardStep(d<0?(state.onboardStep+1)%3:(state.onboardStep+2)%3);});
  track.addEventListener('pointercancel',()=>sx=null);
  track.querySelectorAll('[data-card]').forEach(c=>c.addEventListener('click',()=>{const i=Number(c.dataset.card);if(i!==state.onboardStep)setOnboardStep(i);}));
 }
 document.querySelectorAll('[data-dot]').forEach(d=>d.addEventListener('click',()=>setOnboardStep(Number(d.dataset.dot))));
 document.getElementById('onboard-next')?.addEventListener('click',()=>show('upload'));
 document.getElementById('onboard-skip')?.addEventListener('click',()=>show('upload'));
 // upload
 const dropzone=document.getElementById('choose-files');
 dropzone?.addEventListener('click',()=>document.getElementById('file-input').click());
 dropzone?.addEventListener('dragover',e=>{e.preventDefault();dropzone.classList.add('is-dragging');});
 dropzone?.addEventListener('dragleave',()=>dropzone.classList.remove('is-dragging'));
 dropzone?.addEventListener('drop',e=>{e.preventDefault();dropzone.classList.remove('is-dragging');addFiles(Array.from(e.dataTransfer.files||[]));});
 document.getElementById('file-input')?.addEventListener('change',e=>{addFiles(Array.from(e.target.files||[]));e.target.value='';});
 document.querySelectorAll('[data-remove-file]').forEach(b=>b.addEventListener('click',()=>removeUploadedFile(Number(b.dataset.removeFile))));
 document.getElementById('start-analysis')?.addEventListener('click',()=>{if(!state.files.length||state.checking)return;if(state.analyzed)show('review');else emit('analyze',{files:state.files.slice()});});
 // review
 document.getElementById('add-meows')?.addEventListener('click',()=>show('upload'));
 document.querySelectorAll('[data-play-clip]').forEach(button=>button.addEventListener('click',()=>{
  const clip=state.clips.find(c=>c.id===button.dataset.playClip);if(!clip)return;
  button.getAnimations().forEach(a=>a.cancel());
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)button.animate([{color:'var(--red)'},{color:'var(--red)'}],{duration:180});
  emit(state.previewing===clip.id?'stop-preview':'preview-clip',{clip});
 }));
 document.getElementById('choose-style')?.addEventListener('click',()=>emit('recommend-styles',{clips:state.clips.slice()}));
 // styles
 document.querySelectorAll('[data-style]').forEach(button=>button.addEventListener('click',()=>{
  const id=button.dataset.style,wasPlaying=state.previewingStyle===id;stopStylePreview();activateStyle(id);updateStyleCards();updateStyleControls();emit('settings-change',settings());if(!wasPlaying)emit('preview-style',{...settings(),style:getStyle(id),clips:state.clips.slice()});
 }));
 document.getElementById('generate-selected')?.addEventListener('click',()=>{if(!state.clips.length)return;stopStylePreview();emit('generate',{...settings(),clips:state.clips.slice(),files:state.files.slice()});});
 for(const [id,delta] of [['tempo-down',-5],['tempo-up',5]])document.getElementById(id)?.addEventListener('click',()=>{setStyleParameters({tempoOffset:state.tempoOffset+delta});updateStyleCards();updateStyleControls();emit('settings-change',settings());});
 for(const [id,key] of [['accompaniment','accompanimentVolume'],['voice','voiceVolume']])document.getElementById(id+'-volume')?.addEventListener('input',e=>{setStyleParameters({[key]:Number(e.target.value)});updateStyleControls();emit('settings-change',settings());});
 // player
 document.getElementById('play-main')?.addEventListener('click',()=>emit(state.playing?'pause':'play',{work:state.work}));
 document.getElementById('download-audio')?.addEventListener('click',()=>emit('download-audio',{work:state.work?{...state.work}:null}));
 document.getElementById('scrubber')?.addEventListener('input',e=>emit('seek',{time:Number(e.target.value),work:state.work}));
 document.getElementById('regenerate')?.addEventListener('click',()=>show('styles'));
 document.getElementById('open-share')?.addEventListener('click',()=>show('share'));
 document.getElementById('make-my-song')?.addEventListener('click',()=>show('upload'));
 // share
 document.getElementById('share-cat-name')?.addEventListener('input',e=>{
  state.catName=e.target.value.trim()||'小猫';state.work={...state.work,name:state.catName};
  const title=document.getElementById('poster-title');if(title)title.innerHTML=escapeHtml(state.catName)+'的<br>'+escapeHtml(getStyle(state.work.style).name)+'小曲';renderShareQR();shareReflection?.refresh();emit('name-change',{name:state.catName,work:{...state.work}});
 });
 document.getElementById('save-poster')?.addEventListener('click',async()=>{
  const button=document.getElementById('save-poster');button.disabled=true;
  try{downloadBlob(await shareBlob(),'meow-music-'+state.work.style+'-card.png');}catch{toast('保存未完成，请重试');}finally{button.disabled=false;}
 });
 document.getElementById('share-song')?.addEventListener('click',doShare);
 renderShareQR();
 if(state.view==='share')shareReflection=window.MeowShareReflection?.mount(document.getElementById('share-poster'),toast);
}
const routes=['intro','onboard','upload','review','styles','player','listener','share'];
function show(view){
 if(!routes.includes(view))throw new Error('Unknown page: '+view);
 if((view==='review'||view==='styles')&&!state.clips.length)view='upload';
 if(['player','listener','share'].includes(view)&&!state.work)view=state.clips.length?'styles':'upload';
 state.busy=false;render(view,{force:true});
}
function setData(patch){
 if(patch.clips!==undefined){
  if(!Array.isArray(patch.clips)||patch.clips.some(c=>!c||c.id==null||!Number.isFinite(c.pitch)||!Number.isFinite(c.length)||c.length<=0))throw new Error('clips require id, MIDI pitch and positive length in seconds');
  const ids=patch.clips.map(c=>String(c.id));if(new Set(ids).size!==ids.length)throw new Error('Clip IDs must be unique');
  state.clips=patch.clips.filter(c=>!c.removed).map(c=>({...c,id:String(c.id)}));state.analyzed=state.clips.length>0;
 }
 if(patch.files!==undefined){
  if(!Array.isArray(patch.files))throw new Error('files must be an array');
  state.files=patch.files.map(f=>({...f,id:String(f.id??'upload-'+(++fileSequence)),name:String(f.name??'')}));
 }
 if(patch.styles!==undefined){
  if(!Array.isArray(patch.styles)||!patch.styles.length||patch.styles.some(s=>!s||!s.id||!s.name||!s.en||!Number.isFinite(s.bpm)||s.bpm<=0||!/^#[0-9a-f]{6}$/i.test(s.color)))throw new Error('styles require id, name, en, positive bpm and a six-digit hex color');
  if(new Set(patch.styles.map(s=>String(s.id))).size!==patch.styles.length)throw new Error('Style IDs must be unique');
  styles=patch.styles.map(s=>({...s,id:String(s.id)}));
 }
 const selected=patch.style!==undefined?String(patch.style):state.style;activateStyle(styles.some(s=>s.id===selected)?selected:styles[0].id);
 if(patch.catName!==undefined)state.catName=String(patch.catName).slice(0,12)||'小猫';
 setStyleParameters(patch);
 if(patch.work!==undefined)state.work=patch.work?{name:state.catName,style:state.style,bpm:settings().bpm,...patch.work}:null;
 if(patch.scoreBpm!==undefined)state.scoreBpm=clamp(patch.scoreBpm,1,300);
 if(patch.checking!==undefined)state.checking=Boolean(patch.checking);
 render(state.view,{force:true,keepUrl:true});
}
function setPlayback({playing=state.playing,currentTime=state.elapsed,duration=state.duration}={}){
 state.playing=Boolean(playing);state.duration=Math.max(0,Number(duration)||0);state.elapsed=clamp(currentTime,0,state.duration);updatePlayer();
}
function setPreview({clipId=null,styleId=null,loading=false}={}){
 state.previewing=clipId===null?null:String(clipId);state.previewingStyle=styleId===null?null:String(styleId);stylePreviewLoading=Boolean(styleId!==null&&loading);updateClipPreview();updateStyleCards();
}
function setLoading({kind='analyze',stage=0}={}){
 state.loadKind=kind==='compose'?'compose':'analyze';state.loadStage=clamp(stage,0,2);state.busy=true;render('loading',{force:true});
}
function setDownload({busy=false}={}){
 audioDownloadBusy=Boolean(busy);
 const button=document.getElementById('download-audio');
 if(button){button.disabled=audioDownloadBusy||!state.work?.audioUrl;button.setAttribute('aria-busy',String(audioDownloadBusy));button.setAttribute('aria-label',audioDownloadBusy?'正在准备下载':'下载 MP3');}
}
window.addEventListener('hashchange',()=>{if(!state.busy&&!state.checking)show(routes.includes(location.hash.slice(1))?location.hash.slice(1):'intro');});
window.MeowMusicUI=Object.freeze({
 onAction(handler){if(typeof handler!=='function')throw new Error('Action handler must be a function');actionHandler=handler;},
 setData,show,setPlayback,setPreview,setLoading,setDownload,toast,
 getState(){return {...state,styleSettings:Object.fromEntries(Object.entries(state.styleSettings).map(([id,params])=>[id,{...params}])),files:state.files.slice(),clips:state.clips.map(c=>({...c})),styles:styles.map(s=>({...s})),work:state.work?{...state.work}:null};},
 createShareCard:shareBlob
});
show(routes.includes(location.hash.slice(1))?location.hash.slice(1):'intro');

/* ---- Cover wall background (Figma prototype) ---- */
// Tile order matches scripts/build_cover_atlas.py. One shared, versioned image.
const COVER_TILES=Array.from({length:13},(_,i)=>i);
function buildCoverWall(){
 const bg=document.getElementById('driftbg');if(!bg)return;
 let html='<div class="cover-wall" aria-hidden="true">';
 for(let col=0;col<3;col++){
  const colCovers=COVER_TILES.filter(i=>i%3===col);
  html+='<div class="cover-column cover-column-'+(col+1)+'">';
  for(let r=0;r<4;r++)for(const tile of colCovers)html+='<div class="album-cover" style="--cover-x:'+((tile%4)*100/3)+'%;--cover-y:'+(Math.floor(tile/4)*100/3)+'%"></div>';
  html+='</div>';
 }
 html+='<div class="cover-tint"></div></div>';
 bg.innerHTML=html;
}
buildCoverWall();

})();
