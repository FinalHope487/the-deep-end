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

  function makeGainRow(key, label) {
    const lab = el('span', { className: 'reg-lab', textContent: label });
    const rng = el('input', { type: 'range', min: '0', max: '3', step: '0.05', 'aria-label': label });
    const val = el('span', { className: 'reg-val' });
    const rst = el('button', { type: 'button', className: 'reg-rst', textContent: '繼承', title: '恢復繼承上層設定' });
    rng.oninput = () => {
      const n = Number(rng.value);
      val.textContent = n.toFixed(2);
      setKey(key, n);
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
        val.textContent = n.toFixed(2);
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
