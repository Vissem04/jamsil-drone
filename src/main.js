import * as THREE from 'three';
import { buildWorld, HOME as PHOME, LANDMARKS as PLM, HALF } from './world.js';
import { buildRealWorld } from './real.js';
import { createDrone, stepDrone, windAt, GROUND_OFF, crash } from './drone.js';

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

// ───────── 렌더러·장면 ─────────
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 40000);

const SKY = {
  day: { top: 0x3f7fc9, hor: 0xcfe0ea, fog: 0xc3d3dc, sun: [0.45, 0.62, 0.64], sunI: 2.8, hemi: 0.75, exp: 0.92, sunCol: 0xfff1dc },
  night: { top: 0x02040c, hor: 0x1a2340, fog: 0x121a2c, sun: [-0.3, 0.55, 0.78], sunI: 0.25, hemi: 0.14, exp: 1.25, sunCol: 0xa9c2ff },
};
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunGlow: { value: 1 } },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
  fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform float sunGlow; varying vec3 vP;
    void main(){ vec3 d = normalize(vP); float h = d.y;
      vec3 c = mix(hor, top, pow(clamp(h,0.0,1.0), 0.55));
      if (h < 0.0) c = hor * 0.92;
      float s = max(dot(d, normalize(sunDir)), 0.0);
      c += sunGlow * (vec3(1.0,0.9,0.7) * pow(s, 900.0) * 3.0 + vec3(1.0,0.85,0.6) * pow(s, 10.0) * 0.22);
      gl_FragColor = vec4(c, 1.0); }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), skyMat); sky.frustumCulled = false; scene.add(sky);
const stars = (() => {
  const p = []; for (let i = 0; i < 1500; i++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, y = Math.abs(u) * 0.95 + 0.05, r = Math.sqrt(1 - y * y); p.push(Math.cos(a) * r * 25000, y * 25000, Math.sin(a) * r * 25000); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const s = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false })); s.visible = false; s.frustumCulled = false; return s;
})();
scene.add(stars);
scene.fog = new THREE.FogExp2(0xc3d3dc, 0.000095);
const hemi = new THREE.HemisphereLight(0xd8e8ff, 0x6b6a5e, 0.9); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.8);
sun.castShadow = true;
const SH = 220;
Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 2500 });
sun.shadow.mapSize.set(isTouch ? 2048 : 4096, isTouch ? 2048 : 4096);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3();
const pmrem = new THREE.PMREMGenerator(renderer);
let night = false;
function applySky() {
  const S = night ? SKY.night : SKY.day;
  skyMat.uniforms.top.value.set(S.top); skyMat.uniforms.hor.value.set(S.hor);
  sunDir.set(...S.sun).normalize(); skyMat.uniforms.sunDir.value.copy(sunDir); skyMat.uniforms.sunGlow.value = night ? 0.15 : 1;
  scene.fog.color.set(S.fog); scene.fog.density = night ? 0.0001 : 0.000095;
  sun.intensity = S.sunI; sun.color.set(S.sunCol); hemi.intensity = S.hemi; renderer.toneMappingExposure = S.exp;
  stars.visible = night;
  const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat));
  const old = scene.environment; scene.environment = pmrem.fromScene(envScene, 0.02).texture; if (old) old.dispose();
  scene.environmentIntensity = night ? 0.25 : 0.9;
  world && world.setNight(night);
}

// ───────── 월드 ─────────
let world = null;
let KEY = '', MAPSEL = 'proc';
try { KEY = localStorage.getItem('jamsil-gkey') || ''; MAPSEL = localStorage.getItem('jamsil-map') || (KEY ? 'real' : 'proc'); } catch (e) { /* 저장소 없음 */ }
// claude.ai 아티팩트처럼 다른 페이지 안에 끼워진(iframe) 경우: 외부 지도 서버가 차단되어 실사 불가
let EMBEDDED = false; try { EMBEDDED = window.top !== window.self; } catch (e) { EMBEDDED = true; }
const EMBED_MSG = '지금은 claude.ai 미리보기 안에서 열려 있어 실사 지도를 쓸 수 없습니다. 미리보기는 보안상 Google 지도 서버 연결을 막습니다. 채팅에 첨부된 jamsil-drone.html 파일을 내려받아 크롬에서 직접 열어 주세요. 여기서는 근사 지도로 비행할 수 있습니다.';
const REAL = MAPSEL === 'real' && !!KEY && !EMBEDDED;
if (REAL) {
  world = buildRealWorld(scene, renderer, camera, KEY, (msg) => showMapError(msg));
  world.limit = 12000;
  renderer.toneMapping = THREE.NoToneMapping; // 실사 텍스처 색을 그대로
  sun.castShadow = false; renderer.shadowMap.enabled = false;
  SKY.day.fog = 0xc9d6df;
} else world = buildWorld(scene);
const HOME = REAL ? world.home : PHOME;
const LANDMARKS = REAL ? world.landmarks : PLM;
applySky();
if (REAL) { scene.fog.density = 0.00007; camera.far = 15000; camera.updateProjectionMatrix(); } // 실사: 먼 지형이 메모리를 차지하지 않도록 시야 15km

