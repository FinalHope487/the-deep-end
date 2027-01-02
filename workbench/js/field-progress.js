// STAGE 0, pure reckoning
// How far on the loading is, as one share from 0 to 1 that never goes back, with a word for what is being done and, where it takes
// long, about how many seconds are left. Pure: whoever loads says what happens, and the time (in seconds) comes from outside.
//   making a world (or fetching one made before), laying the tiles close by, lighting them
import { fill } from './field-english.js';

const PLANS = {   // the share of each: of a world made here, of one made before, of another place in a world that is there
  make: { world: 0.88, tiles: 0.08, light: 0.04 }, fetch: { world: 0.4, tiles: 0.4, light: 0.2 }, place: { world: 0, tiles: 0.65, light: 0.35 },
};
const WORDS = { fetch: '讀取世界', world: '生成世界', tiles: '鋪設磁磚', light: '點亮燈光' };

// the making of one area: its steps come with the share they run from and to (field-make.js), between them it goes on as fast as so far
export class Making {
  constructor(now) { this.began = this.since = now; this.from = 0; this.to = 0.05; this.best = 0; }
  step(from, to, now) { this.since = now; this.from = from; this.to = to; }
  // how long all of it takes, told from the last step; null: too early to say
  get whole() { return this.from >= 0.2 ? (this.since - this.began) / this.from : null; }
  read(now) {
    const { whole, from, to } = this, dt = now - this.since, on = whole ? dt / whole : (to - from) * (1 - Math.exp(-dt / 3));
    this.best = Math.max(this.best, Math.min(from + on, to - (to - from) * 0.03));
    return { share: this.best, left: whole && Math.max(1, whole - (now - this.began)) };
  }
}

export class Loading {
  constructor() { this.best = 0; this.plan = PLANS.fetch; this.making = null; this.tiles = this.of = 0; this.stage = null; this.began = 0; }
  // plan: make, fetch or place; making: the Making of the area it waits for
  begin(plan, now, making = null) { this.best = 0; this.began = now; this.plan = PLANS[plan]; this.making = making; this.tiles = this.of = 0; this.stage = plan === 'place' ? 'tiles' : 'world'; }
  // the area is there; so many of the tiles close by are, of so many
  laid(tiles, of) { if (!this.stage) return; this.stage = tiles < of ? 'tiles' : 'light'; this.tiles = tiles; this.of = of; }
  end() { this.stage = null; }
  // null: nothing is being loaded
  read(now) {
    const { plan, stage, making } = this;
    if (!stage) return null;
    const made = stage !== 'world' ? null : making ? making.read(now) : { share: 1 - Math.exp(this.began - now), left: null };
    const at = stage === 'world' ? plan.world * made.share : plan.world + plan.tiles * (stage === 'light' ? 1 : this.tiles / Math.max(1, this.of));
    this.best = Math.max(this.best, at);
    return { text: WORDS[stage === 'world' && !making ? 'fetch' : stage], share: this.best, left: made?.left ?? null };
  }
}
// (t: who puts it into the language of the page)
export const told = ({ text, share, left }, t = fill) => `${t(text)} ${Math.floor(share * 100)}%${left && left >= 3 ? t('・約剩 {n} 秒', { n: left > 20 ? Math.ceil(left / 5) * 5 : Math.ceil(left) }) : ''}`;
