// STAGE 4, showing
// The title and end screens of /field.html. Interface only: whoever runs the game calls show/end and says with on() what the
// buttons do. Importing it shows nothing. The handlers are called inside the click itself, so sound and the pointer lock
// may be asked for there
import { t } from './field-lang.js';
import { settings } from './field-settings.js';
import { HALL_COUNT } from '/v1js/field-areas.js';

const $ = (id) => document.getElementById(id);
const screen = $('title'), over = $('end'), fadeEl = $('fade'), whiteEl = $('white');
const primary = $('title-go'), again = $('title-fresh'), saved = $('title-save');
const bars = [$('title-load'), $('fade-load')];
const actions = $('title-actions'), confirm = $('title-confirm');

let handlers = {}, save = null, busy = null, shown = false;
const call = (name) => handlers[name]?.();

function paint() {
  primary.disabled = again.disabled = busy !== null;
  primary.textContent = busy ?? t(save ? '繼續' : '開始');
  screen.classList.toggle('loading', busy !== null);
  saved.hidden = again.hidden = !save;
  if (save) saved.textContent = t('已走了 {time} · 到過 {n} / {all} 處地標', { time: span(save.minutes), n: save.marks, all: HALL_COUNT });
}
const span = (minutes) => (minutes < 1 ? t('不到 1 分鐘') : t('{n} 分鐘', { n: Math.round(minutes) }));

function asking(on) {
  actions.hidden = on;
  confirm.hidden = !on;
}

// what is open changes what else is on the screen
function changed() {
  const open = title.open;
  document.body.classList.toggle('titled', open);
  settings.where({ title: open, menu: shown && !open ? () => call('menu') : null });
}

export const title = {
  get open() { return !screen.hidden || !over.hidden; },
  on(map) { handlers = { ...handlers, ...map }; },
  show({ save: kept = null } = {}) {
    save = kept;
    shown = true;
    settings.show(false);
    over.hidden = true;
    screen.hidden = false;
    asking(false);
    paint();
    changed();
    title.white(false);
    (busy === null ? primary : $('title-settings')).focus();
  },
  // what is being loaded, in words, and how far on it is (0..1): under the button and in the dark. The button waits until ready()
  loading(text, share) {
    for (const el of bars) { el.hidden = false; el.firstElementChild.textContent = text; el.lastElementChild.style.setProperty('--at', share); el.setAttribute('aria-valuenow', Math.round(share * 100)); }
  },
  wait() { busy = t('載入中…'); paint(); },
  failed(text) { busy = text; title.loading(text, 0); paint(); },
  ready() {
    const waiting = busy !== null;
    busy = null;
    bars[0].hidden = true;
    paint();
    if (waiting && !screen.hidden && !settings.open && confirm.hidden) primary.focus();
  },
  hide() {
    screen.hidden = over.hidden = true;
    changed();
    title.white(false);
    document.activeElement?.blur?.();
  },
  end({ minutes = 0, distance = 0, slides = 0 } = {}) {
    settings.show(false);
    $('end-time').textContent = span(minutes);
    $('end-distance').textContent = t('{n} 公尺', { n: Math.round(distance) });
    $('end-slides').textContent = t('{n} 次', { n: slides });
    screen.hidden = true;
    over.hidden = false;
    changed();
    $('end-again').focus();
  },
  // both resolve when the screen has got there
  fade: (on) => veil(fadeEl, on),
  white: (on) => veil(whiteEl, on),
};

function veil(el, on) {
  el.classList.toggle('on', Boolean(on));
  const ms = parseFloat(getComputedStyle(el).transitionDuration) * 1000;
  return new Promise((done) => setTimeout(done, ms + 30));
}

primary.addEventListener('click', () => call(save ? 'resume' : 'start'));
again.addEventListener('click', () => { asking(true); $('title-no').focus(); });
$('title-no').addEventListener('click', () => { asking(false); again.focus(); });
$('title-yes').addEventListener('click', () => { asking(false); call('fresh'); });
$('title-settings').addEventListener('click', () => settings.show(true, true));
$('end-again').addEventListener('click', () => call('again'));
$('end-menu').addEventListener('click', () => call('menu'));
// Esc on the question means no, and goes no further
screen.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || confirm.hidden) return;
  e.stopPropagation();
  $('title-no').click();
});
// behind the settings nothing here can be reached
settings.onOpen((open) => { screen.inert = over.inert = open; });
