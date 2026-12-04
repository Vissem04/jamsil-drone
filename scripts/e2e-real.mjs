// 실사 모드 검증: Google 타일 서버 주소를 가짜 3D 타일(실제 잠실 좌표)로 가로채서
// 좌표 방향·지면 보정·광선 충돌·옥상 착륙·오류 처리를 확인한다.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'test-output');
fs.mkdirSync(OUT, { recursive: true });

// ── 가짜 타일셋: 지면 4km + 상자 A(동쪽 300m, 높이 200m) + 상자 B(북쪽 300m, 높이 100m)
const LAT = 37.51253 * Math.PI / 180, LON = 127.1025 * Math.PI / 180, H0 = 40;
function enuToEcef(H = H0) {
  const a = 6378137, e2 = 6.69437999014e-3, sp = Math.sin(LAT), cp = Math.cos(LAT), sl = Math.sin(LON), cl = Math.cos(LON);
  const N = a / Math.sqrt(1 - e2 * sp * sp);
  const X = (N + H) * cp * cl, Y = (N + H) * cp * sl, Z = (N * (1 - e2) + H) * sp;
  return [-sl, cl, 0, 0, -sp * cl, -sp * sl, cp, 0, cp * cl, cp * sl, sp, 0, X, Y, Z, 1];
}
function makeGlb(withBoxes = true, vw = false) {
  const pos = [], idx = [];
  const quad = (a, b, c, d) => { const o = pos.length / 3; pos.push(...a, ...b, ...c, ...d); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  // glTF 좌표: x=동, y=위, z=남
  if (!vw) quad([-2000, 0, 2000], [2000, 0, 2000], [2000, 0, -2000], [-2000, 0, -2000]);
  const box = (e, n, s, h) => {
    const x0 = e - s / 2, x1 = e + s / 2, z0 = -n - s / 2, z1 = -n + s / 2;
    quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]);
    quad([x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0]);
    quad([x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1]);
    quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]);
    quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]);
  };
  if (vw) { box(-300, -300, 40, 50); box(-450, -300, 30, 30); box(-300, -450, 30, 30); box(-450, -450, 30, 30); box(-600, -300, 30, 30); box(-300, -600, 30, 30); }
  else if (withBoxes) { box(300, 0, 50, 200); box(0, 300, 40, 100); }
  const pb = Buffer.from(new Float32Array(pos).buffer), ib = Buffer.from(new Uint16Array(idx).buffer);
  const ipad = Buffer.alloc((4 - (ib.length % 4)) % 4);
  const bin = Buffer.concat([pb, ib, ipad]);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.6, 0.7, 0.6, 1], metallicFactor: 0 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pb.length, target: 34962 }, { buffer: 0, byteOffset: pb.length, byteLength: ib.length, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max }, { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' }],
  };
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const c0 = Buffer.alloc(8); c0.writeUInt32LE(js.length, 0); c0.writeUInt32LE(0x4e4f534a, 4);
  const c1 = Buffer.alloc(8); c1.writeUInt32LE(bin.length, 0); c1.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, c0, js, c1, bin]);
}
const tileset = {
  asset: { version: '1.0', copyright: 'Mock Jamsil' }, geometricError: 100,
  root: { transform: enuToEcef(), boundingVolume: { sphere: [0, 0, 0, 3000] }, geometricError: 500, refine: 'REPLACE', children: [
    { boundingVolume: { sphere: [0, 0, 0, 3000] }, geometricError: 300, content: { uri: '/v1/3dtiles/datasets/mock/files/sub.json?session=mocksession' } },
    { boundingVolume: { sphere: [0, 0, 0, 3000] }, geometricError: 0, content: { uri: '/v1/3dtiles/datasets/mock/files/broken.glb?session=mocksession' } },
  ] },
};
// Google처럼 외부 타일셋(json)을 거쳐 거친 평면 → 상세(건물) 순으로 세분화
const subTileset = {
  asset: { version: '1.0', copyright: 'Mock Jamsil' }, geometricError: 300,
  root: { boundingVolume: { sphere: [0, 0, 0, 3000] }, geometricError: 60, refine: 'REPLACE', content: { uri: 'coarse.glb?session=mocksession' }, children: [
    { boundingVolume: { sphere: [0, 0, 0, 1500] }, geometricError: 0, content: { uri: 'jamsil.glb?session=mocksession' } },
  ] },
};
const rawGlb = makeGlb();
// Google 타일처럼 Draco 압축 (내장 디코더 검증용)
async function dracoGlb(buf) {
  const req = createRequire('/tmp/claude-0/s/537248631771/scratchpad/gt/package.json');
  const { NodeIO } = req('@gltf-transform/core');
  const { KHRDracoMeshCompression } = req('@gltf-transform/extensions');
  const draco3d = req('draco3dgltf');
  const io = new NodeIO().registerExtensions([KHRDracoMeshCompression]).registerDependencies({ 'draco3d.encoder': await draco3d.createEncoderModule() });
  const doc = await io.readBinary(new Uint8Array(buf));
  doc.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({ method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER });
  return Buffer.from(await io.writeBinary(doc));
}
const glb = await dracoGlb(rawGlb);
const coarseGlb = await dracoGlb(makeGlb(false));
// 가짜 브이월드: b3dm(헤더 + glb), 높이 기준을 일부러 23m 어긋나게 (지오이드 차이 흉내) → 자동 보정 확인
function b3dm(glbBuf) {
  let ft = Buffer.from(JSON.stringify({ BATCH_LENGTH: 0 })); ft = Buffer.concat([ft, Buffer.alloc((8 - ((28 + ft.length) % 8)) % 8, 0x20)]);
  const h = Buffer.alloc(28); h.write('b3dm', 0); h.writeUInt32LE(1, 4); h.writeUInt32LE(28 + ft.length + glbBuf.length, 8); h.writeUInt32LE(ft.length, 12);
  return Buffer.concat([h, ft, glbBuf]);
}
const vwB3dm = b3dm(await dracoGlb(makeGlb(false, true)));
const vwTileset = { asset: { version: '1.0' }, geometricError: 200, root: { transform: enuToEcef(H0 + 23), boundingVolume: { sphere: [0, 0, 0, 2000] }, geometricError: 100, refine: 'REPLACE', children: [
  { boundingVolume: { sphere: [-400, 0, 400, 600] }, geometricError: 0, content: { uri: 'bld/0.b3dm' } } ] } };