// ───────── 드론 모델 ─────────
function buildDroneMesh() {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.45, metalness: 0.3 });
  const shell = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.35, metalness: 0.4 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.5 });
  const add = (g, m, x, y, z, p) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; (p || body).add(o); return o; };
  add(new THREE.BoxGeometry(0.3, 0.1, 0.46), dark, 0, 0, 0);
  add(new THREE.BoxGeometry(0.24, 0.06, 0.34), shell, 0, 0.07, -0.02);
  add(new THREE.BoxGeometry(0.1, 0.03, 0.12), accent, 0, 0.11, 0.06);
  const props = [];
  for (const [sx, sz] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
    const arm = add(new THREE.BoxGeometry(0.05, 0.04, 0.5), dark, sx * 0.19, 0.01, sz * 0.19);
    arm.rotation.y = Math.atan2(sx, sz);
    add(new THREE.CylinderGeometry(0.045, 0.05, 0.07, 12), dark, sx * 0.36, 0.04, sz * 0.36);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6), dark, sx * 0.36, -0.1, sz * 0.36);
    const disc = add(new THREE.CircleGeometry(0.24, 28), new THREE.MeshBasicMaterial({ color: 0xcfd6dc, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }), sx * 0.36, 0.085, sz * 0.36);
    disc.rotation.x = -Math.PI / 2; disc.castShadow = false;
    const blade = add(new THREE.BoxGeometry(0.46, 0.006, 0.035), dark, sx * 0.36, 0.085, sz * 0.36);
    props.push({ blade, dir: sx * sz });
    add(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshBasicMaterial({ color: sz < 0 ? 0xffffff : 0xff2020 }), sx * 0.36, 0.0, sz * 0.36 + sz * 0.05);
  }
  const gimbal = add(new THREE.SphereGeometry(0.06, 14, 10), dark, 0, -0.08, -0.22);
  add(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 12), new THREE.MeshStandardMaterial({ color: 0x0a0d10, metalness: 0.9, roughness: 0.1 }), 0, -0.08, -0.28).rotation.x = Math.PI / 2;
  gimbal.castShadow = true;
  return { root, body, props };
}
const D = buildDroneMesh();
scene.add(D.root);

// ───────── 미션 체크포인트 ─────────
const RINGS = REAL ? world.rings : [
  { x: 200, y: 25, z: 400, name: '석촌호수 동호' },
  { x: -410, y: 78, z: 300, name: '매직아일랜드 상공' },
  { x: -250, y: 120, z: -160, name: '잠실역 사거리' },
  { x: 0, y: 300, z: 78, name: '롯데월드타워 300m' },
  { x: 0, y: 610, z: 0, name: '롯데월드타워 정상 위' },
  { x: -750, y: 42, z: -2300, name: '잠실철교' },
  { x: -2850, y: 72, z: -1000, name: '잠실주경기장' },
];
const RING_R = 12;
const ringMeshes = RINGS.map((r, i) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(RING_R, 0.9, 12, 56), new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.9, fog: false }));
  m.visible = false; scene.add(m); return m;
});
function placeRings() {
  RINGS.forEach((r, i) => {
    const m = ringMeshes[i]; m.position.set(r.x, r.y, r.z);
    const prev = i ? RINGS[i - 1] : { x: HOME.x, y: 0, z: HOME.z };
    m.lookAt(m.position.clone().add(new THREE.Vector3(r.x - prev.x, (r.y - prev.y) * 0.3, r.z - prev.z)));
  });
  homeBeam.position.set(HOME.x, 150, HOME.z);
}
const homeBeam = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 300, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x4fd18b, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, fog: false }));
homeBeam.visible = false; scene.add(homeBeam);
placeRings();

const mission = { active: false, idx: 0, done: false, elapsed: 0, started: false };
let best = null; try { best = parseFloat(localStorage.getItem('jamsil-drone-best')) || null; } catch (e) { /* 저장소 없음 */ }
const fmt = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
function showBest() { $('best').textContent = best ? `잠실 투어 최고 기록 ${fmt(best)}` : ''; }
showBest();

// ───────── 상태 ─────────
let drone = createDrone(HOME.x, HOME.z, 0);
let simTime = 0, playing = false, paused = true;
let camMode = 0; const CAMS = ['추적 카메라', 'FPV 카메라', '탑뷰', '시네마틱'];
let override = null, sportToggle = false, soundOn = true, mapBig = false;

