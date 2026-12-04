// Google 실사 3D 타일로 만든 실제 잠실 (원점 = 롯데월드타워, +X 동쪽, -Z 북쪽, +Y 위)
import * as THREE from 'three';
import { TilesRenderer, WGS84_ELLIPSOID } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin, GLTFExtensionsPlugin, TileCompressionPlugin, UnloadTilesPlugin, ReorientationPlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import basisJs from 'embed:basis-js';
import basisWasm from 'embed:basis-wasm';
import dracoWrapper from 'embed:draco-wrapper';
import dracoWasm from 'embed:draco-wasm';
import { fetchBuildings, buildBuildings, OSM_BBOX } from './osm.js';

// 번들에 내장한 디코더를 쓰는 DRACOLoader (외부 CDN 없이 동작)
class EmbeddedDracoLoader extends DRACOLoader {
  _loadLibrary(url, type) {
    if (type === 'arraybuffer') return Promise.resolve(dracoWasm.slice().buffer);
    return Promise.resolve(dracoWrapper);
  }
}

// Google 오류 응답 → 원인 설명
function explain(status, body) {
  let reason = '', message = '';
  try { const j = JSON.parse(body); const e = j.error || j; message = e.message || ''; reason = (e.details || []).map((d) => d.reason).filter(Boolean)[0] || e.status || ''; } catch (e) { message = body.slice(0, 160); }
  const t = `${reason} ${message}`;
  let why;
  if (/API_KEY_INVALID|API key not valid|INVALID_ARGUMENT.*key/i.test(t)) why = '키가 유효하지 않습니다. 복사할 때 앞뒤 글자가 빠졌거나 공백이 섞였는지, 키를 삭제·재발급하지 않았는지 확인하세요.';
  else if (/BILLING|billing/.test(t)) why = '결제 계정이 이 프로젝트에 연결되지 않았습니다. 결제 메뉴에서 프로젝트에 결제 계정을 연결하세요.';
  else if (/SERVICE_DISABLED|has not been used|is disabled|not been enabled/i.test(t)) why = 'Map Tiles API가 이 프로젝트에서 사용 설정되지 않았습니다. API 라이브러리에서 "Map Tiles API"를 사용 설정하세요. 방금 켰다면 5~10분 뒤 다시 시도하세요.';
  else if (/API_KEY_SERVICE_BLOCKED|are blocked|blocked/i.test(t) && !/REFERRER|ANDROID|IOS|IP_ADDRESS/.test(t)) why = '키의 "API 제한사항"에 Map Tiles API가 빠져 있습니다. 키 설정에서 Map Tiles API를 체크하세요.';
  else if (/REFERRER|referer/i.test(t)) why = '키에 웹사이트(HTTP 리퍼러) 제한이 걸려 있습니다. 파일로 열면 주소 정보가 없어 차단됩니다. "애플리케이션 제한사항"을 "없음"으로 바꾸세요.';
  else if (/ANDROID|IOS|IP_ADDRESS/i.test(t)) why = '키에 Android 앱·iOS 앱·IP 주소 제한이 걸려 있습니다. "애플리케이션 제한사항"을 "없음"으로 바꾸세요.';
  else if (status === 429 || /RESOURCE_EXHAUSTED|RATE_LIMIT|quota/i.test(t)) why = '오늘 사용 한도(할당량)를 다 썼습니다. 내일 자동으로 풀리며, 그동안은 근사 지도로 비행할 수 있습니다.';
  else why = 'Google이 요청을 거절했습니다.';
  return `${why}\n[HTTP ${status}${reason ? ' · ' + reason : ''}] ${message}`.trim();
}

async function diagnose(apiKey, fallback) {
  let r;
  try { r = await fetch(`https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(apiKey)}`); }
  catch (e) {
    return `Google 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요. 연결이 정상이라면, 이 브라우저가 내 기기의 파일(file://)에서 외부로 나가는 요청을 막고 있을 수 있습니다 → 이 경우 웹 주소로 여는 방식이 필요합니다.\n[${e.message || e}] ${location.protocol}`;
  }
  if (r.ok) return `키와 Map Tiles API 설정은 정상입니다. 지도 조각을 받는 중 문제가 생겼습니다.\n[${fallback}]`;
  let body = ''; try { body = await r.text(); } catch (e) { /* 무시 */ }
  return explain(r.status, body);
}