console.log(`mock glb: raw ${rawGlb.length}B → draco ${glb.length}B, KHR_draco=${glb.includes('KHR_draco_mesh_compression')}`);

const results = [];
const rec = (name, pass, detail) => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const url = 'file://' + path.join(ROOT, 'dist/index.html');

// 가짜 OpenStreetMap 건물: 서쪽 사각 건물(높이 60), 북서쪽 10층(33m), 남서쪽 외곽선+부분(80m)
const toLL = (x, z) => ({ lat: 37.51253 - z / 111000, lon: 127.1025 + x / 88310 });
const sq = (x, z, s) => [[x - s, z - s], [x + s, z - s], [x + s, z + s], [x - s, z + s], [x - s, z - s]].map(([a, b]) => toLL(a, b));
const osmMock = { elements: [
  { type: 'way', id: 1, tags: { building: 'yes', height: '60' }, geometry: sq(-300, 0, 20) },
  { type: 'way', id: 2, tags: { building: 'apartments', 'building:levels': '10' }, geometry: sq(-300, -150, 15) },
  { type: 'way', id: 3, tags: { building: 'yes', height: '20' }, geometry: sq(-150, 150, 30) },
  { type: 'way', id: 4, tags: { 'building:part': 'yes', height: '80' }, geometry: sq(-150, 150, 10) },
] };
let osmHits = 0;