function resetDrone() {
  const mode = drone.flightMode; drone = createDrone(HOME.x, HOME.z, 0); drone.flightMode = mode;
  $('crash').classList.remove('show'); camSnap = true;
}
function startMission() {
  resetDrone(); Object.assign(mission, { active: true, idx: 0, done: false, elapsed: 0, started: false });
  ringMeshes.forEach((m, i) => (m.visible = true, m.material.opacity = i === 0 ? 0.95 : 0.35));
  homeBeam.visible = false; $('mission').classList.add('on'); $('done').classList.remove('show');
}
function stopMission() { mission.active = false; ringMeshes.forEach((m) => (m.visible = false)); homeBeam.visible = false; $('mission').classList.remove('on'); }

function missionTick(dt) {
  if (!mission.active || mission.done) return;
  if (!mission.started && !drone.landed) mission.started = true;
  if (mission.started && !drone.crashed) mission.elapsed += dt;
  if (mission.idx < RINGS.length) {
    const r = RINGS[mission.idx];
    if (Math.hypot(drone.x - r.x, drone.y - r.y, drone.z - r.z) < RING_R - 0.8) {
      ringMeshes[mission.idx].visible = false; mission.idx++;
      if (mission.idx < RINGS.length) { ringMeshes[mission.idx].material.opacity = 0.95; toast(`체크포인트 ${mission.idx}/${RINGS.length} 통과`); }
      else { homeBeam.visible = true; toast('모든 체크포인트 통과! 이착륙장(H)으로 돌아와 착륙하세요'); }
      beep(880);
    }
  } else if (drone.landed && Math.hypot(drone.x - HOME.x, drone.z - HOME.z) < 10) {
    mission.done = true; homeBeam.visible = false;
    const nb = !best || mission.elapsed < best;
    if (nb) { best = mission.elapsed; try { localStorage.setItem('jamsil-drone-best', String(best)); } catch (e) { /* 무시 */ } }
    $('doneText').textContent = `기록 ${fmt(mission.elapsed)}${nb ? ' · 새 최고 기록' : ` · 최고 ${fmt(best)}`}`;
    $('done').classList.add('show'); showBest(); beep(1200);
  }
}

function step(dt, inp) {
  const wasCrashed = drone.crashed;
  stepDrone(drone, inp, dt, world, simTime);
  simTime += dt;
  missionTick(dt);
  if (!wasCrashed && drone.crashed) onCrash();
}
function onCrash() {
  $('crashReason').textContent = drone.crashReason + (mission.active ? ' · 미션 실패' : '');
  setTimeout(() => drone.crashed && $('crash').classList.add('show'), 0);
  $('crash').classList.add('show');
  beep(160, 0.4);
}