// 브이월드 3D 건물 (표준 3D Tiles: b3dm + Draco + KTX2 텍스처, 키 불필요)
// 주소는 브이월드 WebGL 지도에서 쓰는 비공개 경로 → 바뀌면 여기만 수정
export const VWORLD_TILESETS = [
  'https://cdn.vworld.kr/TDServer/services/map4/TG9ENA.json', // LoD4 (사진 외벽)
  'https://cdn.vworld.kr/TDServer/services/map4/TG9EMw.json', // LoD3
];

// KTX2 텍스처 변환기를 번들에 내장 (외부 CDN 없이)
function makeKtx2(renderer) {
  const manager = new THREE.LoadingManager();
  const js = URL.createObjectURL(new Blob([basisJs], { type: 'text/javascript' }));
  const wasm = URL.createObjectURL(new Blob([basisWasm], { type: 'application/wasm' }));
  manager.setURLModifier((u) => (u.endsWith('basis_transcoder.js') ? js : u.endsWith('basis_transcoder.wasm') ? wasm : u));
  const k = new KTX2Loader(manager);
  k.setTranscoderPath('embedded/');
  k.detectSupport(renderer);
  return k;
}

const D2R = Math.PI / 180;
export const ORIGIN = { lat: 37.51253, lon: 127.1025 };

// 실제 위경도 (y = 지면 기준 최소 높이, 실제 지형에 맞춰 자동 상향)
const REAL_HOME = { lat: 37.51155, lon: 127.10395 };
const REAL_RINGS = [
  { lat: 37.50885, lon: 127.10550, y: 35, name: '석촌호수 동호' },
  { lat: 37.50960, lon: 127.09850, y: 70, name: '매직아일랜드 상공' },
  { lat: 37.51330, lon: 127.10010, y: 120, name: '잠실역 사거리' },
  { lat: 37.51172, lon: 127.10250, y: 300, name: '롯데월드타워 300m' },
  { lat: 37.51253, lon: 127.10250, y: 620, name: '롯데월드타워 정상 위' },
  { lat: 37.52650, lon: 127.09600, y: 60, name: '한강 상공' },
  { lat: 37.51570, lon: 127.07280, y: 95, name: '잠실종합운동장 주경기장' },
];
const REAL_LANDMARKS = [
  { lat: 37.51253, lon: 127.10250, y: 575, name: '롯데월드타워', far: 12000 },
  { lat: 37.50960, lon: 127.09850, y: 60, name: '롯데월드 매직아일랜드', far: 2500 },
  { lat: 37.50885, lon: 127.10550, y: 15, name: '석촌호수', far: 2000 },
  { lat: 37.51570, lon: 127.07280, y: 70, name: '잠실종합운동장 주경기장', far: 5000 },
  { lat: 37.51210, lon: 127.07190, y: 45, name: '잠실야구장', far: 4000 },
  { lat: 37.51330, lon: 127.10010, y: 20, name: '잠실역', far: 1500 },
  { lat: 37.52650, lon: 127.09600, y: 10, name: '한강', far: 6000 },
  { lat: 37.52080, lon: 127.12150, y: 40, name: '올림픽공원', far: 5000 },
  { lat: REAL_HOME.lat, lon: REAL_HOME.lon, y: 6, name: '이착륙장 (HOME)', far: 900 },
];

