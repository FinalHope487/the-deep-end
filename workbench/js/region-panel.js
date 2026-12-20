// Per-region material, water, and lamp override controls inside the workbench panel (#wbp).
// Region overrides and preset files have separate save actions.
import { REGION_SCOPES, rgbToHex, hexToRgb, resolveRegionLook } from '/v1js/region-looks.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const CSS = `
#wbp.world-panel{padding:0;width:min(400px,100vw);background:#10191d;color:#e7eeee;z-index:30;font:14px/1.45 Geist,system-ui,sans-serif;accent-color:#93dfd4;color-scheme:dark}
#wbp.world-panel.open + #wbp-open{z-index:31;top:8px;right:16px;background:transparent;border:0}
#wbp.world-panel header{padding:16px 16px 0;font-size:18px;font-weight:600}
#wbp.world-panel nav{display:flex;gap:8px;margin-top:16px}
#wbp.world-panel nav button{flex:1;border:0;background:none;border-radius:0;color:#a8bcbe;border-bottom:2px solid transparent}
#wbp.world-panel nav button[aria-pressed=true]{color:#a4ede2;border-color:currentColor}
#wbp.world-panel.open{display:flex;flex-direction:column;overflow:hidden}
#wbp.world-panel section{overflow:auto;padding:16px 16px 40px;overscroll-behavior:contain}
#wbp.world-panel details{margin:0;border:0;border-radius:0;padding:0}
#wbp.world-panel summary{padding:12px 0;font-size:16px}
#wbp.world-panel summary::marker{color:#82c9c2;font-size:12px}
#wbp.world-panel h4,#wbp-gen .gen-sub{color:#96dcd4;font-size:12px;margin:16px 0 4px;letter-spacing:.06em;text-transform:uppercase}
#wbp.world-panel :is(button,select){background:#213136;color:#e5eeee;border:1px solid #384a50;border-radius:8px;padding:4px 8px;min-height:36px;cursor:pointer}
#wbp.world-panel button.save{color:#102523;background:#9be3d7;font-weight:600;border:none}
#wbp.world-panel button:disabled{opacity:.5;cursor:default}
#wbp.world-panel button:enabled:hover{filter:brightness(1.2)}
#wbp.world-panel :focus-visible{outline:2px solid #9be3d7;outline-offset:1px}
#wbp.world-panel .row,#wbp-reg .reg-row,#wbp-gen .gen-row{min-height:40px;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr) auto;gap:8px;align-items:center}
#wbp-reg .reg-row,#wbp-gen .gen-row{display:grid}
#wbp.world-panel :is(.row,.reg-row,.gen-row)>*{min-width:0;overflow-wrap:anywhere}
#wbp.world-panel .bar select{flex:1;min-width:0}
#wbp.world-panel .top{gap:12px;margin-bottom:12px}
#wbp.world-panel .top .save{margin-left:auto}
#wbp.world-panel .bar{gap:8px;margin:0 0 8px}
#wbp.world-panel .val{white-space:normal;overflow-wrap:anywhere}
#wbp.world-panel .msg{overflow-wrap:anywhere}
#wbp.world-panel .mgr .nm{background:none;border:0;padding:0}
#wbp.world-panel .mgr .ops{width:auto}
#wbp-reg .reg-row.over .reg-lab { color: #fc6; font-weight: bold; }
#wbp-reg .reg-color { display: flex; gap: 4px; align-items: center; }
#wbp-reg .reg-color input[type=color] { width: 34px; height: 26px; flex: none; padding: 0; border: 1px solid #fff3; background: none; }
#wbp-reg .reg-hex { flex: 1; width: 0; min-width: 64px; height: 28px; font: 12px monospace; color: #fff; background: #0006; border: 1px solid #fff3; border-radius: 4px; padding: 0 6px; }
#wbp-reg .reg-rng { display: flex; gap: 4px; align-items: center; }
#wbp-reg .reg-rng input[type=range] { flex: 1; min-width: 0; }
#wbp-reg .reg-val { width: 38px; text-align: right; font: 11px monospace; color: #ccc; }
#wbp.world-panel .reg-rst { width: 48px; font-size: 12px; padding: 0; }
#wbp-reg .reg-rst[hidden] { visibility: hidden; display: inline-block; }
#wbp-reg .reg-bar { display: flex; gap: 6px; margin-top: 8px; }
#wbp-reg .reg-bar button { flex: 1; min-height: 30px; }
#wbp-reg .reg-msg { font-size: 13px; color: #95e4df; margin-top: 4px; min-height: 14px; }
#wbp-gen .gen-row input[type=range] { width: 100%; min-width: 0; }
#wbp-gen .gen-val { width: 44px; text-align: right; font: 12px monospace; color: #c9dfdf; }
#wbp-gen .gen-chk { display: flex; align-items: center; gap: 8px; min-height: 36px; cursor: pointer; }
#wbp-gen .gen-note { font-size: 13px; color: #ccc; margin: 4px 0; }
#wbp-gen .gen-btn { width: 100%; margin: 12px 0; }
`;

export function createWorldPanel(root) {
  let region;
  document.head.append(el('style', { textContent: CSS }));
  root.classList.add('world-panel');
  const nav = el('nav', { ariaLabel: 'Workbench sections' });
  const pages = ['Presets', 'Regions', 'World'].map((name) => {
    const page = el('section', { ariaLabel: name });
    const button = el('button', { textContent: name });
    button.onclick = () => {
      for (const item of pages) {
        item.page.hidden = item.page !== page;
        item.button.setAttribute('aria-pressed', String(item.page === page));
      }
      if (page === pages[1].page) region?.refresh();
    };
    nav.append(button);
    return { page, button };
  });
  const [presets, regions, world] = pages.map((item) => item.page);
  presets.append(...root.children);
  root.append(el('header', {}, 'Workbench', nav), presets, regions, world);
  pages[0].button.click();
  return {
    mountRegions(options) { region = mountRegionPanel(regions, options); },
    mountWorld(options) { mountWorldGenPanel(world, options); },
    mountDefaultAction(onSetDefault) {
      const bar = el('div', { style: 'padding:8px 16px 0;display:flex;gap:8px;align-items:center' });
      const btn = el('button', { type: 'button', className: 'save', textContent: 'Set as default', style: 'flex:1' });
      const note = el('span', { className: 'msg', style: 'font-size:12px;color:#95e4df' });
      btn.onclick = async () => {
        if (!confirm('Save current effective presets, region overrides, applied layout settings, visibility, and lens refraction as the workbench startup default?\n\nExcluded: seed, position, progress, pause, and diagnostics.')) return;
        btn.disabled = true;
        try {
          await onSetDefault();
          note.style.color = '#95e4df';
          note.textContent = 'Default saved.';
        } catch (e) {
          note.style.color = '#ff9c8a';
          note.textContent = `Default failed: ${e.message || e}`;
        } finally {
          btn.disabled = false;
        }
      };
      bar.append(btn);
      const header = root.querySelector('header');
      header?.after(bar, note);
    },
  };
}

export function mountRegionPanel(container, { overrides, getBaseLook, onChange, onSave }) {
  const box = el('details', { id: 'wbp-reg', open: true });
  const sum = el('summary', { textContent: 'Region overrides' });
  const scopeSel = el('select', { ariaLabel: 'Region', style: 'width:100%;margin:4px 0 6px' });
  for (const s of REGION_SCOPES) scopeSel.append(el('option', { value: s.id, textContent: s.label }));

  let curScope = 'global';
  const rows = [];
  const msg = el('div', { className: 'reg-msg' });
  const say = (text) => { msg.textContent = text || ''; };

  const setKey = (key, value) => {
    overrides[curScope] ||= {};
    overrides[curScope][key] = value;
    refresh();
    onChange(overrides);
    say('Previewing unsaved changes');
  };
  const clearKey = (key) => {
    if (overrides[curScope]) {
      delete overrides[curScope][key];
      if (!Object.keys(overrides[curScope]).length) delete overrides[curScope];
    }
    refresh();
    onChange(overrides);
    say('Inherited value restored');
  };

  function makeColorRow(key, label) {
    const lab = el('span', { className: 'reg-lab', textContent: label });
    const picker = el('input', { type: 'color', ariaLabel: label });
    const hexIn = el('input', { type: 'text', className: 'reg-hex', maxLength: 7, ariaLabel: `${label} hex code` });
    const rst = el('button', { type: 'button', className: 'reg-rst', textContent: 'Reset', title: 'Use inherited value' });
    picker.oninput = () => {
      const rgb = hexToRgb(picker.value);
      if (rgb) { hexIn.value = rgbToHex(rgb); setKey(key, rgb); }
    };
    hexIn.onchange = () => {
      const rgb = hexToRgb(hexIn.value);
      if (rgb) { picker.value = rgbToHex(rgb); hexIn.value = rgbToHex(rgb); setKey(key, rgb); }
      else refresh();
    };
    rst.onclick = () => clearKey(key);
    const row = el('div', { className: 'reg-row' }, lab, el('div', { className: 'reg-color' }, picker, hexIn), rst);
    row.dataset.regKey = key;
    rows.push({
      key,
      row,
      rst,
      update(resolved, isOwn) {
        const hx = rgbToHex(resolved[key]);
        picker.value = hx;
        hexIn.value = hx;
        row.classList.toggle('over', isOwn);
        rst.hidden = !isOwn;
      },
    });
    return row;
  }

  function makeGainRow(key, label, { min = 0, max = 3, step = 0.05, fmt = (n) => n.toFixed(2), onInputHint = null } = {}) {
    const lab = el('span', { className: 'reg-lab', textContent: label });
    const rng = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), ariaLabel: label });
    const val = el('span', { className: 'reg-val' });
    const rst = el('button', { type: 'button', className: 'reg-rst', textContent: 'Reset', title: 'Use inherited value' });
    rng.oninput = () => {
      const n = Number(rng.value);
      val.textContent = fmt(n);
      setKey(key, n);
      if (onInputHint) say(onInputHint);
    };
    rst.onclick = () => clearKey(key);
    const row = el('div', { className: 'reg-row' }, lab, el('div', { className: 'reg-rng' }, rng, val), rst);
    row.dataset.regKey = key;
    rows.push({
      key,
      row,
      rst,
      update(resolved, isOwn) {
        const n = resolved[key];
        rng.value = String(n);
        val.textContent = fmt(n);
        row.classList.toggle('over', isOwn);
        rst.hidden = !isOwn;
      },
    });
    return row;
  }

  const body = el('div', {},
    scopeSel,
    makeColorRow('archColor', 'Tile colour'),
    makeColorRow('waterColor', 'Water tint'),
    makeColorRow('waterDeepColor', 'Deep tint'),
    makeGainRow('lampGain', 'Lamp gain'),
    makeColorRow('lampColor', 'Lamp colour'),
    makeGainRow('ambientFloor', 'Ambient floor', { min: 0, max: 0.2, step: 0.005, fmt: (n) => n.toFixed(3) }),
    makeGainRow('skyStrength', 'Sky strength', { min: 0, max: 3, step: 0.05 }),
    makeGainRow('ceilMin', 'Min height (m)', { min: 2.0, max: 12.0, step: 0.2, fmt: (n) => `${n.toFixed(1)}m`, onInputHint: 'Apply changes in World to rebuild ceilings.' }),
    makeGainRow('ceilMax', 'Max height (m)', { min: 2.0, max: 12.0, step: 0.2, fmt: (n) => `${n.toFixed(1)}m`, onInputHint: 'Apply changes in World to rebuild ceilings.' }),
    makeGainRow('ceilStepFreq', 'Height shifts (%)', { min: 0, max: 100, step: 5, fmt: (n) => `${Math.round(n)}%`, onInputHint: 'Apply changes in World to rebuild ceilings.' }),
  );

  const resetScopeBtn = el('button', { type: 'button', textContent: 'Reset region' });
  resetScopeBtn.onclick = () => {
    delete overrides[curScope];
    refresh();
    onChange(overrides);
    say('Region reset. Changes not saved.');
  };
  const saveBtn = el('button', { type: 'button', className: 'save', textContent: 'Save regions' });
  saveBtn.onclick = async () => {
    saveBtn.disabled = true;
    try {
      await onSave(overrides);
      say('Saved to region-overrides.json');
    } catch (e) {
      say(`Save failed: ${e.message || e}`);
    } finally {
      saveBtn.disabled = false;
    }
  };

  box.append(sum, body, el('div', { className: 'reg-bar' }, resetScopeBtn, saveBtn), msg);
  container.prepend(box);

  function refresh() {
    const resolved = resolveRegionLook(overrides, curScope, getBaseLook());
    const own = overrides[curScope] || {};
    for (const r of rows) r.update(resolved, own[r.key] !== undefined);
  }
  scopeSel.onchange = () => { curScope = scopeSel.value; say(''); refresh(); };
  refresh();

  return { refresh, setScope(id) { curScope = id; scopeSel.value = id; refresh(); } };
}

// World-generation controls (apply + reload with same seed) and live component visibility toggles.
export function mountWorldGenPanel(container, { genState, visState, wetState, getStats, onApplyReload, onJumpSpot, onVisChange, onWetChange }) {
  const box = el('details', { id: 'wbp-gen', open: true });
  const sum = el('summary', { textContent: 'Layout' });

  let shortWalls = Boolean(genState.shortWalls);
  let poolFreqPct = Number(genState.poolFreqPct ?? 60);
  let poolSharePct = Number(genState.poolSharePct ?? 65);

  const swChk = el('input', { type: 'checkbox', checked: shortWalls });
  swChk.onchange = () => { shortWalls = swChk.checked; };
  const swRow = el('label', { className: 'gen-chk' }, swChk, el('span', { textContent: 'Generate short walls' }));

  const freqVal = el('span', { className: 'gen-val', textContent: `${poolFreqPct}%` });
  const freqRng = el('input', { type: 'range', min: '0', max: '100', step: '5', value: String(poolFreqPct), ariaLabel: 'Pool frequency' });
  freqRng.oninput = () => { poolFreqPct = Number(freqRng.value); freqVal.textContent = `${poolFreqPct}%`; };
  const freqRow = el('div', { className: 'gen-row' }, el('span', { textContent: 'Pool frequency' }), freqRng, freqVal);

  const shareVal = el('span', { className: 'gen-val', textContent: `${poolSharePct}%` });
  const shareRng = el('input', { type: 'range', min: '0', max: '90', step: '5', value: String(poolSharePct), ariaLabel: 'Water coverage' });
  shareRng.oninput = () => { poolSharePct = Number(shareRng.value); shareVal.textContent = `${poolSharePct}%`; };
  const shareRow = el('div', { className: 'gen-row' }, el('span', { textContent: 'Water coverage' }), shareRng, shareVal);

  const statLine = el('div', { className: 'gen-note' });
  const localLine = el('div', { className: 'gen-note', style: 'color:#f6d58a' });
  const msg = el('div', { className: 'gen-note', style: 'color:#95e4df' });
  const navBar = el('div', { style: 'display:flex;gap:6px;margin-top:4px' });
  const goChangeBtn = el('button', { type: 'button', textContent: 'Visit change', style: 'flex:1;min-height:28px;font-size:11px', hidden: true });
  const backBtn = el('button', { type: 'button', textContent: 'Go back', style: 'flex:0.7;min-height:28px;font-size:11px', hidden: true });
  let lastReport = null;
  goChangeBtn.onclick = () => {
    if (lastReport?.changedSpot && onJumpSpot) {
      onJumpSpot(lastReport.changedSpot);
      backBtn.hidden = false;
    }
  };
  backBtn.onclick = () => {
    if (lastReport?.returnSpot && onJumpSpot) {
      onJumpSpot(lastReport.returnSpot);
      backBtn.hidden = true;
    }
  };
  navBar.append(goChangeBtn, backBtn);

  const updateStats = () => {
    const s = getStats?.();
    if (!s) { statLine.textContent = ''; return; }
    statLine.textContent = `Sample near spawn · Pools ${s.poolRegPct}% · Water ${s.waterPct}% · Turns ${s.turnsPer100m}/100m · Short edges ${s.shortEdgePct}%`;
  };

  const applyBtn = el('button', { type: 'button', className: 'gen-btn save', textContent: 'Rebuild with same seed' });
  applyBtn.onclick = () => {
    applyBtn.disabled = true;
    try {
      const res = onApplyReload({ shortWalls, poolFreqPct, poolSharePct });
      if (res && res.ok === false) {
        msg.style.color = '#ff9c8a';
        localLine.textContent = 'Ceilings unchanged.';
        msg.textContent = res.message || 'Conflicting settings. Scene unchanged.';
        return;
      }
      lastReport = res?.report || null;
      msg.style.color = '#95e4df';
      updateStats();
      if (lastReport) {
        localLine.textContent = lastReport.summary;
        goChangeBtn.hidden = !lastReport.changedSpot;
        backBtn.hidden = true;
      }
      msg.textContent = `Rebuilt · Short walls ${shortWalls ? 'on' : 'off'} · Pools ${poolFreqPct}% · Water ${poolSharePct}%`;
    } catch (e) {
      msg.style.color = '#ff9c8a';
      msg.textContent = `Rebuild failed: ${e.message || e}`;
    } finally {
      applyBtn.disabled = false;
    }
  };

  const floatChk = el('input', { type: 'checkbox', checked: visState.floaters !== false });
  floatChk.onchange = () => onVisChange('floaters', floatChk.checked);
  const signChk = el('input', { type: 'checkbox', checked: visState.signs !== false });
  signChk.onchange = () => onVisChange('signs', signChk.checked);
  const wetChk = el('input', { type: 'checkbox', checked: wetState.distort !== false });
  wetChk.onchange = () => onWetChange('distort', wetChk.checked);

  box.append(
    sum,
    swRow,
    freqRow,
    shareRow,
    statLine,
    applyBtn,
    localLine,
    navBar,
    el('div', { className: 'gen-sub', textContent: 'Visibility' }),
    el('label', { className: 'gen-chk' }, floatChk, el('span', { textContent: 'Floats, boards and balls' })),
    el('label', { className: 'gen-chk' }, signChk, el('span', { textContent: 'Wall decals and signs' })),
    el('div', { className: 'gen-note', textContent: 'Route markers stay visible.' }),
    el('div', { className: 'gen-sub', textContent: 'Lens droplets' }),
    el('label', { className: 'gen-chk' }, wetChk, el('span', { textContent: 'High-quality refraction' })),
    msg,
  );
  container.prepend(box);
  updateStats();

  return {
    updateStats,
    sync(nextGen, nextVis, nextWet) {
      if (nextGen) {
        shortWalls = Boolean(nextGen.shortWalls); swChk.checked = shortWalls;
        poolFreqPct = Number(nextGen.poolFreqPct ?? poolFreqPct); freqRng.value = String(poolFreqPct); freqVal.textContent = `${poolFreqPct}%`;
        poolSharePct = Number(nextGen.poolSharePct ?? poolSharePct); shareRng.value = String(poolSharePct); shareVal.textContent = `${poolSharePct}%`;
      }
      if (nextVis) {
        if (nextVis.floaters !== undefined) floatChk.checked = Boolean(nextVis.floaters);
        if (nextVis.signs !== undefined) signChk.checked = Boolean(nextVis.signs);
      }
      if (nextWet && nextWet.distort !== undefined) wetChk.checked = Boolean(nextWet.distort);
      updateStats();
    },
  };
}