// ───────── 입력 ─────────
const keys = new Set();
const smooth = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  switch (e.code) {
    case 'KeyC': cycleCam(); break;
    case 'KeyR': if (playing) { if (mission.active) startMission(); else resetDrone(); } break;
    case 'KeyN': if (REAL) { toast('실사 모드는 실제 촬영된 낮 풍경만 지원합니다'); break; } night = !night; applySky(); toast(night ? '밤' : '낮'); break;
    case 'KeyF': drone.flightMode = drone.flightMode === 'assist' ? 'manual' : 'assist'; toast(drone.flightMode === 'assist' ? '보조 모드: 스틱을 놓으면 고도 유지' : '수동 모드: 기울이면 고도가 떨어집니다'); break;
    case 'KeyM': mapBig = !mapBig; $('mapwrap').classList.toggle('big', mapBig); break;
    case 'KeyB': soundOn = !soundOn; toast(soundOn ? '소리 켬' : '소리 끔'); break;
    case 'KeyH': $('keys').classList.toggle('hide'); break;
    case 'Escape': case 'KeyP': if (playing) togglePause(); break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function cycleCam() { camMode = (camMode + 1) % CAMS.length; camSnap = true; toast(CAMS[camMode]); }

const sticks = { L: { x: 0, y: 0, id: null }, R: { x: 0, y: 0, id: null } };
for (const [k, el] of [['L', $('stL')], ['R', $('stR')]]) {
  const knob = el.querySelector('i');
  const move = (e) => {
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = r.width / 2 - 20;
    let dx = (e.clientX - cx) / rad, dy = (e.clientY - cy) / rad; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    sticks[k].x = dx; sticks[k].y = dy; knob.style.transform = `translate(${dx * rad}px,${dy * rad}px)`;
  };
  el.addEventListener('pointerdown', (e) => { sticks[k].id = e.pointerId; el.setPointerCapture(e.pointerId); move(e); });
  el.addEventListener('pointermove', (e) => { if (sticks[k].id === e.pointerId) move(e); });
  const end = () => { sticks[k].id = null; sticks[k].x = sticks[k].y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
$('tbCam').onclick = cycleCam;
$('tbSport').onclick = () => { sportToggle = !sportToggle; $('tbSport').classList.toggle('pri', sportToggle); };
$('tbReset').onclick = () => (mission.active ? startMission() : resetDrone());
$('tbMenu').onclick = () => togglePause();

let padPrev = [];
function readInput(dt) {
  const k = (c) => (keys.has(c) ? 1 : 0);
  const raw = {
    throttle: k('KeyW') + k('Space') - k('KeyS'), yaw: k('KeyD') - k('KeyA'),
    pitch: k('ArrowUp') - k('ArrowDown'), roll: k('ArrowRight') - k('ArrowLeft'),
  };
  const ramp = 1 - Math.exp(-dt * 6);
  for (const a in raw) smooth[a] += (raw[a] - smooth[a]) * ramp;
  const inp = { ...smooth, sport: keys.has('ShiftLeft') || keys.has('ShiftRight') || sportToggle };
  const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp) continue;
    const ax = gp.axes;
    inp.throttle += dz(-ax[1] || 0); inp.yaw += dz(ax[0] || 0); inp.roll += dz(ax[2] || 0); inp.pitch += dz(-ax[3] || 0);
    if (gp.buttons[5]?.pressed || gp.buttons[7]?.value > 0.5) inp.sport = true;
    const b0 = gp.buttons[0]?.pressed, b3 = gp.buttons[3]?.pressed;
    if (b0 && !padPrev[0]) cycleCam();
    if (b3 && !padPrev[3]) (mission.active ? startMission() : resetDrone());
    padPrev = [b0, 0, 0, b3];
  }
  inp.throttle += -sticks.L.y; inp.yaw += sticks.L.x; inp.pitch += -sticks.R.y; inp.roll += sticks.R.x;
  for (const a of ['throttle', 'yaw', 'pitch', 'roll']) inp[a] = Math.max(-1, Math.min(1, inp[a]));
  return inp;
}

// ───────── 사운드 ─────────
let audio = null;
function initAudio() {
  if (audio) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const gain = ctx.createGain(); gain.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o2.detune.value = 14;
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(gain); gain.connect(ctx.destination); o1.start(); o2.start();
    audio = { ctx, gain, o1, o2 };
  } catch (e) { audio = null; }
}
function beep(f, len = 0.15) {
  if (!audio || !soundOn) return;
  const { ctx } = audio, o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = f; g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + len);
  o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + len);
}

// ───────── 메뉴 ─────────
function begin(withMission) {
  initAudio(); playing = true; paused = false;
  $('menu').classList.remove('show'); $('hud').classList.add('on'); $('done').classList.remove('show');
  $('btn-resume').style.display = '';
  if (withMission) startMission(); else { stopMission(); resetDrone(); }
  toast(withMission ? '첫 체크포인트: 석촌호수 동호. W로 이륙하세요' : 'W를 눌러 이륙하세요');
}
function togglePause() {
  paused = !paused; $('menu').classList.toggle('show', paused);
}
$('btn-free').onclick = () => begin(false);
$('btn-mission').onclick = () => begin(true);
$('btn-resume').onclick = () => { paused = false; $('menu').classList.remove('show'); };
$('btn-retry').onclick = () => (mission.active ? startMission() : resetDrone());
$('btn-crash-menu').onclick = () => { $('crash').classList.remove('show'); paused = true; $('menu').classList.add('show'); };
$('btn-again').onclick = () => startMission();
$('btn-free2').onclick = () => { $('done').classList.remove('show'); stopMission(); resetDrone(); };

// ───────── 지도 선택 ─────────
function saveMap(map, key) {
  try { if (key !== undefined) localStorage.setItem('jamsil-gkey', key); localStorage.setItem('jamsil-map', map); } catch (e) { toast('이 브라우저는 설정 저장을 지원하지 않습니다'); return; }
  location.reload();
}
$('mapReal').classList.toggle('on', REAL); $('mapProc').classList.toggle('on', !REAL);
if (KEY) $('gkey').value = KEY;
if (EMBEDDED) { $('realstat').textContent = EMBED_MSG; $('gkey').disabled = true; $('keySave').disabled = true; $('gkey').placeholder = '파일로 열면 키를 입력할 수 있습니다'; }
$('mapReal').onclick = () => { if (EMBEDDED) { $('realstat').textContent = EMBED_MSG; return; } const k = $('gkey').value.trim(); if (!k) { $('gkey').focus(); $('realstat').textContent = 'API 키를 먼저 붙여넣으세요.'; return; } saveMap('real', k); };
$('mapProc').onclick = () => { if (REAL) saveMap('proc'); };
$('keySave').onclick = () => { const k = $('gkey').value.trim(); if (k) saveMap('real', k); };
$('gkey').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('keySave').click(); });
function showMapError(msg) {
  $('maperrMsg').textContent = String(msg).slice(0, 600);
  $('maperr').classList.add('show');
}
$('btn-rekey').onclick = () => { $('maperr').classList.remove('show'); paused = true; $('menu').classList.add('show'); $('gkey').focus(); };
$('btn-toproc').onclick = () => saveMap('proc');

