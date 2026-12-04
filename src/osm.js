// OpenStreetMap 실제 건물 윤곽 + 높이 → 입체 건물 (Google 실사 타일이 한국 건물을 제공하지 않아서 보완)
import * as THREE from 'three';

// 잠실 일대: 종합운동장 ~ 올림픽공원, 한강 ~ 송파 중심
export const OSM_BBOX = { s: 37.4985, w: 127.0640, n: 37.5300, e: 127.1300 };
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const CACHE_VER = 'v1';

export async function fetchBuildings(bbox = OSM_BBOX) {
  const b = `${bbox.s},${bbox.w},${bbox.n},${bbox.e}`;
  const q = `[out:json][timeout:120];(way["building"](${b});way["building:part"](${b});relation["building"]["type"="multipolygon"](${b}););out tags geom;`;
  const ckey = `${location.protocol.startsWith('http') ? location.origin : 'https://local.invalid'}/__osm-cache/${CACHE_VER}/${b}`;
  let cache = null;
  try { cache = await caches.open('jamsil-osm'); const hit = await cache.match(ckey); if (hit) return await hit.json(); } catch (e) { cache = null; }
  let last = '';
  for (const ep of ENDPOINTS) {
    try {
      const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) { last = `${ep} HTTP ${r.status}`; continue; }
      const text = await r.text();
      const j = JSON.parse(text);
      if (!j.elements || !j.elements.length) { last = `${ep} 빈 응답`; continue; }
      if (cache) cache.put(ckey, new Response(text, { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
      return j;
    } catch (e) { last = `${ep} ${e.message || e}`; }
  }
  throw new Error(last || '건물 데이터를 받지 못했습니다');
}

const num = (v) => { if (v == null) return null; const m = parseFloat(String(v).replace(',', '.')); return Number.isFinite(m) ? m : null; };
const DEFAULT_H = { apartments: 45, residential: 30, house: 7, detached: 7, commercial: 20, retail: 12, office: 40, industrial: 10, warehouse: 9, school: 16, university: 20, church: 15, hospital: 30, hotel: 60, public: 15, garage: 4, roof: 5, kiosk: 3, shed: 3, train_station: 12, stadium: 30, sports_centre: 15, yes: 10 };
function heights(t) {
  let h = num(t.height);
  const lv = num(t['building:levels']);
  if (h == null && lv != null) h = lv * 3.3 + (num(t['roof:levels']) || 0) * 2;
  if (h == null) h = DEFAULT_H[t.building || t['building:part']] ?? 10;
  let min = num(t.min_height);
  if (min == null && t['building:min_level'] != null) min = (num(t['building:min_level']) || 0) * 3.3;
  return { h: Math.max(2, Math.min(600, h)), min: Math.max(0, Math.min(h - 1, min || 0)) };
}

function area2(p) { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]; a += x1 * z2 - x2 * z1; } return a / 2; }
function inside(px, pz, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

// 창문 무늬 (한 칸 = 가로 4m × 세로 3.3m)
function windowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#5d6b78'; g.fillRect(10, 14, 44, 32);
  g.fillStyle = '#7f909e'; g.fillRect(10, 14, 44, 6);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const PALETTE = [0xe9e4da, 0xdcd8d0, 0xcfd3d6, 0xe6dccb, 0xd6cfc4, 0xc9ced4, 0xefece6, 0xd9d2c3];
const CELL = 160;

/**
 * data: Overpass JSON, toXZ(lat, lon) → [x, z], groundAt(x, z) → y
 * skip(x, z): 이 지점을 덮는 건물은 만들지 않음 (이착륙장 등)
 */
export function buildBuildings(data, toXZ, groundAt, skip) {
  const polys = [];
  const add = (geom, tags, isPart) => {
    if (!geom || geom.length < 4) return;
    let p = geom.map((n) => toXZ(n.lat, n.lon));
    const f = p[0], l = p[p.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) > 0.5) return; // 닫히지 않은 윤곽
    p.pop();
    if (p.length < 3) return;
    const a = area2(p);
    if (Math.abs(a) < 8) return;
    if (a < 0) p.reverse(); // 반시계(위에서 볼 때 x→ , z↓ 기준) 통일
    let cx = 0, cz = 0; for (const q of p) { cx += q[0]; cz += q[1]; } cx /= p.length; cz /= p.length;
    polys.push({ p, tags, isPart, cx, cz, ...heights(tags) });
  };
  for (const el of data.elements || []) {
    const t = el.tags || {};
    if (el.type === 'way') add(el.geometry, t, !t.building && !!t['building:part']);
    else if (el.type === 'relation') for (const m of el.members || []) if (m.role === 'outer') add(m.geometry, t, false);
  }

  // building:part 가 있는 건물은 외곽선(전체 덩어리)을 빼고 부분들만 사용
  const parts = polys.filter((q) => q.isPart);
  const keep = polys.filter((q) => {
    if (skip && (skip(q.cx, q.cz) || q.p.some(([x, z]) => skip(x, z)) || (skip.inside && skip.inside(q.p)))) return false;
    if (q.isPart) return true;
    return !parts.some((r) => Math.abs(r.cx - q.cx) < 400 && Math.abs(r.cz - q.cz) < 400 && inside(r.cx, r.cz, q.p));
  });

  const tex = windowTexture();
  const mat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  const group = new THREE.Group(); group.name = 'osm-buildings';
  const cells = new Map();
  const col = new THREE.Color();
  let tallest = { h: 0 }, n = 0;

  for (const q of keep) {
    const key = `${Math.floor(q.cx / CELL)},${Math.floor(q.cz / CELL)}`;
    let c = cells.get(key);
    if (!c) { c = { pos: [], nor: [], uv: [], col: [] }; cells.set(key, c); }
    const g = groundAt(q.cx, q.cz);
    const y0 = g + q.min - (q.min > 0 ? 0 : 3), y1 = g + q.h;
    if (q.h > tallest.h) tallest = { h: q.h, x: q.cx, z: q.cz, top: y1 };
    col.setHex(q.tags['building:colour'] ? safeColor(q.tags['building:colour']) : PALETTE[n % PALETTE.length]);
    const v = 0.9 + ((n * 37) % 11) / 50; col.multiplyScalar(v); n++;
    const roofCol = col.clone().multiplyScalar(0.72);
    const glassy = q.h > 60;
    const vu = glassy ? 4.0 : 3.3;
    // 벽
    let u = 0;
    const p = q.p;
    for (let i = 0; i < p.length; i++) {
      const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length];
      const len = Math.hypot(x2 - x1, z2 - z1); if (len < 0.05) continue;
      // 반시계 윤곽(위에서 보면 x 오른쪽, z 아래쪽) → 바깥 법선
      const nx = (z2 - z1) / len, nz = -(x2 - x1) / len;
      const u2 = u + len / 4;
      const vb = (y0 - g) / vu, vt = (y1 - g) / vu;
      c.pos.push(x1, y0, z1, x2, y1, z2, x2, y0, z2, x1, y0, z1, x1, y1, z1, x2, y1, z2); // 바깥쪽이 앞면
      for (let k = 0; k < 6; k++) { c.nor.push(nx, 0, nz); c.col.push(col.r, col.g, col.b); }
      c.uv.push(u, vb, u2, vt, u2, vb, u, vb, u, vt, u2, vt);
      u = u2;
    }
    // 지붕
    const tris = THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (let [a, b, d] of tris) {
      // 위에서 볼 때 앞면이 되도록 (법선 +Y)
      const cr = (p[b][0] - p[a][0]) * (p[d][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[d][0] - p[a][0]);
      if (cr > 0) [b, d] = [d, b];
      for (const idx of [a, b, d]) {
        c.pos.push(p[idx][0], y1, p[idx][1]); c.nor.push(0, 1, 0); c.col.push(roofCol.r, roofCol.g, roofCol.b); c.uv.push(0.04, 0.04);
      }
    }
  }
  for (const c of cells.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(c.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(c.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; m.updateMatrix();
    group.add(m);
  }
  return { group, count: keep.length, tallest };
}

function safeColor(s) { try { const c = new THREE.Color(); c.setStyle(s); return c.getHex(); } catch (e) { return 0xdddddd; } }
