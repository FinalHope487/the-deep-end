// Per-region material, water, and lamp override controls inside the workbench panel (#wbp).
// Supports color picker + hex text input, live preview, single-item reset (inherit), whole-region reset, and Save all.
import { REGION_SCOPES, rgbToHex, hexToRgb, resolveRegionLook } from '/v1js/region-looks.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const CSS = `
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
`;

export function mountRegionPanel(container, { overrides, getBaseLook, onChange, onSave }) {
  document.head.append(el('style', { textContent: CSS }));
  const box = el('details', { id: 'wbp-reg', open: true });
  const sum = el('summary', { textContent: '分區材質・水色・燈光' });
  const scopeSel = el('select', { 'aria-label': '目標分區', style: 'width:100%;margin:4px 0 6px' });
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
    say('已即時預覽（尚未儲存）');
  };
  const clearKey = (key) => {
    if (overrides[curScope]) {
      delete overrides[curScope][key];
      if (!Object.keys(overrides[curScope]).length) delete overrides[curScope];
    }
    refresh();
    onChange(overrides);
    say('已恢復繼承');
  };

  function makeColorRow(key, label) {
    const lab = el('span', { className: 'reg-lab', textContent: label });
    const picker = el('input', { type: 'color', 'aria-label': label });
    const hexIn = el('input', { type: 'text', className: 'reg-hex', maxLength: 7, 'aria-label': `${label} 色碼` });
    const rst = el('button', { type: 'button', className: 'reg-rst', textContent: '繼承', title: '恢復繼承上層設定' });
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
    const rng = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label });
    const val = el('span', { className: 'reg-val' });
    const rst = el('button', { type: 'button', className: 'reg-rst', textContent: '繼承', title: '恢復繼承上層設定' });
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
    makeColorRow('archColor', '建築共用底色'),
    makeColorRow('waterColor', '水體顏色'),
    makeColorRow('waterDeepColor', '深水染色'),
    makeGainRow('lampGain', '燈光亮度'),
    makeColorRow('lampColor', '燈光色調'),
    makeGainRow('ambientFloor', '環境光', { min: 0, max: 0.2, step: 0.005, fmt: (n) => n.toFixed(3) }),
    makeGainRow('skyStrength', '天空光', { min: 0, max: 3, step: 0.05 }),
    makeGainRow('ceilMin', '天花板最低 (m)', { min: 2.0, max: 12.0, step: 0.2, fmt: (n) => `${n.toFixed(1)}m`, onInputHint: '請按「套用並以原種子重載」生效' }),
    makeGainRow('ceilMax', '天花板最高 (m)', { min: 2.0, max: 12.0, step: 0.2, fmt: (n) => `${n.toFixed(1)}m`, onInputHint: '請按「套用並以原種子重載」生效' }),
    makeGainRow('ceilStepFreq', '斷層頻率 (%)', { min: 0, max: 100, step: 5, fmt: (n) => `${Math.round(n)}%`, onInputHint: '請按「套用並以原種子重載」生效' }),
  );

  const resetScopeBtn = el('button', { type: 'button', textContent: '整區重設' });
  resetScopeBtn.onclick = () => {
    delete overrides[curScope];
    refresh();
    onChange(overrides);
    say('已重設目前分區');
  };
  const saveBtn = el('button', { type: 'button', className: 'save', textContent: 'Save all' });
  saveBtn.onclick = async () => {
    saveBtn.disabled = true;
    try {
      await onSave(overrides);
      say('已儲存至 region-overrides.json');
    } catch (e) {
      say(`儲存失敗：${e.message || e}`);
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
  const sum = el('summary', { textContent: '生成設定・元件顯隱' });

  let shortWalls = Boolean(genState.shortWalls);
  let poolFreqPct = Number(genState.poolFreqPct ?? 60);
  let poolSharePct = Number(genState.poolSharePct ?? 65);

  const swChk = el('input', { type: 'checkbox', checked: shortWalls });
  swChk.onchange = () => { shortWalls = swChk.checked; };
  const swRow = el('label', { className: 'gen-chk' }, swChk, el('span', { textContent: '生成獨立短牆（dashed / stubs）' }));

  const freqVal = el('span', { className: 'gen-val', textContent: `${poolFreqPct}%` });
  const freqRng = el('input', { type: 'range', min: '0', max: '100', step: '5', value: String(poolFreqPct), 'aria-label': '泳池生成頻率' });
  freqRng.oninput = () => { poolFreqPct = Number(freqRng.value); freqVal.textContent = `${poolFreqPct}%`; };
  const freqRow = el('div', { className: 'gen-row' }, el('span', { textContent: '泳池生成頻率' }), freqRng, freqVal);

  const shareVal = el('span', { className: 'gen-val', textContent: `${poolSharePct}%` });
  const shareRng = el('input', { type: 'range', min: '0', max: '90', step: '5', value: String(poolSharePct), 'aria-label': '水面占比目標' });
  shareRng.oninput = () => { poolSharePct = Number(shareRng.value); shareVal.textContent = `${poolSharePct}%`; };
  const shareRow = el('div', { className: 'gen-row' }, el('span', { textContent: '水面占比目標' }), shareRng, shareVal);

  const statLine = el('div', { className: 'gen-note' });
  const localLine = el('div', { className: 'gen-note', style: 'color:#f6d58a' });
  const msg = el('div', { className: 'gen-note', style: 'color:#95e4df' });
  const navBar = el('div', { style: 'display:flex;gap:6px;margin-top:4px' });
  const goChangeBtn = el('button', { type: 'button', textContent: '前往附近已變更處', style: 'flex:1;min-height:28px;font-size:11px', hidden: true });
  const backBtn = el('button', { type: 'button', textContent: '回原位', style: 'flex:0.7;min-height:28px;font-size:11px', hidden: true });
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
    statLine.textContent = `固定樣本（原點 1F 一般區）：有池區 ${s.poolRegPct}% · 水面占比 ${s.waterPct}% · 轉折 ${s.turnsPer100m}/100m · 短邊 ${s.shortEdgePct}%`;
  };

  const applyBtn = el('button', { type: 'button', className: 'gen-btn save', textContent: '套用並以原種子重載' });
  applyBtn.onclick = () => {
    applyBtn.disabled = true;
    try {
      const res = onApplyReload({ shortWalls, poolFreqPct, poolSharePct });
      if (res && res.ok === false) {
        msg.style.color = '#ff9c8a';
        localLine.textContent = '天花板衝突未套用，已保留原場景。';
        msg.textContent = res.message || '設定衝突，已保留原場景';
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
      msg.textContent = `已以原種子重載（短牆${shortWalls ? '開' : '關'}、頻率 ${poolFreqPct}%、占比 ${poolSharePct}%）`;
    } catch (e) {
      msg.style.color = '#ff9c8a';
      msg.textContent = `重載失敗：${e.message || e}`;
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
    el('div', { className: 'gen-sub', textContent: '即時元件顯隱（不重建建築網格）' }),
    el('label', { className: 'gen-chk' }, floatChk, el('span', { textContent: '漂浮物（泳圈／浮板／球）' })),
    el('label', { className: 'gen-chk' }, signChk, el('span', { textContent: '獨立牆貼／標誌' })),
    el('div', { className: 'gen-note', textContent: '與燈共用網格的導向牌維持顯示。' }),
    el('div', { className: 'gen-sub', textContent: '鏡頭沾水' }),
    el('label', { className: 'gen-chk' }, wetChk, el('span', { textContent: '高畫質折射（取消勾選為低畫質水滴）' })),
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
