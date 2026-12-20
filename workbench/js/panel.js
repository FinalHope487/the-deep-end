// Parameter panel (shown with ?panel=1). Built only from the tables in params.js: no code for a key, a preset id or a room id.
// The panel edits the live preset objects (`look[kind]`) and asks the viewer to apply them through ONE path: hooks.apply(Set of kinds).
// Plain HTML inputs, no library. A drawer: one button opens and closes it; while it is open, walking and looking are off (hooks.setActive).
import { PARAMS, DIAGNOSTICS } from './params.js';
import { mountPanelLang, tr } from './panel-lang.js';

const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const unhex = (h) => [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) / 255 * 1000) / 1000);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (o) => JSON.parse(JSON.stringify(o));
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const replaceIn = (target, src) => { for (const k of Object.keys(target)) delete target[k]; Object.assign(target, clone(src)); };

const CSS = `
#wbp-open{position:fixed;top:6px;right:6px;z-index:10;width:44px;height:44px;border-radius:8px;border:1px solid #fff6;background:#000b;color:#fff;font:22px sans-serif}
#wbp{position:fixed;top:0;right:0;bottom:0;width:min(380px,94vw);z-index:9;background:#111e;color:#eee;font:13px/1.3 sans-serif;overflow-y:auto;padding:8px 10px 60px;box-sizing:border-box;display:none;touch-action:pan-y;-webkit-overflow-scrolling:touch}
#wbp.open{display:block}
#wbp *{box-sizing:border-box}
#wbp details{margin:6px 0;border:1px solid #fff3;border-radius:6px;padding:4px 8px}
#wbp summary{font-weight:bold;padding:6px 0;cursor:pointer;text-transform:capitalize}
#wbp h4{margin:8px 0 2px;font-size:12px;color:#9cf;text-transform:uppercase;letter-spacing:.05em}
#wbp .row{display:grid;grid-template-columns:1fr 1.4fr auto;gap:6px;align-items:center;min-height:32px}
#wbp .row.changed .lab{color:#fc6;font-weight:bold}
#wbp .row.adv{display:none}
#wbp.adv .row.adv{display:grid}
#wbp input[type=range]{flex:1;min-width:0;height:28px}
#wbp .rng{display:flex;gap:4px;align-items:center;min-width:0}
#wbp .num{width:46px;flex:none;font:11px monospace;color:#fff;background:transparent;border:0;border-bottom:1px solid #9cf;border-radius:0;padding:0;margin-left:4px;text-align:right;outline:none;-moz-appearance:textfield;appearance:textfield}
#wbp .num::-webkit-inner-spin-button,#wbp .num::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
#wbp input[type=color]{width:100%;height:28px;padding:0;border:0;background:none}
#wbp select,#wbp button{font:13px sans-serif;min-height:32px;max-width:100%}
#wbp .val{font:11px monospace;color:#bbb;margin-left:4px;cursor:text;user-select:none}
#wbp .rng .val{width:46px;flex:none;text-align:right;overflow:hidden;border-bottom:1px solid transparent}
#wbp .rng .val:hover{border-bottom-color:#fff4}
#wbp .msg.ok{color:#8f8}
#wbp .save{font-weight:bold;padding:0 14px}
#wbp .mgr .lkk{border:0;border-top:1px solid #fff2;border-radius:0;margin:0;padding:2px 0}
#wbp .mgr .lkk summary{text-transform:none;font-weight:normal}
#wbp .mgr .lkn{font-size:11px;color:#999;margin:2px 0}
#wbp .mgr .lk{display:flex;align-items:center;gap:6px;min-height:28px;border-bottom:1px solid #fff1}
#wbp .mgr .nm{flex:1;min-width:0;text-align:left;background:none;border:0;color:#ddd;cursor:pointer;padding:0;min-height:28px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#wbp .mgr .nm:hover{color:#fff;text-decoration:underline}
#wbp .mgr .nm.cur{color:#9cf;font-weight:bold;cursor:default;text-decoration:none}
#wbp .mgr .use{font:11px monospace;color:#999;min-width:22px;text-align:right}
#wbp .mgr .ed{font-size:11px;color:#fc6}
#wbp .mgr .ops{display:flex;gap:2px;width:58px;justify-content:flex-end}
#wbp .ic{width:28px;min-height:26px;padding:0}
#wbp .bar{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}
#wbp .rst{width:32px;visibility:hidden}
#wbp .row.offdef .rst{visibility:visible}
#wbp .msg{color:#f88;white-space:pre-wrap}
#wbp .top{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px}
`;

