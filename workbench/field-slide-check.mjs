// Slides, their posts and the ladders out of the pools they end in: no post goes through a tube, nobody climbs or arrives inside
// one, and from the top of a ladder one can walk on. node workbench/field-slide-check.mjs [seed ...]     PASS / FAIL, exit 1
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';

const seeds = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number), R = 0.78;
let bad = 0;
const tell = (ok, text) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${text}`); if (!ok) bad++; };
const near = (F, x, z, y0, y1, w) => F.slides.some((s) => s.pts.some((p) => p[1] - R < y1 && p[1] + R > y0 && Math.hypot(p[0] - x, p[2] - z) < R + w));
// (a post ends at the underside of the tube it carries: asked a little below that)
const pierced = (F) => F.slides.flatMap((s) => s.posts.filter(([x, z, y0, y1]) => F.slides.some((t) => t.pts.some((p) => p[1] < y1 && p[1] + R > y0 && Math.hypot(p[0] - x, p[2] - z) < R + 0.1))));
const inside = (F) => F.ladders.filter((l) => [-0.5, 0.5].some((k) => near(F, l.x + l.nx * k, l.z + l.nz * k, l.bed, l.h1 + 1.8, 0.5)));
// (a narrow deck is no fault: two ways on are enough. Floor beside it that something stands on is)
const shut = (F) => F.ladders.filter((l) => {
  const x = l.x - l.nx * 0.5, z = l.z - l.nz * 0.5;
  let free = 0, stood = 0;
  for (let k = 0; k < 8; k++) {
    const X = x + Math.cos((k * Math.PI) / 4), Z = z + Math.sin((k * Math.PI) / 4), s = F.column(Math.floor(X), Math.floor(Z)).find((t) => Math.abs(t.lo - l.h1) <= 0.45);
    if (s) { if (F.blockedBy(X, Z, s.lo)) stood++; else free++; }
  }
  return F.blockedBy(x, z, l.h1) || free < 2 || stood > 1;
});
for (const seed of seeds.length ? seeds : [28]) {
  let rides = 0, posts = 0, ladders = 0, none = 0, walled = false;
  const p = [], i = [], s = [];
  for (const [a, b] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const F = new Field(seed, areaPlan(a, b)), own = F.slides.filter((q) => q.entry).length, at = (list, x, z) => list.push(`(${x + F.ox}, ${z + F.oz})`);
    rides += own; if (!own) none++; ladders += F.ladders.length; posts += F.slides.reduce((n, q) => n + q.posts.length, 0);
    for (const [x, z] of pierced(F)) at(p, x, z);
    for (const l of inside(F)) at(i, l.x, l.z);
    for (const l of shut(F)) at(s, l.x, l.z);
    // do the checks see what is wrong? (a wall round the top of a ladder, a post through a tube)
    if (F.ladders[0] && !walled) {
      const l = F.ladders[0], c = { x: l.x - l.nx * 0.5, z: l.z - l.nz * 0.5, hx: 1, hz: 1, y0: l.h1, y1: l.h1 + 2, kind: 'slide' };
      walled = true; F.add(c); tell(shut(F).length > 0, `[${seed}] control: a ladder walled in at the top is seen`);
    }
    if (!a && !b && F.slides[0]) { const q = F.slides[0].pts[Math.floor(F.slides[0].pts.length / 2)]; F.slides[0].posts.push([q[0], q[2], q[1] - 3, q[1] + 1]); tell(pierced(F).length > 0, `[${seed}] control: a post put through a tube is seen`); }
  }
  tell(!p.length, `[${seed}] ${posts} posts, through a tube: ${p.length} ${p.slice(0, 4).join(' ')}`);
  tell(!i.length, `[${seed}] ${ladders} ladders, with a tube where one climbs or arrives: ${i.length} ${i.slice(0, 4).join(' ')}`);
  tell(!s.length, `[${seed}] ladders one cannot walk on from: ${s.length} ${s.slice(0, 4).join(' ')}`);
  tell(none <= 2, `[${seed}] slides to ride in nine areas: ${rides}, areas without: ${none}`);
}
process.exit(bad ? 1 : 0);
