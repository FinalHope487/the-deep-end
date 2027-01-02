// STAGE 0, pure reckoning
// The settings of /field.html: what is kept in localStorage, and the panel that changes it. field-scene.js reads `settings`
// and watches it; nothing here knows about the world. A stored value that makes no sense is the default, and a browser that
// will not store anything still has its settings for as long as the page is open

import { t } from './field-lang.js';
const query = new URLSearchParams(location.search);
const shot = query.get('shot') === '1';
const touch = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;

const number = (lo, hi, or) => ({ or, read: (s) => (s !== null && s.trim() !== '' && Number(s) >= lo && Number(s) <= hi ? Number(s) : or), write: String });
const flag = (or) => ({ or, read: (s) => (s === 'on' ? true : s === 'off' ? false : or), write: (v) => (v ? 'on' : 'off') });
const oneOf = (list, or) => ({ or, read: (s) => (list.includes(s) ? s : or), write: String });
// name: [the key it is kept under, what it may be]. field-bright, field-sound and field-music are as they always were
const KINDS = {
  bright: ['field-bright', number(0.4, 3, touch ? 1.3 : 1)],   // a phone starts brighter
  volume: ['field-volume', number(0, 1, 0.6)],
  sound: ['field-sound', flag(true)],
  music: ['field-pads', number(0, 1, 0.6)],   // (a key of its own: who had put the old music box out gets to hear this)
  quality: ['field-quality', oneOf(['auto', 'high', 'mid', 'low'], 'auto')],
  lens: ['field-lens', flag(true)],   // bent and soft towards the edges (field-lens.js)
  gel: ['field-gel', flag(true)],   // every place in a colour of its own (js/field-themes.js)
  names: ['field-names', flag(true)],
  full: ['field-full', flag(touch)],
  shake: ['field-shake', flag(true)],
  sense: ['field-sense', number(0.3, 2.5, 1)],
  info: ['field-info', flag(false)],
  hint: ['field-hint', oneOf(['on', 'off', 'seen', 'first'], 'first')],   // first: show it this once
};

const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, v) { try { localStorage.setItem(key, v); } catch { /* nothing is kept */ } },
  drop(key) { try { localStorage.removeItem(key); } catch { /* nothing was kept */ } },
};

const values = {}, watching = [], openers = [];
for (const [name, [key, kind]] of Object.entries(KINDS)) values[name] = kind.read(store.get(key));

const gear = document.getElementById('gear'), panel = document.getElementById('settings'), box = panel.firstElementChild;
let open = false, from = null, toMenu = null;

export const settings = {
  get: (name) => values[name],
  set(name, v) {
    const [key, kind] = KINDS[name];
    values[name] = kind.read(kind.write(v));
    store.set(key, kind.write(values[name]));
    changed(name);
  },
  // fn(value), now and whenever it changes
  watch(name, fn) { watching.push([name, fn]); fn(values[name]); },
  reset() {
    for (const [name, [key, kind]] of Object.entries(KINDS)) {
      // (the hint has been seen: back to the default is not back to the first visit)
      values[name] = name === 'hint' ? 'seen' : kind.or;
      if (name === 'hint') store.set(key, 'seen'); else store.drop(key);
      changed(name);
    }
  },
  get open() { return open; },
  // where the panel is opened from: on the title it only goes back; in a game begun there it can also return to it
  where({ title, menu }) {
    toMenu = menu;
    document.getElementById('resume').textContent = t(title ? '返回' : '繼續');
    document.getElementById('back-row').hidden = !menu;
  },
  // fn(open, clicked): clicked is true when a click or tap did it, so the pointer may be taken again
  onOpen(fn) { openers.push(fn); fn(open, false); },
  show(on, clicked = false) {
    if (shot || on === open) return;
    open = on;
    panel.hidden = !on;
    gear.setAttribute('aria-expanded', String(on));
    if (on) from = document.activeElement;
    for (const fn of openers) fn(open, clicked);   // (first: what was behind has to be reachable again to be given the focus)
    if (on) box.focus(); else if (from && from !== document.body) from.focus?.(); else document.activeElement?.blur?.();
  },
};

function changed(name) {
  fill(name);
  for (const [n, fn] of watching) if (n === name) fn(values[name]);
}

// ---------- the panel ----------
const controls = [...panel.querySelectorAll('[data-setting]')];
function fill(name) {
  for (const el of controls) {
    if (el.dataset.setting !== name) continue;
    if (el.type === 'checkbox') el.checked = name === 'hint' ? values.hint === 'on' : values[name];
    else el.value = values[name];
  }
  const read = panel.querySelector(`[data-read="${name}"]`);
  if (read) read.textContent = name === 'volume' || name === 'music' ? `${Math.round(values[name] * 100)}%` : values[name].toFixed(1);
}
for (const el of controls) {
  const name = el.dataset.setting;
  el.addEventListener(el.type === 'range' ? 'input' : 'change', () => settings.set(name, el.type === 'checkbox' ? (name === 'hint' ? (el.checked ? 'on' : 'off') : el.checked) : el.value));
  fill(name);
}
gear.addEventListener('click', () => settings.show(!open, true));
document.getElementById('resume').addEventListener('click', () => settings.show(false, true));
document.getElementById('defaults').addEventListener('click', () => settings.reset());
document.getElementById('to-menu').addEventListener('click', () => { const go = toMenu; settings.show(false); go?.(); });
// the places to jump to are for whoever asked for a world by its number
document.getElementById('dev').hidden = !(query.has('seed') || query.has('dev') || query.has('test') || query.get('panel') === '1');
panel.addEventListener('click', (e) => { if (e.target === panel) settings.show(false, true); });   // beside the box
// Tab stays in the panel while it is open
panel.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const all = [...box.querySelectorAll('button, input, select, summary, a')].filter((el) => el.checkVisibility());
  const first = all[0], last = all.at(-1), at = document.activeElement;
  if (e.shiftKey ? at === first || at === box : at === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
});
document.body.classList.toggle('shot', shot);