let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); toastT = 2.6; }

// ───────── 카메라 ─────────
let camSnap = true;
const camPos = new THREE.Vector3(), tmpV = new THREE.Vector3(), lookV = new THREE.Vector3();
const fpvTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 15 * Math.PI / 180);
let cineA = 0, menuA = 1.2;
function updateCamera(dt) {
  const p = D.root.position, yaw = drone.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  camera.up.set(0, 1, 0);
  if (!playing) {
    menuA += dt * 0.04;
    camera.position.set(Math.cos(menuA) * 1250 + 100, 230, Math.sin(menuA) * 1250 + 350);
    camera.lookAt(0, 260, 0); camera.fov = 55; camera.updateProjectionMatrix(); D.root.visible = true; return;
  }
  D.root.visible = camMode !== 1;
  if (camMode === 0) {
    const spd = Math.hypot(drone.vx, drone.vz);
    const dist = 4.2 + Math.min(spd, 30) * 0.07;
    tmpV.set(p.x - fx * dist, p.y + 1.5, p.z - fz * dist);
    tmpV.y = Math.max(tmpV.y, 0.8);
    if (camSnap) camPos.copy(tmpV); else camPos.lerp(tmpV, 1 - Math.exp(-dt * 5));
    camera.position.copy(camPos);
    camera.lookAt(lookV.set(p.x + fx * 3, p.y + 0.4, p.z + fz * 3));
    camera.fov = 70 + Math.min(spd, 30) * 0.3;
  } else if (camMode === 1) {
    camera.position.set(p.x + fx * 0.3, p.y - 0.05, p.z + fz * 0.3);
    camera.quaternion.copy(D.body.getWorldQuaternion(new THREE.Quaternion())).multiply(fpvTilt);
    camera.fov = 92;
  } else if (camMode === 2) {
    camera.position.set(p.x, p.y + 90, p.z + 0.01);
    camera.up.set(fx, 0, fz);
    camera.lookAt(p);
    camera.fov = 60;
  } else {
    cineA += dt * 0.15;
    tmpV.set(p.x + Math.cos(cineA) * 22, p.y + 7, p.z + Math.sin(cineA) * 22);
    if (camSnap) camPos.copy(tmpV); else camPos.lerp(tmpV, 1 - Math.exp(-dt * 2));
    camera.position.copy(camPos); camera.position.y = Math.max(camera.position.y, 1);
    camera.lookAt(p); camera.fov = 55;
  }
  camera.updateProjectionMatrix();
  camSnap = false;
}

// ───────── HUD ─────────
const mm = $('minimap'), mctx = mm.getContext('2d');
const labelEls = LANDMARKS.map((l) => { const d = document.createElement('div'); d.className = 'lbl'; d.textContent = l.name; $('labels').appendChild(d); return d; });
const proj = new THREE.Vector3();
function project(x, y, z) {
  proj.set(x, y, z).project(camera);
  const behind = proj.z > 1 || proj.z < -1;
  return { x: (proj.x * 0.5 + 0.5) * innerWidth, y: (-proj.y * 0.5 + 0.5) * innerHeight, behind };
}
function updateLabels() {
  LANDMARKS.forEach((l, i) => {
    const el = labelEls[i], d = Math.hypot(l.x - drone.x, l.y - drone.y, l.z - drone.z);
    const s = project(l.x, l.y, l.z);
    if (!playing || s.behind || d > l.far || d < 25 || camMode === 2) { el.style.display = 'none'; return; }
    el.style.display = ''; el.style.left = s.x + 'px'; el.style.top = s.y + 'px';
    el.style.opacity = String(Math.max(0.25, Math.min(1, 1.3 - d / l.far)));
    el.textContent = `${l.name} · ${d >= 1000 ? (d / 1000).toFixed(1) + 'km' : Math.round(d) + 'm'}`;
  });
  const tg = $('target');
  let T = null;
  if (mission.active && !mission.done) T = mission.idx < RINGS.length ? RINGS[mission.idx] : { x: HOME.x, y: 2, z: HOME.z, name: '이착륙장' };
  if (!T || !playing) { tg.style.display = 'none'; return; }
  const s = project(T.x, T.y, T.z), d = Math.hypot(T.x - drone.x, T.y - drone.y, T.z - drone.z);
  let x = s.x, y = s.y, ang = 0;
  const m = 60, off = s.behind || x < m || x > innerWidth - m || y < m || y > innerHeight - m;
  if (off) {
    let dx = x - innerWidth / 2, dy = y - innerHeight / 2; if (s.behind) { dx = -dx; dy = -dy; }
    if (!dx && !dy) dy = 1;
    const k = Math.min((innerWidth / 2 - m) / Math.abs(dx || 1e-6), (innerHeight / 2 - m) / Math.abs(dy || 1e-6));
    x = innerWidth / 2 + dx * k; y = innerHeight / 2 + dy * k; ang = Math.atan2(dx, -dy);
  }
  tg.style.display = 'block'; tg.style.left = x + 'px'; tg.style.top = y + 'px';
  tg.querySelector('.ar').style.transform = off ? `rotate(${ang}rad)` : 'rotate(180deg)';
  $('tdist').textContent = `${T.name} ${d >= 1000 ? (d / 1000).toFixed(1) + 'km' : Math.round(d) + 'm'}`;
}

