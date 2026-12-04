// 잠실 일대 월드 생성 (단위: m, 원점 = 롯데월드타워, +X = 동쪽, -Z = 북쪽)
import * as THREE from 'three';

export const HALF = 5000;
const TEX = 4096;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261204);
const R = (a, b) => a + (b - a) * rnd();

// ───────── 지형: 한강, 탄천, 석촌호수 ─────────
const SB = [[-9000, -1200], [-5000, -1450], [-3300, -1650], [-1500, -1850], [0, -1780], [1500, -1450], [3000, -900], [5000, -350], [9000, 400]];
export function southBank(x) {
  for (let i = 0; i < SB.length - 1; i++) {
    const [a, b] = SB[i], [c, d] = SB[i + 1];
    if (x <= c || i === SB.length - 2) {
      const t = Math.max(0, Math.min(1, (x - a) / (c - a)));
      return b + (d - b) * t;
    }
  }
  return 0;
}
export function northBank(x) { return southBank(x) - 950 - 80 * Math.sin(x / 1800); }

export const LAKES = [
  { name: '석촌호수 서호', x: -450, z: 330, rx: 230, rz: 150, island: { x: -410, z: 300, r: 62 } },
  { name: '석촌호수 동호', x: 190, z: 400, rx: 240, rz: 140 },
];
const TANCHEON_X = -3300;

function inLake(x, z) {
  for (const l of LAKES) {
    const dx = (x - l.x) / l.rx, dz = (z - l.z) / l.rz;
    if (dx * dx + dz * dz < 1) {
      if (l.island && Math.hypot(x - l.island.x, z - l.island.z) < l.island.r) return false;
      return true;
    }
  }
  return false;
}
export function isWater(x, z) {
  if (z < southBank(x) && z > northBank(x)) return true;
  if (Math.abs(x - TANCHEON_X) < 40 && z > southBank(x) - 5 && z < 9000) return true;
  return inLake(x, z);
}

// ───────── 도로 ─────────
export const ROADS = [];
function road(name, ax, az, bx, bz, w) { ROADS.push({ name, ax, az, bx, bz, w }); }
road('올림픽로', -5000, -160, 5000, -160, 50);
road('송파대로', -180, southBank(-180) + 75, -180, 5000, 50);
road('잠실로', -2700, 650, 5000, 650, 34);
road('백제고분로', -1300, southBank(-1300) + 75, -1300, 5000, 30);
road('탄천동로', -3180, southBank(-3180) + 75, -3180, 5000, 30);
road('삼전로', -2000, -330, -2000, 5000, 30);
road('양재대로', 900, southBank(900) + 75, 900, 5000, 36);
road('위례성대로', 1250, 2200, 5000, 2200, 34);
road('강동대로', 3100, southBank(3100) + 75, 3100, 5000, 36);
road('오금로', -5000, 3300, 5000, 3300, 34);
road('영동대로', -4000, northBank(-4000) - 60, -4000, 5000, 46);
road('테헤란로', -5000, 900, -3350, 900, 40);
for (const x of [-2500, 0, 2500]) road('광진 도로', x, -5000, x, northBank(x) - 60, 34);
road('천호대로', -5000, -3600, 5000, -3600, 40);
// 올림픽대로 / 강변북로 (강 따라 꺾이는 도로)
for (let x = -5000; x < 5000; x += 250) {
  road('올림픽대로', x, southBank(x) + 75, x + 250, southBank(x + 250) + 75, 40);
  road('강변북로', x, northBank(x) - 60, x + 250, northBank(x + 250) - 60, 36);
}

export const BRIDGES = [
  { name: '청담대교', x: -4000, deck: 16, w: 30, cars: true },
  { name: '잠실대교', x: -1300, deck: 15, w: 26, cars: true },
  { name: '잠실철교', x: -750, deck: 13, w: 18, train: true },
  { name: '올림픽대교', x: 2300, deck: 16, w: 30, cars: true, pylon: true },
];

