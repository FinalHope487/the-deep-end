// STAGE 4, showing
// The panel in which the filters and the light are set while one walks about: /field.html?panel=1, P opens and shuts it. What is set is kept in this
// browser and holds only with ?panel=1; 「存成預設」 writes it into field-tuned.js, for everybody, and is there only at workbench/serve.mjs.
import { t } from './field-lang.js';
import { KNOBS, SETS, Tune, clean } from './field-tune.js';

const KEY = 'field-tune', GROUPS = [['filter', '濾鏡'], ['light', '光影']];
const CSS = `
  #tune { position: fixed; z-index: 5; top: max(64px, env(safe-area-inset-top)); right: max(12px, env(safe-area-inset-right)); width: min(340px, calc(100vw - 24px)); max-height: calc(100dvh - 84px); display: flex; flex-direction: column;
    background: var(--paper); color: var(--ink); font: 14px/1.5 var(--font); border-radius: 14px; box-shadow: var(--shadow); }
  #tune[hidden], #tune [hidden], #tune-open[hidden], body:has(#title:not([hidden])) :is(#tune, #tune-open) { display: none; }
  #tune-open { position: fixed; z-index: 4; top: calc(max(12px, env(safe-area-inset-top)) + 52px); right: max(12px, env(safe-area-inset-right)); min-height: 44px; padding: 0 14px; font: 14px/1 var(--font); color: var(--ink); background: var(--paper); border: 1px solid var(--line); border-radius: 999px; cursor: pointer; }
  #tune > div { padding: 10px 16px; } #tune .all { overflow: auto; overscroll-behavior: contain; padding-top: 0; }
  #tune h2 { margin: 0; font-size: 16px; font-weight: 500; } #tune h3 { margin: 14px 0 2px; font-size: 14px; font-weight: 500; }
  #tune .top { display: flex; align-items: center; justify-content: space-between; } #tune .top button { width: 44px; height: 44px; margin: -6px -10px -6px 0; border: 0; background: none; color: inherit; font: 20px/1 var(--font); cursor: pointer; }
  #tune label { display: grid; grid-template-columns: 6.6em 1fr 2.8em; align-items: center; gap: 8px; min-height: 34px; } #tune label.two { grid-template-columns: 6.6em 1fr; }
  #tune input[type=range] { width: 100%; min-width: 0; height: 28px; margin: 0; accent-color: var(--accent); } #tune output { text-align: right; color: var(--ink-soft); font-variant-numeric: tabular-nums; }
  #tune .moved { font-weight: 600; } #tune .foot { border-top: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 8px; }
  #tune .foot button { flex: 1 1 0; white-space: nowrap; padding: 0 6px; min-height: 40px; font: inherit; color: inherit; background: transparent; border: 1px solid var(--line); border-radius: 999px; cursor: pointer; }
  #tune .foot .main { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); } #tune .said { flex-basis: 100%; color: var(--ink-soft); overflow-wrap: anywhere; } #tune .said:empty { display: none; }
  #tune :is(button, input, select):focus-visible, #tune-open:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  @media (max-width: 600px) { #tune { top: auto; bottom: max(8px, env(safe-area-inset-bottom)); right: 12px; max-height: 50dvh; } #tune > div { padding: 8px 14px; } #tune .foot button { min-height: 44px; } #tune label { min-height: 44px; } }`;

const el = (tag, props = {}, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e; };
export const kept = () => { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return null; } };
const keep = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* only for as long as the page is open */ } };

