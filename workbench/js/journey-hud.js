// Minimal, restrained HUD for the four-zone journey (?journey=<seed>). Imperative Shell (DOM only).
// Follows DESIGN.md: clean hierarchy, 4px spacing multiples, high contrast, prefers-reduced-motion,
// non-blocking completion banner so the player can keep exploring after finishing.
import { JOURNEY_ZONES } from './journey-gen.js';

const PACE_LABELS = Object.freeze({ short: '短程', normal: '標準', long: '長程' });

export function createJourneyHUD(seed, pace = 'normal') {
  const paceLabel = PACE_LABELS[pace] ?? pace;
  const style = document.createElement('style');
  style.textContent = `
    .j-hud { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 9;
      display: flex; align-items: center; gap: 12px; padding: 8px 16px; border-radius: 24px;
      background: rgba(16, 18, 20, 0.78); color: #f4f4f2; backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.14); font: 500 14px/1.3 system-ui, -apple-system, sans-serif;
      pointer-events: none; max-width: calc(100vw - 120px); }
    .j-floor { font: 600 12px/1 ui-monospace, monospace; color: #95e4df; letter-spacing: .04em; white-space: nowrap; }
    .j-zone { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .j-dots { display: inline-flex; gap: 6px; align-items: center; }
    .j-dot { width: 8px; height: 8px; border-radius: 50%; background: rgba(255,255,255,0.22); transition: background .25s ease, transform .25s ease; }
    .j-dot.done { background: #95e4df; transform: scale(1.1); }
    .j-dot.now { box-shadow: 0 0 0 2px rgba(149, 228, 223, 0.45); }
    .j-sync { display: none; align-items: center; gap: 5px; font-size: 12px; color: #f2cf84; white-space: nowrap; }
    .j-sync::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: #e6b85c; animation: j-pulse 1.1s ease-in-out infinite; }
    .j-sync.on { display: inline-flex; }
    @keyframes j-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
    .j-toast { position: fixed; left: 50%; top: 64px; transform: translate(-50%, -6px); z-index: 9;
      padding: 10px 18px; border-radius: 16px; background: rgba(16, 18, 20, 0.86); color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.16); font: 600 15px/1.35 system-ui, -apple-system, sans-serif;
      opacity: 0; pointer-events: none; transition: opacity .28s ease, transform .28s ease; text-align: center; max-width: min(440px, calc(100vw - 32px)); }
    .j-toast.show { opacity: 1; transform: translate(-50%, 0); }
    .j-toast.warn { border-color: rgba(240, 178, 92, 0.55); color: #ffe7bf; }
    .j-done { position: fixed; left: 50%; bottom: 48px; transform: translate(-50%, 10px); z-index: 10;
      display: none; align-items: center; gap: 16px; padding: 14px 20px; border-radius: 20px;
      background: rgba(16, 22, 22, 0.92); color: #f6f8f7; border: 1px solid rgba(149, 228, 223, 0.45);
      backdrop-filter: blur(14px); font: 400 14px/1.4 system-ui, -apple-system, sans-serif;
      max-width: min(520px, calc(100vw - 24px)); opacity: 0; transition: opacity .3s ease, transform .3s ease; }
    .j-done.show { display: flex; opacity: 1; transform: translate(-50%, 0); }
    .j-done strong { display: block; font-size: 16px; font-weight: 600; color: #fff; margin-bottom: 2px; }
    .j-done span { color: #b8c4c2; font-size: 13px; }
    .j-done button { flex: 0 0 auto; min-height: 36px; padding: 8px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.22);
      background: rgba(255,255,255,0.1); color: #fff; font: 500 14px/1 system-ui, sans-serif; cursor: pointer; }
    .j-done button:hover, .j-done button:focus-visible { background: rgba(149, 228, 223, 0.22); border-color: #95e4df; outline: none; }
    @media (prefers-reduced-motion: reduce) {
      .j-dot, .j-toast, .j-done { transition: none; }
      .j-sync::before { animation: none; }
    }
    @media (max-width: 600px) {
      .j-hud { top: 8px; padding: 6px 12px; gap: 8px; font-size: 13px; }
      .j-done { flex-direction: column; align-items: stretch; bottom: 56px; gap: 10px; }
    }
  `;
  document.head.append(style);

  const bar = document.createElement('div');
  bar.className = 'j-hud';
  bar.setAttribute('role', 'status');
  bar.setAttribute('aria-live', 'polite');

  const floorEl = document.createElement('span');
  floorEl.className = 'j-floor';
  floorEl.textContent = '1F';

  const zoneEl = document.createElement('span');
  zoneEl.className = 'j-zone';
  zoneEl.textContent = '起點前廳';

  const dotsEl = document.createElement('span');
  dotsEl.className = 'j-dots';
  dotsEl.setAttribute('aria-label', '四區進度');
  const dotMap = new Map();
  const stripFloorPrefix = (floorLabel, name) => {
    if (!floorLabel || !name) return name ?? '';
    return name.startsWith(floorLabel) ? name.slice(floorLabel.length).replace(/^[\s·-]+/, '') : name;
  };

  for (const z of JOURNEY_ZONES) {
    const d = document.createElement('span');
    d.className = 'j-dot';
    d.title = `${z.floorLabel} ${stripFloorPrefix(z.floorLabel, z.name)}`;
    dotsEl.append(d);
    dotMap.set(z.id, d);
  }

  const syncEl = document.createElement('span');
  syncEl.className = 'j-sync';
  syncEl.textContent = '載入相鄰區域';
  syncEl.setAttribute('aria-hidden', 'true');

  bar.append(floorEl, zoneEl, dotsEl, syncEl);

  const toast = document.createElement('div');
  toast.className = 'j-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  const doneBanner = document.createElement('div');
  doneBanner.className = 'j-done';
  doneBanner.setAttribute('role', 'region');
  doneBanner.setAttribute('aria-label', '通關回饋');
  const doneText = document.createElement('div');
  const doneTitle = document.createElement('strong');
  doneTitle.textContent = '已走通四區並抵達發光出口';
  const doneSub = document.createElement('span');
  doneText.append(doneTitle, doneSub);
  const keepBtn = document.createElement('button');
  keepBtn.type = 'button';
  keepBtn.textContent = '繼續探索';
  keepBtn.addEventListener('click', () => doneBanner.classList.remove('show'));
  doneBanner.append(doneText, keepBtn);

  document.body.append(bar, toast, doneBanner);

  let toastTimer = null;
  function showToast(text, warn = false, ms = 3200) {
    if (toastTimer) clearTimeout(toastTimer);
    toast.textContent = text;
    toast.classList.toggle('warn', warn);
    toast.classList.add('show');
    toastTimer = setTimeout(() => { toast.classList.remove('show'); toastTimer = null; }, ms);
  }

  function render(snap, events = [], pending = false) {
    const meta = snap.currentZoneMeta;
    if (meta) {
      floorEl.textContent = meta.floorLabel;
      zoneEl.textContent = stripFloorPrefix(meta.floorLabel, meta.name);
    }
    for (const [id, d] of dotMap) {
      d.classList.toggle('done', snap.visited.includes(id));
      d.classList.toggle('now', snap.currentZone === id);
    }
    syncEl.classList.toggle('on', Boolean(pending));
    syncEl.setAttribute('aria-hidden', pending ? 'false' : 'true');

    for (const ev of events) {
      if (ev.type === 'zone-arrived') {
        const cleanName = stripFloorPrefix(ev.zone.floorLabel, ev.zone.name);
        showToast(`抵達 ${ev.zone.floorLabel} · ${cleanName}`, false, 3400);
      } else if (ev.type === 'exit-locked') {
        const names = ev.missing.map((z) => stripFloorPrefix(z.floorLabel, z.name)).join('、');
        showToast(`尚未走過全部四區（缺：${names}）`, true, 4200);
      } else if (ev.type === 'completed') {
        doneSub.textContent = `Seed ${seed} · ${paceLabel} · 實走 ${snap.distanceWalked} m · 四區全數抵達，可自由折返繼續探索`;
        doneBanner.classList.add('show');
        showToast('已抵達發光出口，完成四區旅程', false, 3600);
      }
    }
  }

  function dispose() {
    if (toastTimer) clearTimeout(toastTimer);
    bar.remove();
    toast.remove();
    doneBanner.remove();
    style.remove();
  }

  return { render, dispose };
}