async function open(mode) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const keys = [];
  await page.route('https://tile.googleapis.com/**', (route) => {
    const u = new URL(route.request().url()); keys.push(u.searchParams.get('key'));
    const gerr = (reason, message) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, message, status: 'PERMISSION_DENIED', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] } }) });
    if (mode === 'bad') return gerr('API_KEY_INVALID', 'API key not valid. Please pass a valid API key.');
    if (mode === 'blocked') return gerr('API_KEY_SERVICE_BLOCKED', 'Requests to this API tile.googleapis.com method google.maps.tiles.v1.TileService.GetRoot are blocked.');
    if (mode === 'referrer') return gerr('API_KEY_HTTP_REFERRER_BLOCKED', 'Requests from referer <empty> are blocked.');
    if (mode === 'disabled') return gerr('SERVICE_DISABLED', 'Map Tiles API has not been used in project 123 before or it is disabled.');
    if (mode === 'network') return route.abort('connectionrefused');
    if (u.pathname.endsWith('broken.glb')) return route.fulfill({ status: 500, body: 'oops' });
    if (u.pathname.endsWith('root.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tileset) });
    if (u.pathname.endsWith('sub.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(subTileset) });
    if (u.pathname.endsWith('coarse.glb')) return route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: coarseGlb });
    if (u.pathname.endsWith('jamsil.glb')) return route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: glb });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.route('https://cdn.vworld.kr/**', (route) => {
    const u = new URL(route.request().url());
    if (mode !== 'vw') return route.abort('connectionreset'); // 해외 접속 차단처럼
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (u.pathname.endsWith('TG9ENA.json')) return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(vwTileset) });
    if (u.pathname.endsWith('.b3dm')) return route.fulfill({ status: 200, headers: cors, contentType: 'application/octet-stream', body: vwB3dm });
    return route.fulfill({ status: 404, headers: cors, body: '' });
  });
  await page.route('**/api/interpreter', (route) => { osmHits++; return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(osmMock) }); });
  // 실제 사용 흐름처럼: 페이지 열기 → 키 저장 → 다시 불러오기
  await page.goto(url);
  await page.waitForFunction(() => window.__sim && window.__sim.ready, null, { timeout: 60000 });
  await page.evaluate(() => { localStorage.setItem('jamsil-gkey', 'TESTKEY123'); localStorage.setItem('jamsil-map', 'real'); });
  await page.reload();
  await page.waitForFunction(() => window.__sim && window.__sim.ready, null, { timeout: 60000 });
  return { ctx, page, errors, keys };
}

