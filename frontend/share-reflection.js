/* MEOW MUSIC share-card coating.
 * Shader adapted from React Bits ReflectiveCard, Copyright (c) 2026 David Haz.
 * Source: https://github.com/DavidHDev/react-bits/tree/main/src/content/Components/ReflectiveCard
 * License: vendor/react-bits-LICENSE.md (MIT + Commons Clause).
 * No video, camera, or sensor recordings are collected.
 */
(() => {
'use strict';
const VERTEX = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;
const PLATE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uSize;
uniform float uRadius;
uniform float uScale;
uniform mat3 uRotate;
uniform float uBlur;
uniform float uRough;
uniform float uMetal;
uniform vec3 uTint;
uniform float uWarp;
uniform float uWarpScale;
uniform float uShine;
uniform float uBevel;
uniform float uGlare;
uniform vec2 uPointer;

const float VIEW = 900.0;
const float OVERSCAN = 1.20;
const float CONTENT = 46.0;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - 1.0;
}

vec3 gradientNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = hash2(i);
  vec2 gb = hash2(i + vec2(1.0, 0.0));
  vec2 gc = hash2(i + vec2(0.0, 1.0));
  vec2 gd = hash2(i + vec2(1.0, 1.0));
  float va = dot(ga, f);
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - vec2(1.0, 1.0));
  float k = va - vb - vc + vd;
  float value = va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k;
  vec2 slope = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * k + vec2(vb, vc) - va);
  return vec3(value, slope);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float erf(float x) {
  float x2 = x * x;
  return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2)));
}

float band(float x, float halfWidth, float sigma) {
  float s = 1.4142136 * max(sigma, 0.0001);
  return 0.5 * (erf((x + halfWidth) / s) - erf((x - halfWidth) / s));
}

float strip(vec2 q, vec2 center, vec2 dir, float halfWidth, vec2 sigma) {
  vec2 normal = vec2(-dir.y, dir.x);
  return band(dot(q - center, normal), halfWidth, length(sigma * normal));
}

const vec2 SWEEP = vec2(0.5, 0.86);
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float softbox(vec2 q, vec2 sigma) {
  float key = strip(q, vec2(-0.1, -0.16), normalize(SWEEP), 0.022, sigma + 0.018);
  float top = band(q.y + 0.6, 0.12, sigma.y + 0.05);
  float side = band(q.x - 0.46, 0.05, sigma.x + 0.05);
  return key + top * 0.8 + side * 0.35;
}

float room(vec2 q, vec2 sigma) {
  float fall = smoothstep(-0.55, 0.5, q.y);
  float flag = strip(q, vec2(0.24, -0.02), normalize(SWEEP), 0.09, sigma + 0.08);
  return mix(0.85, 0.12, fall) * (1.0 - 0.6 * flag);
}

void main() {
  vec2 p = vec2(vUv.x - 0.5, 0.5 - vUv.y) * uSize;
  vec2 halfSize = uSize * 0.5;
  float r = min(uRadius, min(halfSize.x, halfSize.y));
  vec2 corner = abs(p) - halfSize + r;
  vec2 side = vec2(p.x >= 0.0 ? 1.0 : -1.0, p.y >= 0.0 ? 1.0 : -1.0);
  float d;
  vec2 outward;
  if (corner.x > 0.0 && corner.y > 0.0) {
    d = length(corner) - r;
    outward = normalize(corner) * side;
  } else if (corner.x > corner.y) {
    d = corner.x - r;
    outward = vec2(side.x, 0.0);
  } else {
    d = corner.y - r;
    outward = vec2(0.0, side.y);
  }
  float coverage = clamp(0.5 - d * uScale, 0.0, 1.0);

  float chamferWidth = min(uBevel, max(r, 1.0));
  float chamfer = chamferWidth > 0.01 ? 1.0 - smoothstep(0.0, chamferWidth, -d) : 0.0;
  vec2 slope = outward * chamfer;

  vec2 wp = p / (220.0 * uWarpScale);
  vec3 w1 = gradientNoise(wp);
  vec3 w2 = gradientNoise(wp * 2.07 + 13.7);
  vec2 ripple = (w1.yz + w2.yz * 0.5) * uWarp;
  slope += ripple * 0.008;

  float grain = valueNoise(vec2(p.x * 0.008, p.y * 0.55)) * 0.45 + valueNoise(vec2(p.x * 0.019 + 3.7, p.y * 0.23)) * 0.35 + valueNoise(vec2(p.x * 0.004 + 9.2, p.y * 0.09)) * 0.2;
  float brush = uRough * uRough;
  slope.y += (grain - 0.5) * brush * 0.004;

  vec3 normal = uRotate * normalize(vec3(slope, 1.0));
  vec3 position = uRotate * vec3(p, 0.0);
  vec3 view = normalize(position - vec3(0.0, 0.0, VIEW));
  vec3 bounce = reflect(view, normal);
  vec2 q = bounce.xy / max(bounce.z, 0.2);

  vec2 footprint = fwidth(q);
  vec2 sigma = sqrt(vec2(uBlur / VIEW) * vec2(uBlur / VIEW) + footprint * footprint * 0.5);
  sigma += vec2(0.004, 0.05) * uRough;

  vec3 scene = vec3(room(q, sigma));
  scene *= 1.0 + (grain - 0.5) * brush * 0.3;

  vec2 toPointer = (uPointer - p) / (120.0 + uBlur * 4.0);
  vec2 spread = toPointer * vec2(1.0, 1.0 / (1.0 + 2.5 * uRough));
  float reach = dot(spread, spread);
  float glint = max(1.0 + 3.0 * dot(slope, toPointer), 0.0);
  float glare = (exp(-reach * 1.6) + exp(-reach * 0.35) * 0.15) * glint * uGlare * (1.0 + 0.8 * (grain - 0.5) * brush);
  float highlight = (softbox(q, sigma) * uShine + glare) * mix(0.4, 1.0, uMetal);

  // A transparent metallic coating preserves the original printed artwork.
  float light = clamp(highlight * 0.46, 0.0, 0.42);
  float shadow = (1.0 - clamp(scene.r, 0.0, 1.0)) * uMetal * 0.09;
  float alpha = max(light, shadow) * coverage;
  vec3 coat = mix(vec3(0.13, 0.12, 0.11), uTint, smoothstep(0.01, 0.12, light));
  fragColor = vec4(coat * alpha, alpha);
}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const DEG = Math.PI / 180;

