const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness(extraRecommendations = []) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(source => source.includes('MeowMusicUI.onAction'));
  const updates = [], requests = [], views = [], messages = [];
  let action;
  const boot = [];
  const recommendations = [
    {key: 'rb', bpm: 82, fit: 0.95},
    {key: 'folk', bpm: 90, fit: 0.8},
    {key: 'jazz', bpm: 108, fit: 0.7},
    {key: 'lofi', bpm: 75, fit: 0.6},
    ...extraRecommendations,
  ];
  vm.runInNewContext(script, {
    window: {addEventListener(event, handler) { if (event === 'DOMContentLoaded') boot.push(handler); }},
    document: {addEventListener() {}},
    URLSearchParams,
    FormData: class {append() {}},
    Audio: class {addEventListener() {} load() {}},
    MeowClipPreview: class {setClips() {}},
    MeowMusicUI: {
      onAction(handler) {action = handler;},
      setData(data) {updates.push(data);},
      show(view) {views.push(view);},
      toast(message) {messages.push(message);},
      setLoading() {}, setPlayback() {},
    },
    async fetch(url, options) {
      requests.push({url, options});
      let data;
      if (url === '/upload') data = {session_id: 'abcdef123456'};
      else if (url.startsWith('/analyze/')) data = {
        segments: [{id: 0, pitch: 69, start: 0, end: 0.8, audio_url: '/media/abcdef123456/seg_0.wav'}],
        recommendations,
      };
      else if (url.startsWith('/generate/')) data = {
        mp3_url: '/media/abcdef123456/output_rb_saved.mp3', bpm: 87, duration: 24,
      };
      else throw new Error('Unexpected request: ' + url);
      return {ok: true, async json() {return data;}};
    },
  });
  boot.forEach(handler => handler());
  return {action, updates, requests, views, messages};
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
  assert.equal(rb.fit, 95);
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
  const h = harness([{key: 'rock', bpm: 118, fit: .55}]);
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