export function buildRealWorld(scene, renderer, camera, apiKey, onError) {
  const tiles = new TilesRenderer();
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: apiKey, autoRefreshToken: true }));
  const draco = new EmbeddedDracoLoader();
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new TileCompressionPlugin());
  tiles.registerPlugin(new UnloadTilesPlugin());
  tiles.registerPlugin(new ReorientationPlugin({ lat: ORIGIN.lat * D2R, lon: ORIGIN.lon * D2R, height: 0, recenter: true }));
  // 상세도: Google 권장(20)보다 조금 높게. 너무 낮추면 메모리가 차서 가까운 건물을 못 받음
  tiles.errorTarget = 16;
  // 메모리 한도: 꽉 차면 새 조각을 거절하므로 기기별로 넉넉하게
  const touch = matchMedia('(pointer: coarse)').matches;
  const GB = 1024 ** 3;
  tiles.lruCache.maxBytesSize = (touch ? 0.6 : 1.0) * GB;
  tiles.lruCache.minBytesSize = (touch ? 0.45 : 0.8) * GB;
  tiles.lruCache.maxSize = 12000; tiles.lruCache.minSize = 9000;
  // 플러그인 좌표계(서=+X, 북=+Z)를 시뮬레이터 좌표계(동=+X, 북=-Z)로 180° 회전
  const holder = new THREE.Group(); holder.rotation.y = Math.PI;
  holder.add(tiles.group); scene.add(holder);
  tiles.setCamera(camera);
  tiles.setResolutionFromRenderer(camera, renderer);

  let rootLoaded = false, failed = false, models = 0, tileErrors = 0, firstTileError = '';
  const fail = async (msg) => { if (failed) return; failed = true; const text = await diagnose(apiKey, msg); onError && onError(text); };
  tiles.addEventListener('load-root-tileset', () => {
    rootLoaded = true;
    // 루트는 받았는데 지도 조각이 하나도 안 들어오면 원인 표시
    setTimeout(() => { if (!models && tileErrors) fail(firstTileError); }, 25000);
  });
  tiles.addEventListener('load-model', () => { models++; });
  tiles.addEventListener('load-error', (e) => {
    const msg = String(e?.error?.message || e?.error || '알 수 없는 오류');
    if (!rootLoaded) { fail(msg); return; }
    tileErrors++; if (!firstTileError) firstTileError = msg; // 조각 하나의 일시적 실패는 무시
  });
  setTimeout(() => { if (!rootLoaded) fail('30초 안에 응답이 없습니다'); }, 30000);

  const v = new THREE.Vector3();
  function toLocal(lat, lon) {
    holder.updateMatrixWorld(true);
    WGS84_ELLIPSOID.getCartographicToPosition(lat * D2R, lon * D2R, 0, v);
    v.applyMatrix4(tiles.group.matrixWorld);
    return { x: v.x, z: v.z, yEll: v.y };
  }

  const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
  const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3(), d = new THREE.Vector3();
  const bgroup = new THREE.Group(); bgroup.name = 'osm'; scene.add(bgroup);
  function cast(ox, oy, oz, dx, dy, dz, far, terrainOnly = false) {
    if (!rootLoaded) return null;
    ray.set(o.set(ox, oy, oz), d.set(dx, dy, dz).normalize()); ray.far = far;
    if (terrainOnly) return ray.intersectObject(tiles.group, true)[0] || null;
    const t = [tiles.group];
    if (bgroup.visible) t.push(bgroup);
    if (vtiles) t.push(vtiles.group);
    return ray.intersectObjects(t, true)[0] || null;
  }
  function surfaceY(x, z, fromY = 2500) { const h = cast(x, fromY, z, 0, -1, 0, fromY + 500); return h ? h.point.y : null; }

  let calibrated = false;
  const home = { x: 0, z: 0 };
  const rings = REAL_RINGS.map((r) => ({ ...r, x: 0, z: 0, fixed: false }));
  const landmarks = REAL_LANDMARKS.map((l) => ({ ...l, x: 0, z: 0 }));

  function placeAll() {
    Object.assign(home, toLocal(REAL_HOME.lat, REAL_HOME.lon));
    for (const r of rings) Object.assign(r, toLocal(r.lat, r.lon));
    for (const l of landmarks) Object.assign(l, toLocal(l.lat, l.lon));
  }

  // 이착륙장 지면 높이를 0으로 맞춤 (타원체 높이 → 지면 기준)
  function calibrate() {
    if (calibrated || !rootLoaded) return;
    placeAll();
    const y = surfaceY(home.x, home.z);
    if (y === null) return;
    holder.position.y -= y; holder.updateMatrixWorld(true);
    calibrated = true;
  }

  // 링이 실제 건물에 묻히지 않도록 지표/옥상 + 25m 이상으로 올림
  function fixRing(r) {
    if (r.fixed || !calibrated) return;
    const y = surfaceY(r.x, r.z);
    if (y === null) return;
    if (r.name.startsWith('롯데월드타워 정상')) r.y = Math.max(r.y, y + 50); else r.y = Math.max(r.y, y + 25);
    r.fixed = true;
  }

  // ── OpenStreetMap 건물 (Google 타일에 한국 건물 입체가 없어서 보완) ──
  const osm = { state: 'loading', count: 0, error: '', data: null };
  fetchBuildings(OSM_BBOX).then((j) => { osm.data = j; }).catch((e) => { osm.state = 'error'; osm.error = String(e.message || e); console.warn('OSM 건물:', osm.error); });
  function buildOsm() {
    holder.updateMatrixWorld(true);
    const M = tiles.group.matrixWorld.clone(), p = new THREE.Vector3();
    const toXZ = (lat, lon) => { WGS84_ELLIPSOID.getCartographicToPosition(lat * D2R, lon * D2R, 0, p); p.applyMatrix4(M); return [p.x, p.z]; };
    const G = 160, gcache = new Map();
    const node = (i, j) => { const k = i + ',' + j; if (!gcache.has(k)) { const h = cast(i * G, 2500, j * G, 0, -1, 0, 3500, true); gcache.set(k, h ? h.point.y : 0); } return gcache.get(k); };
    const groundAt = (x, z) => {
      const fx = x / G, fz = z / G, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
      return (node(i, j) * (1 - tx) + node(i + 1, j) * tx) * (1 - tz) + (node(i, j + 1) * (1 - tx) + node(i + 1, j + 1) * tx) * tz;
    };
    const skip = (x, z) => Math.hypot(x - home.x, z - home.z) < 18;
    skip.inside = (poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > home.z) !== (zj > home.z) && home.x < ((xj - xi) * (home.z - zi)) / (zj - zi) + xi) c = !c; } return c; };
    const t0 = performance.now();
    const res = buildBuildings(osm.data, toXZ, groundAt, skip);
    bgroup.add(res.group);
    // 롯데월드타워가 데이터에 없거나 낮게 들어 있으면 직접 세움
    const [tx, tz] = toXZ(37.51253, 127.10250);
    if (!(res.tallest.h > 400 && Math.hypot(res.tallest.x - tx, res.tallest.z - tz) < 150)) bgroup.add(lotteTower(tx, groundAt(tx, tz), tz));
    bgroup.updateMatrixWorld(true);
    osm.count = res.count; osm.state = 'done'; osm.data = null;
    for (const r of rings) r.fixed = false; // 링을 새 옥상 위로 다시 맞춤
    fcache = { x: 1e9, z: 1e9, y: 1e9, v: 0 };
    console.info(`OSM 건물 ${res.count}개, ${(performance.now() - t0).toFixed(0)}ms`);
  }

  // ── 브이월드 3D 건물 (사진 외벽). 실패하면 OSM 건물 유지 ──
  const vw = { state: 'loading', models: 0, error: '', url: '', offset: 0, aligned: false };
  const ktx = makeKtx2(renderer);
  const voff = new THREE.Group(); voff.name = 'vworld'; holder.add(voff);
  let vtiles = null, vIdx = 0;
  const vsamples = [], vpending = [];
    function startVWorld() {
    if (vIdx >= VWORLD_TILESETS.length) { vw.state = 'error'; return; }
    vw.url = VWORLD_TILESETS[vIdx];
    const t = new TilesRenderer(vw.url);
    t.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco, ktxLoader: ktx, autoDispose: false }));
    t.registerPlugin(new UnloadTilesPlugin());
    t.registerPlugin(new ReorientationPlugin({ lat: ORIGIN.lat * D2R, lon: ORIGIN.lon * D2R, height: 0, recenter: true }));
    t.errorTarget = 16;
    t.lruCache.maxBytesSize = (matchMedia('(pointer: coarse)').matches ? 0.4 : 0.7) * 1024 ** 3;
    t.lruCache.minBytesSize = t.lruCache.maxBytesSize * 0.75;
    let vroot = false;
    t.addEventListener('load-root-tileset', () => { vroot = true; vw.state = 'root'; });
    t.addEventListener('load-error', (e) => {
      const msg = String(e?.error?.message || e?.error || '알 수 없는 오류');
      if (!vroot) {
        vw.error = `${vw.url.split('/').pop()}: ${msg}`;
        console.warn('브이월드 타일셋 실패:', vw.error);
        voff.remove(t.group); t.dispose(); vtiles = null; vIdx++; startVWorld();
      }
    });
    t.addEventListener('load-model', (e) => {
      vw.models++;
      if (vw.models === 1) { vw.state = 'done'; bgroup.visible = false; fcache = { x: 1e9, z: 1e9, y: 1e9, v: 0 }; for (const r of rings) r.fixed = false; }
      if (!vw.aligned && e.scene) vpending.push(e.scene);
    });
    voff.add(t.group);
    vtiles = t;
  }
  // 브이월드 건물 바닥 높이를 Google 지형 높이에 맞춤 (높이 기준 차이 보정)
  function sampleAlign(obj) {
    obj.updateMatrixWorld(true);
    // 30m 칸마다 가장 낮은 꼭짓점(=건물 바닥) → 그 자리 Google 지형 높이와 비교
    const cells = new Map(), pv = new THREE.Vector3();
    obj.traverse((m) => {
      const pos = m.isMesh && m.geometry && m.geometry.getAttribute('position');
      if (!pos) return;
      const step = Math.max(1, Math.floor(pos.count / 3000));
      for (let i = 0; i < pos.count; i += step) {
        pv.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        const k = Math.floor(pv.x / 30) + ',' + Math.floor(pv.z / 30);
        const c = cells.get(k);
        if (!c || pv.y < c.y) cells.set(k, { x: pv.x, y: pv.y, z: pv.z });
      }
    });
    let n = 0;
    for (const c of cells.values()) {
      if (n++ > 12) break;
      const h = cast(c.x, 3000, c.z, 0, -1, 0, 6000, true);
      if (h) vsamples.push(c.y - h.point.y);
    }
    if (vsamples.length >= 5) {
      const m = [...vsamples].sort((a, b) => a - b)[vsamples.length >> 1];
      vsamples.length = 0;
      voff.position.y -= m; voff.updateMatrixWorld(true); vw.offset = voff.position.y;
      fcache = { x: 1e9, z: 1e9, y: 1e9, v: 0 };
      for (const r of rings) r.fixed = false;
      if (Math.abs(m) < 0.5) vw.aligned = true;
      else sampleAlign(obj); // 같은 조각으로 한 번 더 확인
    }
  }
  startVWorld();

  let fcache = { x: 1e9, z: 1e9, y: 1e9, v: 0 };
  return {
    kind: 'real', tiles, home, rings, landmarks,
    get ready() { return calibrated; },
    get failed() { return failed; },
    get progress() { return tiles.loadProgress; },
    stats() {
      const st = tiles.stats || {};
      return { mb: (tiles.lruCache.cachedBytes || 0) / 1048576, capMb: tiles.lruCache.maxBytesSize / 1048576, models, tileErrors, firstTileError, refused: st.refused || 0, downloading: (st.downloading || 0) + (st.queued || 0) };
    },
    update(cam) {
      cam.updateMatrixWorld();
      tiles.setCamera(cam); tiles.setResolutionFromRenderer(cam, renderer);
      tiles.update();
      if (vtiles) { vtiles.setCamera(cam); vtiles.setResolutionFromRenderer(cam, renderer); vtiles.update(); }
      // 지형 보정이 끝난 뒤 브이월드 높이 맞춤 (한 프레임에 한 조각씩)
      if (calibrated && vpending.length) { const sc = vpending.shift(); if (!vw.aligned && sc.parent) sampleAlign(sc); if (vw.aligned) vpending.length = 0; }
      if (!calibrated) calibrate();
      else if (osm.data && osm.state === 'loading') { try { buildOsm(); } catch (e) { osm.state = 'error'; osm.error = String(e.message || e); osm.data = null; console.warn('OSM 건물 생성 실패:', e); } }
    },
    get vworld() { return { ...vw }; },
    ktxReady() { return ktx.init().then(() => true); },
    get osm() { return { state: osm.state, count: osm.count, error: osm.error }; },
    fixRing,
    floorAt(x, z, y) {
      if (Math.abs(x - fcache.x) < 0.4 && Math.abs(z - fcache.z) < 0.4 && Math.abs(y - fcache.y) < 0.4) return fcache.v;
      const h = cast(x, y + 3, z, 0, -1, 0, 3000);
      fcache = { x, z, y, v: h ? h.point.y : fcache.v };
      return fcache.v;
    },
    // 이동 구간을 광선으로 훑어 건물/지면 측면 충돌 검사
    sweep(s, prev, crash) {
      const dx = s.x - prev.x, dy = s.y - prev.y, dz = s.z - prev.z, len = Math.hypot(dx, dy, dz);
      if (len < 1e-3 || s.crashed) return;
      const h = cast(prev.x, prev.y, prev.z, dx, dy, dz, len + 0.6);
      if (!h) return;
      const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      if (n.y > 0.7 && dy < 0) return; // 위에서 내려오는 경우는 지면 판정에 맡김
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      if (speed > 4) {
        crash(s, h.point.y > 25 ? '건물에 충돌' : '지형·구조물에 충돌');
        const back = Math.max(0, h.distance - 0.6) / len;
        s.x = prev.x + dx * back; s.y = prev.y + dy * back; s.z = prev.z + dz * back;
        s.vx = -s.vx * 0.15; s.vz = -s.vz * 0.15; s.vy = Math.min(s.vy, 0);
        return;
      }
      const back = Math.max(0, h.distance - 0.6) / len;
      s.x = prev.x + dx * back; s.y = prev.y + dy * back; s.z = prev.z + dz * back;
      const vn = s.vx * n.x + s.vy * n.y + s.vz * n.z;
      if (vn < 0) { s.vx -= vn * n.x; s.vy -= vn * n.y; s.vz -= vn * n.z; }
    },
    attributions() { const g = tiles.getAttributions().filter((a) => a.type === 'string').map((a) => a.value).join(' · '); return [g, vw.state === 'done' ? '건물 3D 출처: 브이월드' : osm.state === 'done' ? '건물 © OpenStreetMap 기여자' : ''].filter(Boolean).join(' · '); },
    animate() {},
    setNight() {},
    resize() { tiles.setResolutionFromRenderer(camera, renderer); },
  };
}

