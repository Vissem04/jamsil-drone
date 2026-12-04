// 쿼드콥터 비행 물리 (보조 모드: 고도 유지 / 수동 모드: 추력·중력 그대로)
import { isWater, southBank } from './world.js';

const G = 9.81, D2R = Math.PI / 180;
export const GROUND_OFF = 0.2; // 동체 중심 ~ 착륙 다리 끝

export function createDrone(x = 0, z = 0, yaw = 0) {
  return { x, y: GROUND_OFF, z, vx: 0, vy: 0, vz: 0, yaw, yawRate: 0, pitch: 0, roll: 0, battery: 100, crashed: false, crashReason: '', landed: true, flightMode: 'assist', spin: 0, surface: 0, throttleOut: 0 };
}

// 동체 위쪽 벡터 (Euler YXZ: yaw → pitch(-) → roll(-))
export function bodyUp(s) {
  const sr = Math.sin(s.roll), cr = Math.cos(s.roll), sp = Math.sin(s.pitch), cp = Math.cos(s.pitch);
  const lx = sr, ly = cr * cp, lz = -cr * sp;
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  return [lx * cy + lz * sy, ly, -lx * sy + lz * cy];
}

export function windAt(t, y) {
  const k = Math.min(1, Math.max(0, y) / 300) * 1.6 + 0.2;
  return [(2.2 + Math.sin(t * 0.13) * 1.3 + Math.sin(t * 0.71) * 0.8) * k, (-1.2 + Math.cos(t * 0.17) * 1.1 + Math.sin(t * 0.93) * 0.6) * k];
}

export function crash(s, reason) {
  if (s.crashed) return;
  s.crashed = true; s.crashReason = reason; s.landed = false;
  s.spin = 6 + Math.random() * 6;
}

function collide(s, world, prevY) {
  const list = world.colliders.near(s.x, s.z);
  const m = 0.35, speed = Math.hypot(s.vx, s.vy, s.vz);
  for (const c of list) {
    if (s.y + m < c.y0 || s.y - GROUND_OFF > c.y1) continue;
    if (c.type === 'box') {
      if (s.x < c.x0 - m || s.x > c.x1 + m || s.z < c.z0 - m || s.z > c.z1 + m) continue;
      if (c.top !== false && prevY - GROUND_OFF >= c.y1 - 0.3 && s.vy <= 0.5) { // 옥상/상판 착지
        if (s.vy < -5 || Math.hypot(s.vx, s.vz) > 8) return crash(s, `${c.name} 옥상에 추락`);
        s.y = c.y1 + GROUND_OFF; if (s.vy < 0) s.vy = 0; s.surface = c.y1; continue;
      }
      if (speed > 4) return crash(s, `${c.name}에 충돌`);
      const pen = [[s.x - (c.x0 - m), -1, 0], [(c.x1 + m) - s.x, 1, 0], [s.z - (c.z0 - m), 0, -1], [(c.z1 + m) - s.z, 0, 1], [(s.y + m) - c.y0, 9, 0]];
      pen.sort((a, b) => a[0] - b[0]);
      const [d, ax, az] = pen[0];
      if (ax === 9) { s.y = c.y0 - m; if (s.vy > 0) s.vy = 0; }
      else { s.x += ax * d; s.z += az * d; if (ax) s.vx = 0; if (az) s.vz = 0; }
    } else {
      const dx = s.x - c.x, dz = (s.z - c.z) / (c.sz || 1), r = Math.hypot(dx, dz);
      if (r > c.r + m) continue;
      if (c.type === 'ring') {
        if (r < c.rin) continue;
        let a = Math.atan2(dx, dz); if (a < 0) a += Math.PI * 2;
        let rel = a - c.phi0; while (rel < 0) rel += Math.PI * 2; while (rel > Math.PI * 2) rel -= Math.PI * 2;
        if (rel > c.phiL) continue;
        const h = c.y0 + (c.y1 - c.y0) * Math.min(1, (r - c.rin) / ((c.r - c.rin) * 0.9));
        if (s.y - GROUND_OFF > h) continue;
      }
      if (prevY - GROUND_OFF >= c.y1 - 0.3 && s.vy <= 0.5 && c.type === 'cyl') {
        if (s.vy < -5) return crash(s, `${c.name}에 추락`);
        s.y = c.y1 + GROUND_OFF; if (s.vy < 0) s.vy = 0; s.surface = c.y1; continue;
      }
      if (speed > 4) return crash(s, `${c.name}에 충돌`);
      const k = (c.r + m) / Math.max(r, 0.01);
      s.x = c.x + dx * k; s.z = c.z + dz * k * (c.sz || 1); s.vx *= 0.2; s.vz *= 0.2;
    }
  }
}