function drawMinimap() {
  const W = mm.width, Hh = mm.height, span = mapBig ? 7000 : 2000;
  const src = world.groundCanvas, S = src ? src.width / (HALF * 2) : 1;
  const cx = mapBig ? 0 : drone.x, cz = mapBig ? -500 : drone.z;
  mctx.fillStyle = '#9e9b94'; mctx.fillRect(0, 0, W, Hh);
  const P = (x, z) => [(x - cx) / span * W + W / 2, (z - cz) / span * Hh + Hh / 2];
  if (src) mctx.drawImage(src, (cx - span / 2 + HALF) * S, (cz - span / 2 + HALF) * S, span * S, span * S, 0, 0, W, Hh);
  else {
    mctx.fillStyle = '#1b2730'; mctx.fillRect(0, 0, W, Hh);
    mctx.strokeStyle = 'rgba(255,255,255,.08)'; mctx.lineWidth = 1;
    const g = 500; for (let k = Math.ceil((cx - span / 2) / g) * g; k < cx + span / 2; k += g) { const [x] = P(k, 0); mctx.beginPath(); mctx.moveTo(x, 0); mctx.lineTo(x, Hh); mctx.stroke(); }
    for (let k = Math.ceil((cz - span / 2) / g) * g; k < cz + span / 2; k += g) { const [, z] = P(0, k); mctx.beginPath(); mctx.moveTo(0, z); mctx.lineTo(W, z); mctx.stroke(); }
    mctx.font = '13px sans-serif'; mctx.textAlign = 'left'; mctx.textBaseline = 'middle';
    for (const l of LANDMARKS) { const [x, z] = P(l.x, l.z); if (x < -50 || x > W + 50 || z < -20 || z > Hh + 20) continue; mctx.fillStyle = '#9fb4c4'; mctx.beginPath(); mctx.arc(x, z, 3, 0, 7); mctx.fill(); mctx.fillStyle = 'rgba(230,238,244,.85)'; mctx.fillText(l.name, x + 6, z); }
  }
  // 롯데월드타워
  let [tx, tz] = P(0, 0); mctx.fillStyle = '#e9eef2'; mctx.strokeStyle = '#222'; mctx.lineWidth = 2; mctx.beginPath(); mctx.arc(tx, tz, mapBig ? 6 : 8, 0, 7); mctx.fill(); mctx.stroke();
  if (mission.active && !mission.done) RINGS.forEach((r, i) => {
    if (i < mission.idx) return; const [x, z] = P(r.x, r.z);
    mctx.strokeStyle = i === mission.idx ? '#ff6a1a' : 'rgba(255,106,26,.5)'; mctx.lineWidth = i === mission.idx ? 4 : 2;
    mctx.beginPath(); mctx.arc(x, z, 9, 0, 7); mctx.stroke();
    mctx.fillStyle = '#fff'; mctx.font = 'bold 15px sans-serif'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.fillText(String(i + 1), x, z);
  });
  const [hx, hz] = P(HOME.x, HOME.z); mctx.fillStyle = '#4fd18b'; mctx.font = 'bold 18px sans-serif'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.fillText('H', hx, hz);
  const [dx, dz] = P(drone.x, drone.z);
  mctx.save(); mctx.translate(dx, dz); mctx.rotate(-drone.yaw);
  mctx.fillStyle = '#ff6a1a'; mctx.strokeStyle = '#111'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.moveTo(0, -13); mctx.lineTo(9, 10); mctx.lineTo(0, 5); mctx.lineTo(-9, 10); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
  $('mapScale').textContent = mapBig ? '전체 지도 7 km' : '2 km';
}

