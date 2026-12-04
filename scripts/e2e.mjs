// End-to-end checks for the drone simulator (Playwright + SwiftShader WebGL).
// Usage: node scripts/build.mjs && node scripts/e2e.mjs
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';
import { execSync } from 'child_process';
import { mkdirSync, existsSync } from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test-output');
const distHtml = path.join(root, 'dist/index.html');

function loadPlaywright() {
  const candidates = ['playwright', '/opt/node22/lib/node_modules/playwright'];
  try {
    candidates.push(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
  } catch {}
  for (const c of candidates) {
    try { return require(c); } catch {}
  }
  throw new Error('Could not resolve playwright (tried: ' + candidates.join(', ') + ')');
}

const { chromium } = loadPlaywright();

if (!existsSync(distHtml)) {
  console.error('dist/index.html not found - run node scripts/build.mjs first');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
}
const f = (n, d = 2) => (typeof n === 'number' ? n.toFixed(d) : String(n));
const hspeed = (s) => Math.hypot(s.vx, s.vz);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const consoleErrors = [];

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.setDefaultTimeout(60000);
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push('console: ' + msg.text()); });
page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + (err && err.message ? err.message : err)));

const shot = (name) => page.screenshot({ path: path.join(outDir, name) });
const sim = (fn, arg) => page.evaluate(fn, arg);
// Visible = in layout, not display:none / visibility:hidden / opacity 0
const isShown = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  if (el.hidden) return false;
  let n = el;
  while (n && n.nodeType === 1) {
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    n = n.parentElement;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}, sel);
async function waitShown(sel, want, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if ((await isShown(sel)) === want) return true;
    await sleep(100);
  }
  return (await isShown(sel)) === want;
}
const nextFrame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function scenario(name, fn) {
  try {
    await fn();
  } catch (err) {
    record(name, false, 'ERROR: ' + (err && err.message ? err.message.split('\n')[0] : err));
  }
}

// ---------- load ----------
const t0 = Date.now();
await page.goto(pathToFileURL(distHtml).href);
let ready = false;
try {
  await page.waitForFunction(() => window.__sim && window.__sim.ready, null, { timeout: 60000 });
  ready = true;
} catch {}
const loadSec = (Date.now() - t0) / 1000;
console.log(`page load -> __sim.ready: ${ready ? f(loadSec, 1) + 's' : 'TIMEOUT (will retry after starting)'}`);

// ---------- A. Load / menu ----------
await scenario('A. Load & menu', async () => {
  const menuVisible = await isShown('#menu');
  await shot('01-menu.png');
  await page.click('#btn-free');
  if (!ready) {
    await page.waitForFunction(() => window.__sim && window.__sim.ready, null, { timeout: 60000 });
    ready = true;
  }
  const menuHidden = await waitShown('#menu', false);
  const hudVisible = await waitShown('#hud', true);
  await sleep(2000);
  await shot('02-chase.png');
  const info = await sim(() => window.__sim.info());
  const pass = menuVisible && menuHidden && hudVisible && info.buildings > 500;
  record('A. Load & menu', pass,
    `menuVisible=${menuVisible} menuHiddenAfterClick=${menuHidden} hudVisible=${hudVisible} buildings=${info.buildings} trees=${info.trees} load=${f(loadSec, 1)}s`);
});

// ---------- B. Takeoff + altitude hold ----------
await scenario('B. Takeoff & altitude hold', async () => {
  const r = await sim(() => {
    const s = window.__sim;
    s.reset();
    s.setInput({ throttle: 1 });
    const a = s.advance(5);
    s.setInput({ throttle: 0 });
    const b = s.advance(3);
    return { a, b };
  });
  const pass = r.a.y > 20 && Math.abs(r.b.vy) < 1.5 && !r.b.crashed;
  record('B. Takeoff & altitude hold', pass,
    `y@5s=${f(r.a.y)} (>20) | after 3s hold vy=${f(r.b.vy)} (|vy|<1.5) y=${f(r.b.y)} crashed=${r.b.crashed}`);
});

// ---------- C. Forward flight ----------
await scenario('C. Forward flight & braking', async () => {
  const r = await sim(() => {
    const s = window.__sim;
    s.reset();
    s.teleport(20, 80, 400, 0);
    const start = s.state();
    s.setInput({ pitch: 1 });
    const fwd = s.advance(6);
    s.setInput({ pitch: -1 });
    const brake = s.advance(2);
    return { start, fwd, brake };
  });
  const sp1 = hspeed(r.fwd), sp2 = hspeed(r.brake);
  const dz = r.start.z - r.fwd.z;
  const pass = sp1 > 12 && dz > 40 && sp2 < sp1 && !r.fwd.crashed;
  record('C. Forward flight & braking', pass,
    `hSpeed@6s=${f(sp1)} (>12) dz=${f(dz)} (>40) | after brake hSpeed=${f(sp2)} (<${f(sp1)}) crashed=${r.brake.crashed}`);
});

// ---------- D. Yaw ----------
await scenario('D. Yaw right', async () => {
  const r = await sim(() => {
    const s = window.__sim;
    s.reset();
    s.teleport(20, 80, 400, 0);
    const y0 = s.state().yaw;
    s.setInput({ yaw: 1 });
    const st = s.advance(1);
    return { y0, y1: st.yaw };
  });
  const d = r.y1 - r.y0;
  const pass = d < -0.6;
  record('D. Yaw right', pass, `yaw ${f(r.y0, 3)} -> ${f(r.y1, 3)} delta=${f(d, 3)} (expected < -0.6, right turn decreases yaw)`);
});

