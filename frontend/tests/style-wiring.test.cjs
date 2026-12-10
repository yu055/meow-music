const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const baseRecommendations = [
  {key: 'rb', bpm: 82, fit: .95}, {key: 'folk', bpm: 90, fit: .8},
  {key: 'jazz', bpm: 108, fit: .7}, {key: 'lofi', bpm: 75, fit: .6},
];
function harness(recommendations = baseRecommendations, options = {}) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(source => source.includes('MeowMusicUI.onAction'));
  const updates = [], requests = [], views = [], messages = [], auditions = [], downloads = [], downloadStates = [];
  const objectURLs = new Map();
  let action;
  const boot = [];
  vm.runInNewContext(script, {
    window: {addEventListener(event, handler) { if (event === 'DOMContentLoaded') boot.push(handler); }},
    document: {addEventListener() {}, body:{appendChild(link){link.mounted=true;}},
      createElement(tag){assert.equal(tag,'a');return {
        click(){assert.equal(this.mounted,true);downloads.push({name:this.download,blob:objectURLs.get(this.href)});},
        remove(){this.mounted=false;},
      };},
    },
    URL:{createObjectURL(blob){objectURLs.set('blob:test',blob);return 'blob:test';},revokeObjectURL(url){objectURLs.delete(url);}},
    setTimeout(callback){callback();},
    URLSearchParams,
    FormData: class {append() {}},
    Audio: class {addEventListener() {} load() {} pause() {}},
    MeowClipPreview: class {setClips() {} stop() {}},
    MeowStylePreview: class {
      versions = new Map();
      setSession(id) {auditions.push(['session',id]);}
      play(settings) {auditions.push(['play',settings]);}
      update(settings) {auditions.push(['update',settings]);}
      stop() {auditions.push(['stop']);}
      normalize(settings) {
        const style=typeof settings.style==='object'?settings.style.id:settings.style;
        return {style,genre:style==='rnb'?'rb':style,keep:settings.clips.map(c=>c.id).join(','),
          bpm:settings.bpm,accompaniment_volume:settings.accompanimentVolume,voice_volume:settings.voiceVolume,
          variation:this.versions.get(style)??17};
      }
      advance(style,previous) {this.versions.set(style,previous+1);auditions.push(['advance',style]);}
    },
    MeowMusicUI: {
      onAction(handler) {action = handler;},
      setData(data) {updates.push(data);},
      show(view) {views.push(view);},
      toast(message) {messages.push(message);},
      setLoading() {}, setPlayback() {},
      setDownload(status) {downloadStates.push(status.busy);},
      getState() {return {clips:updates.find(update => update.clips)?.clips || []};},
    },
    async fetch(url, requestOptions) {
      requests.push({url, options: requestOptions});
      let data;
      if (url.startsWith('/media/')) return {
        ok:!options.failDownload,
        async blob(){return new Blob(['ID3saved music'],{type:'audio/mpeg'});},
      };
      if (url === '/upload') data = {session_id: 'abcdef123456'};
      else if (url.startsWith('/analyze/')) data = {
        segments: [{id: 0, pitch: 69, start: 0, end: 0.8, audio_url: '/media/abcdef123456/seg_0.wav'}],
        recommendations,
      };
      else if (url.startsWith('/recommend/')) {
        if (options.failRecommend) throw new Error('Network unavailable');
        data = {recommendations: options.nextRecommendations || recommendations};
      }
      else if (url.startsWith('/generate/')) {
        if(options.failGenerate)throw new Error('Render failed');
        data = {mp3_url: '/media/abcdef123456/output_rb_saved.mp3', bpm: 87, duration: 24};
      }
      else throw new Error('Unexpected request: ' + url);
      return {ok: true, async json() {return data;}};
    },
  });
  boot.forEach(handler => handler());
  return {action, updates, requests, views, messages, auditions, downloads, downloadStates};
}

test('backend R&B recommendation remains selectable and generates with the API genre', async () => {
  const h = harness();
  await h.action({type: 'analyze', files: [{file: {}}]});
  assert.deepEqual(h.messages, []);
  const {styles, clips} = h.updates[0];
  assert.deepEqual(Array.from(styles, style => style.id), ['rnb', 'folk', 'jazz', 'lofi']);
  const rb = styles[0];
  assert.equal(rb.name, 'R&B');
  assert.equal(rb.en, 'R&B');
  assert.equal(rb.bpm, 82);
  assert.equal(rb.fit, undefined); // Uncalibrated scores must not become percentages.
  assert.equal(h.views.at(-1), 'review');

  await h.action({type: 'generate', style: rb.id, clips, bpm: 87, accompanimentVolume: 40, voiceVolume: 75});
  const request = new URL(h.requests.at(-1).url, 'https://meow.test');
  assert.equal(request.pathname, '/generate/abcdef123456');
  assert.equal(request.searchParams.get('genre'), 'rb');
  assert.equal(request.searchParams.get('keep'), '0');
  assert.equal(request.searchParams.get('bpm'), '87');
  assert.equal(request.searchParams.get('accompaniment_volume'), '40');
  assert.equal(request.searchParams.get('voice_volume'), '75');
  // The existing player/share listener uses rnb; do not change saved share metadata.
  assert.equal(h.updates.at(-1).work.style, 'rnb');
  assert.equal(h.updates.at(-1).work.audioUrl, '/media/abcdef123456/output_rb_saved.mp3');
  assert.equal(h.views.at(-1), 'player');
  assert.deepEqual(h.messages, []);
});