// hooks: { look, ids, apply(kinds) -> ms, loadPreset(kind, id) -> preset, listPresets() -> {kind: [id]}, diag: {key: value}, onDiag(key, value), setActive(on) }
export function createPanel(hooks) {
  const { look } = hooks;
  document.head.append(el('style', { textContent: CSS }));
  const root = el('div', { id: 'wbp' });
  const openBtn = el('button', { id: 'wbp-open', textContent: '☰', title: 'parameters (P)' });
  document.body.append(root, openBtn);

  const loaded = {};            // kind -> copy of the preset as loaded or last saved (what counts as edited)
  const ids = { ...hooks.ids }; // kind -> id of the loaded preset
  const rows = {};              // kind -> key -> { row, set(value), entry }
  const cost = {};              // kind -> ms of the last apply
  const timers = {};
  const seq = {};               // kind -> number of the latest preset choice
  const selects = {};           // kind -> the preset <select>
  let slotA = null, status;

  const refreshRow = (kind, e) => {
    const r = rows[kind][e.key], v = look[kind][e.key];
    if (!r) return; // a row this viewer does not show
    r.set(v); r.row.classList.toggle('changed', !same(v, loaded[kind][e.key])); // edited since loaded or saved
    r.row.classList.toggle('offdef', resettable(e) && !same(v, e.default)); // the ↺ shows where the value is not the table's default
  };
  // the panel cannot edit finishes (read only, edited in the preset file), so it never resets them either
  const resettable = (e) => e.kind !== 'finishes' && e.kind !== 'componentFinish';
  const refreshKind = (kind) => PARAMS[kind].forEach((e) => refreshRow(kind, e));
  const say = (m, ok = false) => { status.textContent = m || ''; status.classList.toggle('ok', ok); };

  // one apply per kind; a kind that took more than 100 ms last time waits until the input has been quiet for 250 ms. A heavy change
  // (hooks.heavy) always waits, and is done in slices by hooks.applyLater, so the sliders keep moving while the picture catches up;
  // the next input cancels the one in progress.
  const latest = {}; // kind -> number of the latest input
  const accepted = {}; // kind -> number of the latest preset that was accepted into `look`
  function schedule(kind) {
    clearTimeout(timers[kind]);
    const mine = (latest[kind] = (latest[kind] || 0) + 1), later = hooks.applyLater && hooks.heavy?.(kind);
    if (later) hooks.cancelLater?.(); // only a heavy change overtakes the one computing: any other would leave it without its result
    const done = (ms) => { if (ms !== null) { cost[kind] = ms; say(''); } };
    const fail = (err) => say(String(err.message || err));
    const run = () => { const now = hooks.applyLater && hooks.heavy?.(kind); try { if (now) hooks.applyLater(new Set([kind]), () => mine !== latest[kind]).then(done, fail); else done(hooks.apply(new Set([kind]))); } catch (err) { fail(err); } };
    if (later || (cost[kind] || 0) > 100) timers[kind] = setTimeout(run, 250); else run();
  }
  function setValue(kind, e, v) { look[kind][e.key] = v; refreshRow(kind, e); schedule(kind); markEdited(); }
  let markTimer = 0;
  const markEdited = () => { clearTimeout(markTimer); markTimer = setTimeout(drawManager, 300); autoSaveSoon(); };
  // auto save all (user, 2026-12-12): off until switched on; the switch is kept in this browser, so a reload does not turn it off.
  // It saves 1.5 s after the last edit, without the confirmation box (a box would stop the page), and again if more was edited meanwhile.
  const AUTO_KEY = 'wb-auto-save-all';
  const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) === '1'; } catch { return false; } };
  let autoTimer = 0, autoBusy = false, previewing = false; // previewing: A is shown, so the values in `look` are not the user's edit
  function autoSaveSoon() {
    clearTimeout(autoTimer);
    if (!autoOn() || previewing) return;
    autoTimer = setTimeout(async () => {
      if (autoBusy) { autoSaveSoon(); return; }
      autoBusy = true;
      try { await saveAll(true); } finally { autoBusy = false; }
    }, 1500);
  }

  function widget(kind, e, get, put) {
    if (e.kind === 'range') {
      // slider plus the value; double-click the value to type one (Enter or leaving the box applies it, Esc cancels); kept inside min..max
      const out = el('span', { className: 'val' });
      const inp = el('input', { type: 'range', min: e.min, max: e.max, step: e.step });
      const num = el('input', { type: 'number', className: 'num', min: e.min, max: e.max, step: 'any' });
      const digits = String(e.step).split('.')[1]?.length || 0;
      let cur = 0;
      const show = () => { out.textContent = Number(cur).toFixed(Math.max(digits, (String(Number(Number(cur).toFixed(6))).split('.')[1] || '').length)); };
      const close = (apply) => {
        if (!num.isConnected) return;
        const v = Number(num.value);
        num.replaceWith(out);
        if (apply && num.value.trim() !== '' && Number.isFinite(v)) put(Math.min(e.max, Math.max(e.min, v)));
      };
      inp.addEventListener('input', () => put(Number(inp.value)));
      out.addEventListener('dblclick', () => { num.value = String(Number(Number(cur).toFixed(6))); out.replaceWith(num); num.focus(); num.select(); });
      num.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') close(true); else if (ev.key === 'Escape') close(false); });
      num.addEventListener('blur', () => close(true));
      return { node: el('span', { className: 'rng' }, inp, out), set: (v) => { inp.value = v; cur = v; show(); } };
    }
    if (e.kind === 'colour') {
      const inp = el('input', { type: 'color' });
      inp.addEventListener('input', () => put(unhex(inp.value)));
      return { node: inp, set: (v) => { inp.value = hex(v); } };
    }
    if (e.kind === 'select') {
      const inp = el('select', {}, ...e.options.map((o, i) => el('option', { value: String(i), textContent: String(o) })));
      inp.addEventListener('input', () => put(e.options[Number(inp.value)]));
      return { node: inp, set: (v) => { inp.value = String(e.options.indexOf(v)); } };
    }
    if (e.kind === 'finishes' || e.kind === 'componentFinish') { // read only: edit the preset file
      const out = el('span', { className: 'val' });
      return { node: out, set: (v) => { out.textContent = Object.keys(v).join(', ') || '(none)'; } };
    }
    const inp = el('input', { type: 'checkbox' });
    inp.addEventListener('input', () => put(inp.checked));
    return { node: inp, set: (v) => { inp.checked = !!v; } };
  }

  function entryRow(entry, get, put, reset) {
    const w = widget(null, entry, get, put);
    const control = w.node.matches('input,select') ? w.node : w.node.querySelector('input,select');
    if (control) control.ariaLabel = entry.label;
    const rst = el('button', { className: 'rst', textContent: '↺', title: 'reset to the default' });
    rst.addEventListener('click', reset);
    const row = el('div', { className: 'row' + (entry.level === 'advanced' ? ' adv' : '') }, el('span', { className: 'lab', textContent: entry.label }), w.node, rst);
    return { row, set: w.set };
  }

  function groupsOf(table) { const g = new Map(); for (const e of table) { if (!g.has(e.group)) g.set(e.group, []); g.get(e.group).push(e); } return g; }

  // Saving and the preset manager: the preset files in workbench/looks/ are the store, changed in place through serve.mjs (/looks-api/).
  const api = async (op, params, body) => {
    const r = await fetch(`/looks-api/${op}?${new URLSearchParams(params)}`, body === undefined ? (op === 'index' ? {} : { method: 'POST' }) : { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const text = await r.text();
    if (!r.ok) throw new Error(r.status === 404 && !text.startsWith('no ') ? 'this server cannot save (use node workbench/serve.mjs)' : text);
    return op === 'index' ? JSON.parse(text) : text;
  };
  const edited = (kind) => !same(look[kind], loaded[kind]);
  let index = null, manager = null;
  const openKinds = new Set();
  const MATERIAL_QUICK = [
    ['split-pool-wall', 'Split Pool & Wall'],
    ['tilevar-demo', 'Original'],
    ['aqua-mosaic', 'Aqua Mosaic'],
    ['pool20-cream', 'Cream'],
  ];
  const MATERIAL_LABELS = new Map(MATERIAL_QUICK);
  const materialLabel = (id) => (hooks.worldPanel && MATERIAL_LABELS.has(id) ? `${MATERIAL_LABELS.get(id)} (${id})` : id);
  const quickMaterialBtns = new Map();
  const refreshQuickMaterials = () => {
    for (const [id, btn] of quickMaterialBtns) {
      const active = ids.material === id;
      btn.setAttribute('aria-pressed', String(active));
      btn.style.borderColor = active ? '#9be3d7' : '';
      btn.style.color = active ? '#a4ede2' : '';
    }
  };
  function setOptions(kind) { // the preset <select> of a kind follows the files
    const sel = selects[kind];
    sel.replaceChildren(...index[kind].map((p) => el('option', { value: p.id, textContent: kind === 'material' ? materialLabel(p.id) : p.id })));
    sel.value = ids[kind];
    if (kind === 'material') refreshQuickMaterials();
  }
  async function reload() {
    index = await api('index', {});
    for (const kind of Object.keys(PARAMS)) if (selects[kind]) setOptions(kind);
    drawManager();
  }
  async function saveAll(auto = false) {
    if (auto && previewing) return;
    const kinds = Object.keys(PARAMS).filter(edited);
    if (!kinds.length) { if (!auto) say('nothing changed'); return; }
    const sent = kinds.map((k) => [k, ids[k], clone(look[k])]); // fixed now: what a later A/B swap or edit does not change
    try { index = await api('index', {}); } catch (err) { say(`not saved: ${err.message}`); return; }
    if (auto && previewing) return;
    const lines = kinds.map((k) => { const n = (index[k].find((p) => p.id === ids[k])?.sheets || []).length; return `${k}: ${ids[k]}  (used by ${n} sheet${n === 1 ? '' : 's'})`; });
    if (!auto && !confirm(`${tr('Overwrite these presets with the current values?')}\n\n${lines.join('\n')}`)) return;
    try {
      for (const [k, id, values] of sent) { await api('save', { kind: k, id }, JSON.stringify(values)); if (ids[k] === id) loaded[k] = values; refreshKind(k); }
      say(`${auto ? 'auto-saved' : 'saved'}: ${sent.map(([k, id]) => `${k} ${id}`).join(', ')}`, true);
    } catch (err) { say(`not saved: ${err.message}`); }
    drawManager();
  }
  const pick = (kind, id) => { const sel = selects[kind]; sel.value = id; sel.dispatchEvent(new Event('change')); };
  async function saveAs(kind) {
    const id = prompt(`${kind}: save the current values as a new preset named`, `${ids[kind]}-2`);
    if (id === null) return;
    const name = id.trim();
    if (index[kind].some((p) => p.id === name)) { say(`"${name}" already exists`); return; }
    try {
      const from = ids[kind], values = clone(look[kind]);
      await api('save', { kind, id: name, create: 1 }, JSON.stringify(values));
      if (ids[kind] === from) { ids[kind] = name; loaded[kind] = values; refreshKind(kind); } // switched while saving: leave the new choice alone
      await reload(); say(`${kind}: saved as ${name}`, true);
    } catch (err) { say(`not saved: ${err.message}`); }
  }
  async function rename(kind, id) {
    const to = prompt(`${kind}: new name for ${id} (sheets that use it are changed too)`, id);
    if (to === null || to.trim() === id) return;
    try { const m = await api('rename', { kind, id, to: to.trim() }); if (ids[kind] === id) ids[kind] = to.trim(); await reload(); say(`${kind} ${id}: ${m}`, true); } catch (err) { say(err.message); }
  }
  async function remove(kind, id) {
    if (!confirm(`${tr('Delete this preset? No sheet uses it.')} ${kind}: ${id}`)) return;
    try { const m = await api('delete', { kind, id }); await reload(); say(m, true); } catch (err) { say(err.message); }
  }
  function drawManager() {
    if (!manager || !index) return;
    const body = [];
    for (const kind of Object.keys(PARAMS)) {
      const add = el('button', { textContent: '+ save as new' });
      add.addEventListener('click', () => saveAs(kind));
      const box = el('details', { className: 'lkk', open: openKinds.has(kind) });
      box.addEventListener('toggle', () => { if (box.open) openKinds.add(kind); else openKinds.delete(kind); });
      box.append(el('summary', {}, `${kind}: `, el('b', { textContent: ids[kind] }), ...(edited(kind) ? [el('span', { className: 'ed', textContent: ' edited' })] : [])), el('div', { className: 'bar' }, add));
      body.push(box);
      for (const p of index[kind]) {
        const cur = p.id === ids[kind];
        const nm = el('button', { className: 'nm' + (cur ? ' cur' : ''), textContent: p.id });
        nm.addEventListener('click', () => { if (!cur) pick(kind, p.id); });
        const tags = [el('span', { className: 'use', textContent: String(p.sheets.length), title: p.sheets.join(', ') || 'no sheet' })];
        if (cur && edited(kind)) tags.unshift(el('span', { className: 'ed', textContent: 'edited' }));
        const ops = [];
        if (!p.fixed) {
          const rn = el('button', { className: 'ic', textContent: '✎', title: 'rename' });
          rn.addEventListener('click', () => rename(kind, p.id));
          ops.push(rn);
          if (!p.sheets.length && !cur) { const del = el('button', { className: 'ic', textContent: '✕', title: 'delete' }); del.addEventListener('click', () => remove(kind, p.id)); ops.push(del); }
        }
        box.append(el('div', { className: 'lk' }, nm, ...tags, el('span', { className: 'ops' }, ...ops)));
      }
    }
    manager.replaceChildren(el('summary', { textContent: 'saved looks' }), el('div', { className: 'lkn', textContent: 'name · sheets that use it' }), ...body);
  }

  function kindBlock(kind, presetIds) {
    const d = el('details', {});
    d.append(el('summary', { textContent: kind }));
    const sel = el('select', {}, ...presetIds.map((id) => el('option', { value: id, textContent: kind === 'material' ? materialLabel(id) : id })));
    sel.value = ids[kind];
    selects[kind] = sel;
    sel.addEventListener('change', async () => {
      const want = sel.value, mine = (seq[kind] = (seq[kind] || 0) + 1); // only the latest choice may change the state
      let changed = false, keep = null, got = 0;
      try {
        const p = await hooks.loadPreset(kind, want);
        if (mine !== seq[kind]) return;
        hooks.fits?.(kind, p); // a preset the room or the method cannot use is refused here, with nothing changed
        clearTimeout(timers[kind]);
        keep = { look: clone(look[kind]), loaded: loaded[kind], id: ids[kind] }; // taken now, not before the wait: edits made while the file came are kept
        got = accepted[kind] = (accepted[kind] || 0) + 1; // only an accepted preset makes an earlier one's bake out of date; a refused one changes nothing
        changed = true;
        ids[kind] = want; loaded[kind] = clone(p); replaceIn(look[kind], p); sel.value = want; // a refused or rolled-back earlier choice may have set it back
        if (kind === 'material') refreshQuickMaterials();
        refreshKind(kind); say(''); drawManager();
        if (hooks.applyLater && hooks.heavy?.(kind)) { // the light is computed beside the page; a preset that does not fit puts the old values back
          hooks.cancelLater?.();
          hooks.applyLater(new Set([kind]), () => got !== accepted[kind]).catch((err) => {
            if (got !== accepted[kind] || !same(look[kind], p)) { say(String(err.message || err)); return; } // newer values are not undone
            ids[kind] = keep.id; loaded[kind] = keep.loaded; replaceIn(look[kind], keep.look);
            sel.value = keep.id; refreshKind(kind); schedule(kind); drawManager(); say(String(err.message || err));
          });
        } else hooks.apply(new Set([kind]));
      } catch (err) {
        if (mine !== seq[kind]) return;
        // a bad file or a preset that does not fit the room: nothing was changed, or the old values are put back
        if (changed) { ids[kind] = keep.id; loaded[kind] = keep.loaded; replaceIn(look[kind], keep.look); schedule(kind); }
        sel.value = ids[kind];
        if (kind === 'material') refreshQuickMaterials();
        refreshKind(kind); say(String(err.message || err));
      }
    });
    const resetAll = el('button', { textContent: 'reset all', title: 'every value back to the default' });
    resetAll.addEventListener('click', () => { // every value the panel edits back to the table's default
      const next = clone(look[kind]);
      for (const e of PARAMS[kind]) if (resettable(e)) next[e.key] = clone(e.default);
      replaceIn(look[kind], next); refreshKind(kind); schedule(kind); drawManager();
    });
    d.append(el('div', { className: 'bar' }, sel, resetAll));
    if (hooks.worldPanel && kind === 'material') {
      const quickBar = el('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:0 0 8px' });
      for (const [mid, label] of MATERIAL_QUICK) {
        if (!presetIds.includes(mid)) continue;
        const b = el('button', { type: 'button', textContent: label, title: mid, style: 'font-size:12px;min-height:30px' });
        b.addEventListener('click', () => { if (ids.material !== mid) pick('material', mid); });
        quickMaterialBtns.set(mid, b);
        quickBar.append(b);
      }
      refreshQuickMaterials();
      if (quickBar.children.length) d.append(quickBar);
    }
    for (const c of (hooks.choices || []).filter((x) => x.kind === kind)) { // a setting of the viewer, not a preset value
      const pick = el('select', {}, ...c.options.map(([value, text]) => el('option', { value, textContent: text })));
      pick.value = c.get();
      let pending = 0;
      pick.addEventListener('change', () => {
        const want = pick.value;
        say(`${c.label}: working...`);
        clearTimeout(pending); // only the last choice runs
        pending = setTimeout(() => { // after the message is on screen: the rebuild can block for seconds
          try { const ms = c.set(want); say(`${c.label}: ${(ms / 1000).toFixed(1)} s`); } catch (err) { say(String(err.message || err)); }
          pick.value = c.get();
        }, 50);
      });
      d.append(el('div', { className: 'bar' }, el('span', { textContent: c.label }), pick));
    }
    rows[kind] = {};
    for (const [group, entries] of groupsOf(PARAMS[kind])) {
      d.append(el('h4', { textContent: group }));
      for (const e of entries) {
        if (e.only && e.only !== (hooks.worldPanel ? 'v1' : 'bench')) continue;   // a row this viewer would ignore
        const r = entryRow(e, null, (v) => setValue(kind, e, v), () => setValue(kind, e, clone(e.default)));
        rows[kind][e.key] = { ...r, entry: e };
        d.append(r.row);
      }
    }
    return d;
  }

  const diagSet = new Map(); // key -> shows a value that was set from outside the panel
  function diagBlock() {
    const d = el('details', {});
    d.append(el('summary', { textContent: 'diagnostics' }));
    // colour key of the face view
    const key = el('div', {}, ...(hooks.legend || []).map(([name, c]) => { const row = el('div', {}, el('span', { textContent: '■ ' }), el('span', { textContent: name })); row.firstChild.style.color = hex(c); return row; }));
    const showKey = () => { key.hidden = hooks.diag.view !== 'faces'; };
    for (const e of DIAGNOSTICS) {
      if (!(e.key in hooks.diag)) continue; // the viewer does not offer it here
      const r = entryRow(e, null, (v) => { hooks.diag[e.key] = v; hooks.onDiag(e.key, v); showKey(); }, () => {});
      r.set(hooks.diag[e.key]);
      diagSet.set(e.key, (v) => { hooks.diag[e.key] = v; r.set(v); showKey(); });
      d.append(r.row);
    }
    showKey();
    d.append(key);
    return d;
  }

  // A/B: "keep as A" stores the four presets; holding "hold: A" shows A, releasing shows the current set again
  function abBar() {
    const keep = el('button', { textContent: 'keep as A' });
    const hold = el('button', { textContent: 'hold: show A', disabled: true });
    hold.style.touchAction = 'none';
    let current = null;
    const swap = (from, kinds) => { for (const k of kinds) { replaceIn(look[k], from[k]); schedule(k); } };
    keep.addEventListener('click', () => { slotA = clone(look); hold.disabled = false; say('A kept'); });
    const down = (ev) => {
      if (!slotA || current) return;
      ev.preventDefault(); hold.setPointerCapture?.(ev.pointerId);
      current = clone(look); previewing = true; clearTimeout(autoTimer);
      swap(slotA, Object.keys(PARAMS).filter((k) => !same(look[k], slotA[k])));
    };
    const up = () => {
      if (!current) return;
      const back = current; current = null; previewing = false;
      swap(back, Object.keys(PARAMS).filter((k) => !same(look[k], back[k]))); markEdited(); // the user's own values are back: save them if auto save is on
    };
    for (const t of ['pointerup', 'pointercancel']) hold.addEventListener(t, up);
    hold.addEventListener('pointerdown', down);
    hold.addEventListener('contextmenu', (ev) => ev.preventDefault());
    return el('div', { className: 'bar' }, keep, hold);
  }

  async function init() {
    const index = await hooks.listPresets();
    status = el('div', { className: 'msg' });
    const adv = el('input', { type: 'checkbox' });
    adv.addEventListener('input', () => root.classList.toggle('adv', adv.checked));
    const saveBtn = el('button', { className: 'save', textContent: 'save all' });
    saveBtn.addEventListener('click', () => saveAll());
    const auto = el('input', { type: 'checkbox', checked: autoOn() });
    auto.addEventListener('input', () => { try { localStorage.setItem(AUTO_KEY, auto.checked ? '1' : '0'); } catch { /* private mode: the switch lasts for this page only */ } if (auto.checked) autoSaveSoon(); else clearTimeout(autoTimer); });
    manager = el('details', { className: 'mgr' });
    const top = el('div', { className: 'top' }, el('label', {}, adv, ' Advanced'), el('label', { title: 'Save presets 1.5 seconds after each change' }, auto, ' Auto-save'));
    if (hooks.worldPanel) {
      saveBtn.textContent = 'Save presets';
      top.append(saveBtn);
      root.append(top, status);
    } else {
      top.append(el('span', { textContent: '(P: open / close)' }));
      root.append(top, el('div', { className: 'bar' }, saveBtn), abBar(), status, manager);
    }
    for (const kind of Object.keys(PARAMS)) {
      loaded[kind] = clone(look[kind]);
      const block = kindBlock(kind, index[kind] || [ids[kind]]);
      if (hooks.worldPanel) {
        block.firstChild.textContent = { light: 'Lighting', water: 'Water', material: 'Materials', finish: 'Post-processing', feel: 'Movement' }[kind] || kind;
        block.open = kind === 'light';
      }
      root.append(block);
      refreshKind(kind);
    }
    if (hooks.worldPanel) root.append(manager, el('details', {}, el('summary', { textContent: 'Compare presets' }), abBar()));
    root.append(diagBlock());
    mountPanelLang(root, top, [openBtn]);
    try { await reload(); } catch (err) { manager.replaceChildren(el('summary', { textContent: 'saved looks' }), el('div', { className: 'msg', textContent: err.message })); }
  }

  function toggle(on) {
    const open = on ?? !root.classList.contains('open');
    root.classList.toggle('open', open);
    openBtn.textContent = open ? '×' : '☰';
    openBtn.title = open ? 'Close settings (P)' : 'Open settings (P)';
    openBtn.setAttribute('aria-expanded', String(open));
    if (open) document.exitPointerLock?.();
    hooks.setActive(!open);
  }
  openBtn.addEventListener('click', () => toggle());
  addEventListener('keydown', (ev) => { if (ev.code === 'KeyP' && !/INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) toggle(); });
  return init().then(() => ({ toggle, root, setDiag: (key, v) => diagSet.get(key)?.(v) }));
}