// Relative orientation avoids a fixed 'hold the phone flat' pose. Quaternions
// also avoid discontinuities when Euler angles wrap around ±180 degrees.
function multiply(a, b) {
  const [x,y,z,w] = a, [X,Y,Z,W] = b;
  return [w*X+x*W+y*Z-z*Y, w*Y-x*Z+y*W+z*X, w*Z+x*Y-y*X+z*W, w*W-x*X-y*Y-z*Z];
}
function orientationQuaternion({alpha, beta, gamma}) {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const a = (Number.isFinite(alpha) ? alpha : 0) * DEG / 2, b = beta * DEG / 2, g = gamma * DEG / 2;
  return multiply(multiply([0,0,Math.sin(a),Math.cos(a)], [Math.sin(b),0,0,Math.cos(b)]), [0,Math.sin(g),0,Math.cos(g)]);
}
function orientationInput(reading, neutral, angle = 0) {
  const [x,y,z,w] = multiply([-neutral[0],-neutral[1],-neutral[2],neutral[3]], reading);
  const nz = 1 - 2*(x*x+y*y);
  const horizontal = Math.atan2(2*(x*z+w*y), nz) / DEG / 25;
  const vertical = -Math.atan2(2*(y*z-w*x), nz) / DEG / 25;
  const c = Math.cos(angle*DEG), s = Math.sin(angle*DEG);
  return {x:clamp(horizontal*c+vertical*s,-1,1), y:clamp(-horizontal*s+vertical*c,-1,1)};
}

function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {alpha:true, premultipliedAlpha:true, antialias:false, depth:false, stencil:false, powerPreference:'low-power'});
  if (!gl) return null;
  const shaders = [], program = gl.createProgram();
  let buffer, vao;
  const dispose = () => {
    if (gl.isContextLost()) return;
    shaders.forEach(s => gl.deleteShader(s));
    if (buffer) gl.deleteBuffer(buffer);
    if (vao) gl.deleteVertexArray(vao);
    if (program) gl.deleteProgram(program);
  };
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,PLATE]]) {
      const shader = gl.createShader(type);
      shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    }
    gl.bindAttribLocation(program,0,'aPosition');gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    vao=gl.createVertexArray();gl.bindVertexArray(vao);buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);
    const u={};
    for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++){const info=gl.getActiveUniform(program,i);u[info.name]=gl.getUniformLocation(program,info.name);}
    gl.useProgram(program);
    for(const [key,value] of Object.entries({uBlur:6,uRough:.3,uMetal:1,uWarp:.6,uWarpScale:1,uShine:1,uBevel:1.5,uGlare:.5}))gl.uniform1f(u[key],value);
    gl.uniform3f(u.uTint,1,1,1);
    return {
      draw(width,height,x,y,radius){
        gl.viewport(0,0,canvas.width,canvas.height);gl.useProgram(program);gl.bindVertexArray(vao);
        const rx=-y*12*DEG,ry=x*12*DEG,cx=Math.cos(rx),sx=Math.sin(rx),cy=Math.cos(ry),sy=Math.sin(ry);
        gl.uniformMatrix3fv(u.uRotate,false,new Float32Array([cy,sx*sy,-cx*sy,0,cx,sx,sy,-sx*cy,cx*cy]));
        gl.uniform2f(u.uSize,width,height);gl.uniform1f(u.uRadius,radius);
        gl.uniform1f(u.uScale,canvas.width/width);gl.uniform2f(u.uPointer,x*width*.5,y*height*.5);
        gl.drawArrays(gl.TRIANGLES,0,3);
      },dispose
    };
  } catch(error) {
    dispose();console.warn('Share reflection uses CSS fallback:',error.message);return null;
  }
}