let hudT = 0;
function updateHUD(dt) {
  hudT += dt; if (hudT < 0.08) return; hudT = 0;
  const spd = Math.hypot(drone.vx, drone.vy, drone.vz) * 3.6;
  $('hAlt').innerHTML = `${Math.max(0, drone.y - GROUND_OFF).toFixed(0)}<small>m</small>`;
  $('hSpd').innerHTML = `${spd.toFixed(0)}<small>km/h</small>`;
  $('hVs').innerHTML = `${drone.vy >= 0 ? '+' : ''}${drone.vy.toFixed(1)}<small>m/s</small>`;
  const hdg = ((-drone.yaw * 180 / Math.PI) % 360 + 360) % 360;
  $('hHdg').textContent = `${hdg.toFixed(0).padStart(3, '0')}° ${['북', '북동', '동', '남동', '남', '남서', '서', '북서'][Math.round(hdg / 45) % 8]}`;
  const hd = Math.hypot(drone.x - HOME.x, drone.z - HOME.z);
  $('hHome').innerHTML = hd >= 1000 ? `${(hd / 1000).toFixed(2)}<small>km</small>` : `${hd.toFixed(0)}<small>m</small>`;
  $('hBat').innerHTML = `${drone.battery.toFixed(0)}<small>%</small>`;
  const bar = $('batbar').firstElementChild; bar.style.width = drone.battery + '%'; bar.style.background = drone.battery < 20 ? 'var(--bad)' : drone.battery < 40 ? 'var(--acc)' : 'var(--ok)';
  $('tMode').textContent = drone.flightMode === 'assist' ? '보조 모드' : '수동 모드';
  const sp = keys.has('ShiftLeft') || keys.has('ShiftRight') || sportToggle;
  $('tSport').textContent = sp ? '스포츠' : '일반'; $('tSport').classList.toggle('hot', sp);
  $('tCam').textContent = CAMS[camMode];
  const [wx, wz] = windAt(simTime, drone.y); $('tWind').textContent = `바람 ${Math.hypot(wx, wz).toFixed(1)} m/s`;
  if (mission.active) {
    $('mtime').textContent = fmt(mission.elapsed);
    $('mnext').innerHTML = mission.done ? '완료' : mission.idx < RINGS.length ? `체크포인트 <b>${mission.idx + 1}/${RINGS.length}</b> · ${RINGS[mission.idx].name}` : '<b>이착륙장으로 귀환 후 착륙</b>';
  }
  if (drone.battery < 15 && !drone.crashed && Math.floor(simTime) % 6 === 0 && toastT <= 0) toast(drone.battery <= 0 ? '배터리 방전 — 강제 하강 중' : '배터리 부족 — 귀환하세요');
  drawMinimap();
}

