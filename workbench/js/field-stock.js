// STAGE 5, putting together
// The areas round about are made while nothing else is to be done, long before anybody gets there: the one ahead first. What is
// made lies here as bytes, packed small (about 0.3 MB; one that stands in the world takes many times that), and is read into the
// world once somebody comes near, which takes a second or two. So one never waits at a border, and memory holds few areas.
//   maker, reader   two workers, so that what is near can be read while another is being made
//   making, reading the area [i, j] either is on, or null. on: how far the making is (field-progress.js)
//   due             an area that somebody waits for: it comes before all others
import { PITCH, EXIT_MARK, areaPlan, awayFrom, sideTo, isDefaultHalls } from '/v1js/field-areas.js';
import { areaKey, keptSmall, keepArea, shrink, grow } from './field-kept.js';
import { worldVersion } from './field-start.js';
import { Making } from './field-progress.js';

const MOST = 12, PATIENCE = 3, REST = 60;   // areas that lie here: the nine about one and a few more; how often in a row a worker may fail, and the seconds it is left alone then
const LAST = EXIT_MARK;   // the landmark the main line ends at
const name = ([i, j]) => `${i},${j}`, secs = () => performance.now() / 1000;

export class Stock {
  // world: { seed, styles, here(): the areas [i, j] in the world, link(port): to the worker that lights them, arrive(m): one has been
  // read, resolves when it is in the world, fail(why) }
  constructor(world) { Object.assign(this, { world, held: new Map(), at: [0, 0], maker: null, reader: null, making: null, reading: null, due: null, on: null, began: 0, failed: 0, rest: 0, over: false }); }
  // is (i, j) not even begun, because the maker is on another?
  behind(i, j) { return Boolean(this.making) && name(this.making) !== name([i, j]) && !this.held.has(name([i, j])); }
  // another world comes in the place of this one
  end() { this.over = true; this.maker?.terminate(); this.reader?.terminate(); this.making = this.reading = this.due = null; }

  // one is at (x, z) and heads for (dx, dz), 0 to 1 long; the signs lead to landmark goal; what is within `near` metres is to be in the world
  tend(x, z, dx, dz, goal, near) {
    if (this.over || (this.making && this.reading) || secs() < this.rest) return;
    const I = Math.round(x / PITCH), J = Math.round(z / PITCH), led = sideTo(I, J, goal) ?? sideTo(I, J, LAST), here = this.world.here().map(name), lack = [];
    this.at = [I, J];
    for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) {
      if (here.includes(name([i, j]))) continue;
      const far = awayFrom(i, j, x, z), X = i * PITCH - x, Z = j * PITCH - z, side = i === I || j === J;   // (no gate leads over a corner)
      lack.push({ at: [i, j], far, n: far - ((X * dx + Z * dz) / Math.max(1, Math.hypot(X, Z))) * 60 - (led && i === I + led[0] && j === J + led[1] ? 40 : 0) + (side ? 0 : 60) });
    }
    lack.sort((a, b) => a.n - b.n);
    if (!this.reading) { const q = lack.find((p) => p.far < near && this.held.has(name(p.at))); if (q) this.read(q.at); }
    if (!this.making) { const q = lack.find((p) => !this.held.has(name(p.at))); if (q) this.make(q.at); }
  }
  // how far on is what one who waits for (i, j) waits for now; null: it is being read
  progress(i, j) { return this.behind(i, j) || String(this.making) === String([i, j]) ? this.on : null; }
  // (i, j) is waited for
  want(i, j) { this.due = [i, j]; this.hurry(); }
  hurry() {
    if (!this.due || this.over) return;
    if (this.held.has(name(this.due))) { if (!this.reading) this.read(this.due); } else if (!this.making) this.make(this.due);
  }

  async make(at) {
    this.making = at; this.began = secs(); this.on = new Making(this.began);
    const { seed, styles, halls } = this.world, hKey = isDefaultHalls(halls) ? null : halls, key = areaKey(await worldVersion(), seed, ...at, styles, hKey), kept = await keptSmall(key);
    if (this.over) return;
    // (made here on an earlier visit)
    if (kept) this.made(at, kept);
    else (this.maker ??= this.worker('maker', 'making')).postMessage({ seed, area: areaPlan(...at, halls), styles, halls, key, ahead: true });
  }
  made(at, bytes) {
    this.held.set(name(at), bytes); this.making = this.on = null; this.failed = 0;
    if (this.held.size > MOST) {   // the one furthest off goes
      const off = (k) => { const [i, j] = k.split(',').map(Number); return Math.max(Math.abs(i - this.at[0]), Math.abs(j - this.at[1])); };
      this.held.delete([...this.held.keys()].reduce((a, b) => (off(b) > off(a) ? b : a)));
    }
    this.hurry();
  }
  async read(at) {
    this.reading = at;
    const { seed, styles, halls } = this.world, hKey = isDefaultHalls(halls) ? null : halls, frozen = await grow(this.held.get(name(at))), key = areaKey(await worldVersion(), seed, ...at, styles, hKey);
    if (!this.over) (this.reader ??= this.worker('reader', 'reading')).postMessage({ seed, area: areaPlan(...at, halls), styles, halls, frozen, key }, frozen ? [frozen] : []);   // (bytes that are no good: it is made once more, and they are replaced)
  }

  worker(who, does) {
    const own = new Worker(new URL('./field-worker.js', import.meta.url), { type: 'module' });
    if (who === 'reader') { const link = new MessageChannel(); this.world.link(link.port1); own.postMessage({ port: link.port2 }, [link.port2]); }
    // (for want of room maybe: a new one tries again. Only where somebody waits for it is the game told in the end; else it is tried later)
    const lost = (why) => {
      if (this.over || own !== this[who]) return;
      own.terminate(); this[who] = this[does] = null;
      if (++this.failed < PATIENCE) { this.hurry(); return; }
      this.failed = 0;
      if (this.due) { this.due = null; this.world.fail(why); } else { this.rest = secs() + REST; console.warn('field:', why); }
    };
    own.onerror = (e) => lost(e.message || 'worker error');
    own.onmessage = async ({ data: m }) => {
      if (this.over) return;
      if (m.error) lost(m.error);
      else if (m.to) { if (who === 'maker') this.on?.step(m.from, m.to, secs()); } else if (m.data) {
        await this.world.arrive(m);
        if (this.over) return;
        if (this.due && name(this.due) === name(this.reading)) this.due = null;
        this.reading = null; this.failed = 0; this.hurry();
      } else if (m.bytes) {
        const small = await shrink(m.bytes);
        if (this.over) return;
        if (who === 'maker') this.made(m.at, small); else this.held.set(name(m.at), small);
        keepArea(m.key, small, this.world.here());
      }
    };
    return own;
  }
}