// names: of the five worlds; at(): which of them one is in; progress: { get, set(0..1 or null) }; free(): let go of the mouse
export function openPanel({ tune, names, at, progress, free }) {
  const had = (() => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } })();
  if (had) tune.put(kept());
  document.head.append(el('style', { textContent: CSS }));
  const said = el('div', { className: 'said', role: 'status' }), rows = [], scope = el('select', { ariaLabel: t('套用範圍') }, el('option', { value: '', textContent: t('全部') }), ...names.map((n, k) => el('option', { value: k, textContent: t('第 {n} 區　{name}', { n: k + 1, name: n }) })));
  const zone = () => (scope.value === '' ? null : Number(scope.value)), body = el('div', { className: 'all' });
  const fill = () => { for (const r of rows) { const v = tune.get(r.k.id, zone()); r.input.value = v; r.out.textContent = `${Math.round(v * 100)}%`; r.label.classList.toggle('moved', v !== 1); } };
  const changed = (text = '') => { keep(tune.values); fill(); said.textContent = text; };
  const sets = el('select', { ariaLabel: t('從哪一組開始') }, el('option', { value: '', textContent: t('選一組…') }), ...Object.entries(SETS).map(([id, s]) => el('option', { value: id, textContent: t(s.name) })));
  sets.onchange = () => { if (!sets.value) return; const from = SETS[sets.value], z = zone(), light = (v) => Object.fromEntries(Object.entries(v).filter(([id]) => KNOBS.find((k) => k.id === id)?.group === 'light')), v = clean(tune.values);
    // (the light stays as it is set: these are sets of filters)
    if (z === null) tune.put({ all: { ...light(v.all), ...from.all }, zones: v.zones.map(light) }); else { v.zones[z] = { ...light(v.zones[z]), ...from.all }; tune.put(v); }
    changed(t('已換成「{name}」', { name: t(from.name) })); sets.value = ''; };
  scope.onchange = fill;
  const own = el('input', { type: 'checkbox', checked: true }), share = el('input', { type: 'range', min: 0, max: 1, step: 0.01, disabled: true, ariaLabel: t('模擬進度') }), shareOut = el('output');
  own.onchange = () => { share.disabled = own.checked; progress.set(own.checked ? null : Number(share.value)); };
  share.oninput = () => { progress.set(Number(share.value)); };
  body.append(el('label', { className: 'two' }, t('套用範圍'), scope), el('label', { className: 'two' }, t('從這組開始'), sets), el('label', { className: 'two' }, t('用實際進度'), own), el('label', {}, t('模擬進度'), share, shareOut));
  for (const [id, title] of GROUPS) {
    body.append(el('h3', { textContent: t(title) }));
    for (const k of KNOBS.filter((q) => q.group === id)) {
      const input = el('input', { type: 'range', min: 0, max: k.max, step: 0.05 }), out = el('output'), label = el('label', {}, t(k.name), input, out);
      input.oninput = () => { tune.set(k.id, Number(input.value), zone()); changed(); };
      rows.push({ k, input, out, label }); body.append(label);
    }
  }
  const save = el('button', { type: 'button', className: 'main', textContent: t('存成預設'), hidden: true }), copy = el('button', { type: 'button', textContent: t('複製數值') }), back = el('button', { type: 'button', textContent: t('還原成預設') });
  save.onclick = async () => { const r = await fetch('/looks-api/tuned', { method: 'POST', body: JSON.stringify(tune.values) }).catch(() => null); said.textContent = r?.ok ? t('已存成預設，重新整理與打包後都是這一組') : t('沒有存成：{why}', { why: r ? await r.text() : t('連不到本機伺服器') }); };
  copy.onclick = async () => { const text = JSON.stringify(tune.values); try { await navigator.clipboard.writeText(text); said.textContent = t('已複製'); } catch { said.textContent = text; } };
  back.onclick = () => { tune.put(new Tune().values); keep(null); fill(); said.textContent = t('已還原'); };
  // only where there is somebody to write it down
  fetch('/looks-api/index').then((r) => { save.hidden = !(r.ok && r.headers.get('content-type')?.includes('json')); }).catch(() => {});
  const shut = el('button', { type: 'button', textContent: '×', ariaLabel: t('收起') }), box = el('div', { id: 'tune', role: 'region', ariaLabel: t('濾鏡與光影') }, el('div', { className: 'top' }, el('h2', { textContent: t('濾鏡與光影') }), shut), body, el('div', { className: 'foot' }, save, copy, back, said));
  const open = el('button', { id: 'tune-open', type: 'button', textContent: t('調整'), hidden: true }), show = (on) => { box.hidden = !on; open.hidden = on; if (on) free(); };
  shut.onclick = () => { show(false); open.focus(); };
  open.onclick = () => { show(true); shut.focus(); };
  addEventListener('keydown', (e) => { if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey) { if (!box.hidden && document.pointerLockElement) free(); else show(box.hidden); } });
  // (walking keys are for walking, not for the slider that was touched last)
  box.addEventListener('pointerup', () => setTimeout(() => { if (document.activeElement?.type === 'range') document.activeElement.blur(); }));
  setInterval(() => { if (box.hidden) return; if (own.checked) share.value = progress.get(); shareOut.textContent = `${Math.round(share.value * 100)}%`; scope.options[0].textContent = t('全部（現在在第 {n} 區）', { n: at() + 1 }); }, 400);
  document.body.append(box, open); fill();
}