test('rock recommendation reaches generation and uses the existing rock share artwork identity', async () => {
  const h = harness([baseRecommendations[0], {key: 'rock', bpm: 118, fit: .9}, ...baseRecommendations.slice(1, 3)]);
  await h.action({type: 'analyze', files: [{file: {}}]});
  const {styles, clips} = h.updates[0];
  const rock = styles.find(style => style.id === 'rock');
  assert.equal(rock.name, '摇滚');
  assert.equal(rock.en, 'ROCK');
  assert.equal(rock.bpm, 118);
  assert.equal(styles[0].recommended, true);
  assert.equal(rock.recommended, false);
  await h.action({type: 'generate', style: rock.id, clips, bpm: 118, accompanimentVolume: 50, voiceVolume: 90});
  const request = new URL(h.requests.at(-1).url, 'https://meow.test');
  assert.equal(request.searchParams.get('genre'), 'rock');
  assert.equal(h.updates.at(-1).work.style, 'rock');
  assert.equal(h.views.at(-1), 'player');
  assert.deepEqual(h.messages, []);
});

test('only the first four known ranked genres appear even with an older seven-item response', async () => {
  const h = harness([{key:'unsupported', bpm:100}, ...baseRecommendations,
    {key:'rock', bpm:118}, {key:'classical', bpm:72}, {key:'march', bpm:112}]);
  await h.action({type:'analyze', files:[{file:{}}]});
  const {styles} = h.updates[0];
  assert.deepEqual(Array.from(styles, s => s.id), ['rnb','folk','jazz','lofi']);
  assert.equal(styles.filter(s => s.recommended).length, 1);
  assert.equal(styles[0].recommended, true);
});

test('review advances only after recommendations are recomputed from retained clip IDs', async () => {
  const nextRecommendations = [{key:'rock',bpm:118}, ...baseRecommendations.slice(0,3)];
  const h = harness(baseRecommendations, {nextRecommendations});
  await h.action({type:'analyze', files:[{file:{}}]});
  await h.action({type:'recommend-styles', clips:[{id:'2'},{id:'5'}]});
  const request = new URL(h.requests.at(-1).url, 'https://meow.test');
  assert.equal(request.pathname, '/recommend/abcdef123456');
  assert.equal(request.searchParams.get('keep'), '2,5');
  assert.equal(h.updates.at(-1).styles[0].id, 'rock');
  assert.equal(h.views.at(-1), 'styles');
});

test('failed recommendation keeps review open instead of displaying stale choices', async () => {
  const h = harness(baseRecommendations, {failRecommend:true});
  await h.action({type:'analyze', files:[{file:{}}]});
  await h.action({type:'recommend-styles', clips:[{id:'0'}]});
  assert.equal(h.views.at(-1), 'review');
  assert.match(h.messages.at(-1), /推荐失败/);
});

test('style audition and live settings use the current clips without generating a saved work or changing page', async () => {
  const h = harness();
  await h.action({type:'analyze',files:[{file:{}}]});
  assert.deepEqual(h.auditions.at(-1), ['session','abcdef123456']);
  const settings={style:'rnb',bpm:82,accompanimentVolume:45,voiceVolume:80};
  await h.action({type:'preview-style',...settings,clips:h.updates[0].clips});
  assert.equal(h.auditions.at(-1)[0], 'play');
  await h.action({type:'settings-change',...settings,voiceVolume:20});
  assert.equal(h.auditions.at(-1)[0], 'update');
  assert.equal(h.auditions.at(-1)[1].voiceVolume, 20);
  assert.equal(h.auditions.at(-1)[1].clips[0].id, '0');
  await h.action({type:'stop-style-preview'});
  assert.equal(h.auditions.at(-1)[0], 'stop');
  assert.equal(h.requests.filter(r=>r.url.startsWith('/generate/')).length,0);
  assert.equal(h.views.at(-1),'review');
});

test('download saves the current finished MP3 with a safe readable filename and leaves playback page unchanged', async () => {
  const h=harness();
  await h.action({type:'download-audio',work:{name:'钞/钞',style:'rock',audioUrl:'/media/abcdef123456/output_rock_saved.mp3'}});
  assert.equal(h.requests[0].url,'/media/abcdef123456/output_rock_saved.mp3');
  assert.equal(h.downloads[0].name,'钞钞-摇滚-MEOW-MUSIC.mp3');
  assert.equal(await h.downloads[0].blob.text(),'ID3saved music');
  assert.deepEqual(h.downloadStates,[true,false]);
  assert.equal(h.views.length,0);
  assert.equal(h.requests.length,1);
  assert.equal(h.messages.at(-1),'已发起 MP3 下载');
});

test('missing or unavailable music cannot become a fake MP3 download and the button recovers', async () => {
  const h=harness(baseRecommendations,{failDownload:true});
  await h.action({type:'download-audio',work:null});
  assert.equal(h.requests.length,0);
  await h.action({type:'download-audio',work:{audioUrl:'/media/abcdef123456/output_rock_saved.mp3'}});
  assert.equal(h.downloads.length,0);
  assert.deepEqual(h.downloadStates,[true,false]);
  assert.equal(h.messages.at(-1),'下载失败，请重试');
});

test('repeated completed creations automatically get new arrangements without another UI action',async()=>{
  const h=harness();
  await h.action({type:'analyze',files:[{file:{}}]});
  const request={type:'generate',style:'rnb',clips:h.updates[0].clips,bpm:82,accompanimentVolume:60,voiceVolume:100};
  await h.action(request);await h.action(request);
  const calls=h.requests.filter(r=>r.url.startsWith('/generate/'));
  assert.deepEqual(calls.map(r=>new URL(r.url,'https://test').searchParams.get('variation')),['17','18']);
  assert.equal(h.updates.at(-1).work.variation,18);
  const failed=harness(baseRecommendations,{failGenerate:true});
  await failed.action(request);await failed.action(request);
  assert.equal(failed.auditions.filter(a=>a[0]==='advance').length,0);
});