// inp: {throttle,yaw,pitch,roll ∈[-1,1], sport}
export function stepDrone(s, inp, dt, world, t) {
  const prevY = s.y;
  if (s.crashed) {
    s.vy -= G * dt; s.vx *= 0.99; s.vz *= 0.99;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    s.roll += s.spin * dt; s.pitch += s.spin * 0.6 * dt; s.yaw += s.spin * 0.3 * dt;
    const floor = world.floorAt ? world.floorAt(s.x, s.z, s.y) + GROUND_OFF : (isWater(s.x, s.z) ? -0.5 : GROUND_OFF);
    if (s.y < floor) { s.y = floor; s.vx = s.vy = s.vz = 0; s.spin *= 0.9; }
    return;
  }
  const sport = !!inp.sport;
  let th = inp.throttle;
  if (s.battery <= 0) th = Math.min(th, -0.35);
  const maxTilt = (sport ? 40 : 28) * D2R;
  const kt = 1 - Math.exp(-dt * 7);
  s.pitch += (inp.pitch * maxTilt - s.pitch) * kt;
  s.roll += (inp.roll * maxTilt - s.roll) * kt;
  s.yawRate += (-inp.yaw * (sport ? 120 : 85) * D2R - s.yawRate) * (1 - Math.exp(-dt * 6));
  s.yaw += s.yawRate * dt;

  const grounded = s.landed;
  if (grounded) { s.pitch *= 0.5; s.roll *= 0.5; }
  const [ux, uy, uz] = bodyUp(s);
  const [wx, wz] = windAt(t, s.y);
  const kd = 0.35;
  let ax, ay, az;
  if (s.flightMode === 'assist') {
    const T = Math.min(G / Math.max(uy, 0.3), 2.6 * G);
    ax = T * ux; az = T * uz;
    const vzMax = sport ? 12 : 7;
    const target = th >= 0 ? th * vzMax : th * (sport ? 8 : 5);
    ay = (target - s.vy) * 3;
    s.throttleOut = Math.min(1, T / (2.6 * G) + Math.max(0, ay) / 30);
  } else {
    const T = G * (1 + 0.95 * th);
    ax = T * ux; ay = T * uy - G - s.vy * 0.4; az = T * uz;
    s.throttleOut = (1 + 0.95 * th) / 1.95;
  }
  if (s.flightMode === 'assist') {
    // GPS 위치 유지: 바람을 상쇄하고, 스틱을 놓으면 제자리에 멈춤
    ax -= kd * s.vx; az -= kd * s.vz;
    const hold = 1 - Math.min(1, Math.hypot(inp.pitch, inp.roll) * 4);
    if (hold > 0) { ax -= s.vx * 1.6 * hold; az -= s.vz * 1.6 * hold; }
  } else { ax -= kd * (s.vx - wx); az -= kd * (s.vz - wz); }
  if (grounded) {
    if (ay <= 0.2) { s.vx = s.vz = 0; s.vy = 0; ax = az = 0; ay = 0; }
    else s.landed = false;
  }
  s.vx += ax * dt; s.vy += ay * dt; s.vz += az * dt;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;

  const drain = (0.11 + 0.06 * Math.abs(th) + 0.08 * Math.hypot(s.pitch, s.roll) + (sport ? 0.05 : 0)) * dt;
  if (!s.landed) s.battery = Math.max(0, s.battery - drain);

  // 지면/수면
  s.surface = world.floorAt ? world.floorAt(s.x, s.z, Math.max(s.y, prevY)) : 0;
  const G0 = s.surface + GROUND_OFF;
  if (s.landed && world.floorAt) s.y = G0; // 지형 해상도가 올라오면 착지 높이 보정
  if (s.y < G0 || (s.y < G0 + 0.05 && s.vy <= 0)) {
    if (!world.floorAt && isWater(s.x, s.z)) {
      const where = s.z < southBank(s.x) ? '한강' : (Math.abs(s.x + 3300) < 60 ? '탄천' : '석촌호수');
      return crash(s, `${where}에 입수`);
    }
    if (s.vy < -5 || Math.hypot(s.vx, s.vz) > 8) { s.y = G0; return crash(s, world.floorAt && s.surface > 15 ? '건물 옥상에 추락' : '지면에 충돌'); }
    s.y = G0; s.vy = 0;
  }
  if (world.colliders) collide(s, world, prevY);
  if (s.crashed) return;
  const floorY = world.floorAt ? G0 : Math.max(GROUND_OFF, s.surface + GROUND_OFF);
  if (s.y <= floorY + 0.02 && s.vy <= 0.01 && Math.hypot(s.vx, s.vz) < 3 && ay <= 0.2) {
    s.landed = true; s.vx = s.vz = s.vy = 0;
  }
  if (s.y > 1500) { s.y = 1500; if (s.vy > 0) s.vy = 0; }
  const lim = world.limit || 4900;
  if (Math.abs(s.x) > lim) { s.x = Math.sign(s.x) * lim; s.vx = 0; }
  if (Math.abs(s.z) > lim) { s.z = Math.sign(s.z) * lim; s.vz = 0; }
}
