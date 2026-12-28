// STAGE 4, showing
// What a phone wants of a game: the whole screen, a screen that stays on, and a shake now and then. A browser that has none of
// it (an iPhone has no full screen for pages and no shaking) goes on without; the settings for it are not shown there then
import { settings } from './field-settings.js';

const root = document.documentElement;
const can = { full: Boolean(document.fullscreenEnabled && root.requestFullscreen), shake: typeof navigator.vibrate === 'function' && matchMedia('(pointer: coarse)').matches };
for (const name in can) { const row = document.querySelector(`[data-setting="${name}"]`)?.closest('.opt'); if (row) row.hidden = !can[name]; }

// as the setting says. Only a click or tap may ask for it: called from those
export function fullscreen(on = settings.get('full')) {
  if (!can.full || on === Boolean(document.fullscreenElement)) return;
  try { (on ? root.requestFullscreen({ navigationUI: 'hide' }) : document.exitFullscreen())?.catch(() => {}); } catch { /* then without */ }
}
let first = true;
settings.watch('full', (on) => { if (!first) fullscreen(on); first = false; });

export const shake = (ms) => { if (can.shake && settings.get('shake')) { try { navigator.vibrate(ms); } catch { /* then without */ } } };

// the screen stays on while one plays: asked for again whenever the browser has let go of it (it does when the page is hidden)
let lock = null, asking = false, after = 0;
export function awake(on) {
  if (!navigator.wakeLock || asking) return;
  if (!on) { if (lock) { lock.release().catch(() => {}); lock = null; } return; }
  if (lock || document.hidden || performance.now() < after) return;
  asking = true;
  navigator.wakeLock.request('screen').then((l) => { lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; }); }, () => { after = performance.now() + 30000; }).finally(() => { asking = false; });
}