try {
  const { ctx, page, errors, keys } = await open('good');
  await page.waitForFunction(() => window.__sim.real().ready, null, { timeout: 60000 });
  const r = await page.evaluate(() => window.__sim.real());
  rec('R1. 실사 모드 진입·지면 보정', r.map === 'real' && Math.abs(r.homeFloor) < 0.5, `map=${r.map} homeFloor=${r.homeFloor.toFixed(2)} home=(${r.home.x.toFixed(0)},${r.home.z.toFixed(0)})`);
  rec('R2. API 키 전달', keys.length > 0 && keys.every((k) => k === 'TESTKEY123'), `requests=${keys.length}`);
  // 거친 평면 단계에서 건물 단계까지 세분화되는지 (실제 Google 데이터 구조와 동일)
  const t0 = Date.now();
  const refined = await page.waitForFunction(() => window.__sim.floor(300, 0) > 150, null, { timeout: 40000 }).then(() => true).catch(() => false);
  rec('R12. 3단계 세분화: 평면 → 건물', refined, `상세 단계 도달 ${refined ? ((Date.now() - t0) / 1000).toFixed(1) + 's' : '실패(평면에 머묾)'}`);
  const o = await page.evaluate(() => ({ east: window.__sim.floor(300, 0), north: window.__sim.floor(0, -300), south: window.__sim.floor(0, 300) }));
  rec('R3. 방향: 동쪽 상자 x=+300 / 북쪽 상자 z=-300', Math.abs(o.east - 200) < 1.5 && Math.abs(o.north - 100) < 1.5 && Math.abs(o.south) < 1.5, `동쪽(300,0) 높이=${o.east.toFixed(1)}(기대 200) 북쪽(0,-300) 높이=${o.north.toFixed(1)}(기대 100) 남쪽=${o.south.toFixed(1)}(기대 0)`);
  await page.click('#btn-free');
  const t = await page.evaluate(() => { const s = window.__sim; s.reset(); s.setInput({ throttle: 1 }); const a = s.advance(4); s.setInput({ throttle: 0 }); const b = s.advance(2); return { a, b }; });
  rec('R4. 실사 지면에서 이륙·고도 유지', t.a.y > 15 && Math.abs(t.b.vy) < 1.5 && !t.b.crashed, `y@4s=${t.a.y.toFixed(1)} vy=${t.b.vy.toFixed(2)}`);
  const c = await page.evaluate(() => { const s = window.__sim; s.reset(); s.teleport(200, 80, 0, -Math.PI / 2); s.setInput({ pitch: 1, sport: true }); return s.advance(10); });
  rec('R5. 실사 건물 측면 충돌', c.crashed && c.crashReason.includes('충돌') && c.x < 276, `crashed=${c.crashed} reason="${c.crashReason}" x=${c.x.toFixed(1)}`);
  const l = await page.evaluate(() => { const s = window.__sim; s.reset(); s.teleport(300, 230, 0, 0); s.setInput({ throttle: -0.3 }); return s.advance(30); });
  rec('R6. 실사 옥상 착륙', l.landed && !l.crashed && Math.abs(l.y - 200.2) < 1, `landed=${l.landed} y=${l.y.toFixed(2)}`);
  const g = await page.evaluate(() => { const s = window.__sim; s.reset(); s.teleport(-200, 60, 200, 0); s.setInput({ throttle: -1, sport: true }); return s.advance(12); });
  rec('R7. 실사 지면 낙하 충돌', g.crashed && g.y < 2, `crashed=${g.crashed} reason="${g.crashReason}" y=${g.y.toFixed(2)}`);
  await page.evaluate(() => { const s = window.__sim; s.setInput(null); s.reset(); s.teleport(120, 60, 260, 0.6); s.render(); });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, 'real-01-mock.png') });
  const tag = await page.textContent('#tTiles');
  rec('R13. 지형 상태 표시 (일부러 깨뜨린 조각 1개 = 오류 1)', /지형 [\d.]+MB/.test(tag) && /오류 1/.test(tag) && !/가득/.test(tag), `"${tag}"`);
  await page.waitForFunction(() => window.__sim.real().osm && window.__sim.real().osm.state !== 'loading', null, { timeout: 30000 }).catch(() => {});
  const ob = await page.evaluate(() => { const s = window.__sim; return { osm: s.real().osm, w: s.floor(-300, 0), nw: s.floor(-300, -150), part: s.floor(-150, 150), outline: s.floor(-170, 170), tower: s.floor(0, 0) }; });
  rec('R14. OSM 건물: 높이·층수·부분 건물·롯데타워', ob.osm.state === 'done' && ob.osm.count === 3 && Math.abs(ob.w - 60) < 1 && Math.abs(ob.nw - 33) < 1 && Math.abs(ob.part - 80) < 1 && Math.abs(ob.outline) < 1 && ob.tower > 500,
    `state=${ob.osm.state} n=${ob.osm.count} 서쪽=${ob.w.toFixed(1)}(60) 10층=${ob.nw.toFixed(1)}(33) 부분=${ob.part.toFixed(1)}(80) 외곽선만=${ob.outline.toFixed(1)}(0) 타워=${ob.tower.toFixed(0)}(>500) 요청=${osmHits}`);
  const oc = await page.evaluate(() => { const s = window.__sim; s.reset(); s.teleport(-200, 30, 0, Math.PI / 2); s.setInput({ pitch: 1, sport: true }); return s.advance(10); });
  rec('R15. OSM 건물 측면 충돌', oc.crashed && oc.x > -281, `crashed=${oc.crashed} reason="${oc.crashReason}" x=${oc.x.toFixed(1)}`);
  const ol = await page.evaluate(() => { const s = window.__sim; s.reset(); s.setInput(null); s.teleport(-300, 90, 0, 0); s.setInput({ throttle: -0.3 }); return s.advance(30); });
  rec('R16. OSM 건물 옥상 착륙', ol.landed && !ol.crashed && Math.abs(ol.y - 60.2) < 1, `landed=${ol.landed} y=${ol.y.toFixed(2)}`);
  await page.evaluate(() => { const s = window.__sim; s.setInput(null); s.reset(); s.teleport(60, 60, 330, 0.55); s.render(); });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, 'real-02-osm.png') });
  const attrib = await page.textContent('#attrib');
  rec('R8. 출처 표기', /Google/.test(attrib) && /OpenStreetMap/.test(attrib), `"${attrib}"`);
  const ovl = await page.evaluate(() => document.getElementById('maperr').classList.contains('show'));
  rec('R11. 조각 하나 실패해도 오류 화면 없음 (Draco 조각 정상 표시)', !ovl, `maperr shown=${ovl}`);
  // 이 시나리오에서 브이월드는 해외 차단처럼 일부러 끊음 → 그 접속 실패 로그만 제외
  const realErr = errors.filter((e) => !/broken\.glb|status of 500|Failed to load resource|oops|error code 500|Failed to fetch/i.test(e));
  rec('R9. 콘솔 오류 없음', realErr.length === 0, realErr.slice(0, 3).join(' | ') || 'none');
  await ctx.close();
} catch (e) { rec('실사 모드 시나리오', false, String(e).slice(0, 300)); }

