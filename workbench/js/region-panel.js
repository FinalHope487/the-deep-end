// Per-region material, water, and lamp override controls inside the workbench panel (#wbp).
// Region overrides and preset files have separate save actions.
import { REGION_SCOPES, rgbToHex, hexToRgb, resolveRegionLook } from '/v1js/region-looks.js';
import { tr } from './panel-lang.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const CSS = `
#wbp-scene { display: flex; gap: 8px; align-items: center; margin: 8px 0; }
#wbp-scene a { padding: 5px 12px; border: 1px solid #fff6; border-radius: 6px; color: #fff; text-decoration: none; }
#wbp-scene label { display: flex; gap: 6px; align-items: center; margin-left: auto; }
#wbp-reg { margin: 8px 0; border: 1px solid #8fd3cf66; border-radius: 6px; padding: 6px 8px; background: #142224cc; }
#wbp-reg summary { font-weight: bold; color: #95e4df; cursor: pointer; padding: 4px 0; }
#wbp-reg .reg-row { display: grid; grid-template-columns: 1fr 1.35fr auto; gap: 6px; align-items: center; min-height: 32px; margin: 2px 0; }
#wbp-reg .reg-row.over .reg-lab { color: #fc6; font-weight: bold; }
#wbp-reg .reg-color { display: flex; gap: 4px; align-items: center; }
#wbp-reg .reg-color input[type=color] { width: 34px; height: 26px; flex: none; padding: 0; border: 1px solid #fff3; background: none; }
#wbp-reg .reg-hex { flex: 1; min-width: 64px; height: 26px; font: 12px monospace; color: #fff; background: #0006; border: 1px solid #fff3; border-radius: 4px; padding: 0 6px; }
#wbp-reg .reg-rng { display: flex; gap: 4px; align-items: center; }
#wbp-reg .reg-rng input[type=range] { flex: 1; min-width: 0; }
#wbp-reg .reg-val { width: 38px; text-align: right; font: 11px monospace; color: #ccc; }
#wbp-reg .reg-rst { width: 42px; min-height: 26px; font-size: 11px; padding: 0 4px; }
#wbp-reg .reg-rst[hidden] { visibility: hidden; display: inline-block; }
#wbp-reg .reg-bar { display: flex; gap: 6px; margin-top: 8px; }
#wbp-reg .reg-bar button { flex: 1; min-height: 30px; }
#wbp-reg .reg-msg { font-size: 11px; color: #95e4df; margin-top: 4px; min-height: 14px; }
#wbp-gen { margin: 8px 0; border: 1px solid #f0c97566; border-radius: 6px; padding: 6px 8px; background: #221d14cc; }
#wbp-gen summary { font-weight: bold; color: #f6d58a; cursor: pointer; padding: 4px 0; }
#wbp-gen .gen-row { display: grid; grid-template-columns: 1fr 1.25fr auto; gap: 6px; align-items: center; min-height: 30px; margin: 2px 0; font-size: 12px; }
#wbp-gen .gen-row input[type=range] { width: 100%; min-width: 0; }
#wbp-gen .gen-val { width: 42px; text-align: right; font: 11px monospace; color: #f6d58a; }
#wbp-gen .gen-chk { display: flex; align-items: center; gap: 6px; font-size: 12px; margin: 3px 0; cursor: pointer; }
#wbp-gen .gen-note { font-size: 11px; color: #ccc; margin: 4px 0; line-height: 1.35; }
#wbp-gen .gen-btn { width: 100%; min-height: 30px; margin-top: 6px; }
#wbp-gen .gen-sub { font-size: 11px; color: #95e4df; margin-top: 6px; font-weight: bold; }
#wbp-set { margin: 8px 0; border: 1px solid #9cf6; border-radius: 6px; padding: 6px 8px; background: #141c24cc; }
#wbp-set summary { font-weight: bold; color: #9cf; cursor: pointer; padding: 4px 0; }
#wbp-set .set-row { display: grid; grid-template-columns: 1fr 1.35fr auto; gap: 6px; align-items: center; min-height: 30px; margin: 2px 0; font-size: 12px; }
#wbp-set .set-row input[type=range] { width: 100%; min-width: 0; }
#wbp-set .set-row select { width: 100%; min-height: 28px; }
#wbp-set .set-val { width: 42px; text-align: right; font: 11px monospace; color: #9cf; }
#wbp-set .set-mute { min-width: 48px; min-height: 26px; font-size: 11px; padding: 0 6px; }
#wbp-set .set-chk { display: flex; align-items: center; justify-content: space-between; font-size: 12px; min-height: 28px; cursor: pointer; }
#wbp-set .set-note { font-size: 11px; color: #bbb; margin-top: 4px; line-height: 1.35; }
#wbp{z-index:30;font-size:14px}
#wbp .top{padding-right:42px}
#wbp-open{z-index:31}
#wbp-reg .reg-hex{width:0}
#wbp .bar select{flex:1;min-width:0}
#wbp .msg{overflow-wrap:anywhere}
`;

export function createWorldPanel(root) {
  document.head.append(el('style', { textContent: CSS }));
  const controls = el('div');
  root.querySelector('.top').after(controls);
  return {
    mountScene({ fog, onFog }) {
      const pick = el('select', { id: 'wbp-fog', ariaLabel: 'Far fog' }, el('option', { value: 'grey', textContent: 'Grey fog' }), el('option', { value: 'black', textContent: 'Black fog' }));
      pick.value = fog;
      pick.onchange = () => onFog(pick.value);
      controls.before(el('div', { id: 'wbp-scene' }, el('a', { href: '/rooms.html', textContent: 'Rooms' }), el('label', {}, el('span', { textContent: 'Far fog' }), pick)));
    },
    mountRegions(options) {
      const region = mountRegionPanel(controls, options);
      const box = controls.querySelector('#wbp-reg');
      box.ontoggle = () => { if (box.open) region.refresh(); };
    },
    mountWorld(options) { mountWorldGenPanel(controls, options); },
    mountSettings(options) { return mountSettingsPanel(controls, options); },
    mountDefaultAction(onSetDefault) {
      const bar = el('div', { style: 'padding:8px 16px 0;display:flex;gap:8px;align-items:center' });
      const btn = el('button', { type: 'button', className: 'save', textContent: 'Set as default', style: 'flex:1' });
      const note = el('span', { className: 'msg', style: 'font-size:12px;color:#95e4df' });
      btn.onclick = async () => {
        if (!confirm(tr('Save current effective presets, region overrides, applied layout settings, visibility, and lens refraction as the workbench startup default?\n\nExcluded: seed, position, progress, pause, and diagnostics.'))) return;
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
      controls.before(bar, note);
    },
  };
}

export function mountRegionPanel(container, { overrides, getBaseLook, onChange, onSave }) {
  const box = el('details', { id: 'wbp-reg', open: false });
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
  const box = el('details', { id: 'wbp-gen', open: false });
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

// Shared game settings (js/save.js deepend.settings.v1): volume, BGM, quality, FPS display.
// Persists in browser localStorage only and never overwrites workbench scene defaults.
export function mountSettingsPanel(container, { settings, qualityLabel, onChange, onToggleMute }) {
  const box = el('details', { id: 'wbp-set', open: false });
  const sum = el('summary', { textContent: 'Game settings' });

  const volRng = el('input', { type: 'range', id: 'wbp-opt-volume', min: '0', max: '100', step: '1', ariaLabel: 'Volume' });
  const volVal = el('span', { className: 'set-val' });
  const muteBtn = el('button', { type: 'button', id: 'wbp-opt-mute', className: 'set-mute', title: 'Mute / unmute audio' });
  volRng.oninput = () => onChange({ volume: Number(volRng.value) / 100 });
  muteBtn.onclick = () => onToggleMute();
  const volRow = el('div', { className: 'set-row' },
    el('span', { textContent: 'Volume' }),
    el('div', { style: 'display:flex;gap:4px;align-items:center;min-width:0' }, volRng, volVal),
    muteBtn,
  );

  const qSel = el('select', { id: 'wbp-opt-quality', ariaLabel: 'Quality' },
    el('option', { value: 'auto', textContent: 'Auto' }),
    el('option', { value: 'high', textContent: 'High' }),
    el('option', { value: 'mid', textContent: 'Mid' }),
    el('option', { value: 'low', textContent: 'Low' }),
  );
  const qNow = el('div', { id: 'wbp-quality-now', className: 'set-note', style: 'margin:0;color:#9cf' });
  qSel.onchange = () => onChange({ quality: qSel.value });
  const qRow = el('div', { className: 'set-row' }, el('span', { textContent: 'Quality' }), qSel, el('span'));

  const bgmChk = el('input', { type: 'checkbox', id: 'wbp-opt-bgm' });
  bgmChk.onchange = () => onChange({ bgm: bgmChk.checked });
  const fpsChk = el('input', { type: 'checkbox', id: 'wbp-opt-fps' });
  fpsChk.onchange = () => onChange({ showFps: fpsChk.checked });

  const note = el('div', { className: 'set-note', textContent: 'Shared with the main game (browser storage). Does not overwrite scene defaults.' });

  box.append(
    sum,
    volRow,
    qRow,
    qNow,
    el('label', { className: 'set-chk' }, el('span', { textContent: 'Background music (BGM)' }), bgmChk),
    el('label', { className: 'set-chk' }, el('span', { textContent: 'Show FPS' }), fpsChk),
    note,
  );
  container.prepend(box);

  function sync(next, label) {
    const pct = Math.round(Math.max(0, Math.min(1, next.volume)) * 100);
    volRng.value = String(pct);
    volVal.textContent = `${pct}%`;
    muteBtn.textContent = pct <= 0 ? 'Unmute' : 'Mute';
    muteBtn.setAttribute('aria-pressed', String(pct <= 0));
    qSel.value = next.quality;
    bgmChk.checked = Boolean(next.bgm);
    fpsChk.checked = Boolean(next.showFps);
    if (label !== undefined) qNow.textContent = label;
  }
  sync(settings, qualityLabel);
  return { sync };
}
