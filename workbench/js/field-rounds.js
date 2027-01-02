// STAGE 5, putting together
// The record of the rounds: which of the places with a name this visitor has been in, in all the worlds together. It is kept in this browser
// alone. A new game quietly takes a world with more of what he has not seen; the title has the sheet, once there is something on it.
import { SIDES } from '/v1js/field-words.js';
import { SIDES_EN } from '/v1js/field-words-en.js';
import { EN, t } from './field-lang.js';
import { dealOf } from '/v1js/field-deal.js';
import { newSeed } from '/v1js/field-save.js';

const KEY = 'field-rounds', TRIES = 14;
const NOTES = {
  'black-pool': ['水深異常', '水色轉紅'], 'white-arches': ['盡頭光源不明', '渠水已變黑'], 'sky-stair': ['結構垂直貫通', '光源位於水下'], 'hung-pool': ['池體位於上方', '上方池水已變黑'], 'great-pipe': ['溢流未停', '已停水，原因不明'],
  'shower-woods': ['無人使用，持續出水', '水溫過低'], 'eight-mouths': ['第六洞內有光', '兩處洞口轉紅'], 'slow-orbit': ['無動力，持續公轉', '已停止，球體遺失'], 'locker-hall': ['028 號後編號重複', '櫃門自行開啟'], 'guard-tower': ['無人當值', '池水已變黑'],
  'red-steam': ['蒸氣未關'], 'rose-hall': ['水面無波'], 'lead-doors': ['門數無法核對'], 'ten-windows': ['窗外無對應空間'], sunset: ['日落未結束'], 'chess-well': ['深度無法目測'], 'rust-tank': ['存量不明'], 'pearl-vault': ['光紋來源不明'], 'sick-green': ['尚有個人物品'], 'black-gold': ['用途不明'],
};
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return Object.fromEntries(Object.entries(v ?? {}).filter(([id, k]) => SIDES[id] && [1, 2, 3].includes(k))); } catch { return {}; } };
let had = load();

// one is in a place made of look `id` (js/field-looks.js). 1: as it is, 2: as it should not be, 3: both
export function beenIn(id) {
  const odd = id.endsWith('-b'), name = odd ? id.slice(0, -2) : id, bit = odd ? 2 : 1;
  if (!SIDES[name] || (had[name] ?? 0) & bit) return false;
  had = { ...load(), [name]: (had[name] ?? 0) | bit };
  try { localStorage.setItem(KEY, JSON.stringify(had)); } catch { /* only for as long as the page is open */ }
  return true;
}
// how much of a world he has not seen: a place counts one, one he knows that is not as it was a half
const news = (seed) => { const d = dealOf(seed); return d.rare.filter((id) => !had[id]).length + d.named.reduce((n, [id], z) => n + (had[id] ? ((had[id] & (d.mood[z] ? 2 : 1)) ? 0 : 0.5) : 1), 0); };
export function freshSeed() {
  let best = newSeed();
  if (Object.keys(had).length) for (let k = 1, worth = news(best); k < TRIES; k++) { const seed = newSeed(), v = news(seed); if (v > worth) { best = seed; worth = v; } }
  return best;
}
// the sheet on the title
const sheet = document.getElementById('rounds'), open = document.getElementById('title-rounds');
export function offer() { had = load(); open.hidden = !Object.keys(had).length; }
function fill(seed) {
  const ids = Object.keys(SIDES), n = ids.filter((id) => had[id]).length;
  document.getElementById('rounds-no').textContent = `${t('編號')} SEED ${seed}`;
  document.getElementById('rounds-rows').replaceChildren(...ids.map((id) => {
    const [code, name] = (EN ? SIDES_EN : SIDES)[id], row = document.createElement('tr'), cell = (text, black) => { const c = document.createElement('td'); if (black) { const b = document.createElement('i'); b.setAttribute('aria-label', t('已塗黑')); c.append(b); } else c.textContent = text; row.append(c); };
    cell(code); cell(name, !had[id]); cell(had[id] ? t('已確認（{notes}）', { notes: NOTES[id].filter((_, k) => had[id] & (1 << k)).map((q) => t(q)).join(t('；')) }) : t('未巡檢'));
    return row;
  }));
  document.getElementById('rounds-sum').textContent = t('已確認設施：{n} / {all}', { n, all: ids.length }) + (n < ids.length ? ` ${t('（尚有 {n} 處未回報）', { n: ids.length - n })}` : '');
}
export function bind(game) {
  open.addEventListener('click', () => { fill(game.seed); sheet.showModal(); });
  document.getElementById('rounds-close').addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
  offer();
}