// 브이월드 3D 건물: 표준 3D Tiles 로드 + 높이 자동 보정 + OSM 숨김 + 충돌
try {
  const { ctx, page, errors } = await open('vw');
  await page.waitForFunction(() => window.__sim.real().ready, null, { timeout: 60000 });
  const ok = await page.waitForFunction(() => { const v = window.__sim.real().vworld; return v && v.state === 'done' && v.aligned; }, null, { timeout: 40000 }).then(() => true).catch(() => false);
  const v = await page.evaluate(() => { const s = window.__sim; return { vw: s.real().vworld, b: s.floor(-300, 300), osmW: s.floor(-300, 0) }; });
  rec('R17. 브이월드 3D 건물 로드·높이 자동 보정(23m 어긋남)', ok && Math.abs(v.b - 50) < 1.5 && Math.abs(v.vw.offset + 23) < 1.5, `state=${v.vw.state} models=${v.vw.models} 보정=${v.vw.offset.toFixed(1)}m(기대 -23) 건물높이=${v.b.toFixed(1)}(기대 50)`);
  rec('R18. 브이월드 성공 시 OSM 건물 숨김', Math.abs(v.osmW) < 1, `OSM 자리 높이=${v.osmW.toFixed(1)}(기대 0)`);
  const k = await page.evaluate(() => window.__sim.ktxReady().then(() => 'ok', (e) => String(e)));
  rec('R19. KTX2 텍스처 변환기(내장) 초기화', k === 'ok', k);
  const vc = await page.evaluate(() => { const s = window.__sim; s.reset(); s.teleport(-200, 25, 300, Math.PI / 2); s.setInput({ pitch: 1, sport: true }); return s.advance(10); });
  rec('R20. 브이월드 건물 측면 충돌', vc.crashed && vc.x > -281, `crashed=${vc.crashed} reason="${vc.crashReason}" x=${vc.x.toFixed(1)}`);
  const attrib = await page.textContent('#attrib');
  rec('R21. 브이월드 출처 표기', /브이월드/.test(attrib), `"${attrib}"`);
  const realErr = errors.filter((e) => !/broken\.glb|status of 500|Failed to load resource|oops|error code 500/i.test(e));
  rec('R22. 브이월드 모드 콘솔 오류 없음', realErr.length === 0, realErr.slice(0, 3).join(' | ') || 'none');
  await ctx.close();
} catch (e) { rec('브이월드 시나리오', false, String(e).slice(0, 300)); }

const cases = [
  ['bad', '키가 유효하지 않습니다'], ['blocked', 'API 제한사항'], ['referrer', '리퍼러'], ['disabled', '사용 설정되지 않았습니다'], ['network', '연결하지 못했습니다'],
];
for (const [mode, expect] of cases) {
  try {
    const { ctx, page } = await open(mode);
    await page.waitForFunction(() => document.getElementById('maperr').classList.contains('show'), null, { timeout: 40000 });
    const msg = await page.textContent('#maperrMsg');
    if (mode === 'referrer') await page.screenshot({ path: path.join(OUT, 'real-02-diagnosis.png') });
    let extra = '';
    if (mode === 'bad') {
      await page.click('#btn-toproc');
      try { await page.waitForFunction(() => window.__sim && window.__sim.ready && window.__sim.info().map === 'proc', null, { timeout: 60000 }); }
      catch (e) { const st = await page.evaluate(() => ({ map: localStorage.getItem('jamsil-map'), info: window.__sim && window.__sim.info(), err: document.getElementById('maperr').className, t: performance.now() | 0 })); throw new Error('toproc 상태 ' + JSON.stringify(st)); }
      extra = ' → 근사 지도 전환 OK';
    }
    rec(`R10. 진단(${mode})`, msg.includes(expect), `"${msg.replace(/\n/g, ' / ').slice(0, 110)}"${extra}`);
    await ctx.close();
  } catch (e) { rec(`R10. 진단(${mode})`, false, String(e).slice(0, 200)); }
}

await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