// Remember the user's choice only for this page session; never prompt repeatedly.
let motionPermission='prompt';
function mount(host, notify = () => {}) {
  if (!host) return {dispose(){},refresh(){}};
  const win=host.ownerDocument.defaultView,doc=host.ownerDocument;
  const surface=doc.createElement('div'),canvas=doc.createElement('canvas');
  surface.className='share-reflection';surface.setAttribute('aria-hidden','true');surface.appendChild(canvas);host.appendChild(surface);
  let renderer;
  try{renderer=createRenderer(canvas);}catch{renderer=null;}
  const setFallback=()=>{surface.classList.toggle('is-fallback',!renderer);canvas.hidden=!renderer;};
  setFallback();
  const media=win.matchMedia('(prefers-reduced-motion: reduce)');
  let disposed=false,raf=0,previous=0,dirty=true,width=0,height=0,radius=0;
  let x=0,y=0,targetX=0,targetY=0,mode='pointer',neutral=null,sensorTimer=0,permissionId=0,attempted=false;
  const removals=[];
  function listen(el,type,fn,options){el.addEventListener(type,fn,options);removals.push(()=>el.removeEventListener(type,fn,options));}
  function updateInput(){surface.setAttribute('data-motion-input',mode);}
  function requestFrame(){if(!disposed&&!doc.hidden&&!media.matches&&!raf)raf=win.requestAnimationFrame(frame);}
  function draw(){
    if(width<=0||height<=0)return;
    if(renderer)renderer.draw(width,height,x,y,radius);
    else {surface.style.setProperty('--reflection-x',((x+1)*50)+'%');surface.style.setProperty('--reflection-y',((y+1)*50)+'%');surface.style.setProperty('--reflection-angle',(115+x*20+y*12)+'deg');}
  }
  function frame(now){
    raf=0;if(disposed||doc.hidden||media.matches)return;
    const elapsed=previous?clamp(now-previous,1,50):16;previous=now;
    const ease=1-Math.exp(-elapsed/100);
    x+=(targetX-x)*ease;y+=(targetY-y)*ease;
    const moving=Math.abs(x-targetX)+Math.abs(y-targetY)>.001;
    if(!moving){x=targetX;y=targetY;}
    if(dirty||moving){draw();dirty=false;}
    if(moving)requestFrame();else previous=0;
  }
  function target(nextX,nextY){targetX=clamp(nextX,-1,1);targetY=clamp(nextY,-1,1);dirty=true;requestFrame();}
  function refresh(){
    if(disposed)return;
    const vector=host.querySelector('.share-card-vector'),cw=host.clientWidth,ch=host.clientHeight;
    if(vector){const scale=Math.min(cw/1696,ch/2528);width=1696*scale;height=2528*scale;radius=42*scale;}
    else{width=cw;height=ch;radius=18;}
    const left=(cw-width)/2,top=(ch-height)/2;
    Object.assign(surface.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px',borderRadius:radius+'px'});
    // Mask out the whole QR area including its quiet zone, in CSS pixels.
    const qr=host.querySelector('.poster-qr')||host.querySelector('#share-qr');
    if(qr&&width>0&&height>0){
      const h=host.getBoundingClientRect(),r=qr.getBoundingClientRect(),pad=vector?4:2;
      const l=clamp(r.left-h.left-host.clientLeft-left-pad,0,width),t=clamp(r.top-h.top-host.clientTop-top-pad,0,height);
      const right=clamp(r.right-h.left-host.clientLeft-left+pad,0,width),bottom=clamp(r.bottom-h.top-host.clientTop-top+pad,0,height);
      surface.style.clipPath=`polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${l}px ${t}px,${right}px ${t}px,${right}px ${bottom}px,${l}px ${bottom}px,${l}px ${t}px)`;
    }
    const ratio=Math.min(win.devicePixelRatio||1,2);
    canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
    dirty=true;requestFrame();
  }
  const angle=()=>win.screen.orientation?.angle ?? win.orientation ?? 0;
  function orientation(event){
    if(disposed||doc.hidden||media.matches||!['waiting','sensor'].includes(mode))return;
    const reading=orientationQuaternion(event);if(!reading)return;
    if(!neutral){neutral=reading;mode='sensor';clearTimeout(sensorTimer);sensorTimer=0;updateInput();}
    const next=orientationInput(reading,neutral,angle());target(next.x,next.y);
  }
  function stopSensor(){
    ++permissionId;win.removeEventListener('deviceorientation',orientation);clearTimeout(sensorTimer);sensorTimer=0;
    neutral=null;mode='pointer';target(0,0);updateInput();
  }
  function awaitReadings(){
    if(disposed)return;
    mode='waiting';neutral=null;updateInput();
    win.removeEventListener('deviceorientation',orientation);win.addEventListener('deviceorientation',orientation,{passive:true});
    clearTimeout(sensorTimer);
    sensorTimer=setTimeout(()=>{if(mode==='waiting'){stopSensor();}},5000);
  }
  async function enableSensor(fromGesture=false){
    const Orientation=win.DeviceOrientationEvent;
    if(disposed||attempted||mode!=='pointer'||media.matches||!win.isSecureContext||!Orientation)return;
    const needsPermission=typeof Orientation.requestPermission==='function';
    if(needsPermission&&(motionPermission==='denied'||(motionPermission!=='granted'&&!fromGesture)))return;
    attempted=true;
    const id=++permissionId;mode='pending';updateInput();
    try{
      // iOS needs a direct tap. Other browsers start automatically, without a control.
      const permission=needsPermission&&motionPermission!=='granted'?await Orientation.requestPermission():'granted';
      if(disposed||id!==permissionId)return;
      if(needsPermission)motionPermission=permission==='granted'?'granted':'denied';
      if(permission!=='granted'){stopSensor();notify('感应未开启，仍可滑动卡片预览');return;}
      if(!doc.hidden)awaitReadings();else mode='sensor';
    }catch{
      if(disposed||id!==permissionId)return;
      stopSensor();
      if(fromGesture)notify('感应未开启，仍可滑动卡片预览');
    }
  }
  function pointer(event){
    if(mode==='sensor'||media.matches||!event.isPrimary)return;
    const r=surface.getBoundingClientRect();if(!r.width||!r.height)return;
    target((event.clientX-r.left)/r.width*2-1,(event.clientY-r.top)/r.height*2-1);
  }
  function pause(){if(raf)win.cancelAnimationFrame(raf);raf=0;previous=0;}
  function visibility(){
    if(doc.hidden){pause();win.removeEventListener('deviceorientation',orientation);clearTimeout(sensorTimer);sensorTimer=0;neutral=null;}
    else{if(mode==='sensor'||mode==='waiting')awaitReadings();refresh();}
  }
  function motionPreference(){
    surface.hidden=media.matches;
    if(media.matches){stopSensor();pause();}else{dirty=true;requestFrame();}
  }
  listen(host,'pointermove',pointer,{passive:true});listen(host,'pointerdown',pointer,{passive:true});
  const leave=()=>{if(mode!=='sensor')target(0,0);};
  listen(host,'pointerleave',leave);listen(host,'pointercancel',leave);
  listen(host,'pointerup',event=>{if(event.pointerType==='touch')leave();});
  listen(host,'click',event=>{if(event.pointerType==='touch'||win.matchMedia('(pointer: coarse)').matches)enableSensor(true);});listen(doc,'visibilitychange',visibility);listen(media,'change',motionPreference);
  const rotate=()=>{neutral=null;target(0,0);refresh();};
  listen(win.screen.orientation||win,win.screen.orientation?'change':'orientationchange',rotate);
  listen(win,'resize',refresh);
  listen(canvas,'webglcontextlost',event=>{event.preventDefault();renderer=null;setFallback();dirty=true;requestFrame();});
  listen(canvas,'webglcontextrestored',()=>{if(disposed)return;renderer=createRenderer(canvas);setFallback();refresh();});
  const observer=win.ResizeObserver?new win.ResizeObserver(refresh):null;observer?.observe(host);
  function dispose(){
    if(disposed)return;disposed=true;stopSensor();pause();observer?.disconnect();removals.forEach(remove=>remove());
    renderer?.dispose();renderer=null;surface.remove();
  }
  // Keep the controller reusable when a mobile browser restores its back/forward cache.
  listen(win,'pagehide',()=>{pause();win.removeEventListener('deviceorientation',orientation);clearTimeout(sensorTimer);sensorTimer=0;neutral=null;});
  listen(win,'pageshow',visibility);
  updateInput();motionPreference();refresh();enableSensor();
  return {dispose,refresh};
}

const api=Object.freeze({mount,orientationQuaternion,orientationInput});
if(typeof window!=='undefined')window.MeowShareReflection=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
