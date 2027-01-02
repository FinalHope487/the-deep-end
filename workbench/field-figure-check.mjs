// The one who stands there (workbench/js/field-figure.js), in an empty hall with one pillar. No browser. Does it come only where one is
// not looking, stand as still as a post while one looks, never fade, and go only while it cannot be seen: behind something, behind
// one's back, or in the blink of the lamps after a long look or a near step? node workbench/field-figure-check.mjs
import * as THREE from 'three';
import { Anomalies } from './js/field-anomaly.js';
import { Figure, RULES } from './js/field-figure.js';

let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(cond ? 'PASS' : 'FAIL', name, extra); };
const pillar = { x: 0, z: 0, r: 0 };   // stands nowhere until a test puts it somewhere
const F = { column: (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < 60 ? [{ lo: 0, hi: 6, k: 0, wl: NaN }] : []), look: (x, z) => F.column(x, z), blockedBy: (x, z) => Math.hypot(x - pillar.x, z - pillar.z) < pillar.r };
function stage(zone, seed = 7) {
  pillar.r = 0;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 200), player = { x: 0, y: 1.65, z: 0, yaw: 0, floorH: 0 }, view = { flicker: 1, dead: [] };
  const tools = new Anomalies(seed, { D: 0 }, { light: () => 0.8 }), heard = [], ctx = { player, camera, scene, F, view, zone, keep: [], rest: false };
  tools.ctx = ctx;
  const f = new Figure(seed, tools, { uniforms: {}, LIGHT: '', on: (what, k) => { if (what !== 'hush') heard.push(what); else f.quiet = k; } });
  const look = () => { camera.position.set(player.x, player.y, player.z); camera.rotation.set(0, player.yaw, 0); camera.updateMatrixWorld(); };
  const face = () => { player.yaw = Math.atan2(-(f.now.x - player.x), -(f.now.z - player.z)); };
  const step = (n, each) => { for (let k = 0; k < n; k++) { view.flicker = 1; look(); f.update(1 / 60, ctx); each?.(k); } };
  const come = () => { look(); for (let k = 0; k < 400 && !f.now; k++) f.appear(ctx, RULES[zone]); return f.now; };
  return { f, ctx, player, step, face, come, heard, look, camera, tools };
}
for (const zone of [0, 1, 2, 3, 4]) {
  const s = stage(zone), { f } = s, w = s.come(), R = RULES[zone];
  ok(`world ${zone + 1}: it finds a place`, Boolean(w)); if (!w) continue;
  const d = Math.hypot(w.x, w.z), seen = [0.3, 1.2, 2].some((h) => s.tools.inView(s.ctx, w.x, w.y + h, w.z, 0.2));
  ok(`world ${zone + 1}: not where one is looking, and far enough off`, !seen && d >= R.d[0] - 1 && d <= R.d[1] + 1, `${d.toFixed(1)} m`);
  // turned to: it stands, and only the head leans
  s.face(); s.step(6); const at = f.now.group.position.clone(), turn = f.now.group.rotation.y, lean = Math.abs(f.now.head.rotation.z); let still = true, whole = true, t = 0;
  s.step(600, () => { if (f.now && !f.dark && !f.now.blinks) { t++; still &&= f.now.group.position.equals(at) && f.now.group.rotation.y === turn; whole &&= !f.material.transparent && f.material.opacity === 1; f.most = Math.max(f.most ?? 0, Math.abs(f.now.head.rotation.z)); } });
  ok(`world ${zone + 1}: it does not stir and does not fade`, still && whole);
  ok(`world ${zone + 1}: the head leans a little further`, f.most > lean + 0.08, `${lean.toFixed(2)} -> ${f.most.toFixed(2)}`);
  ok(`world ${zone + 1}: gone in a blink after ${R.stare} s`, !f.now && s.heard.includes('blink') && Math.abs(t / 60 - R.stare) < 0.4, `${(t / 60).toFixed(1)} s`);
}
{ const s = stage(3), { f } = s, w = s.come(), d0 = Math.hypot(w.x, w.z); s.face(); let d1 = null; s.step(600, () => { if (f.now?.blinks && d1 === null) d1 = Math.hypot(f.now.x, f.now.z); });
  ok('world 4: nearer after the first blink, gone after the second', d1 !== null && d0 - d1 > 3.5 && d0 - d1 < 6.5 && !f.now && s.heard.filter((q) => q === 'blink').length === 2, `${d0.toFixed(1)} -> ${d1?.toFixed(1)} m`); }
{ const s = stage(1), { f } = s; s.come(); s.face(); s.step(20); s.player.yaw += Math.PI; s.step(30); ok('gone once one has turned one\'s back', !f.now && !s.heard.includes('blink')); ok('three wet prints are left', f.prints.length === 1 && f.prints[0].mesh.geometry.index.count === 18); }
{ const s = stage(0), { f } = s, w = s.come(); s.face(); s.step(20); Object.assign(pillar, { x: w.x * 0.5, z: w.z * 0.5, r: 1 }); s.step(20); ok('gone once something stands between', !f.now && !s.heard.includes('blink')); }
{ const s = stage(1), { f } = s, w = s.come(); s.face(); s.step(5); const k = 1 - (RULES[1].near - 0.5) / Math.hypot(w.x, w.z); s.player.x = w.x * k; s.player.z = w.z * k; s.step(20); ok('gone in a blink when one comes near', !f.now && s.heard.includes('blink')); }
{ const s = stage(1), { f } = s; s.come(); s.step(60 * 20); ok('not seen for long enough, it is gone without a word', !f.now && !s.heard.length); }
console.log(fails ? `FAIL: ${fails}` : 'PASS: all');
process.exit(fails ? 1 : 0);