function distSeg(px, pz, r) {
  const vx = r.bx - r.ax, vz = r.bz - r.az;
  const t = Math.max(0, Math.min(1, ((px - r.ax) * vx + (pz - r.az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(px - (r.ax + vx * t), pz - (r.az + vz * t));
}

// ───────── 랜드마크 좌표 ─────────
export const HOME = { x: 20, z: 195 };
export const LWT = { x: 0, z: 0, h: 555 };
export function lwtHalf(h) { return 36 * (1 - 0.62 * Math.pow(Math.min(h, 555) / 555, 1.45)); }

export const LANDMARKS = [
  { name: '롯데월드타워', x: 0, y: 575, z: 0, far: 9000 },
  { name: '롯데월드 매직아일랜드', x: -410, y: 62, z: 300, far: 2500 },
  { name: '석촌호수', x: 190, y: 12, z: 400, far: 1800 },
  { name: '잠실종합운동장 주경기장', x: -2850, y: 60, z: -1000, far: 4000 },
  { name: '잠실야구장', x: -2250, y: 45, z: -1050, far: 3000 },
  { name: '잠실대교', x: -1300, y: 30, z: -2300, far: 3500 },
  { name: '잠실철교', x: -750, y: 28, z: -2300, far: 3000 },
  { name: '올림픽대교', x: 2300, y: 110, z: -1650, far: 5000 },
  { name: '올림픽공원 평화의 문', x: 1420, y: 40, z: 800, far: 3500 },
  { name: '한강', x: -200, y: 6, z: -2250, far: 6000 },
  { name: '탄천', x: -3300, y: 6, z: 200, far: 2500 },
  { name: '무역센터', x: -4300, y: 240, z: 380, far: 7000 },
  { name: '이착륙장 (HOME)', x: HOME.x, y: 6, z: HOME.z, far: 900 },
];

const EXCLUDE = [
  [-720, -135, 470, 620],       // 롯데월드타워·롯데월드·석촌호수
  [-3150, southBank(-2500) + 110, -2020, -360], // 잠실종합운동장
  [1270, 670, 3080, 2185],      // 올림픽공원
  [-4500, 120, -4100, 650],     // 무역센터 부지
];
function inExclude(x, z, m = 0) {
  for (const [x0, z0, x1, z1] of EXCLUDE) if (x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m) return true;
  return false;
}

// ───────── 캔버스 텍스처 ─────────
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function facadeTex(kind, night) {
  const c = makeCanvas(256, 512), g = c.getContext('2d');
  const r = mulberry32(kind === 'apt' ? 7 : 11);
  if (kind === 'apt') {
    g.fillStyle = night ? '#000' : '#f2efe7'; g.fillRect(0, 0, 256, 512);
    for (let f = 0; f < 8; f++) for (let col = 0; col < 4; col++) {
      const x = col * 64, y = f * 64;
      if (night) {
        if (r() < 0.26) { g.fillStyle = r() < 0.7 ? '#ffd08a' : '#e8f0ff'; g.fillRect(x + 6, y + 16, 52, 32); }
      } else {
        g.fillStyle = '#5b6b78'; g.fillRect(x + 6, y + 16, 52, 32);
        g.fillStyle = '#8fa1ae'; g.fillRect(x + 6, y + 16, 52, 6);
        g.fillStyle = '#d9d5cc'; g.fillRect(x + 4, y + 44, 56, 5);
      }
    }
  } else {
    g.fillStyle = night ? '#000' : '#7f9bb3'; g.fillRect(0, 0, 256, 512);
    for (let f = 0; f < 8; f++) {
      const y = f * 64;
      if (night) {
        for (let col = 0; col < 8; col++) if (r() < 0.3) { g.fillStyle = '#dfe9ff'; g.fillRect(col * 32 + 3, y + 12, 26, 44); }
      } else {
        const grd = g.createLinearGradient(0, y, 0, y + 64);
        grd.addColorStop(0, '#9fb8cc'); grd.addColorStop(1, '#5f7c95');
        g.fillStyle = grd; g.fillRect(0, y + 10, 256, 48);
        g.fillStyle = '#c7cfd6'; g.fillRect(0, y, 256, 10);
        for (let col = 0; col <= 8; col++) g.fillRect(col * 32 - 1, y, 3, 64);
      }
    }
  }
  g.fillStyle = night ? '#000' : '#c9c6bf'; g.fillRect(0, 0, 256, 6); // 지붕용 띠
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function towerTex(night) {
  const c = makeCanvas(1024, 1024), g = c.getContext('2d');
  if (night) {
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
    const r = mulberry32(5);
    for (let y = 0; y < 1024; y += 8) for (let x = 0; x < 1024; x += 8) if (r() < 0.22) { g.fillStyle = r() < 0.5 ? '#ffe2b0' : '#cfe0ff'; g.fillRect(x + 1, y + 2, 6, 4); }
  } else {
    const grd = g.createLinearGradient(0, 0, 0, 1024);
    grd.addColorStop(0, '#f4f7f9'); grd.addColorStop(1, '#b9c7d2');
    g.fillStyle = grd; g.fillRect(0, 0, 1024, 1024);
    g.fillStyle = 'rgba(70,90,110,0.35)';
    for (let y = 0; y < 1024; y += 8) g.fillRect(0, y, 1024, 2);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let x = 0; x < 1024; x += 16) g.fillRect(x, 0, 2, 1024);
  }
  // 네 면 가운데 이음매(슬릿): 위로 갈수록 넓어짐
  for (let k = 0; k < 4; k++) {
    const cx = k * 256 + 128;
    g.fillStyle = night ? '#fff6d8' : '#3c4b58';
    g.beginPath(); g.moveTo(cx - 1, 1024); g.lineTo(cx + 1, 1024); g.lineTo(cx + 9, 0); g.lineTo(cx - 9, 0); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping;
  return t;
}

function latticeTex() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = '#eef3f6'; g.lineWidth = 7;
  for (let i = -256; i <= 512; i += 32) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke();
    g.beginPath(); g.moveTo(i, 256); g.lineTo(i + 256, 0); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 2); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ───────── 바닥 지도 (지면 텍스처 + 미니맵 공용) ─────────
function drawGround() {
  const c = makeCanvas(TEX, TEX), g = c.getContext('2d');
  const S = TEX / (HALF * 2);
  const P = (v) => (v + HALF) * S;
  g.fillStyle = '#aeaba3'; g.fillRect(0, 0, TEX, TEX);
  // 도시 질감
  const r = mulberry32(3);
  for (let i = 0; i < 60000; i++) {
    const v = 150 + r() * 40 | 0; g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.35)`;
    g.fillRect(r() * TEX, r() * TEX, 2 + r() * 6, 2 + r() * 6);
  }
  // 한강 둔치(녹지) + 강
  g.fillStyle = '#7ea45c';
  g.beginPath();
  for (let x = -HALF; x <= HALF; x += 50) g.lineTo(P(x), P(southBank(x) + 110));
  for (let x = HALF; x >= -HALF; x -= 50) g.lineTo(P(x), P(northBank(x) - 100));
  g.fill();
  g.fillStyle = '#3e6e8c';
  g.beginPath();
  for (let x = -HALF; x <= HALF; x += 50) g.lineTo(P(x), P(southBank(x)));
  for (let x = HALF; x >= -HALF; x -= 50) g.lineTo(P(x), P(northBank(x)));
  g.fill();
  // 탄천
  g.fillStyle = '#7ea45c'; g.fillRect(P(TANCHEON_X - 110), P(southBank(TANCHEON_X)), 220 * S, TEX);
  g.fillStyle = '#3e6e8c'; g.fillRect(P(TANCHEON_X - 40), P(southBank(TANCHEON_X) - 5), 80 * S, TEX);
  // 공원·운동장 부지
  g.fillStyle = '#86ad62'; g.fillRect(P(1270), P(670), 1810 * S, 1515 * S); // 올림픽공원
  g.fillStyle = '#9cba78'; g.fillRect(P(1600), P(900), 600 * S, 400 * S);
  g.strokeStyle = '#3e6e8c'; g.lineWidth = 12 * S;
  g.beginPath(); g.ellipse(P(2150), P(1450), 420 * S, 330 * S, 0.2, 0, Math.PI * 2); g.stroke(); // 몽촌해자
  g.fillStyle = '#c9c1ad'; g.fillRect(P(-3150), P(-1520), 1130 * S, 1160 * S); // 종합운동장
  g.fillStyle = '#d6d0c2'; g.fillRect(P(1290), P(700), 240 * S, 200 * S); // 평화의 광장
  // 석촌호수
  for (const l of LAKES) {
    g.fillStyle = '#8fb26c'; g.beginPath(); g.ellipse(P(l.x), P(l.z), (l.rx + 35) * S, (l.rz + 35) * S, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d8cfb6'; g.beginPath(); g.ellipse(P(l.x), P(l.z), (l.rx + 12) * S, (l.rz + 12) * S, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3f7a93'; g.beginPath(); g.ellipse(P(l.x), P(l.z), l.rx * S, l.rz * S, 0, 0, Math.PI * 2); g.fill();
    if (l.island) { g.fillStyle = '#cfc6b0'; g.beginPath(); g.arc(P(l.island.x), P(l.island.z), l.island.r * S, 0, Math.PI * 2); g.fill(); }
  }
  // 롯데월드몰 광장
  g.fillStyle = '#d3cdbf'; g.fillRect(P(-90), P(-130), 420 * S, 360 * S);
  // 도로
  for (const rd of ROADS) {
    g.strokeStyle = '#4a4c50'; g.lineWidth = rd.w * S; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(P(rd.ax), P(rd.az)); g.lineTo(P(rd.bx), P(rd.bz)); g.stroke();
  }
  for (const rd of ROADS) {
    g.strokeStyle = '#d8b84a'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(P(rd.ax), P(rd.az)); g.lineTo(P(rd.bx), P(rd.bz)); g.stroke();
    g.setLineDash([6, 8]); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 0.8;
    for (const o of [-rd.w / 4, rd.w / 4]) {
      const len = Math.hypot(rd.bx - rd.ax, rd.bz - rd.az), nx = -(rd.bz - rd.az) / len, nz = (rd.bx - rd.ax) / len;
      g.beginPath(); g.moveTo(P(rd.ax + nx * o), P(rd.az + nz * o)); g.lineTo(P(rd.bx + nx * o), P(rd.bz + nz * o)); g.stroke();
    }
    g.setLineDash([]);
  }
  // 이착륙장
  g.fillStyle = '#2f3336'; g.beginPath(); g.arc(P(HOME.x), P(HOME.z), 12 * S, 0, Math.PI * 2); g.fill();
  return c;
}

// ───────── 병합 지오메트리 빌더 ─────────
class Batch {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  quad(a, b, cc, d, nrm, uvs, col) {
    const base = this.p.length / 3;
    for (const v of [a, b, cc, d]) this.p.push(v[0], v[1], v[2]);
    for (let k = 0; k < 4; k++) { this.n.push(...nrm); this.c.push(...col); }
    this.uv.push(...uvs);
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  box(cx, cz, w, d, h, y0, col, roofCol) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    const U = 12, V = 24, v0 = y0 / V, v1 = y1 / V;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [0, v0, w / U, v0, w / U, v1, 0, v1], col);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [0, v0, w / U, v0, w / U, v1, 0, v1], col);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [0, v0, d / U, v0, d / U, v1, 0, v1], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [0, v0, d / U, v0, d / U, v1, 0, v1], col);
    const ru = [0.5, 0.996, 0.5, 0.996, 0.5, 0.996, 0.5, 0.996];
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], ru, roofCol || col.map((v) => v * 0.62));
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

// ───────── 충돌체 그리드 ─────────
const CELL = 100;
class Colliders {
  constructor() { this.grid = new Map(); this.list = []; }
  add(c) {
    this.list.push(c);
    const [x0, z0, x1, z1] = c.type === 'box' ? [c.x0, c.z0, c.x1, c.z1] : [c.x - c.r, c.z - c.r * (c.sz || 1), c.x + c.r, c.z + c.r * (c.sz || 1)];
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = i * 100000 + j; let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(c);
      }
  }
  near(x, z) { return this.grid.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL)) || []; }
  box(name, cx, cz, w, d, h, y0 = 0) { this.add({ type: 'box', name, x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, y0, y1: y0 + h }); }
  cyl(name, x, z, r, h, y0 = 0) { this.add({ type: 'cyl', name, x, z, r, y0, y1: y0 + h }); }
}

// ───────── 월드 구축 ─────────
export function buildWorld(scene) {
  const col = new Colliders();
  const occ = new Set();
  const occKey = (x, z) => Math.floor(x / 10) * 100000 + Math.floor(z / 10);
  const groundCanvas = drawGround();

  // 지면
  const gtex = new THREE.CanvasTexture(groundCanvas);
  gtex.colorSpace = THREE.SRGBColorSpace; gtex.anisotropy = 16;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2), new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const outer = new THREE.Mesh(new THREE.RingGeometry(HALF * 1.41, 60000, 4, 1), new THREE.MeshStandardMaterial({ color: 0x9e9b94, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.rotation.z = Math.PI / 4; outer.position.y = -0.3; scene.add(outer);
  const outerFill = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2.84, HALF * 2.84), outer.material);
  outerFill.rotation.x = -Math.PI / 2; outerFill.position.y = -0.4; scene.add(outerFill);

  // 물
  const waterNormal = (() => {
    const c = makeCanvas(256, 256), g = c.getContext('2d'), img = g.createImageData(256, 256), rr = mulberry32(9);
    const h = new Float32Array(256 * 256);
    for (let k = 0; k < 40; k++) { const fx = rr() * 0.2, fz = rr() * 0.2, ph = rr() * 6; for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) h[y * 256 + x] += Math.sin((Math.round(fx * 40) * x + Math.round(fz * 40) * y) * Math.PI * 2 / 256 + ph); }
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const dx = h[y * 256 + ((x + 1) & 255)] - h[y * 256 + ((x + 255) & 255)], dy = h[((y + 1) & 255) * 256 + x] - h[((y + 255) & 255) * 256 + x];
      const o = (y * 256 + x) * 4; img.data[o] = 128 + dx * 6; img.data[o + 1] = 128 + dy * 6; img.data[o + 2] = 255; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(400, 400); return t;
  })();
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2c5d78, roughness: 0.12, metalness: 0.35, normalMap: waterNormal, normalScale: new THREE.Vector2(0.35, 0.35) });
  const river = new THREE.Shape();
  for (let x = -HALF * 1.6; x <= HALF * 1.6; x += 100) river.lineTo(x, -southBank(x));
  for (let x = HALF * 1.6; x >= -HALF * 1.6; x -= 100) river.lineTo(x, -northBank(x));
  const addWater = (shape) => {
    const g = new THREE.ShapeGeometry(shape, 24); g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv, pos = g.attributes.position;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (pos.getX(k) + HALF) / (HALF * 2), (pos.getZ(k) + HALF) / (HALF * 2));
    const m = new THREE.Mesh(g, waterMat); m.position.y = 0.35; m.receiveShadow = true; scene.add(m);
  };
  addWater(river);
  const tc = new THREE.Shape();
  tc.moveTo(TANCHEON_X - 40, -(southBank(TANCHEON_X) - 5)); tc.lineTo(TANCHEON_X + 40, -(southBank(TANCHEON_X) - 5)); tc.lineTo(TANCHEON_X + 40, -HALF); tc.lineTo(TANCHEON_X - 40, -HALF);
  addWater(tc);
  for (const l of LAKES) {
    const s = new THREE.Shape(); s.absellipse(l.x, -l.z, l.rx, l.rz, 0, Math.PI * 2, false);
    if (l.island) { const hole = new THREE.Path(); hole.absarc(l.island.x, -l.island.z, l.island.r, 0, Math.PI * 2, true); s.holes.push(hole); }
    addWater(s);
  }

  // 일반 건물
  const batches = new Map();
  const getBatch = (kind, x, z) => {
    const k = kind + ':' + Math.floor(x / 1200) + ':' + Math.floor(z / 1200);
    let b = batches.get(k); if (!b) batches.set(k, b = new Batch()); return b;
  };
  function placeOK(cx, cz, w, d, margin = 8) {
    if (Math.abs(cx) > HALF - 30 || Math.abs(cz) > HALF - 30) return false;
    const pts = [[cx, cz], [cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx - w / 2, cz + d / 2], [cx + w / 2, cz + d / 2]];
    for (const [x, z] of pts) {
      if (isWater(x, z)) return false;
      if (z < southBank(x) + 120 && z > northBank(x) - 110) return false;
      if (Math.abs(x - TANCHEON_X) < 125) return false;
      if (inExclude(x, z, 5)) return false;
    }
    const rad = Math.hypot(w, d) / 2;
    for (const rd of ROADS) if (distSeg(cx, cz, rd) < rd.w / 2 + margin + Math.min(w, d) / 2 && (distSeg(cx - w / 2, cz - d / 2, rd) < rd.w / 2 + margin || distSeg(cx + w / 2, cz + d / 2, rd) < rd.w / 2 + margin || distSeg(cx + w / 2, cz - d / 2, rd) < rd.w / 2 + margin || distSeg(cx - w / 2, cz + d / 2, rd) < rd.w / 2 + margin || distSeg(cx, cz, rd) < rd.w / 2 + rad * 0.5)) return false;
    for (let x = cx - w / 2 - 4; x <= cx + w / 2 + 4; x += 10) for (let z = cz - d / 2 - 4; z <= cz + d / 2 + 4; z += 10) if (occ.has(occKey(x, z))) return false;
    return true;
  }
  function addBuilding(kind, cx, cz, w, d, h, name) {
    if (!placeOK(cx, cz, w, d)) return false;
    for (let x = cx - w / 2; x <= cx + w / 2 + 9.9; x += 10) for (let z = cz - d / 2; z <= cz + d / 2 + 9.9; z += 10) occ.add(occKey(Math.min(x, cx + w / 2), Math.min(z, cz + d / 2)));
    const b = getBatch(kind, cx, cz);
    let c;
    if (kind === 'apt') { const t = R(0.9, 1); c = [t, t * R(0.94, 1), t * R(0.86, 0.97)]; }
    else { const t = R(0.75, 1.05); c = [t * R(0.85, 1), t * R(0.9, 1), t]; }
    b.box(cx, cz, w, d, h, 0, c);
    if (kind === 'apt' && h > 30) b.box(cx + R(-w / 4, w / 4), cz, 8, Math.min(d, 9), 5, h, [0.8, 0.78, 0.74]);
    col.box(name || (kind === 'apt' ? '아파트' : '건물'), cx, cz, w, d, h + (kind === 'apt' && h > 30 ? 5 : 0));
    return true;
  }
  // 대단지 아파트 (판상형 배치)
  function aptZone(x0, z0, x1, z1, hMin, hMax, name) {
    for (let z = z0; z < z1; z += R(68, 82)) {
      let x = x0 + R(0, 30);
      while (x < x1) {
        const len = R(45, 72), h = Math.round(R(hMin, hMax) / 2.8) * 2.8;
        addBuilding('apt', x + len / 2, z, len, 14, h, name);
        x += len + R(18, 32);
      }
    }
  }
  aptZone(-1950, -1700, -260, -210, 72, 95, '잠실 아파트 단지');
  aptZone(-120, -1650, 860, -210, 38, 45, '잠실주공5단지');
  aptZone(930, -1450, 3300, -210, 60, 100, '파크리오 단지');
  aptZone(-2950, 700, -1350, 1600, 55, 90, '아파트');
  aptZone(-120, 700, 870, 1700, 45, 85, '아파트');
  aptZone(3150, 700, 4900, 2100, 40, 75, '아파트');
  // 혼합 도시 블록
  function mixZone(x0, z0, x1, z1, cell, opt = {}) {
    for (let x = x0; x < x1; x += cell) for (let z = z0; z < z1; z += cell) {
      const p = rnd();
      if (p < (opt.skip || 0.12)) continue;
      const cx = x + R(0, cell * 0.3), cz = z + R(0, cell * 0.3);
      if (p < (opt.apt || 0.3)) {
        addBuilding('apt', cx, cz, R(40, 60), 14, Math.round(R(36, 80) / 2.8) * 2.8);
      } else if (p > 0.97 - (opt.tall || 0)) {
        const s = R(25, 45); addBuilding('office', cx, cz, s, s * R(0.7, 1), R(opt.tallMin || 60, opt.tallMax || 130));
      } else {
        const lo = opt.lo || [8, 28];
        addBuilding(rnd() < 0.5 ? 'office' : 'apt', cx, cz, R(14, 34), R(14, 30), R(lo[0], lo[1]));
      }
    }
  }
  mixZone(-5000, -120, -3420, 5000, 70, { apt: 0.1, tall: 0.18, tallMin: 50, tallMax: 160, lo: [15, 45] }); // 삼성·대치
  mixZone(-3060, 1650, 5000, 5000, 75, { apt: 0.32 });
  mixZone(-1250, 680, -200, 1650, 75, { apt: 0.25, tall: 0.05 });
  mixZone(880, -180, 5000, 650, 70, { apt: 0.2 });
  mixZone(-3060, -330, -720, 640, 70, { apt: 0.25, tall: 0.04 });
  mixZone(-160, -180, 5000, 640, 70, { apt: 0.2, tall: 0.04 });
  mixZone(3300, -1500, 5000, -200, 75, { apt: 0.35 });
  mixZone(880, 650, 1270, 5000, 75);
  mixZone(3080, 650, 5000, 5000, 80);
  mixZone(-5000, -5000, 5000, -1900, 75, { apt: 0.25, lo: [8, 24] }); // 강북(광진·성동)

  // 랜드마크용 재질
  const facades = { apt: facadeTex('apt'), office: facadeTex('office') };
  const facadesN = { apt: facadeTex('apt', true), office: facadeTex('office', true) };
  const bMats = {};
  for (const k of ['apt', 'office']) bMats[k] = new THREE.MeshStandardMaterial({ map: facades[k], vertexColors: true, roughness: k === 'apt' ? 0.85 : 0.4, metalness: k === 'apt' ? 0 : 0.3, emissiveMap: facadesN[k], emissive: 0xffffff, emissiveIntensity: 0 });

  const lm = new Batch(); // 랜드마크 박스(유리 계열)
  const lmBox = (name, cx, cz, w, d, h, c = [0.9, 0.93, 1], y0 = 0) => { lm.box(cx, cz, w, d, h, y0, c); col.box(name, cx, cz, w, d, h, y0); };

  // ── 롯데월드타워
  const N = 64, LV = 80;
  const tPos = [], tUv = [], tIdx = [];
  const ring = (h, u0 = 0) => {
    const s = lwtHalf(h), pts = [];
    for (let j = 0; j <= N; j++) {
      const t = (j / N) * Math.PI * 2 + Math.PI / 4 * 0;
      const c = Math.cos(t), sn = Math.sin(t);
      pts.push([s * Math.sign(c) * Math.pow(Math.abs(c), 0.5), s * Math.sign(sn) * Math.pow(Math.abs(sn), 0.5)]);
    }
    return pts;
  };
  for (let i = 0; i <= LV; i++) {
    const h = (i / LV) * 500, pts = ring(h);
    for (let j = 0; j <= N; j++) { tPos.push(pts[j][0], h, pts[j][1]); tUv.push(j / N + 0.125, h / 555); }
  }
  for (let i = 0; i < LV; i++) for (let j = 0; j < N; j++) {
    const a = i * (N + 1) + j, b = a + N + 1;
    tIdx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
  tg.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
  tg.setIndex(tIdx); tg.computeVertexNormals();
  const towerMat = new THREE.MeshStandardMaterial({ map: towerTex(false), emissiveMap: towerTex(true), emissive: 0xffffff, emissiveIntensity: 0, metalness: 0.55, roughness: 0.18, side: THREE.DoubleSide });
  const tower = new THREE.Mesh(tg, towerMat); tower.castShadow = true; tower.receiveShadow = true; scene.add(tower);
  // 크라운(다이아그리드 격자)
  const cPos = [], cUv = [], cIdx = [];
  const CL = 12;
  for (let i = 0; i <= CL; i++) {
    const h = 500 + (i / CL) * 55, pts = ring(h);
    for (let j = 0; j <= N; j++) { cPos.push(pts[j][0], h, pts[j][1]); cUv.push(j / N, i / CL); }
  }
  for (let i = 0; i < CL; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; cIdx.push(a, b, a + 1, a + 1, b, b + 1); }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
  cg.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
  cg.setIndex(cIdx); cg.computeVertexNormals();
  const crownMat = new THREE.MeshStandardMaterial({ map: latticeTex(), alphaTest: 0.5, transparent: false, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.3, emissive: 0xfff2d0, emissiveIntensity: 0 });
  crownMat.alphaMap = crownMat.map;
  const crown = new THREE.Mesh(cg, crownMat); crown.castShadow = true; scene.add(crown);
  const roofG = new THREE.CircleGeometry(lwtHalf(500) * 1.1, 32); roofG.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofG, new THREE.MeshStandardMaterial({ color: 0x8c9399, roughness: 0.6 })); roof.position.y = 500; scene.add(roof);
  for (let h = 0; h < 555; h += 25) { const s = lwtHalf(h); col.box('롯데월드타워', 0, 0, s * 2, s * 2, 25, h); if (h + 25 < 555) col.list[col.list.length - 1].top = false; }
  // 항공장애등
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
  beacon.position.set(0, 557, 0); scene.add(beacon);

  // 롯데월드몰 포디움·롯데월드
  lmBox('롯데월드몰', 170, 10, 220, 240, 42, [0.92, 0.94, 0.97]);
  lmBox('롯데월드몰', -20, -95, 130, 60, 28, [0.92, 0.94, 0.97]);
  lmBox('롯데월드 어드벤처', -470, 20, 340, 260, 34, [0.95, 0.93, 0.88]);
  lmBox('롯데호텔월드', -300, -70, 70, 40, 125, [0.96, 0.95, 0.92]);
  lmBox('롯데백화점', -620, -60, 90, 110, 55, [0.93, 0.9, 0.86]);
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(55, 55, 200, 24, 1, true, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0xa8c8dc, metalness: 0.5, roughness: 0.15, side: THREE.DoubleSide }));
  dome.rotation.z = Math.PI / 2; dome.rotation.y = Math.PI / 2; dome.position.set(-500, 34, 40); dome.scale.set(1, 1, 0.5); scene.add(dome);
  col.box('롯데월드 돔', -500, 40, 200, 110, 28, 34);

  // 매직아일랜드 성
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.7 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x3a6fd0, roughness: 0.5 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xe48aa8, roughness: 0.6 });
  const castle = new THREE.Group(); castle.position.set(-410, 0, 300);
  const cyl = (r, h, y, x = 0, z = 0, m = white) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), m); o.position.set(x, y + h / 2, z); o.castShadow = true; castle.add(o); };
  const cone = (r, h, y, x = 0, z = 0, m = blue) => { const o = new THREE.Mesh(new THREE.ConeGeometry(r, h, 20), m); o.position.set(x, y + h / 2, z); o.castShadow = true; castle.add(o); };
  cyl(24, 10, 0); cyl(9, 30, 10); cone(11.5, 20, 40);
  for (const [x, z] of [[15, 15], [-15, 15], [15, -15], [-15, -15]]) { cyl(4.5, 22, 0, x, z); cone(6, 11, 22, x, z, rnd() < 0.5 ? blue : pink); }
  for (const [x, z] of [[0, 15], [0, -15], [15, 0], [-15, 0]]) { cyl(3, 28, 10, x * 0.6, z * 0.6); cone(4, 9, 38, x * 0.6, z * 0.6, pink); }
  scene.add(castle);
  col.cyl('매직캐슬', -410, 300, 24, 10); col.cyl('매직캐슬', -410, 300, 12, 60);
  for (const [x, z] of [[15, 15], [-15, 15], [15, -15], [-15, -15]]) col.cyl('매직캐슬', -410 + x, 300 + z, 6, 33);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3, 72, 12), new THREE.MeshStandardMaterial({ color: 0xd04040, metalness: 0.3, roughness: 0.5 }));
  pole.position.set(-365, 36, 335); pole.castShadow = true; scene.add(pole); col.cyl('자이로드롭', -365, 335, 4, 72);
  const ringRide = new THREE.Mesh(new THREE.TorusGeometry(7, 1.2, 8, 24), new THREE.MeshStandardMaterial({ color: 0xffd24a }));
  ringRide.rotation.x = Math.PI / 2; ringRide.position.set(-365, 20, 335); scene.add(ringRide);

  // 이착륙장
  const padTex = (() => { const c = makeCanvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#2f3336'; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill(); g.strokeStyle = '#f2c230'; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 108, 0, 7); g.stroke(); g.fillStyle = '#fff'; g.font = 'bold 140px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', 128, 136); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const pad = new THREE.Mesh(new THREE.CircleGeometry(12, 40), new THREE.MeshStandardMaterial({ map: padTex, transparent: true, roughness: 0.8 }));
  pad.rotation.x = -Math.PI / 2; pad.position.set(HOME.x, 0.08, HOME.z); pad.receiveShadow = true; scene.add(pad);

  // 잠실종합운동장
  const concrete = new THREE.MeshStandardMaterial({ color: 0xdedbd2, roughness: 0.8, side: THREE.DoubleSide });
  const roofM = new THREE.MeshStandardMaterial({ color: 0xf7f7f5, roughness: 0.5, side: THREE.DoubleSide });
  const stad = (x, z, rin, rout, h, sz, phi0 = 0, phiL = Math.PI * 2, roofOn = true, name = '경기장') => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.set(1, 1, sz);
    const stands = new THREE.LatheGeometry([new THREE.Vector2(rout, 0), new THREE.Vector2(rout, h * 0.7), new THREE.Vector2(rin, 3), new THREE.Vector2(rin, 0)].reverse(), 48, phi0, phiL);
    const s = new THREE.Mesh(stands, concrete); s.castShadow = true; s.receiveShadow = true; g.add(s);
    if (roofOn) {
      const rf = new THREE.LatheGeometry([new THREE.Vector2(rout + 4, h), new THREE.Vector2(rin + (rout - rin) * 0.25, h + 6)], 48, phi0, phiL);
      const r = new THREE.Mesh(rf, roofM); r.castShadow = true; g.add(r);
    }
    const field = new THREE.Mesh(new THREE.CircleGeometry(rin, 40, phi0 + Math.PI / 2, phiL), new THREE.MeshStandardMaterial({ color: 0x4f9a46, roughness: 0.9 }));
    field.rotation.x = -Math.PI / 2; field.position.y = 0.12; g.add(field);
    scene.add(g);
    col.add({ type: 'ring', name, x, z, r: rout + 4, rin: rin - 2, sz, y0: 0, y1: h + 6, phi0, phiL });
    return g;
  };
  const main = stad(-2850, -1000, 95, 150, 34, 0.82, 0, Math.PI * 2, true, '잠실주경기장');
  const track = new THREE.Mesh(new THREE.RingGeometry(70, 92, 48), new THREE.MeshStandardMaterial({ color: 0xb4583c, roughness: 0.9 }));
  track.rotation.x = -Math.PI / 2; track.position.y = 0.14; main.add(track);
  stad(-2250, -1050, 75, 125, 26, 1, Math.PI * 0.75, Math.PI * 1.5, false, '잠실야구장');
  const diamond = new THREE.Mesh(new THREE.PlaneGeometry(38, 38), new THREE.MeshStandardMaterial({ color: 0xb98a5a }));
  diamond.rotation.x = -Math.PI / 2; diamond.rotation.z = Math.PI / 4; diamond.position.set(-2250, 0.16, -1050 + 30); scene.add(diamond);
  for (const [x, z] of [[-2370, -1000], [-2130, -1000], [-2330, -1150], [-2170, -1150]]) {
    const lt = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.4, 55, 8), concrete); lt.position.set(x, 27.5, z); scene.add(lt); col.cyl('조명탑', x, z, 3, 58);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 2), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6d0, emissiveIntensity: 0 })); lamp.position.set(x, 56, z); lamp.lookAt(-2250, 56, -1050); scene.add(lamp); lamp.userData.night = true;
  }
  const arena = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), roofM);
  arena.scale.y = 0.42; arena.position.set(-2620, 8, -580); arena.castShadow = true; scene.add(arena);
  lmBox('잠실실내체육관', -2620, -580, 120, 120, 8, [0.85, 0.83, 0.8]);
  col.cyl('잠실실내체육관', -2620, -580, 62, 36);
  lmBox('잠실학생체육관', -2350, -560, 90, 70, 22, [0.82, 0.86, 0.9]);
  lmBox('수영장', -3050, -620, 90, 60, 18, [0.85, 0.85, 0.85]);

  // 올림픽공원
  const gateM = new THREE.MeshStandardMaterial({ color: 0x6d7378, roughness: 0.6, metalness: 0.3 });
  const gateR = new THREE.MeshStandardMaterial({ color: 0xa44b3a, roughness: 0.7 });
  const gate = new THREE.Group(); gate.position.set(1420, 0, 800);
  for (const x of [-25, 25]) for (const z of [-4, 4]) { const p = new THREE.Mesh(new THREE.BoxGeometry(3, 20, 3), gateR); p.position.set(x, 10, z); p.castShadow = true; gate.add(p); }
  for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(62, 2.5, 22), gateM); w.position.set(s * 26, 27, 0); w.rotation.z = s * 0.28; w.castShadow = true; gate.add(w); }
  scene.add(gate); col.box('평화의 문', 1420, 800, 120, 24, 36, 0);
  const domeM = new THREE.MeshStandardMaterial({ color: 0xe8ebee, metalness: 0.4, roughness: 0.35 });
  for (const [x, z, r, n] of [[1750, 1100, 65, 'KSPO DOME'], [2000, 950, 45, '핸드볼경기장'], [2550, 1250, 50, '올림픽홀']]) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeM); d.scale.y = 0.4; d.castShadow = true; d.position.set(x, 0, z); scene.add(d); col.cyl(n, x, z, r, r * 0.4);
  }

  // 다리
  const deckM = new THREE.MeshStandardMaterial({ color: 0x8b8e90, roughness: 0.8 });
  const pierM = new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.9 });
  for (const br of BRIDGES) {
    const z0 = southBank(br.x) + 90, z1 = northBank(br.x) - 80, len = z0 - z1, cz = (z0 + z1) / 2;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(br.w, 2.5, len), deckM); deck.position.set(br.x, br.deck, cz); deck.castShadow = true; deck.receiveShadow = true; scene.add(deck);
    col.box(br.name, br.x, cz, br.w, len, 3, br.deck - 1.5);
    for (let z = z1 + 40; z < z0 - 20; z += 85) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(br.w * 0.6, br.deck, 5), pierM); p.position.set(br.x, br.deck / 2 - 1, z); scene.add(p);
      col.box(br.name + ' 교각', br.x, z, br.w * 0.6, 5, br.deck - 1.2);
    }
    if (br.train) {
      for (const s of [-1, 1]) { const truss = new THREE.Mesh(new THREE.BoxGeometry(0.8, 7, len), new THREE.MeshStandardMaterial({ color: 0x556a60, roughness: 0.6 })); truss.position.set(br.x + s * 9, br.deck + 4.5, cz); scene.add(truss); }
      col.box(br.name, br.x, cz, br.w, len, 9, br.deck);
    }
    if (br.pylon) {
      const pz = (southBank(br.x) + northBank(br.x)) / 2;
      const pm = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 });
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, 92, 10), pm);
        p.position.set(br.x + dx * 9, br.deck + 44, pz + dz * 9); p.rotation.set(dz * -0.18, 0, dx * 0.18); p.castShadow = true; scene.add(p);
      }
      const torch = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 12), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff5a00, emissiveIntensity: 1.2 }));
      torch.position.set(br.x, br.deck + 94, pz); scene.add(torch);
      col.cyl('올림픽대교 주탑', br.x, pz, 22, 100, br.deck);
      for (let k = -6; k <= 6; k++) { if (!k) continue; const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1, 4), pm); const ez = pz + k * 22, ey = br.deck + 1, sy = br.deck + 88; cable.scale.y = Math.hypot(ez - pz, sy - ey); cable.position.set(br.x, (sy + ey) / 2, (ez + pz) / 2); cable.rotation.x = Math.atan2(ez - pz, sy - ey); scene.add(cable); }
    }
  }

  // 무역센터
  lmBox('무역센터', -4300, 380, 50, 50, 228, [0.85, 0.95, 1]);
  lmBox('COEX', -4300, 520, 260, 120, 30, [0.9, 0.9, 0.92]);

  // 랜드마크 박스 메시
  const lmMesh = new THREE.Mesh(lm.geometry(), bMats.office); lmMesh.castShadow = true; lmMesh.receiveShadow = true; scene.add(lmMesh);
  for (const [k, b] of batches) {
    const m = new THREE.Mesh(b.geometry(), bMats[k.split(':')[0]]); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }

  // 나무
  const treeG = new THREE.ConeGeometry(3.5, 9, 6); treeG.translate(0, 6.5, 0);
  const trunkG = new THREE.CylinderGeometry(0.4, 0.5, 2.2, 5); trunkG.translate(0, 1.1, 0);
  const trees = [];
  const addTree = (x, z) => { if (!isWater(x, z)) trees.push([x, z, R(0.7, 1.35)]); };
  for (const l of LAKES) for (let a = 0; a < Math.PI * 2; a += 0.045) { addTree(l.x + Math.cos(a) * (l.rx + 24 + R(-6, 6)), l.z + Math.sin(a) * (l.rz + 24 + R(-6, 6))); }
  for (let i = 0; i < 2200; i++) { const x = R(1290, 3060), z = R(690, 2170); if (Math.hypot(x - 1420, z - 800) > 90 && Math.hypot(x - 1750, z - 1100) > 80) addTree(x, z); }
  for (let x = -HALF; x < HALF; x += 22) { addTree(x, southBank(x) + 100 + R(-5, 5)); addTree(x, northBank(x) - 92 + R(-5, 5)); }
  for (let z = southBank(TANCHEON_X) + 10; z < HALF; z += 20) { addTree(TANCHEON_X - 80, z); addTree(TANCHEON_X + 80, z); }
  for (const rd of ROADS) { const len = Math.hypot(rd.bx - rd.ax, rd.bz - rd.az); if (len < 600) continue; const nx = -(rd.bz - rd.az) / len, nz = (rd.bx - rd.ax) / len; for (let s = 0; s < len; s += 28) for (const sd of [-1, 1]) { const x = rd.ax + (rd.bx - rd.ax) * s / len + nx * sd * (rd.w / 2 + 3), z = rd.az + (rd.bz - rd.az) * s / len + nz * sd * (rd.w / 2 + 3); if (Math.abs(x) < HALF && Math.abs(z) < HALF && !inExclude(x, z) && !occ.has(occKey(x, z))) addTree(x, z); } }
  const leaf = new THREE.InstancedMesh(treeG, new THREE.MeshStandardMaterial({ color: 0x4f8a3c, roughness: 0.9, flatShading: true }), trees.length);
  const trunk = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x6b4b33 }), trees.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), tc2 = new THREE.Color();
  trees.forEach(([x, z, s], k) => { m4.compose(ps.set(x, 0, z), q, sc.set(s, s, s)); leaf.setMatrixAt(k, m4); trunk.setMatrixAt(k, m4); leaf.setColorAt(k, tc2.setHSL(R(0.24, 0.32), R(0.35, 0.55), R(0.28, 0.4))); });
  leaf.castShadow = true; scene.add(leaf, trunk);

  // 먼 산 (아차산·남한산성·대모산·관악산·북한산·남산)
  const mtnM = new THREE.MeshStandardMaterial({ color: 0x6f8a7a, roughness: 1, flatShading: true, fog: false });
  for (const [x, z, h, r] of [[3200, -7200, 290, 1800], [8800, 6500, 480, 3200], [-1500, 8800, 290, 2200], [-13000, 9500, 630, 3800], [-11000, -15000, 836, 6000], [-11500, -4200, 262, 1500], [12000, -6000, 400, 3500], [-2000, -16000, 500, 4500]]) {
    const g = new THREE.ConeGeometry(r, h, 28, 6); const p = g.attributes.position;
    const rr = mulberry32(x | 0);
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); if (y < h / 2 - 1) { const f = 1 + (rr() - 0.5) * 0.35; p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); p.setY(k, y + (rr() - 0.5) * h * 0.12); } }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mtnM); m.position.set(x, h / 2 - 5, z); scene.add(m);
  }

  // 자동차·지하철
  const lanes = [];
  const addLane = (pts, speed, count) => {
    const seg = []; let L = 0;
    for (let k = 0; k < pts.length - 1; k++) { const l = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][2] - pts[k][2], pts[k + 1][1] - pts[k][1]); seg.push(l); L += l; }
    lanes.push({ pts, seg, L, speed, cars: Array.from({ length: count }, () => ({ s: R(0, L), v: speed * R(0.8, 1.15) })) });
  };
  const offs = (ax, az, bx, bz, o, y = 0.8) => { const l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l, nz = (bx - ax) / l; return [[ax + nx * o, y, az + nz * o], [bx + nx * o, y, bz + nz * o]]; };
  for (const rd of ROADS) {
    if (rd.name === '올림픽대로' || rd.name === '강변북로') continue;
    const len = Math.hypot(rd.bx - rd.ax, rd.bz - rd.az), n = Math.max(2, Math.round(len / 140));
    addLane(offs(rd.ax, rd.az, rd.bx, rd.bz, rd.w * 0.22), 14, n);
    addLane(offs(rd.bx, rd.bz, rd.ax, rd.az, rd.w * 0.22), 14, n);
  }
  for (const [fn, off] of [[southBank, 75], [northBank, -60]]) {
    const fw = [], bw = [];
    for (let x = -HALF; x <= HALF; x += 250) { fw.push([x, 0.8, fn(x) + off - 6]); bw.unshift([x, 0.8, fn(x) + off + 6]); }
    addLane(fw, 22, 70); addLane(bw, 22, 70);
  }
  for (const br of BRIDGES) if (br.cars) {
    const z0 = southBank(br.x) + 90, z1 = northBank(br.x) - 80, y = br.deck + 2;
    addLane([[br.x - 5, y, z0], [br.x - 5, y, z1]], 18, 10); addLane([[br.x + 5, y, z1], [br.x + 5, y, z0]], 18, 10);
  }
  const totalCars = lanes.reduce((a, l) => a + l.cars.length, 0);
  const carG = new THREE.BoxGeometry(1.9, 1.5, 4.6);
  const cars = new THREE.InstancedMesh(carG, new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.4 }), totalCars);
  const palette = [0xffffff, 0x1a1a1a, 0x9aa0a6, 0x2c4a7a, 0x9b1c1c, 0xf2f2f2, 0x5a5f63];
  for (let k = 0; k < totalCars; k++) cars.setColorAt(k, tc2.set(palette[(rnd() * palette.length) | 0]));
  scene.add(cars);
  const train = new THREE.Group();
  const trainM = new THREE.MeshStandardMaterial({ color: 0xd8dde0, metalness: 0.5, roughness: 0.35 });
  const stripe = new THREE.MeshStandardMaterial({ color: 0x2aa84a });
  for (let k = 0; k < 6; k++) { const c = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.6, 19.5), trainM); c.position.z = k * 20; train.add(c); const s = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.5, 19.5), stripe); s.position.set(0, 0.2, k * 20); train.add(s); }
  scene.add(train);
  const rb = BRIDGES.find((b) => b.train), rz0 = southBank(rb.x) + 90, rz1 = northBank(rb.x) - 80;
  const dummy = new THREE.Object3D();
  let ttime = 0;
  function animate(dt) {
    let idx = 0;
    for (const ln of lanes) for (const car of ln.cars) {
      car.s = (car.s + car.v * dt) % ln.L;
      let s = car.s, k = 0; while (k < ln.seg.length - 1 && s > ln.seg[k]) { s -= ln.seg[k]; k++; }
      const a = ln.pts[k], b = ln.pts[k + 1], t = s / ln.seg[k];
      dummy.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
      dummy.rotation.set(0, Math.atan2(b[0] - a[0], b[2] - a[2]), 0); dummy.updateMatrix();
      cars.setMatrixAt(idx++, dummy.matrix);
    }
    cars.instanceMatrix.needsUpdate = true;
    ttime += dt;
    const cycle = 90, ph = (ttime % cycle) / cycle, span = rz0 - rz1 + 300;
    const tz = ph < 0.5 ? rz0 + 150 - span * ph * 2 : rz1 - 150 + span * (ph - 0.5) * 2;
    train.position.set(rb.x + (ph < 0.5 ? -4 : 4), rb.deck + 3.2, tz - 50);
    train.visible = tz > rz1 - 100 && tz < rz0 + 100;
    beacon.visible = Math.floor(ttime * 1.2) % 2 === 0;
    waterNormal.offset.x = ttime * 0.004; waterNormal.offset.y = ttime * 0.0025;
  }

  const nightMats = [bMats.apt, bMats.office];
  function setNight(on) {
    for (const m of nightMats) m.emissiveIntensity = on ? 0.55 : 0;
    towerMat.emissiveIntensity = on ? 0.8 : 0;
    crownMat.emissiveIntensity = on ? 0.9 : 0;
    scene.traverse((o) => { if (o.userData.night) o.material.emissiveIntensity = on ? 2 : 0; });
  }

  return { colliders: col, groundCanvas, animate, setNight, treeCount: trees.length, buildingCount: col.list.length };
}