// 롯데월드타워 (555m, 아래가 넓고 위로 갈수록 가늘어지는 둥근 사각 단면)
function lotteTower(x, g, z) {
  const grp = new THREE.Group();
  const H = 555, rings = 40, seg = 32, pos = [], nor = [];
  const prof = (t) => 1 - 0.78 * Math.pow(t, 1.35);
  const pt = (t, k) => {
    const a = (k / seg) * Math.PI * 2 + Math.PI / 4, r = 34 * prof(t);
    const c = Math.cos(a), s = Math.sin(a), e = 0.35; // 둥근 사각형
    const sx = Math.sign(c) * Math.pow(Math.abs(c), e), sz = Math.sign(s) * Math.pow(Math.abs(s), e);
    return [x + sx * r, g - 3 + t * (H + 3), z + sz * r];
  };
  for (let i = 0; i < rings; i++) {
    const t0 = i / rings, t1 = (i + 1) / rings;
    for (let k = 0; k < seg; k++) {
      const a = pt(t0, k), b = pt(t0, k + 1), c = pt(t1, k + 1), d = pt(t1, k);
      pos.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  // 바깥쪽 법선 확인 (아니면 뒤집기)
  const n = geo.getAttribute('normal'), p0 = geo.getAttribute('position');
  if ((p0.getX(0) - x) * n.getX(0) + (p0.getZ(0) - z) * n.getZ(0) < 0) {
    for (let i = 0; i < pos.length; i += 9) for (let j = 0; j < 3; j++) { const t = pos[i + 3 + j]; pos[i + 3 + j] = pos[i + 6 + j]; pos[i + 6 + j] = t; }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  }
  // 꼭대기 뚜껑 (위에서 보이는 앞면)
  const top = H + g - 3 + 3, cap = [];
  for (let k = 0; k < seg; k++) {
    const a = pt(1, k), b = pt(1, k + 1);
    const cr = (a[0] - x) * (b[2] - z) - (a[2] - z) * (b[0] - x);
    if (cr < 0) cap.push(x, top, z, ...a, ...b); else cap.push(x, top, z, ...b, ...a);
  }
  const all = [...geo.getAttribute('position').array, ...cap];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(all, 3)); geo.computeVertexNormals();
  geo.computeBoundingSphere();
  grp.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xb9c6d2, emissive: 0x1c2630 })));
  grp.name = 'lotte-tower';
  return grp;
}
