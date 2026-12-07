# MEOW MUSIC — 视觉层代码

本文件收录首页/向导界面的**视觉与交互代码**（不含后端数据接口、音频播放、API 调用等逻辑）。

代码拆分对应项目自身的分层：
- `index.html` 结构 + 内联音符 SVG（**已剔除**底部那段 Backend wiring 数据脚本）
- `styles.css` 全部样式
- `ui.js` 视觉与交互层（视图模板、DriftWall 背景墙、ScrambledText 乱码动效、五线谱渲染）

---

## index.html

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#9290c4">
<title>MEOW MUSIC · 把猫叫变成一段音乐</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Anton&family=Noto+Sans+SC:wght@900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="styles.css">
</head>
<body>
<div class="showcase">
  <main class="device" id="app" data-theme="purple">

    <!-- DriftWall background (shown only on intro) -->
    <div id="driftbg" style="position:absolute;inset:0;overflow:hidden;z-index:0;display:none;"></div>

    <!-- App header -->
    <header class="app-header" id="app-header">
      <button class="header-back" id="header-back" hidden aria-label="返回曲风选择">
        <svg viewBox="0 0 27 27" aria-hidden="true"><path d="M18 4 L7 13.5 L18 23"/></svg>
      </button>
      <a href="#" class="app-wordmark" id="wordmark" aria-label="MEOW MUSIC 返回首页">
        <img src="assets/chaochao-face.svg" alt="" width="32" height="30">
        MEOW MUSIC
      </a>
      <span id="share-header-title" hidden class="header-title">分享作品</span>
      <span id="header-title" hidden class="header-title sr-only"></span>
      <button class="header-home" id="home-button" hidden aria-label="回到首页">
        <svg viewBox="0 0 19 19" aria-hidden="true"><path d="M2 8L9.5 2 17 8V17H12v-5H7v5H2z"/></svg>
      </button>
    </header>

    <!-- Wizard progress bar -->
    <nav class="wizard-progress" id="wizard-progress" hidden aria-label="制作进度"></nav>

    <!-- Main screen content (populated by ui.js) -->
    <div class="screen" id="screen" role="main"></div>

    <!-- Toast notification -->
    <div class="toast" id="toast" hidden role="alert" aria-live="polite" aria-atomic="true"></div>

  </main>
</div>

<!-- File manager dialog -->
<dialog class="file-manager" id="file-manager" aria-labelledby="file-manager-title"></dialog>

<!-- Musical note symbols — inline SVG to avoid cross-origin issues -->
<svg hidden aria-hidden="true" focusable="false" id="note-symbols" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <!-- Treble clef (G clef) — shape from MEOW MUSIC design file -->
    <symbol id="mark-treble-clef" viewBox="0 0 34 92">
      <path d="M16 20 C7 31 0 43 4 55 C7 66 18 69 26 59 C34 50 29 37 20 40 C13 41 9 51 15 56 M16 0 C6 9 9 23 12 39 L21 73 C26 91 10 92 7 80" fill="none" stroke="#211f22" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="10" cy="80" r="3" fill="#211f22"/>
    </symbol>
    <!-- Sharp symbol -->
    <symbol id="mark-sharp" viewBox="0 0 28 42">
      <g stroke="#211f22" stroke-linecap="round" fill="none">
        <line x1="7"  y1="5"  x2="7"  y2="42" stroke-width="3"/>
        <line x1="21" y1="0"  x2="21" y2="37" stroke-width="3"/>
        <path d="M0 18 L28 13" stroke-width="4.8"/>
        <path d="M0 32 L28 26" stroke-width="4.8"/>
      </g>
    </symbol>
    <!-- Whole note -->
    <symbol id="note-whole" viewBox="0 0 120 180">
      <path d="M37 112 C48 114 57 111 59 104 C60 98 53 91 43 88 C33 86 23 89 22 96 C20 102 27 109 37 112 Z" fill="#fff5de" stroke="#211f22" stroke-width="5.5"/>
    </symbol>
    <!-- Half note up -->
    <symbol id="note-half-up" viewBox="0 0 120 180">
      <line x1="55" y1="35" x2="55" y2="99" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#fff5de" stroke="#211f22" stroke-width="4.5"/>
    </symbol>
    <!-- Half note down -->
    <symbol id="note-half-down" viewBox="0 0 120 180">
      <line x1="21" y1="102" x2="21" y2="166" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#fff5de" stroke="#211f22" stroke-width="4.5"/>
    </symbol>
    <!-- Quarter note up -->
    <symbol id="note-quarter-up" viewBox="0 0 120 180">
      <line x1="55" y1="35" x2="55" y2="99" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
    </symbol>
    <!-- Quarter note down -->
    <symbol id="note-quarter-down" viewBox="0 0 120 180">
      <line x1="21" y1="102" x2="21" y2="166" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
    </symbol>
    <!-- Dotted quarter up -->
    <symbol id="note-dotted-quarter-up" viewBox="0 0 120 180">
      <line x1="55" y1="35" x2="55" y2="99" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
      <circle cx="75" cy="100" r="4" fill="#211f22"/>
    </symbol>
    <!-- Dotted quarter down -->
    <symbol id="note-dotted-quarter-down" viewBox="0 0 120 180">
      <line x1="21" y1="102" x2="21" y2="166" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
      <circle cx="75" cy="100" r="4" fill="#211f22"/>
    </symbol>
    <!-- Eighth note up -->
    <symbol id="note-eighth-up" viewBox="0 0 120 180">
      <line x1="55" y1="35" x2="55" y2="99" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M54 34 C58 44 69 49 76 57 C86 68 77 80 68 87 C75 72 71 65 60 58 C56 55 54 50 54 45 V34 Z" fill="#9290c4" stroke="#211f22" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
    </symbol>
    <!-- Eighth note down -->
    <symbol id="note-eighth-down" viewBox="0 0 120 180">
      <line x1="21" y1="102" x2="21" y2="166" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 166 C26 156 37 151 44 143 C54 132 45 120 36 113 C43 128 39 135 28 142 C24 145 22 150 22 155 V166 Z" fill="#9290c4" stroke="#211f22" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
    </symbol>
    <!-- Dotted half up -->
    <symbol id="note-dotted-half-up" viewBox="0 0 120 180">
      <line x1="55" y1="35" x2="55" y2="99" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#fff5de" stroke="#211f22" stroke-width="4.5"/>
      <circle cx="75" cy="100" r="4" fill="#211f22"/>
    </symbol>
    <!-- Dotted half down -->
    <symbol id="note-dotted-half-down" viewBox="0 0 120 180">
      <line x1="21" y1="102" x2="21" y2="166" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#fff5de" stroke="#211f22" stroke-width="4.5"/>
      <circle cx="75" cy="100" r="4" fill="#211f22"/>
    </symbol>
    <!-- Sixteenth note up -->
    <symbol id="note-sixteenth-up" viewBox="0 0 120 180">
      <line x1="55" y1="35" x2="55" y2="99" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M54 34 C58 44 69 49 76 57 C86 68 77 80 68 87 C75 72 71 65 60 58 C56 55 54 50 54 45 V34 Z" fill="#9290c4" stroke="#211f22" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M53 49 C58 59 68 64 74 70 C82 80 76 89 67 98 C74 85 70 78 59 72 C55 69 53 65 53 59 V49 Z" fill="#9290c4" stroke="#211f22" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
    </symbol>
    <!-- Sixteenth note down -->
    <symbol id="note-sixteenth-down" viewBox="0 0 120 180">
      <line x1="21" y1="102" x2="21" y2="166" stroke="#211f22" stroke-width="5.3" stroke-linecap="round"/>
      <path d="M22 166 C26 156 37 151 44 143 C54 132 45 120 36 113 C43 128 39 135 28 142 C24 145 22 150 22 155 V166 Z" fill="#9290c4" stroke="#211f22" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M22 151 C27 141 37 136 43 130 C51 120 45 111 36 102 C43 115 39 122 28 128 C24 131 22 135 22 141 V151 Z" fill="#9290c4" stroke="#211f22" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M22 104 C20 97 29 90 42 89 C55 88 60 93 57 100 C54 108 42 113 31 112 C26 112 23 109 22 104 Z" fill="#211f22"/>
      <line x1="31" y1="98" x2="39" y2="95" stroke="#fff5de" stroke-width="2.1" stroke-linecap="round"/>
    </symbol>
  </defs>
</svg>

<!-- Visual & interaction layer -->
<script src="ui.js" defer></script>
</body>
</html>

