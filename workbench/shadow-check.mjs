// A point lamp's shadow, rendered: it blocks along all six axes and leaves the surface around it lit (item 25, design "In the browser").
//   node workbench/shadow-check.mjs
// The lamp comes from the viewer's own liveLamps() with the viewer's shadow map type. Not part of feel-check: it needs a browser with a GPU or WebGL.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILES = {
  '/vendor/three-0.170.0.module.min.js': path.join(here, '..', 'tools', 'vendor', 'three-0.170.0.module.min.js'),
  '/js/kit/lamps.js': path.join(here, 'js', 'kit', 'lamps.js'),
  '/js/kit/lamp-math.js': path.join(here, 'js', 'kit', 'lamp-math.js'),
};
const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"/vendor/three-0.170.0.module.min.js"}}</script><script type="module">
import * as THREE from 'three';
import { liveLamps } from '/js/kit/lamps.js';
const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
renderer.setSize(64, 64);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const AXES = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };
window.probe = (size, shadows) => {
  const scene = new THREE.Scene(), mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  mat.shadowSide = THREE.DoubleSide; // as the room's tile materials
  const add = (geo, pos) => { const m = new THREE.Mesh(geo, mat); m.position.copy(pos); m.lookAt(0, 0, 0); m.castShadow = true; m.receiveShadow = true; scene.add(m); };
  for (const a of Object.values(AXES)) {
    const d = new THREE.Vector3(...a);
    add(new THREE.PlaneGeometry(3, 3), d.clone().multiplyScalar(2));      // receiver 2 m away
    add(new THREE.BoxGeometry(0.4, 0.4, 0.1), d.clone().multiplyScalar(1)); // occluder halfway: its shadow on the receiver is 0.8 m wide
  }
  const lamps = liveLamps([{ pos: [0, 0, 0], dir: null, colour: [1, 1, 1], strength: 8, range: 8 }], shadows ? { size } : null);
  scene.add(lamps);
  const camera = new THREE.PerspectiveCamera(2, 1, 0.05, 20), gl = renderer.getContext(), px = new Uint8Array(4), out = {};
  for (const [name, a] of Object.entries(AXES)) {
    const d = new THREE.Vector3(...a), u = new THREE.Vector3(a[1], a[2], a[0]), v = d.clone().cross(u);
    camera.up.copy(v);
    camera.position.copy(d).multiplyScalar(1.4).addScaledVector(u, 1.5);
    const read = (du, dv) => {
      camera.lookAt(d.clone().multiplyScalar(2).addScaledVector(u, du).addScaledVector(v, dv));
      renderer.render(scene, camera);
      gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px[0];
    };
    out[name] = { inside: [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]].map(([i, j]) => read(i, j)), around: [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].map(([i, j]) => read(i, j)) };
  }
  lamps.children.forEach((l) => l.shadow?.dispose());
  return out;
};
window.ready = true;
</script>`;

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
  if (!Object.hasOwn(FILES, url)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/javascript' });
  fs.createReadStream(FILES[url]).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

let fails = 0, total = 0;
const report = (name, ok, detail) => { total++; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.ready, null, { timeout: 30000 });
  for (const size of [256, 512]) {
    const open = await page.evaluate((s) => window.probe(s, false), size), shut = await page.evaluate((s) => window.probe(s, true), size);
    for (const axis of Object.keys(open)) {
      const o = open[axis], s = shut[axis];
      // the control first: without a shadow every probed point is lit, so a dark one below comes from the shadow
      report(`${size} ${axis}: without shadows the points behind the block are lit`, o.inside.every((x) => x > 60), `${o.inside}`);
      report(`${size} ${axis}: with the shadow they are dark`, s.inside.every((x) => x < 5), `${s.inside}`);
      report(`${size} ${axis}: the receiver around the shadow keeps its light (no acne)`, s.around.every((x, k) => x >= o.around[k] - 3 && x > 60), `${s.around} of ${o.around}`);
    }
  }
  report('no page or WebGL errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${total - fails}/${total} checks passed`);
process.exit(fails ? 1 : 0);