// ───────── 루프 ─────────
const FIXED = 1 / 120;
let acc = 0, last = performance.now(), frames = 0, fpsT = 0, fps = 0;
const q = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
function syncDrone(dt) {
  D.root.position.set(drone.x, drone.y, drone.z);
  eul.set(-drone.pitch, drone.yaw, -drone.roll, 'YXZ'); D.body.quaternion.copy(q.setFromEuler(eul));
  const spin = drone.crashed ? 0 : drone.landed ? 6 : 60 + drone.throttleOut * 40;
  for (const p of D.props) p.blade.rotation.y += p.dir * spin * dt;
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  frames++; fpsT += dt; if (fpsT >= 1) { fps = frames / fpsT; frames = 0; fpsT = 0; }
  if (playing && !paused) {
    const inp = override ? { throttle: 0, yaw: 0, pitch: 0, roll: 0, sport: false, ...override } : readInput(dt);
    acc += dt;
    if (REAL && !world.ready) acc = 0; // 실사 지형이 준비될 때까지 대기
    const prev = { x: drone.x, y: drone.y, z: drone.z };
    while (acc >= FIXED) { step(FIXED, inp); acc -= FIXED; }
    sweep(prev);
    if (audio) {
      const t = audio.ctx.currentTime, on = soundOn && !drone.crashed;
      audio.gain.gain.setTargetAtTime(on ? (drone.landed ? 0.012 : 0.045) : 0, t, 0.1);
      const f = 95 + drone.throttleOut * 150 + Math.hypot(drone.vx, drone.vz) * 1.2;
      audio.o1.frequency.setTargetAtTime(f, t, 0.08); audio.o2.frequency.setTargetAtTime(f * 1.5, t, 0.08);
    }
  } else if (audio) audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.1);
  world.animate(dt);
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show'); }
  const pulse = 0.75 + Math.sin(now / 200) * 0.2;
  if (mission.active && mission.idx < RINGS.length) ringMeshes[mission.idx].material.opacity = pulse;
  render(dt);
}
function sweep(prev) {
  if (!world.sweep) return;
  const was = drone.crashed;
  world.sweep(drone, prev, crash);
  if (!was && drone.crashed) onCrash();
}
let realT = 0;
function bstat() { const v = world.vworld; if (v && v.state === 'done') return ` · 브이월드 건물 ${v.models}`; const o = world.osm; if (!o) return ''; return o.state === 'done' ? ` · 건물 ${o.count.toLocaleString()}` : o.state === 'error' ? ' · 건물 못 받음' : ' · 건물 받는 중'; }
function tileStat() {
  const s = world.stats();
  const full = s.mb > s.capMb * 0.97;
  $('tTiles').textContent = `지형 ${s.mb.toFixed(s.mb < 10 ? 1 : 0)}MB${s.downloading ? ` · 받는 중 ${s.downloading}` : ''}${s.tileErrors ? ` · 오류 ${s.tileErrors}` : ''}${full ? ' · 메모리 가득' : ''}${bstat()}`;
  $('tTiles').classList.toggle('hot', !!s.tileErrors || full);
  $('tTiles').title = [s.firstTileError, world.vworld && world.vworld.error && '브이월드: ' + world.vworld.error, world.osm && world.osm.error].filter(Boolean).join('\n');
}
function realFrame(dt) {
  if (!REAL) return;
  world.update(camera);
  realT += dt; if (realT < 0.5) return; realT = 0;
  if (world.ready) { placeRings(); RINGS.forEach((r) => world.fixRing(r)); }
  $('tTiles').style.display = ''; tileStat();
  $('attrib').textContent = world.attributions() ? `지도 데이터: Google · ${world.attributions()}` : 'Google';
  const pr = Math.round((world.progress || 0) * 100);
  $('realstat').textContent = world.failed ? '실사 지형을 불러오지 못했습니다' : world.ready ? `실사 지형 로딩 ${pr}%` : `실사 지형 불러오는 중… ${pr}%`;
  if (playing && !world.ready && !world.failed) toast('실사 지형 불러오는 중… 잠시만 기다리세요');
}
function render(dt = 1 / 60) {
  syncDrone(dt);
  updateCamera(dt);
  realFrame(dt);
  sun.position.set(drone.x + sunDir.x * 1200, drone.y + sunDir.y * 1200, drone.z + sunDir.z * 1200);
  sun.target.position.set(drone.x, drone.y, drone.z);
  sky.position.copy(camera.position); stars.position.copy(camera.position);
  updateLabels();
  updateHUD(dt);
  renderer.render(scene, camera);
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// 메뉴 뒤 배경: 롯데월드타워를 바라보는 장면
drone.y = GROUND_OFF;
camera.position.set(420, 160, 1250);
$('loading').classList.add('gone');
requestAnimationFrame(frame);

// ───────── 테스트용 API ─────────
window.__sim = {
  ready: true,
  state: () => ({ x: drone.x, y: drone.y, z: drone.z, vx: drone.vx, vy: drone.vy, vz: drone.vz, speed: Math.hypot(drone.vx, drone.vy, drone.vz), yaw: drone.yaw, pitch: drone.pitch, roll: drone.roll, battery: drone.battery, crashed: drone.crashed, crashReason: drone.crashReason, landed: drone.landed, flightMode: drone.flightMode, cam: CAMS[camMode] }),
  setInput: (i) => { override = i ? { ...i } : null; },
  advance: (sec) => { const inp = { throttle: 0, yaw: 0, pitch: 0, roll: 0, sport: false, ...(override || {}) }; for (let t = 0; t < sec; t += FIXED) { const prev = { x: drone.x, y: drone.y, z: drone.z }; step(FIXED, inp); sweep(prev); } return window.__sim.state(); },
  reset: () => { if (!playing) begin(false); else resetDrone(); },
  teleport: (x, y, z, yaw = 0) => { const m = drone.flightMode; drone = createDrone(x, z, yaw); drone.y = y; drone.landed = false; drone.flightMode = m; $('crash').classList.remove('show'); camSnap = true; },
  startMission: () => { if (!playing) begin(true); else startMission(); },
  mission: () => ({ active: mission.active, idx: mission.idx, total: RINGS.length, done: mission.done, elapsed: mission.elapsed }),
  rings: () => RINGS.map(({ x, y, z }) => ({ x, y, z })),
  info: () => ({ buildings: world.buildingCount, trees: world.treeCount, map: REAL ? 'real' : 'proc' }),
  render: () => render(1 / 60),
  ktxReady: () => (REAL ? world.ktxReady() : Promise.resolve(false)),
  real: () => ({ map: REAL ? 'real' : 'proc', ready: REAL ? world.ready : true, failed: REAL ? world.failed : false, home: { x: HOME.x, z: HOME.z }, homeFloor: world.floorAt ? world.floorAt(HOME.x, HOME.z, 1000) : 0, osm: REAL ? world.osm : null, vworld: REAL ? world.vworld : null }),
  floor: (x, z) => (world.floorAt ? world.floorAt(x, z, 1000) : 0),
  fps: () => fps,
};