```

---

## styles.css

```css
:root{--ink:#211f22;--purple:#9290c4;--yellow:#ffda85;--red:#d44c43;--acid:#f5ee43;--pink:#f6c2b7;--cream:#fff5de;--outline:2.5px solid var(--ink);--heading:'Anton','Noto Sans SC',Impact,'Arial Black',sans-serif;--body:'PingFang SC','Noto Sans SC','Microsoft YaHei',Arial,sans-serif}
*{box-sizing:border-box}body{margin:0;color:var(--ink);font-family:var(--body);background:#ece8df}button,input,select{font:inherit;color:inherit}button,a{touch-action:manipulation;-webkit-tap-highlight-color:transparent}button{cursor:pointer}button:disabled{cursor:default}a{color:inherit}h1,h2,h3,p{margin:0}[hidden]{display:none!important}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #3375bf;outline-offset:4px}img{object-fit:contain}button:disabled{opacity:.45}
.showcase{min-height:100svh;display:grid;place-items:center;padding:32px 20px}.device{position:relative;width:390px;height:844px;border:7px solid var(--ink);border-radius:44px;background:var(--purple);box-shadow:0 0 0 2px #6e6760,0 15px 0 #ddd6c9;display:flex;flex-direction:column;overflow:hidden;transition:background .2s}.device[data-theme=yellow]{background:var(--yellow)}.device[data-theme=red]{background:var(--red)}.device[data-theme=dark]{background:#7C79B1}.app-header{position:relative;z-index:2;height:85px;padding:25px 20px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0}.app-wordmark{font:20px var(--heading);text-decoration:none;display:flex;align-items:center;gap:6px;white-space:nowrap}.app-wordmark img{width:32px;height:30px}.screen{position:relative;z-index:1;flex:1;min-height:0;overflow-y:auto;padding:10px 22px 24px;display:flex;flex-direction:column;scrollbar-width:none}.screen::-webkit-scrollbar{display:none}.wizard-progress{position:relative;z-index:2}.view{flex:1;display:flex;flex-direction:column;min-height:min-content;animation:enter .2s ease-out}.page-title{font-size:31px;line-height:1.25;letter-spacing:-1px;font-weight:900;margin:21px 0 0;overflow-wrap:anywhere}.title-row{display:flex;align-items:center;gap:12px}.title-row .page-title{flex:1}.page-back{border:0;background:none;padding:0;width:38px;height:44px;font-size:26px;flex-shrink:0}.title-row .page-back{margin-top:15px}.title-row .text-button{font-size:11px;white-space:nowrap;padding:12px 0;margin-top:17px}
.stepper{display:flex;list-style:none;padding:0;margin:0;gap:6px}.stepper li{position:relative;display:flex;align-items:center;gap:5px;flex:1;color:#514954;font-size:10px;white-space:nowrap;padding-bottom:13px}.stepper li:after{content:'';position:absolute;bottom:0;left:0;right:0;height:4px;background:rgba(33,31,34,.18);border-radius:4px}.stepper span{width:22px;height:22px;border:1.6px solid var(--ink);border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:11px;flex-shrink:0}.stepper b{font-weight:500}.stepper .current{color:var(--ink)}.stepper .current span{background:var(--acid)}.stepper .current b{font-weight:800}.stepper .current:after,.stepper .complete:after{background:var(--ink)}.stepper .complete span{background:var(--ink);color:var(--cream)}.styles-view .stepper li{color:var(--cream)}.styles-view .stepper .current{color:var(--cream)}.styles-view .stepper .current span{color:var(--ink)}
.button{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:56px;padding:13px 18px;border:var(--outline);border-radius:99px;box-shadow:3px 3px 0 var(--ink);font-size:15px;font-weight:800;background:var(--cream);transition:transform .12s;text-align:left}.button span{font:25px Arial}.button.primary{background:var(--pink)}.button.secondary{background:var(--cream);box-shadow:none}.button:active:not(:disabled){transform:translate(2px,2px);box-shadow:none}.button:disabled{box-shadow:none}.bottom-actions{margin-top:auto;padding-top:24px}.wizard-actions{display:flex;gap:10px}.wizard-actions>.secondary{width:105px;justify-content:center;flex-shrink:0}.text-button{border:0;background:none;text-decoration:underline;text-underline-offset:4px;padding:12px 4px;font-size:12px;font-weight:700;min-height:44px}
.hero-art{position:relative;flex:1;min-height:225px;max-height:365px;display:grid;place-items:center;margin:12px -8px 18px}.hero-art img{height:100%;max-height:360px;width:290px;max-width:100%;position:absolute}.hero-art:before{content:'';position:absolute;width:225px;height:225px;border-radius:50%;background:var(--acid);border:var(--outline);box-shadow:5px 5px 0 var(--ink)}.upload-area{border:var(--outline);border-radius:18px;background:var(--cream);padding:18px 15px;display:flex;align-items:center;gap:12px;box-shadow:3px 3px 0 var(--ink);text-align:left;width:100%;min-height:86px}.upload-area svg{width:30px;height:30px;flex-shrink:0}.upload-area strong{font-size:15px;display:block}.upload-area small{font-size:9px;display:block;margin-top:6px}.upload-area b{font:26px Arial;margin-left:auto}.file-list{display:grid;gap:8px;margin-top:14px}.file-list:empty{display:none}.file-row{border:1.7px solid var(--ink);background:var(--yellow);border-radius:10px;padding:6px 8px;display:flex;align-items:center;gap:6px;font-size:11px}.file-row>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.file-row small{font-size:9px;white-space:nowrap}.file-row button{width:35px;height:36px;border:0;background:none;font-size:23px}.has-files .hero-art{min-height:200px;max-height:300px}.has-files .hero-art img{max-height:270px}.has-files .hero-art:before{width:200px;height:200px}
.loading-view{align-items:center;justify-content:center;text-align:center}.loading-view .page-title{margin:0;font-size:38px}.loading-art{width:260px;height:300px;position:relative;display:grid;place-items:center;margin:30px 0}.loading-art:before{content:'';position:absolute;width:240px;height:240px;background:var(--acid);border:var(--outline);border-radius:50%;box-shadow:5px 5px 0 var(--ink)}.loading-art img{height:290px;width:250px;position:relative;animation:conduct 1.2s ease-in-out infinite}.loading-stages{display:flex;gap:8px}.loading-stages span{border:1.6px solid var(--ink);border-radius:99px;background:var(--cream);padding:8px 11px;font-size:11px}.loading-stages .active{background:var(--acid)}.loading-stages .done{background:var(--pink)}.progress-dots{display:flex;gap:8px;margin-top:25px}.progress-dots i{width:9px;height:9px;background:var(--ink);border-radius:50%;animation:dot 1s infinite}.progress-dots i:nth-child(2){animation-delay:.15s}.progress-dots i:nth-child(3){animation-delay:.3s}
.count-sticker{width:72px;height:62px;background:var(--acid);border:var(--outline);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;transform:rotate(6deg);flex-shrink:0;margin:16px 0 0}.count-sticker strong{font:22px var(--heading)}.count-sticker small{font-size:9px;margin-top:4px}.score{border:var(--outline);border-radius:19px;background:var(--cream);box-shadow:4px 4px 0 var(--ink);position:relative;margin-top:24px;overflow:clip;background-image:radial-gradient(#b79b7233 .6px,transparent .7px);background-size:7px 7px}.score-track{display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;scrollbar-width:none;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch}.score-track::-webkit-scrollbar{display:none}.score-canvas{position:relative;width:100%;min-width:100%;flex:0 0 100%;container-type:inline-size;scroll-snap-align:start}.staff-lines{position:absolute;inset:0;width:100%;height:100%;fill:none}.staff-rule path{stroke:var(--ink);stroke-width:1.3;opacity:.5}.ledger-rule{stroke:var(--ink);stroke-width:1.7}.score-note{position:absolute;inset:0;pointer-events:none}.note-play{position:absolute;left:calc((var(--note-x) - 32.8) * 100cqw / 335);top:calc(var(--button-y) * 100cqw / 335);width:calc(98.4 * 100cqw / 335);height:calc(var(--button-height) * 100cqw / 335);border:0;background:none;padding:0;pointer-events:auto;z-index:2;border-radius:12px}.note-play svg{width:100%;height:calc(147.6 * 100cqw / 335);position:absolute;left:0;top:calc(var(--symbol-y) * 100cqw / 335);z-index:1;overflow:visible}.note-play:before{content:'';display:none;position:absolute;width:calc(53 * 100cqw / 335);height:calc(53 * 100cqw / 335);left:calc(6.3 * 100cqw / 335);top:calc((55.5 + var(--symbol-y)) * 100cqw / 335);border:2px solid var(--ink);border-radius:50%;background:var(--pink);box-shadow:3px 3px 0 var(--ink)}.is-previewing .note-play:before{display:block;animation:pulse .65s ease-in-out infinite}.preview-status{height:35px;display:flex;align-items:center;margin-top:14px;flex-shrink:0}.audio-preview-icon{display:flex;align-items:center;justify-content:center;gap:3px;width:29px;height:22px}.audio-preview-icon i{display:block;width:3px;height:10px;border-radius:2px;background:var(--ink);animation:audio-wave .55s ease-in-out infinite alternate}.audio-preview-icon i:nth-child(2){height:15px;animation-delay:-.18s}.audio-preview-icon i:nth-child(3){height:20px;animation-delay:-.35s}.audio-preview-icon i:nth-child(4){height:13px;animation-delay:-.12s}.audio-preview-icon i:nth-child(5){height:8px;animation-delay:-.28s}
.styles-view .page-title{color:var(--cream)}.style-list{display:grid;gap:13px;margin-top:28px}.style-card{border:var(--outline);border-radius:18px;background:var(--card-color);box-shadow:3px 3px 0 var(--ink);padding:15px 13px;display:flex;align-items:center;gap:13px;text-align:left;width:100%;min-height:91px}.style-card.selected{box-shadow:4px 4px 0 var(--ink);border-width:3px}.style-illustration{width:43px;height:49px;flex-shrink:0}.style-illustration svg{width:100%;height:100%}.style-copy{flex:1;min-width:0}.style-copy strong{font-size:18px}.style-meta{display:flex;gap:13px;font-size:10px;margin-top:10px;white-space:nowrap}.recommended{border:1px solid var(--ink);border-radius:99px;background:var(--cream);font-size:9px;padding:2px 5px;display:inline-block;margin-left:6px}.style-preview-control{width:29px;height:29px;border:1.7px solid var(--ink);border-radius:50%;display:grid;place-items:center;background:var(--cream);font-size:21px;flex-shrink:0}.tempo-control{display:flex;align-items:center;gap:9px;color:var(--cream);margin-top:22px;font-size:12px}.tempo-control label{margin-right:auto}.tempo-control button{width:44px;height:44px;border:2px solid var(--ink);border-radius:50%;background:var(--cream);font-size:22px}.tempo-control output{font:19px var(--heading);min-width:61px;text-align:center}
.record-heading{font:57px/.9 var(--heading);color:var(--acid);letter-spacing:-1px;margin-top:17px}.player-view>.page-title{font-size:25px;margin-top:14px}.track-meta{font-size:11px;margin-top:9px}.record-scene{position:relative;min-height:280px;max-height:370px;flex:1;margin:15px -7px 8px;display:grid;place-items:center}.record{width:257px;height:257px;border-radius:50%;position:relative;background:repeating-radial-gradient(circle,#242226 0,#242226 3px,#363238 4px,#242226 5px);border:3px solid #151417;box-shadow:6px 7px 0 #211f222e;display:grid;place-items:center;animation:record-spin 6s linear infinite;animation-play-state:paused}.record:after{content:'';position:absolute;width:5px;height:5px;border:2px solid var(--cream);background:var(--ink);border-radius:50%;left:calc(50% - 4px);top:calc(50% - 4px)}.record-label{width:110px;height:110px;background:var(--yellow);border:2px solid var(--ink);border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center}.record-label img{width:74px;height:66px}.record-label span{font:10px var(--heading);letter-spacing:.6px;margin-top:1px}.record-shine{position:absolute;inset:12px;border-radius:50%;background:conic-gradient(from 15deg,transparent 0deg,#ffffff1f 25deg,transparent 48deg,transparent 180deg,#ffffff17 208deg,transparent 235deg)}.cat-paw{position:absolute;width:107px;height:193px;right:-19px;top:calc(50% - 130px);transform-origin:88% 8%;transform:rotate(-26deg);transition:transform .45s;z-index:2;filter:drop-shadow(2px 3px 0 #211f2226)}.cat-paw img{width:100%;height:100%;display:block}.is-playing .record{animation-play-state:running}.is-playing .cat-paw{transform:rotate(0deg)}.player-slider{appearance:none;width:100%;height:6px;background:var(--cream);border:1.5px solid var(--ink);border-radius:99px;margin:12px 0 6px}.player-slider::-webkit-slider-thumb{appearance:none;width:15px;height:15px;background:var(--pink);border:2px solid var(--ink);border-radius:50%}.time-labels{display:flex;justify-content:space-between;font-size:10px}.player-controls{display:flex;align-items:center;justify-content:center;gap:25px;margin-top:20px;padding-right:69px}.icon-button{width:44px;height:44px;display:grid;place-items:center;flex-shrink:0;border:2px solid var(--ink);border-radius:50%;background:var(--cream);padding:0;font-size:24px}.player-controls>.icon-button{border:0;background:none}.play-main{width:64px;height:64px;border:var(--outline);border-radius:50%;background:var(--cream);box-shadow:3px 3px 0 var(--ink);font-size:24px}.player-view .text-button{width:100%;margin-top:10px}
.share-poster{background:var(--poster-color);border:var(--outline);border-radius:20px;box-shadow:4px 4px 0 var(--ink);padding:22px 20px 18px;margin-top:26px;overflow:hidden}.poster-label{font:14px var(--heading);letter-spacing:1px}.share-poster h2{font-size:27px;line-height:1.4;margin-top:15px;overflow-wrap:anywhere}.poster-bottom{border-top:2px solid var(--ink);padding-top:17px;display:flex;justify-content:space-between;gap:12px;font-size:12px}.poster-bottom strong{font:17px var(--heading)}
.toast{position:absolute;bottom:24px;left:18px;right:18px;border:2px solid var(--ink);border-radius:13px;background:var(--cream);padding:13px 15px;font-size:11px;line-height:1.6;box-shadow:3px 3px 0 var(--ink);z-index:20;overflow-wrap:anywhere}
@keyframes audio-wave{from{transform:scaleY(.35)}to{transform:scaleY(1)}}
@keyframes enter{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}@keyframes record-spin{to{transform:rotate(360deg)}}@keyframes conduct{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(4deg)}}@keyframes dot{0%,70%,100%{opacity:.3;transform:translateY(0)}35%{opacity:1;transform:translateY(-4px)}}@keyframes pulse{50%{box-shadow:1px 1px 0 var(--ink)}}
@media(max-width:720px){body{background:var(--purple)}.showcase{display:block;padding:0}.device{position:fixed;inset:0;width:100%;height:100%;max-width:none;border:0;border-radius:0;box-shadow:none}.app-header{padding:max(13px,env(safe-area-inset-top)) 24px 12px;height:auto;min-height:67px}.screen{padding:12px 25px max(22px,env(safe-area-inset-bottom))}.hero-art{min-height:245px;max-height:400px}.hero-art img{max-height:370px}.has-files .hero-art{min-height:210px;max-height:310px}.has-files .hero-art img{max-height:295px}.record-scene{min-height:285px;max-height:395px}}
@media(max-width:360px){.screen{padding-left:19px;padding-right:19px}.app-header{padding-left:18px;padding-right:18px}.app-wordmark{font-size:18px;gap:4px}.app-wordmark img{width:28px}.page-title{font-size:28px}.stepper{gap:5px}.stepper li{font-size:9px;gap:4px}.stepper span{width:20px;height:20px}.hero-art{min-height:215px}.hero-art:before{width:205px;height:205px}.style-card{gap:9px;padding:13px 10px;min-height:86px}.style-illustration{width:37px;height:43px}.style-meta{font-size:9px;gap:8px}.record{width:235px;height:235px}.cat-paw{right:-10px;width:97px}.record-scene{min-height:255px}.share-poster{padding:18px 14px}.share-poster h2{font-size:24px}.title-row{gap:7px}.wizard-actions>.secondary{width:92px}}
.tempo-control button{color:var(--ink)}
.record-scene{overflow:clip}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition:none!important}.is-playing .record{transform:rotate(15deg)}}

.low-material-toast{display:flex;align-items:center;gap:10px;border:2px solid var(--ink);border-radius:16px;background:var(--cream);box-shadow:3px 3px 0 var(--ink);padding:12px 11px;margin-top:15px;animation:enter .3s ease-out}.low-material-paw{width:34px;height:62px;transform:rotate(180deg);flex-shrink:0}.low-material-toast>div{min-width:0;flex:1}.low-material-toast strong{font-size:13px;white-space:nowrap}.low-material-toast p{font-size:10px;line-height:1.6;margin-top:5px}.add-meows{display:flex;align-items:center;gap:4px;min-height:44px;flex-shrink:0;border:1.7px solid var(--ink);border-radius:99px;background:var(--pink);padding:8px 10px;font-size:11px;font-weight:700;white-space:nowrap}.add-meows span{font-size:15px}
@media(max-width:360px){.low-material-toast{gap:7px;padding:11px 8px}.low-material-paw{width:28px;height:52px}.low-material-toast strong{font-size:12px}.low-material-toast p{font-size:9px}.add-meows{padding:8px;font-size:10px}}
.score-track.scrollable{cursor:grab;user-select:none}.score-track.is-dragging{cursor:grabbing;scroll-snap-type:none}.score-track.is-dragging button{cursor:grabbing}.score-track img,.score-track svg{-webkit-user-drag:none}

.style-preview-control{width:35px;height:35px;font-size:14px}.style-preview-control .audio-preview-icon{width:25px;height:19px;gap:2px}.style-preview-control .audio-preview-icon i{height:8px}.style-preview-control .audio-preview-icon i:nth-child(2){height:12px}.style-preview-control .audio-preview-icon i:nth-child(3){height:16px}.style-card.is-auditioning .style-preview-control{background:var(--pink)}
.share-name{display:flex;align-items:center;gap:14px;font-size:12px;margin-top:20px}.share-name input{flex:1;min-width:0;border:1.7px solid var(--ink);border-radius:9px;background:var(--cream);padding:11px;font-size:16px}.share-view .share-poster{margin-top:22px}.poster-art{position:relative;height:285px;margin:8px 0 16px;display:grid;place-items:center}.poster-art:before{content:'';position:absolute;width:235px;height:235px;border-radius:50%;border:var(--outline);background:var(--cream)}.poster-art img{height:285px;width:245px;position:relative}.poster-style{position:absolute;right:-5px;top:20px;padding:7px 12px;border:2px solid var(--ink);background:var(--pink);transform:rotate(8deg);font:17px var(--heading)}.share-actions{display:flex;gap:10px}.share-actions .button{font-size:14px;padding:12px 14px}.share-view>#preview-listener{align-self:center;margin-top:10px}
@media(max-width:360px){.poster-art{height:240px}.poster-art img{height:240px;width:210px}.poster-art:before{width:200px;height:200px}.poster-style{font-size:14px;padding:7px 9px}.share-name{margin-top:15px}}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.stepper li{justify-content:center}.review-view .title-row{justify-content:flex-end}.review-view .count-sticker{margin-top:12px;width:66px;height:52px}.review-view .score{margin-top:18px}
.header-back{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;background:none}.header-back svg{display:block;width:27px;height:27px;fill:none;stroke:var(--ink);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.volume-controls{display:grid;gap:4px;margin-top:8px;color:var(--cream)}.volume-row{display:flex;align-items:center;gap:12px;min-height:44px}.volume-row label{width:42px;font-size:12px;flex-shrink:0}.volume-row input{appearance:none;min-width:0;width:100%;height:6px;border:1.5px solid var(--ink);border-radius:99px;background:var(--cream);accent-color:var(--pink);margin:0;cursor:pointer}.volume-row input::-webkit-slider-thumb{appearance:none;width:17px;height:17px;border:2px solid var(--ink);border-radius:50%;background:var(--pink)}.volume-row input::-moz-range-thumb{width:14px;height:14px;border:2px solid var(--ink);border-radius:50%;background:var(--pink)}.volume-row output{min-width:40px;font:18px var(--heading);text-align:right;font-variant-numeric:tabular-nums}
.player-mode .app-header{justify-content:flex-start}.player-view .record-heading{font-size:61px;line-height:1.08;margin-top:16px;letter-spacing:-1.7px;overflow-wrap:anywhere}.player-controls{display:grid;grid-template-columns:44px 64px 44px;justify-content:center;align-items:center;gap:26px;padding:0;margin-top:23px}.play-main{display:grid;place-items:center;padding:0;line-height:1}.play-main svg{display:block;width:27px;height:27px;fill:var(--ink)}.player-controls>.icon-button{display:grid;place-items:center;padding:0}.player-controls>.icon-button svg{display:block;width:25px;height:25px}.player-controls .share-control{border:1.8px solid var(--ink);background:var(--cream)}.player-view .bottom-actions{padding-top:16px}.player-view .text-button{margin-top:0}.player-mode .record-scene{max-height:none;min-height:340px}
.intro-view{padding-top:26px;align-items:center}.intro-title{font:86px/.95 var(--heading);letter-spacing:0;color:var(--acid);width:100%}.intro-tagline{font:58px/1.22 var(--heading);letter-spacing:0;color:#fff;width:100%;margin:30px 0 0;white-space:pre-line}.intro-view .button{flex-shrink:0;margin-top:auto;justify-content:center;gap:8px;text-transform:uppercase;letter-spacing:2px}
.device[data-theme=dark] .intro-view .button.primary{background:#F6BBB3;color:var(--ink);border-color:var(--ink);box-shadow:4px 4px 0 var(--ink)}
@media(max-width:360px){.player-view .record-heading{font-size:53px}.player-mode .record-scene{min-height:300px}.intro-title{font-size:78px}.volume-row{gap:9px}}
.volume-row input{height:44px;background:transparent;border:0;border-radius:0}.volume-row input::-webkit-slider-runnable-track{height:6px;border:1.5px solid var(--ink);border-radius:99px;background:var(--cream)}.volume-row input::-webkit-slider-thumb{margin-top:-7px}.volume-row input::-moz-range-track{height:4px;border:1.5px solid var(--ink);border-radius:99px;background:var(--cream)}

.stepper li{min-height:35px;padding-bottom:0}

.wizard-progress{flex-shrink:0;padding:0 20px 12px;margin-top:-3px}.wizard-progress .stepper{height:4px;margin:0}.wizard-progress .stepper li{height:4px;min-height:4px;padding:0}.wizard-header .header-title,.share-header .header-title{font:900 20px var(--body);letter-spacing:-.5px}.app-wordmark{gap:8px}.header-home{display:grid;place-items:center;width:36px;height:36px;padding:0;border:1.7px solid var(--ink);border-radius:50%;background:var(--cream);flex-shrink:0}.header-home svg{width:19px;height:19px;display:block;fill:none;stroke:var(--ink);stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.share-header{justify-content:flex-start}.share-header .header-back{width:32px;height:32px}.share-header .header-title{margin:0}.share-view .share-name{margin-top:4px}
.upload-prompt{font-size:13px;line-height:1.6;flex-shrink:0}
.upload-view{display:grid;grid-template-rows:auto minmax(243px,1fr) 86px 80px;animation:none}
.upload-view .hero-art{height:calc(100% - 18px);min-height:0;max-height:365px;align-self:end;margin:0 -8px 18px}
.upload-view .hero-art img{max-height:360px}.upload-view .hero-art:before{width:225px;height:225px}
.upload-panel{height:86px;background:var(--cream);border:var(--outline);border-radius:18px;box-shadow:3px 3px 0 var(--ink);overflow:hidden}
.upload-panel .upload-area{height:100%;min-height:0;border:0;border-radius:0;box-shadow:none;background:transparent}
.upload-actions .wizard-actions{margin-top:0;padding-top:24px}
.upload-header{display:flex;align-items:center;height:100%}.upload-panel .upload-header .upload-area{flex:1;min-width:0;height:100%;padding-right:4px}
.files-button{width:36px;height:32px;flex-shrink:0;margin-right:12px;padding:0;display:grid;place-items:center;border:0;border-radius:8px;background:transparent}.files-button svg{width:23px;height:23px}.files-button:hover{background:#211f2210}
.file-manager{position:fixed;inset:auto;margin:0;padding:14px;border:var(--outline);border-radius:18px;background:var(--cream);color:var(--ink);max-width:none;max-height:none;box-shadow:4px 4px 0 var(--ink);overflow:hidden;transform-origin:bottom center}
.file-manager[open]{display:flex;flex-direction:column;animation:file-unfold .18s ease-out}.file-manager::backdrop{background:#211f2238}
.file-manager-header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-shrink:0;margin-bottom:12px}.file-manager-header h2{font-size:16px;font-weight:900}.file-manager-close{display:grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:50%;background:transparent}.file-manager-close svg{width:21px;height:21px}
.file-manager-list{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;display:flex;flex-direction:column;gap:8px;padding-bottom:4px}
.file-manager-row{display:flex;align-items:center;gap:8px;min-height:44px;flex-shrink:0;padding:4px 5px 4px 14px;border-radius:20px;background:var(--yellow)}.file-manager-row>span{flex:1;min-width:0;overflow-wrap:anywhere;font-size:13px;line-height:1.5}.file-manager-row button{display:grid;place-items:center;width:36px;height:36px;padding:0;flex-shrink:0;border:0;border-radius:50%;background:transparent;font-size:21px}
.file-manager-empty{margin:auto;font-size:13px;color:#625c62}
@keyframes file-unfold{from{opacity:0;transform:translateY(8px) scaleY(.96)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.file-manager[open]{animation:none}}
@media(max-width:720px){.upload-view{grid-template-rows:auto minmax(263px,1fr) 86px 80px}.upload-view .hero-art{max-height:400px}.upload-view .hero-art img{max-height:370px}}
@media(max-width:720px){.wizard-progress{padding-left:24px;padding-right:24px}}@media(max-width:360px){.wizard-progress{padding-left:18px;padding-right:18px}.wizard-header .header-title{font-size:18px}}

```

---

## ui.js

```javascript
/* Visual and interaction layer. Data, audio and network requests belong to the host app. */
(() => {
'use strict';
const app=document.getElementById('app'),screen=document.getElementById('screen'),fileManager=document.getElementById('file-manager');
if(!app||!screen||!fileManager)throw new Error('Missing MEOW MUSIC page shell');
const state={view:'intro',files:[],clips:[],style:'jazz',tempoOffset:0,accompanimentVolume:60,voiceVolume:100,playing:false,elapsed:0,duration:0,busy:false,previewing:null,previewingStyle:null,analyzed:false,checking:false,work:null,catName:'钞钞',scoreBpm:100,loadKind:'analyze',loadStage:0};
let actionHandler=null,toastTimer,fileSequence=0;
const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(value))?Number(value):min));
const getStyle=id=>styles.find(s=>s.id===id)||styles[0],currentStyle=()=>getStyle(state.style);
function settings(){return {style:state.style,tempoOffset:state.tempoOffset,accompanimentVolume:state.accompanimentVolume,voiceVolume:state.voiceVolume};}
function emit(type,payload={}){
 try{const result=actionHandler?.({type,...payload});if(result?.catch)result.catch(()=>toast('操作未完成，请重试'));}
 catch{toast('操作未完成，请重试');}
}
function toast(message){clearTimeout(toastTimer);const el=document.getElementById('toast');el.textContent=message;el.hidden=false;toastTimer=setTimeout(()=>el.hidden=true,3000);}
function clearToast(){clearTimeout(toastTimer);document.getElementById('toast').hidden=true;}
function stopPlayback(){if(state.playing)emit('pause');state.playing=false;}
function stopPreview(){if(state.previewing)emit('stop-preview');state.previewing=null;}
function stopStylePreview(){if(state.previewingStyle)emit('stop-style-preview');state.previewingStyle=null;}
function recommendations(){return styles;}
function formatTime(value){const seconds=Math.max(0,Math.floor(Number(value)||0));return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');}

let styles=[
 {id:'folk',name:'民谣',en:'FOLK',bpm:92,icon:'guitar',color:'#ffda85'},
 {id:'lofi',name:'Lo-fi',en:'LO-FI',bpm:72,icon:'cup',color:'#9290c4'},
 {id:'rnb',name:'R&B',en:'R&B',bpm:86,icon:'record',color:'#f6c2b7'},
 {id:'jazz',name:'爵士',en:'JAZZ',bpm:108,icon:'sax',color:'#f5ee43'},
 {id:'classical',name:'古典',en:'CLASSICAL',bpm:84,icon:'note',color:'#fff5de'},
 {id:'march',name:'进行曲',en:'MARCH',bpm:120,icon:'drum',color:'#d44c43'}
];

const uploadIcon='<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 23V6m-6 6l6-6 6 6M5 23v7h26v-7"/></svg>';
const playIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5L20 12L8 19Z"/></svg>';
const pauseIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
const shareIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8.5 10.5 7-4m-7 7 7 4"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/></svg>';

function styleIcon(type){
 const paths={sax:'<path d="M33 8v22c0 14-24 18-24 5 0-8 12-8 12-1m12-8h8m-8-9h8m-8-9h8"/><path d="M25 5h14v6H25z" fill="#211f22"/>',note:'<path d="M21 40V11l22-6v30"/><ellipse cx="13" cy="42" rx="9" ry="6" fill="#211f22"/><ellipse cx="35" cy="36" rx="9" ry="6" fill="#211f22"/>',guitar:'<path d="M27 20L41 5l5 5-15 17c8 9 4 20-8 22-9 2-20-7-18-16 1-9 8-16 16-9z" fill="#fff5de"/><circle cx="22" cy="33" r="5" fill="#211f22"/><path d="M18 37l22-26"/>',cup:'<path d="M10 23h26v12c0 15-26 15-26 0z" fill="#fff5de"/><path d="M36 25h5c12 0 8 15-5 13M5 49h35M15 16c-7-6 7-7 0-13m13 13c-7-6 7-7 0-13"/>',record:'<circle cx="26" cy="28" r="22"/><circle cx="26" cy="28" r="12"/><circle cx="26" cy="28" r="3" fill="#211f22"/><path d="M9 19l5-7m24 30l5-7"/>',drum:'<ellipse cx="26" cy="22" rx="20" ry="8" fill="#fff5de"/><path d="M6 22v20c0 11 40 11 40 0V22M7 28l13 19 11-19 14 18M8 3l29 12M43 3L16 15"/>'};
 return '<svg viewBox="0 0 52 55" fill="none" stroke="#211f22" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[type]||paths.note)+'</svg>';
}

function stepper(step){return '<ol class="stepper" aria-label="制作进度">'+['选择素材','挑选音效','选择风格'].map((n,i)=>'<li class="'+(i+1===step?'current':i+1<step?'complete':'')+'" aria-label="步骤 '+(i+1)+'：'+n+'" '+(i+1===step?'aria-current="step"':'')+'></li>').join('')+'</ol>';}

function wizardActions(previous,id,label,disabled){return '<div class="wizard-actions bottom-actions">'+(previous?'<button class="button secondary" data-go="'+previous+'">上一步</button>':'')+'<button class="button primary" id="'+id+'" '+(disabled?'disabled':'')+'>'+label+' <span>↗</span></button></div>';}

function render(view,options={}){
 if(state.busy&&view!=='loading'&&!options.force)return;
 stopPlayback();stopPreview();stopStylePreview();clearToast();state.view=view;
 const playerMode=['player','listener'].includes(view);app.classList.toggle('player-mode',playerMode);document.querySelector('.app-header').hidden=view==='intro';document.querySelector('.app-wordmark').hidden=playerMode||view==='share';document.getElementById('share-header-title').hidden=view!=='share';const headerBack=document.getElementById('header-back');headerBack.hidden=!playerMode&&view!=='share';headerBack.setAttribute('aria-label',view==='listener'?'返回分享作品':view==='share'?'返回播放':'返回曲风选择');
 const wizardStep=({upload:1,review:2,styles:3})[view];const headerTitle=document.getElementById('header-title');headerTitle.textContent=({upload:'选择素材',review:'挑选音效',styles:'选择风格',share:'分享作品'})[view]||'MEOW MUSIC';document.querySelector('.app-header').classList.toggle('wizard-header',Boolean(wizardStep));document.querySelector('.app-header').classList.toggle('share-header',view==='share');const progress=document.getElementById('wizard-progress');progress.hidden=!wizardStep;progress.innerHTML=wizardStep?stepper(wizardStep):'';const homeButton=document.getElementById('home-button');homeButton.hidden=playerMode||view==='intro'||view==='loading'||view==='share';homeButton.disabled=state.busy||state.checking;
 app.dataset.theme=({intro:'dark',upload:'purple',loading:'yellow',review:'yellow',styles:'red',player:'purple',listener:'red',share:'yellow'})[view]||'purple';
 const renderers={intro:introView,upload:uploadView,loading:loadingView,review:reviewView,styles:stylesView,player:()=>playerView(false),listener:()=>playerView(true),share:shareView};
 screen.innerHTML=(renderers[view]||uploadView)();screen.scrollTop=0;wireView();if(view!=='upload')closeFileManager();else if(fileManager.open)refreshFileManager();
 // DriftWall: show on intro, hide elsewhere
 const driftbg=document.getElementById('driftbg');if(driftbg)driftbg.style.display=view==='intro'?'':'none';
 // ScrambledText on intro copy
 if(view==='intro')setTimeout(()=>{const c=screen.querySelector('.intro-tagline');if(c&&!c._sc){c._sc=true;new ScrambledText(c,{scrambleChars:'.:',duration:1.2,speed:0.5,trail:0.6,radius:80,intro:true,clickBurst:true});}},100);
 if(!options.keepUrl){const next=new URL(location.href);next.hash=view;history.replaceState({view},'',next);}
}

function introView(){return '<section class="view intro-view"><h1 class="intro-title">MEOW<br>MUSIC.</h1><p class="intro-tagline">跟随本喵\n一起成为\n音乐家吧</p><button class="button primary" id="get-started">GET STARTED <span>↗</span></button></section>';}

function uploadView(){
 const hasFiles=state.files.length>0;
 return '<section class="view upload-view '+(hasFiles?'has-files':'')+'"><h1 class="sr-only">选择素材</h1><p class="upload-prompt">请选择一段或几段含有猫咪叫声的素材</p><div class="hero-art"><img src="assets/chaochao-conductor.svg" alt="钞钞，暹罗猫小指挥家"></div><input id="file-input" type="file" accept=".mp3,.wav,.m4a,.mp4,.mov" multiple hidden><div class="upload-panel"><div class="upload-header"><button class="upload-area" id="choose-files" '+(state.checking?'disabled':'')+'>'+uploadIcon+'<div><strong>'+(state.checking?'检查文件…':hasFiles?'添加素材':'选择音频 / 视频')+'</strong>'+(!hasFiles?'<small>MP3 · WAV · M4A · MP4 · MOV</small>':'')+'</div></button><button class="files-button" id="open-file-manager" aria-label="查看已上传文件" aria-haspopup="dialog" '+(state.checking?'disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h8l5 5v13H7zM15 3v5h5M4 7v14M10 12h7M10 16h7"/></svg></button></div></div><div class="upload-actions">'+(hasFiles?wizardActions(null,'start-analysis','下一步',state.checking):'')+'</div></section>';
}

function loadingView(){const composing=state.loadKind==='compose';return '<section class="view loading-view"><h1 class="page-title">'+(composing?'生成中':'分析中')+'</h1><div class="loading-art"><img src="assets/chaochao-conductor.svg" alt="钞钞"></div><div class="loading-stages">'+(composing?['编曲','伴奏','合成']:['读取音轨','识别猫叫','提取音高']).map((n,i)=>'<span data-load-stage="'+i+'" class="'+(i<state.loadStage?'done':i===state.loadStage?'active':'')+'">'+n+'</span>').join('')+'</div><div class="progress-dots" aria-hidden="true"><i></i><i></i><i></i></div></section>';}

function staffPitch(midi){const pc=((midi%12)+12)%12,degrees=[0,0,1,1,2,3,3,4,4,5,5,6];return {degree:(Math.floor(midi/12)-1)*7+degrees[pc],sharp:[1,3,6,8,10].includes(pc)};}

function noteDuration(clip){const beats=Number.isFinite(clip.beats)&&clip.beats>0?clip.beats:clip.length*state.scoreBpm/60,types=[['sixteenth',.25],['eighth',.5],['quarter',1],['dotted-quarter',1.5],['half',2],['dotted-half',3],['whole',4]];return types.reduce((a,b)=>Math.abs(b[1]-beats)<Math.abs(a[1]-beats)?b:a)[0];}

function notePosition(c,i){const row=Math.floor(i/3),middle=121+160*row,pitch=staffPitch(c.pitch),y=middle-(pitch.degree-34)*9,family=noteDuration(c);return {row,x:82+98*(i%3),y,middle,sharp:pitch.sharp,asset:'note-'+family+(family==='whole'?'':y<=middle?'-down':'-up')};}

function scorePage(clips,pageIndex){
 const height=345;let lines='',ledger='';
 for(let row=0;row<2;row++){const top=85+row*160;for(let l=0;l<5;l++)lines+='<path d="M15 '+(top+l*18)+'h305"/>';lines+='<path d="M320 '+top+'v72"/><use href="#mark-treble-clef" x="12" y="'+(top-6)+'" width="34" height="92"/>';}
 const notes=clips.map((c,i)=>{
  const p=notePosition(c,i),top=p.middle-36,bottom=p.middle+36,playing=state.previewing===c.id;
  if(p.y<top-9)for(let y=top-18;y>=p.y;y-=18)ledger+='<path d="M'+(p.x-20)+' '+y+'h40"/>';
  if(p.y>bottom+9)for(let y=bottom+18;y<=p.y;y+=18)ledger+='<path d="M'+(p.x-20)+' '+y+'h40"/>';
  const onLine=(p.middle-p.y)%18===0,buttonY=Math.max(0,p.y-82),symbolY=Math.min(0,p.y-82);
  return '<div class="score-note '+(playing?'is-previewing':'')+'" data-clip="'+escapeHtml(c.id)+'" style="--note-x:'+p.x+';--note-y:'+p.y+';--button-y:'+buttonY+';--symbol-y:'+symbolY+';--button-height:'+Math.max(44,Math.min(147.6,height-buttonY))+'"><button class="note-play" data-play-clip="'+escapeHtml(c.id)+'" data-pitch="'+c.pitch+'" data-asset="'+p.asset+'" aria-label="试听猫叫 '+(pageIndex*6+i+1)+'" aria-pressed="'+playing+'"><svg viewBox="0 0 120 180" aria-hidden="true" style="--dot-offset:'+(onLine?-11:0)+'px"><use href="#'+p.asset+'" width="120" height="180"/>'+(p.sharp?'<use href="#mark-sharp" x="-14" y="80" width="28" height="42"/>':'')+'</svg></button></div>';
 }).join('');
 return '<div class="score-canvas" style="aspect-ratio:335 / 345"><svg class="staff-lines" viewBox="0 0 335 345" aria-hidden="true"><g class="staff-rule">'+lines+'</g><g class="ledger-rule">'+ledger+'</g></svg>'+notes+'</div>';
}

function scoreMarkup(){
 const pages=[];for(let i=0;i<Math.max(1,Math.ceil(state.clips.length/6));i++)pages.push(scorePage(state.clips.slice(i*6,i*6+6),i));
 return '<div class="score" aria-label="猫叫五线谱"><div class="score-track '+(pages.length>1?'scrollable':'')+'" tabindex="0" aria-label="'+(pages.length>1?'左右滑动查看猫叫音符':'猫叫音符')+'">'+pages.join('')+'</div></div>';
}

function lowMaterialHint(count){return count>0&&count<4?'<aside class="low-material-toast" role="status"><img class="low-material-paw" src="assets/chaochao-paw.svg" alt=""><div><strong>建议你多加几段</strong><p>猫叫较少，成曲效果可能受限</p></div><button id="add-meows" class="add-meows">补充猫叫 <span>＋</span></button></aside>':'';}

function reviewView(){const count=state.clips.length;return '<section class="view review-view">'+'<div class="title-row"><h1 class="sr-only">挑选音效</h1><div class="count-sticker"><strong id="kept-count">'+count+'</strong><small>声猫叫</small></div></div>'+scoreMarkup()+'<div class="preview-status" id="preview-status" role="status"></div>'+lowMaterialHint(count)+wizardActions('upload','choose-style','下一步',!count)+'</section>';}

function stylesView(){const recommended=recommendations();if(!recommended.some(s=>s.id===state.style))state.style=recommended[0].id;return '<section class="view styles-view">'+'<h1 class="sr-only">选择风格</h1><div class="style-list">'+recommended.map((s,i)=>'<button class="style-card '+(s.id===state.style?'selected':'')+'" style="--card-color:'+escapeHtml(s.color)+'" data-style="'+escapeHtml(s.id)+'" aria-label="试听'+escapeHtml(s.name)+'曲风" aria-pressed="'+(s.id===state.style)+'"><div class="style-illustration">'+styleIcon(s.icon)+'</div><div class="style-copy"><strong>'+escapeHtml(s.name)+'</strong>'+(s.recommended?'<span class="recommended">推荐</span>':'')+'<div class="style-meta"><span>'+Math.max(50,Math.min(180,s.bpm+state.tempoOffset))+' BPM</span>'+(Number.isFinite(s.fit)?'<span>适配度 '+s.fit+'%</span>':'')+'</div></div><span class="style-preview-control" aria-hidden="true">▶</span></button>').join('')+'</div><div class="tempo-control"><label>速度</label><button id="tempo-down" aria-label="减慢五拍" '+(state.tempoOffset<=-20?'disabled':'')+'>−</button><output>'+((state.tempoOffset>0?'+':'')+state.tempoOffset)+' BPM</output><button id="tempo-up" aria-label="加快五拍" '+(state.tempoOffset>=20?'disabled':'')+'>＋</button></div>'+volumeControls()+wizardActions('review','generate-selected','生成',!state.clips.some(c=>!c.removed))+'</section>';}

function volumeControls(){return '<div class="volume-controls">'+[['accompaniment','伴奏',state.accompanimentVolume],['voice','声音',state.voiceVolume]].map(([id,label,value])=>'<div class="volume-row"><label for="'+id+'-volume">'+label+'</label><input id="'+id+'-volume" type="range" min="0" max="100" step="5" value="'+value+'" aria-label="'+label+'音量"><output id="'+id+'-level" for="'+id+'-volume">'+value+'%</output></div>').join('')+'</div>';}

function genreTitle(s){return escapeHtml(s.en)+' MEOW!';}

function recordMarkup(){return '<div class="record-scene"><div class="record"><div class="record-shine"></div><div class="record-label"><img src="assets/chaochao-face.svg" alt="钞钞唱片标签"><span>MEOW MUSIC</span></div></div><div class="cat-paw" aria-hidden="true"><img src="assets/chaochao-paw.svg" alt=""></div></div>';}

function playerView(listener){const b=state.work,s=getStyle(b?.style||state.style);return '<section class="view player-view '+(listener?'listener-view':'')+'"><h1 class="record-heading">'+genreTitle(s)+'</h1>'+recordMarkup()+'<input class="player-slider" type="range" id="scrubber" min="0" max="'+state.duration+'" value="0" step=".1" aria-label="播放进度"><div class="time-labels"><span id="elapsed-time">'+formatTime(state.elapsed)+'</span><span id="duration-time">'+formatTime(state.duration)+'</span></div><div class="player-controls"><button class="icon-button" id="restart-track" aria-label="从头播放"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9a8 8 0 1 1 0 6M4 4v5h5"/></svg></button><button class="play-main" id="play-main" aria-label="播放">'+playIcon+'</button><button class="icon-button share-control" id="open-share" aria-label="分享作品">'+shareIcon+'</button></div><div class="bottom-actions">'+(listener?'<button class="button primary" id="make-my-song">为我的猫制作 <span>↗</span></button>':'<button class="text-button" id="regenerate">重新生成</button>')+'</div></section>';}

function shareView(){const b=state.work,s=getStyle(b?.style||state.style),name=b?.name||state.catName;return '<section class="view share-view"><label class="share-name">小猫名字<input id="share-cat-name" maxlength="12" value="'+escapeHtml(name)+'" autocomplete="off"></label><div class="share-poster" id="share-poster" style="--poster-color:'+escapeHtml(s.color)+'"><span class="poster-label">MEOW MUSIC</span><h2 id="poster-title">'+escapeHtml(name)+'的<br>'+escapeHtml(s.name)+'小曲</h2><div class="poster-art"><img src="assets/chaochao-conductor.svg" alt="钞钞小指挥家"><span class="poster-style">'+escapeHtml(s.en)+'</span></div><div class="poster-bottom"><strong>'+escapeHtml(s.name)+'</strong><span>'+escapeHtml(b?.bpm??currentStyle().bpm)+' BPM</span></div></div><div class="share-actions bottom-actions"><button class="button primary" id="share-song">分享 <span>↗</span></button><button class="button secondary" id="save-poster">保存卡片 <span>↓</span></button></div></section>';}

function wireScoreDragging(){
 const track=document.querySelector('.score-track.scrollable');if(!track)return;let start,dragging=false,suppressClick=false;
 track.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse'||e.button!==0)return;start={x:e.clientX,y:e.clientY,left:track.scrollLeft,id:e.pointerId};});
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

async function shareBlob(){
 const b=state.work,s=getStyle(b.style),canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1440;const ctx=canvas.getContext('2d'),image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src='assets/chaochao-conductor.svg';});
 ctx.fillStyle=s.color;ctx.fillRect(0,0,1080,1440);ctx.strokeStyle='#211f22';ctx.lineWidth=9;ctx.strokeRect(28,28,1024,1384);ctx.fillStyle='#211f22';ctx.font='42px Impact,Arial';ctx.fillText('MEOW MUSIC',75,115);ctx.font='bold 66px "PingFang SC",sans-serif';ctx.fillText(b.name+'的',75,220,920);ctx.fillText(s.name+'小曲',75,307,920);
 ctx.fillStyle='#fff5de';ctx.beginPath();ctx.arc(540,737,310,0,Math.PI*2);ctx.fill();ctx.stroke();const artHeight=770,artWidth=artHeight*image.naturalWidth/image.naturalHeight;ctx.drawImage(image,(1080-artWidth)/2,350,artWidth,artHeight);
 ctx.save();ctx.translate(840,433);ctx.rotate(.12);ctx.fillStyle='#f6c2b7';ctx.fillRect(-100,-40,200,80);ctx.strokeRect(-100,-40,200,80);ctx.fillStyle='#211f22';ctx.font='38px Impact,Arial';ctx.textAlign='center';ctx.fillText(s.en,0,13,180);ctx.restore();
 ctx.beginPath();ctx.moveTo(75,1205);ctx.lineTo(1005,1205);ctx.stroke();ctx.fillStyle='#211f22';ctx.font='bold 44px "PingFang SC",sans-serif';ctx.fillText(s.name,75,1310);ctx.font='38px Impact,Arial';ctx.textAlign='right';ctx.fillText(b.bpm+' BPM',1005,1310);
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob)throw new Error('Export unavailable');return blob;
}

function downloadBlob(blob,filename){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}

function fileManagerMarkup(){
 return '<div class="file-manager-header"><h2 id="file-manager-title">已上传素材</h2><button class="file-manager-close" data-close-file-manager aria-label="收起文件列表"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><div class="file-manager-list" role="list">'+(state.files.length?state.files.map((f,i)=>'<div class="file-manager-row" role="listitem"><span>'+escapeHtml(f.name)+'</span><button data-delete-upload="'+i+'" aria-label="删除 '+escapeHtml(f.name)+'">×</button></div>').join(''):'<p class="file-manager-empty">暂无素材</p>')+'</div>';
}

function positionFileManager(){
 const panel=document.querySelector('.upload-panel');if(!panel)return;
 const card=panel.getBoundingClientRect(),device=app.getBoundingClientRect();
 const topLimit=Math.max(12,device.top+100),bottom=Math.min(card.top-10,window.innerHeight-12);
 const height=Math.min(360,Math.max(154,72+state.files.length*52),Math.max(120,bottom-topLimit));
 fileManager.style.width=Math.min(card.width,window.innerWidth-24)+'px';
 fileManager.style.left=Math.max(12,Math.min(card.left,window.innerWidth-card.width-12))+'px';
 fileManager.style.top=Math.max(12,bottom-height)+'px';fileManager.style.height=height+'px';
}

function refreshFileManager(){fileManager.innerHTML=fileManagerMarkup();positionFileManager();}

function openFileManager(){
 if(state.checking)return;refreshFileManager();if(!fileManager.open)fileManager.showModal();
 fileManager.querySelector('[data-close-file-manager]').focus({preventScroll:true});
}

function closeFileManager(){if(fileManager.open)fileManager.close();}

function addFiles(files){
 if(state.checking||state.busy)return;
 const added=[];
 for(const file of files){
  if(state.files.some(f=>f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified))continue;
  const entry={id:'upload-'+(++fileSequence),name:file.name,size:file.size,lastModified:file.lastModified,file};state.files.push(entry);added.push(entry);
 }
 if(!added.length)return;state.clips=[];state.analyzed=false;render('upload');
 emit('files-change',{files:state.files.slice(),added,removed:[]});
}
function removeUploadedFile(index){
 if(state.checking||state.busy||index<0||index>=state.files.length)return;
 const scroll=fileManager.querySelector('.file-manager-list')?.scrollTop||0;
 const removed=state.files.splice(index,1);state.clips=[];state.analyzed=false;render('upload');
 if(fileManager.open){
  fileManager.querySelector('.file-manager-list').scrollTop=scroll;
  const controls=fileManager.querySelectorAll('[data-delete-upload]');
  (controls[Math.min(index,controls.length-1)]||fileManager.querySelector('[data-close-file-manager]')).focus({preventScroll:true});
 }
 emit('files-change',{files:state.files.slice(),added:[],removed});
}
function updateClipPreview(){
 document.querySelectorAll('.score-note').forEach(el=>{const active=el.dataset.clip===state.previewing;el.classList.toggle('is-previewing',active);el.querySelector('.note-play').setAttribute('aria-pressed',String(active));});
 const status=document.getElementById('preview-status');
 if(status)status.innerHTML=state.previewing?'<span class="audio-preview-icon" role="img" aria-label="正在试听"><i></i><i></i><i></i><i></i><i></i></span>':'';
}
function updateStyleCards(){
 document.querySelectorAll('[data-style]').forEach(button=>{
  const id=button.dataset.style,playing=state.previewingStyle===id;button.classList.toggle('selected',state.style===id);button.classList.toggle('is-auditioning',playing);button.setAttribute('aria-pressed',String(state.style===id));
  button.setAttribute('aria-label',(playing?'停止试听':'试听')+getStyle(id).name+'曲风');
  button.querySelector('.style-preview-control').innerHTML=playing?'<span class="audio-preview-icon"><i></i><i></i><i></i><i></i><i></i></span>':'▶';
 });
}
function updatePlayer(){
 const view=screen.querySelector('.player-view');if(!view)return;view.classList.toggle('is-playing',state.playing);
 const play=document.getElementById('play-main');play.innerHTML=state.playing?pauseIcon:playIcon;play.setAttribute('aria-label',state.playing?'暂停':'播放');
 const scrubber=document.getElementById('scrubber');scrubber.max=state.duration;scrubber.value=state.elapsed;
 document.getElementById('elapsed-time').textContent=formatTime(state.elapsed);document.getElementById('duration-time').textContent=formatTime(state.duration);
}
function wireView(){
 wireScoreDragging();
 document.getElementById('get-started')?.addEventListener('click',()=>render('upload'));
 document.querySelectorAll('[data-go]').forEach(button=>button.addEventListener('click',()=>show(button.dataset.go)));
 document.getElementById('add-meows')?.addEventListener('click',()=>show('upload'));
 document.getElementById('choose-files')?.addEventListener('click',()=>document.getElementById('file-input').click());
 document.getElementById('file-input')?.addEventListener('change',e=>addFiles(Array.from(e.target.files)));
 document.getElementById('open-file-manager')?.addEventListener('click',openFileManager);
 document.getElementById('start-analysis')?.addEventListener('click',()=>{if(!state.files.length||state.checking)return;if(state.analyzed)show('review');else emit('analyze',{files:state.files.slice()});});
 document.querySelectorAll('[data-play-clip]').forEach(button=>button.addEventListener('click',()=>{
  const clip=state.clips.find(c=>c.id===button.dataset.playClip);if(!clip)return;
  emit(state.previewing===clip.id?'stop-preview':'preview-clip',{clip});
 }));
 document.getElementById('choose-style')?.addEventListener('click',()=>show('styles'));
 document.querySelectorAll('[data-style]').forEach(button=>button.addEventListener('click',()=>{
  const id=button.dataset.style,wasPlaying=state.previewingStyle===id;stopStylePreview();state.style=id;updateStyleCards();emit('settings-change',settings());if(!wasPlaying)emit('preview-style',{...settings(),style:getStyle(id)});
 }));
 document.getElementById('generate-selected')?.addEventListener('click',()=>{if(!state.clips.length)return;stopStylePreview();emit('generate',{...settings(),clips:state.clips.slice(),files:state.files.slice()});});
 for(const [id,delta] of [['tempo-down',-5],['tempo-up',5]])document.getElementById(id)?.addEventListener('click',()=>{state.tempoOffset=clamp(state.tempoOffset+delta,-20,20);render('styles');emit('settings-change',settings());});
 for(const [id,key] of [['accompaniment','accompanimentVolume'],['voice','voiceVolume']])document.getElementById(id+'-volume')?.addEventListener('input',e=>{state[key]=Number(e.target.value);document.getElementById(id+'-level').textContent=state[key]+'%';emit('settings-change',settings());});
 document.getElementById('play-main')?.addEventListener('click',()=>emit(state.playing?'pause':'play',{work:state.work}));
 document.getElementById('restart-track')?.addEventListener('click',()=>emit('restart',{time:0,work:state.work}));
 document.getElementById('scrubber')?.addEventListener('input',e=>emit('seek',{time:Number(e.target.value),work:state.work}));
 document.getElementById('regenerate')?.addEventListener('click',()=>show('styles'));
 document.getElementById('open-share')?.addEventListener('click',()=>show('share'));
 document.getElementById('make-my-song')?.addEventListener('click',()=>show('upload'));
 document.getElementById('share-cat-name')?.addEventListener('input',e=>{
  state.catName=e.target.value.trim()||'小猫';state.work={...state.work,name:state.catName};
  document.getElementById('poster-title').innerHTML=escapeHtml(state.catName)+'的<br>'+escapeHtml(getStyle(state.work.style).name)+'小曲';emit('name-change',{name:state.catName,work:{...state.work}});
 });
 document.getElementById('save-poster')?.addEventListener('click',async()=>{
  const button=document.getElementById('save-poster');button.disabled=true;
  try{downloadBlob(await shareBlob(),'meow-music-'+state.work.style+'-card.png');}catch{toast('保存未完成，请重试');}finally{button.disabled=false;}
 });
 document.getElementById('share-song')?.addEventListener('click',()=>emit('share',{work:{...state.work}}));
}
const routes=['intro','upload','review','styles','player','listener','share'];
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
 if(patch.style!==undefined)state.style=String(patch.style);
 if(!styles.some(s=>s.id===state.style))state.style=styles[0].id;
 if(patch.catName!==undefined)state.catName=String(patch.catName).slice(0,12)||'小猫';
 if(patch.tempoOffset!==undefined)state.tempoOffset=clamp(patch.tempoOffset,-20,20);
 if(patch.accompanimentVolume!==undefined)state.accompanimentVolume=clamp(patch.accompanimentVolume,0,100);
 if(patch.voiceVolume!==undefined)state.voiceVolume=clamp(patch.voiceVolume,0,100);
 if(patch.work!==undefined)state.work=patch.work?{name:state.catName,style:state.style,bpm:currentStyle().bpm+state.tempoOffset,...patch.work}:null;
 if(patch.scoreBpm!==undefined)state.scoreBpm=clamp(patch.scoreBpm,1,300);
 if(patch.checking!==undefined)state.checking=Boolean(patch.checking);
 render(state.view,{force:true,keepUrl:true});
}
function setPlayback({playing=state.playing,currentTime=state.elapsed,duration=state.duration}={}){
 state.playing=Boolean(playing);state.duration=Math.max(0,Number(duration)||0);state.elapsed=clamp(currentTime,0,state.duration);updatePlayer();
}
function setPreview({clipId=null,styleId=null}={}){
 state.previewing=clipId===null?null:String(clipId);state.previewingStyle=styleId===null?null:String(styleId);updateClipPreview();updateStyleCards();
}
function setLoading({kind='analyze',stage=0}={}){
 state.loadKind=kind==='compose'?'compose':'analyze';state.loadStage=clamp(stage,0,2);state.busy=true;render('loading',{force:true});
}
fileManager.addEventListener('click',e=>{
 if(e.target.closest('[data-close-file-manager]')){closeFileManager();return;}
 const remove=e.target.closest('[data-delete-upload]');if(remove){removeUploadedFile(Number(remove.dataset.deleteUpload));return;}
 if(e.target===fileManager){const r=fileManager.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeFileManager();}
});
fileManager.addEventListener('close',()=>document.getElementById('open-file-manager')?.focus({preventScroll:true}));
for(const target of [window,screen])target.addEventListener('scroll',()=>{if(fileManager.open)positionFileManager();},{passive:true});
window.addEventListener('resize',()=>{if(fileManager.open)positionFileManager();});
document.querySelector('.app-wordmark').addEventListener('click',e=>{e.preventDefault();if(!state.busy&&!state.checking)show('intro');});
document.getElementById('home-button').addEventListener('click',()=>{if(!state.busy&&!state.checking)show('intro');});
document.getElementById('header-back').addEventListener('click',()=>show(state.view==='listener'?'share':state.view==='share'?'player':'styles'));
window.addEventListener('hashchange',()=>{if(!state.busy&&!state.checking)show(routes.includes(location.hash.slice(1))?location.hash.slice(1):'intro');});
window.MeowMusicUI=Object.freeze({
 onAction(handler){if(typeof handler!=='function')throw new Error('Action handler must be a function');actionHandler=handler;},
 setData,show,setPlayback,setPreview,setLoading,toast,
 getState(){return {...state,files:state.files.slice(),clips:state.clips.map(c=>({...c})),styles:styles.map(s=>({...s})),work:state.work?{...state.work}:null};},
 createShareCard:shareBlob
});
show(routes.includes(location.hash.slice(1))?location.hash.slice(1):'intro');

/* ---- DriftWall ---- */
const ALBUMS=['images/01-sos.png','images/02-guitar.png','images/03-black.png','images/04-starboy.png','images/05-twice.png','images/06-ariana.png','images/07-ditto.png','images/08-darkside.png','images/09-gemini.png','images/10-bieber.png','images/11-gen1.png','images/12-gen2.png','images/13-gen3.png'];

class DriftWall{
 constructor(el,opts={}){
  this.el=el;
  this.o={items:[],columns:3,tileW:115,tileH:115,gap:10,tilt:16,turn:-14,perspective:1200,depth:70,speed:38,variance:0.42,overlayColor:'#7C79B1',fade:0.62,dim:0.52,lift:50,...opts};
  this.cols=[];this._build();this._tick=this._tick.bind(this);requestAnimationFrame(this._tick);
 }
 _build(){
  const o=this.o,H=this.el.offsetHeight||844,step=o.tileH+o.gap,nTiles=Math.ceil((H+o.lift*2)/step)+4,wallW=o.columns*(o.tileW+o.gap)-o.gap;
  const root=document.createElement('div');root.style.cssText=`position:absolute;inset:-${o.lift}px;perspective:${o.perspective}px;perspective-origin:50% 42%;overflow:visible;`;
  const stage=document.createElement('div');const ml=-(wallW/2)+(o.adjustX||0);stage.style.cssText=`position:absolute;left:50%;top:0;bottom:0;width:${wallW}px;margin-left:${ml}px;transform:rotateX(${o.tilt}deg) rotateY(${o.turn}deg);transform-style:preserve-3d;`;
  for(let c=0;c<o.columns;c++){
   const zOff=o.columns>1?(c/(o.columns-1)-0.5)*o.depth:0,spd=o.speed*(1+(Math.random()*2-1)*o.variance)/60;
   const colEl=document.createElement('div');colEl.style.cssText=`position:absolute;left:${c*(o.tileW+o.gap)}px;top:0;width:${o.tileW}px;transform:translateZ(${zOff}px);transform-style:preserve-3d;`;
   const tiles=[];
   for(let t=0;t<nTiles;t++){
    const item=o.items[(c+t*o.columns)%o.items.length],y=t*step-step*2;
    const tEl=document.createElement('div');tEl.style.cssText=`position:absolute;top:0;left:0;width:${o.tileW}px;height:${o.tileH}px;border-radius:12px;overflow:hidden;transform:translateY(${y}px);will-change:transform;`;
    const img=document.createElement('img');img.src=typeof item==='string'?item:(item.src||item.image||'');img.alt='';img.draggable=false;img.style.cssText='width:100%;height:100%;object-fit:cover;display:block;';
    tEl.appendChild(img);colEl.appendChild(tEl);tiles.push({el:tEl,y});
   }
   stage.appendChild(colEl);this.cols.push({tiles,spd,step,tileH:o.tileH});
  }
  root.appendChild(stage);this.el.appendChild(root);
  const dim=document.createElement('div');dim.style.cssText=`position:absolute;inset:0;z-index:1;pointer-events:none;background:${o.overlayColor};opacity:${o.dim};`;this.el.appendChild(dim);
  const fs=Math.round(o.fade*28+2);const fade=document.createElement('div');fade.style.cssText=`position:absolute;inset:0;z-index:2;pointer-events:none;background:linear-gradient(to bottom,${o.overlayColor} 0%,transparent ${fs}%,transparent ${100-fs}%,${o.overlayColor} 100%);`;this.el.appendChild(fade);
 }
 _tick(){
  this.cols.forEach(col=>{
   let maxY=-Infinity;col.tiles.forEach(t=>{if(t.y>maxY)maxY=t.y;});
   col.tiles.forEach(t=>{t.y-=col.spd;if(t.y+col.tileH<-(this.o.lift*2+50)){t.y=maxY+col.step;maxY=t.y;}t.el.style.transform=`translateY(${t.y}px)`;});
  });
  requestAnimationFrame(this._tick);
 }
}

/* ---- ScrambledText ---- */
class ScrambledText{
 constructor(el,opts={}){
  this.el=el;this.o={scrambleChars:'.:',duration:1.2,speed:0.5,trail:0.6,radius:100,intro:true,clickBurst:true,...opts};
  this.chars=[];this._build();this._bindEvents();this._loop();if(this.o.intro)setTimeout(()=>this._playIntro(),400);
 }
 _build(){const text=this.el.textContent.trim();this.el.innerHTML='';this.chars=[...text].map(ch=>{if(ch==='\n'){this.el.appendChild(document.createElement('br'));return null;}const s=document.createElement('span');s.style.cssText='display:inline-block;white-space:pre;';s.textContent=ch;this.el.appendChild(s);return{el:s,target:ch,v:0}}).filter(Boolean);}
 _rand(){const sc=this.o.scrambleChars;return sc[Math.floor(Math.random()*sc.length)];}
 _loop(){const decay=1/(60*this.o.duration*this.o.trail);this.chars.forEach(c=>{if(c.target===' ')return;if(c.v>0){c.el.textContent=this._rand();c.v=Math.max(0,c.v-decay);}else{c.el.textContent=c.target;}});requestAnimationFrame(()=>this._loop());}
 _trigger(c,delay=0){if(c.target===' ')return;if(delay)setTimeout(()=>{c.v=1;},delay);else c.v=1;}
 _playIntro(){this.chars.forEach((c,i)=>this._trigger(c,i*80*this.o.speed));}
 _bindEvents(){
  const burst=()=>this.chars.forEach((c,i)=>this._trigger(c,i*40));
  if(this.o.clickBurst){this.el.addEventListener('click',burst);this.el.addEventListener('touchstart',burst,{passive:true});}
  document.addEventListener('mousemove',e=>{this.chars.forEach(c=>{if(c.target===' ')return;const r=c.el.getBoundingClientRect(),dist=Math.hypot(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);if(dist<this.o.radius)c.v=Math.min(1,c.v+0.4);});});
 }
}

/* Initialize DriftWall after first render */
setTimeout(()=>{
 const driftbg=document.getElementById('driftbg');if(!driftbg)return;
 new DriftWall(driftbg,{items:ALBUMS,columns:3,tileW:134,tileH:134,gap:10,depth:0,adjustX:-12});
},0);

})();

```