// ---------- E. Crash into Lotte World Tower ----------
await scenario('E. Crash into tower', async () => {
  const r = await sim(() => {
    const s = window.__sim;
    s.reset();
    s.teleport(0, 200, 120, 0);
    s.setInput({ pitch: 1, sport: true });
    return s.advance(8);
  });
  await sim(() => window.__sim.render());
  await nextFrame();
  await sleep(300);
  await shot('03-crash.png');
  const overlay = await sim(() => {
    const el = document.querySelector('#crash');
    return !!el && el.classList.contains('show');
  });
  await page.click('#btn-retry');
  await sleep(300);
  const after = await sim(() => window.__sim.state());
  const pass = r.crashed === true && String(r.crashReason || '').includes('롯데월드타워') && overlay && after.crashed === false;
  record('E. Crash into tower', pass,
    `crashed=${r.crashed} reason="${r.crashReason}" pos=(${f(r.x, 1)},${f(r.y, 1)},${f(r.z, 1)}) #crash.show=${overlay} afterRetry.crashed=${after.crashed}`);
});

// ---------- F. Water ----------
await scenario('F. Water landing', async () => {
  const r = await sim(() => {
    const s = window.__sim;
    s.reset();
    s.teleport(-200, 30, -2250, 0);
    s.setInput({ throttle: -1 });
    return s.advance(15);
  });
  const pass = r.crashed === true && String(r.crashReason || '').includes('입수');
  record('F. Water landing', pass, `crashed=${r.crashed} reason="${r.crashReason}" y=${f(r.y)}`);
});

// ---------- G. Gentle landing ----------
await scenario('G. Gentle landing', async () => {
  const r = await sim(() => {
    const s = window.__sim;
    s.reset();
    s.setInput({ throttle: 1 });
    const up = s.advance(2);
    s.setInput({ throttle: -0.3 });
    const down = s.advance(30);
    return { up, down };
  });
  const pass = r.up.y > 5 && r.down.landed === true && r.down.crashed === false;
  record('G. Gentle landing', pass,
    `peak y@2s=${f(r.up.y)} | landed=${r.down.landed} crashed=${r.down.crashed} reason="${r.down.crashReason || ''}" y=${f(r.down.y)}`);
});

// ---------- H. Mission ----------
await scenario('H. Mission', async () => {
  const r = await sim(() => {
    const s = window.__sim;
    s.reset();
    s.startMission();
    const rings = s.rings();
    const steps = [];
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      const before = s.mission().idx;
      s.teleport(ring.x, ring.y, ring.z + 5, 0);
      s.setInput({ pitch: 0.5 });
      const st = s.advance(1.5);
      const after = s.mission().idx;
      steps.push({ i, before, after, crashed: st.crashed, reason: st.crashReason });
    }
    s.teleport(20, 6, 195, 0);
    s.setInput({ throttle: -0.4 });
    const land = s.advance(10);
    return { total: rings.length, steps, mission: s.mission(), land };
  });
  const bad = r.steps.filter((st) => st.after !== st.before + 1);
  const pass = r.total > 0 && bad.length === 0 && r.mission.done === true;
  const badStr = bad.map((st) => `ring${st.i}:${st.before}->${st.after}${st.crashed ? '(crashed:' + st.reason + ')' : ''}`).join(',');
  record('H. Mission', pass,
    `rings=${r.total} ringsPassed=${r.total - bad.length}/${r.total}${badStr ? ' failed=[' + badStr + ']' : ''} | done=${r.mission.done} elapsed=${f(r.mission.elapsed, 1)}s landed=${r.land.landed} crashed=${r.land.crashed}`);
});

// ---------- I. Visual ----------
await scenario('I. Visual & FPS', async () => {
  await sim(() => {
    const s = window.__sim;
    s.setInput(null);
    s.reset();
    s.teleport(300, 250, 900, 0);
    s.render();
  });
  await nextFrame();
  await shot('04-tower-view.png');
  const camBefore = (await sim(() => window.__sim.state())).cam;
  await page.keyboard.press('c');
  await sleep(300);
  await sim(() => window.__sim.render());
  await nextFrame();
  await shot('05-fpv.png');
  const camAfter = (await sim(() => window.__sim.state())).cam;
  await page.keyboard.press('n');
  await sleep(500);
  await shot('06-night.png');
  const fps = await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const start = performance.now();
    const tick = (t) => {
      frames++;
      if (t - start >= 3000) resolve(frames / ((t - start) / 1000));
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  record('I. Visual & FPS', true, `cam ${camBefore} -> ${camAfter} | avg FPS (SwiftShader) = ${f(fps, 1)} (report only)`);
});

// ---------- console errors ----------
record('Console/page errors', consoleErrors.length === 0,
  consoleErrors.length ? `${consoleErrors.length} error(s): ${consoleErrors.slice(0, 5).join(' | ')}` : 'none');

await browser.close();

// ---------- summary ----------
console.log('\n==================== SUMMARY ====================');
const w = Math.max(...results.map((r) => r.name.length));
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name.padEnd(w)} | ${r.detail}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`-------------------------------------------------\n${results.length - failed}/${results.length} passed. Screenshots: ${path.relative(root, outDir)}/`);
process.exit(failed ? 1 : 0);
