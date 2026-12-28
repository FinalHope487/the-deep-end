// STAGE 5, putting together
// The game round the world: title, new game and going on, saving, and the way out. field-scene.js draws the world and moves
// the body; it asks `game.playing` each frame. With ?seed= the game is played in that world; with ?at= or ?shot=1 (for checks)
// there is no title and one is set down at once. A save of another world is never written over by such a visit.
import { settings } from './field-settings.js';
import { fullscreen } from './field-phone.js';
import { loadSave, keepSave, dropSave, newSeed, parseSave } from '/v1js/field-save.js';
import { PITCH, awayFrom } from '/v1js/field-areas.js';

const EXIT = 3, EVERY = 5;   // seconds between two saves
// a word to the page after a reload: go on from this very place
const HERE = 'field-here';
const once = { take(key) { try { const v = sessionStorage.getItem(key); sessionStorage.removeItem(key); return v; } catch { return null; } }, set(key, v = '1') { try { sessionStorage.setItem(key, v); } catch { /* then the title waits for a click */ } } };

export async function openGame(asked = null) {
  const { title } = await import('./field-title.js');
  const back = parseSave(once.take(HERE)), stored = loadSave();
  // the one save is this world's to write unless it holds another; then what is kept lasts as long as the page
  const mine = asked === null || !stored || stored.seed === asked;
  let held = null;
  const load = () => (mine ? loadSave() : held), drop = () => { if (mine) dropSave(); else held = null; };
  const store = (s) => { if (mine) keepSave(s); else held = parseSave(JSON.stringify({ v: 1, ...s })); };
  const save = back ?? (mine ? stored : null);
  let seed = asked ?? save?.seed ?? newSeed();
  const game = { title, seed, playing: false, dark: false, seconds: save?.seconds ?? 0, distance: save?.distance ?? 0, slides: save?.slides ?? 0 };
  const card = (s) => s && { minutes: Math.floor(s.seconds / 60), marks: s.goal };
  title.show({ save: card(save) });
  title.wait();

  // world: { player, input, way, F, make(i, j), making(), load(plan or null): what is being waited for (field-progress.js), renew(seed): another world
  // in the place of this one, soon(place or null): where one will be set down next, go(place), settled(): one could walk here by now, start(), view(), riding(), hint(), touch, unease(seconds, landmarks),
  // drawn(): resolves when the picture is there, begin(): one is set down, out(): one has got to the way out }
  game.attach = (world) => {
    const { player, input, way, F } = world, home = world.view;
    let since = 0, walked = 0, busy = false, ended = false;
    input.setEnabled(false);
    world.go(home());

    const tally = () => ({ seed, at: { x: player.x, y: player.floorH, z: player.z, yaw: player.yaw }, goal: way.goal, seconds: Math.round(game.seconds), distance: Math.round(game.distance), slides: game.slides });
    game.keep = () => { if (game.playing && !world.riding() && !player.climbing) store(tally()); };   // (on a slide or a ladder there is no floor to come back to)
    const wait = (test) => new Promise((done) => { const t = setInterval(() => { if (test()) { clearInterval(t); done(); } }, 60); });

    // the areas a place may belong to, the likeliest first
    const squares = ({ x, z }) => { const I = Math.round(x / PITCH), J = Math.round(z / PITCH), out = []; for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) { const d = awayFrom(i, j, x, z); if (d < 40) out.push([i, j, d]); } return out.sort((a, b) => a[2] - b[2]); };
    // (inside the click itself)
    const grab = () => { fullscreen(); if (!world.touch) input.requestLock(); };
    // set down at a place, in the dark
    async function enter(at, goal, on = false) {
      if (busy) return;
      busy = true;
      if (!on) { grab(); world.load('place'); await title.fade(true); }   // (on: straight from the making of the world: dark already, and still that one bar)
      game.dark = true;
      title.hide();
      if (at) {
        // (the border wanders: near it the ground may be the next area's)
        for (const [i, j] of squares(at)) { if (!F.get(i, j)) { if (world.making()) world.load('area'); await wait(() => !world.making()); if (!F.get(i, j)) { world.make(i, j); world.load('area'); await wait(() => F.get(i, j)); } } if (F.areaAt(Math.floor(at.x), Math.floor(at.z))) break; }
        const foot = F.footing(at.x, at.z, at.y);
        at = foot && { ...at, x: foot.x, y: foot.y, z: foot.z };   // (null: no floor there any more)
      }
      world.soon(null);
      world.go(at ?? world.start());
      if (goal !== undefined) way.goal = goal;
      world.unease(game.seconds, way.goal);   // one sees as badly as when one left
      walked = player.distance;
      await wait(world.settled);
      await world.drawn();
      game.dark = false;
      world.load(null);
      world.begin();
      game.playing = true; busy = false;
      if (!settings.open) input.setEnabled(true);
      game.keep();
      title.fade(false);
      world.hint();
    }
    const leave = () => { game.keep(); game.playing = false; input.setEnabled(false); input.exitLock(); };
    // another world, on this very page (with ?seed= it is the same one: that is still there)
    async function another() {
      seed = game.seed = asked ?? newSeed();
      Object.assign(game, { seconds: 0, distance: 0, slides: 0 });
      since = walked = 0; ended = false;
      if (asked === null) await world.renew(seed); else world.load('place');
    }
    async function anew() {
      if (busy) return;
      busy = true;
      drop();
      grab();
      await title.fade(true);
      game.dark = true;
      await another();
      busy = false;
      enter(null, 0, true);
    }
    // the title again after the end: a new world behind it
    async function backToTitle() {
      busy = true;
      title.show({ save: null }); title.wait();
      await another();
      world.go(home());
      await wait(world.settled);
      busy = false;
      open(world.start());
    }
    // one may go; where one will be set down is laid by then
    const open = (at) => { world.load(null); title.ready(); world.soon(at); };
    // the same world made again with other styles (field-settings.js), and one stands where one stood
    game.anewHere = () => { if (game.playing) { game.keep(); once.set(HERE, JSON.stringify({ v: 1, ...tally() })); } location.reload(); };

    title.on({
      start: () => enter(null, 0),
      resume: () => { const s = load(); enter(s?.at ?? null, s?.goal); },
      fresh: anew, again: anew,
      menu: () => { if (busy) return; if (ended) { backToTitle(); return; } leave(); settings.show(false); title.show({ save: card(load()) }); title.ready(); },
    });

    async function finish() {
      world.out(); leave(); busy = true; drop();
      settings.show(false);
      await title.white(true);
      ended = true; busy = false;
      title.end({ minutes: Math.max(1, Math.round(game.seconds / 60)), distance: Math.round(game.distance), slides: game.slides });
    }

    // once a frame while one plays
    game.step = (dt) => {
      game.seconds += dt;
      if (player.distance < walked) walked = 0;
      game.distance += player.distance - walked; walked = player.distance;
      if ((since += dt) > EVERY) { since = 0; game.keep(); }
      const m = F.marks.find((q) => q.n === EXIT);
      const o = m?.out ?? m;   // (the door itself: it mostly lies under water, js/field-exit.js)
      if (o && Math.abs(player.floorH - o.y) < 1.2 && Math.hypot(player.x - o.x - 0.5, player.z - o.z - 0.5) < 1.5) finish();
    };
    // behind the title the view drifts a little
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let clock = 0;
    game.idle = (dt) => { if (title.open && !still && !busy) { clock += dt; player.yaw += Math.cos(clock * 0.13) * 0.018 * dt; } };
    addEventListener('pagehide', game.keep);
    document.addEventListener('visibilitychange', () => { if (document.hidden) game.keep(); });

    wait(world.settled).then(() => {
      if (back) { enter(back.at, back.goal); return; }
      open(save?.at ?? world.start());
      if (save?.at) { const [[i, j]] = squares(save.at); if (!F.get(i, j) && !world.making()) world.make(i, j); }   // ready by the time one goes on
    });
  };
  return game;
}
