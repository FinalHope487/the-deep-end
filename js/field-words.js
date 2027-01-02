// STAGE 0, pure reckoning
// What is written large on the walls, the beds of the pools and the ceilings of the endless world, and how it is set. The five worlds
// (js/field-looks.js ZONES) each have their own; a few say something else when one looks a second time (`then`).
//   WORDS   [{ id, tale?, zone, lines: [[text, size]], then? }]    size: of the letters, the largest of them 1; textsOf(dealOf(seed), zone): those of one world
//   setOut(lines, wide, tall, set) -> { w, h, em, rows: [{ text, em, y }] }    as large as it goes into wide x tall metres; y: up from the lower edge to the middle of the row
//   SETS[zone]  how each world writes: with which letters, how wide they run and how far apart they stand
//   SIDES, BANS  what the small plates say that point off the main line (js/field-sides.js)
// js/field-giants.js says where they hang, workbench/js/field-giants-mesh.js draws them from the letters in workbench/js/field-type.js
// (after any change of a text: node workbench/field-type.mjs)
const big = (...a) => a.map((t) => [t, 1]), head = (a, ...rest) => [[a, 1], ...rest.map((t) => [t, 0.7])];

// Six tales: of one each world tells all eight lines, of another five (js/field-deal.js). A line is at home in one of the five worlds and always written as that one writes
const HOME = [0, 0, 1, 1, 2, 2, 3, 4], line = (lines, then) => ({ lines, ...(then ? { then } : {}) });
export const TALES = {
  // the day they closed, which has not ended
  closing: [line(big('開放時間', '至 16:50 止')), line(big('請於閉館廣播前', '離池')), line(big('現在時間', '16:50')), line(big('清場已結束', '三十分鐘')), line(big('1987 年 8 月 14 日', '休館')), line(big('本館今日', '不再對外開放')), line(big('最後一位泳客', '尚未離場')), line(big('牆上的時鐘', '沒有故障'))],
  // one more than there should be
  extra: [line(big('禁止獨自', '下水游泳')), line(big('請隨時確認', '同行人數')), line(big('今日入館人數', '1 人'), big('目前館內人數', '2 人')), line(big('目前館內人數', '2 人'), big('目前館內人數', '3 人')), line(big('請勿回應', '池中的呼喊')), line(big('本館不負責', '多出之人員')), line(big('你身後那位', '尚未購票')), line(big('請勿與水中倒影', '對視'))],
  // those on duty
  guard: [line(big('救生員', '暫時離席')), line(big('今日無救生員', '當值')), line(big('值班人員', '請回報位置')), line(big('03 號巡檢員', '尚未歸隊')), line(big('遺留哨子', '請勿吹響')), line(big('請勿向', '救生高椅揮手'), big('它已經', '看到你揮手')), line(big('那不是本館', '值班人員')), line(big('救生員', '已在水中'))],
  // a building deeper than its plans
  deeper: [line(big('本區水深', '1.2 公尺')), line(big('本館未設置', '地下二層')), line(big('請勿計算', '階梯數量')), line(big('前方區域', '尚未竣工')), line(big('目前樓層', 'B7'), big('目前樓層', 'B8')), line(big('水深測距儀', '已斷線')), line(big('本池水深', '32.0 公尺'), big('本池水深', '47.0 公尺')), line(big('下方已無', '結構底板'))],
  // the water grows warm
  water: [line(big('今日水溫', '28.5°C')), line(big('池底排水口', '吸力極強')), line(big('今日水溫', '36.5°C'), big('今日水溫', '37.2°C')), line(big('抽水幫浦', '異常運轉中')), line(big('管內敲擊聲', '請勿敲回')), line(big('井內物品', '請勿打撈')), line(big('水質過濾', '已停機七日')), line(big('請勿吞入', '任何池水'))],
  // it has seen who walks here
  knows: [line(big('本館全程', '錄影監控中')), line(big('請維持', '原本步行速度')), line(big('請勿回頭'), big('你剛剛回頭了')), line(big('你已通過', '此牆三次'), big('你已通過', '此牆四次')), line(big('不要再往上', '找出口')), line(big('04 號櫃門', '已為你開啟')), line(big('它正在配合', '你的步頻')), line(big('入口已從外側', '上鎖'))],
};
// and what hangs in any such place: one or two to a world
const ANY = [
  { id: 'feet', zone: 0, lines: big('入池前', '請沖洗足部') },
  { id: 'rules', zone: 0, lines: big('禁止跳水', '禁止奔跑', '禁止推人') },
  { id: 'hours', zone: 0, lines: head('開放時間 06:00 — 22:00', '目前館內尚餘 1 位泳客') },
  { id: 'caps', zone: 0, lines: big('未戴泳帽', '請勿下水') },
  { id: 'glass', zone: 0, lines: big('玻璃製品', '請勿攜入') },
  { id: 'shoes', zone: 0, lines: big('更衣後請將鞋', '朝牆擺放') },
  { id: 'unwell', zone: 0, lines: big('身體不適者', '請勿下水') },
  { id: 'slide', zone: 1, lines: head('滑水道暫停開放', '最後使用 1987/08/14') },
  { id: 'locker', zone: 1, lines: head('更衣室 04 號', '櫃門若已開啟', '請勿代為關閉'), then: head('更衣室 04 號', '裡面有人') },
  { id: 'lost', zone: 1, lines: head('遺失物招領', '兒童泳鏡 1 副', '逾期不候') },
  { id: 'wait', zone: 1, lines: big('請勿在水中', '等人') },
  { id: 'nowhere', zone: 2, lines: big('本階梯未連接', '任何樓層') },
  { id: 'columns', zone: 2, lines: head('前方區域尚未竣工', '請沿右側柱列前行'), then: head('前方區域尚未竣工', '不要看右邊的柱子') },
  { id: 'floor', zone: 2, lines: big('目前樓層', '∞') },
  { id: 'parking', zone: 2, lines: head('停車場 B3', '出入口已取消') },
  { id: 'plant', zone: 3, lines: head('機房重地', '非工作人員嚴禁進入') },
  { id: 'minus', zone: 3, lines: big('水深', '-14.8 公尺') },
  { id: 'dark', zone: 3, lines: head('照明迴路 03 號故障', '請勿於暗處滯留') },
  { id: 'bottomless', zone: 4, lines: big('水深', '無法量測') },
  { id: 'behind', zone: 4, lines: big('它就在你身後', '請繼續往前走') },
  { id: 'below', zone: 4, lines: head('出口在正下方', '請深呼吸') },
];
export const WORDS = [...Object.entries(TALES).flatMap(([tale, lines]) => lines.map((q, k) => ({ id: `${tale}-${k + 1}`, tale, zone: HOME[k], ...q }))), ...ANY];

// the ruler down a high wall: what stands at each of its marks, from the bottom
export const RULER = ['∞', '-12M', '9M', '4M', '4M', '4M', '3M', '2M', '1M'];

// serif: as an office prints a rule; narrow: pressed together, as signs were painted in the eighties; stencil: sprayed through one; plain: on iron; thin: cut into stone
export const SETS = [{ font: 'serif', wide: 1, gap: 0.15 }, { font: 'narrow', wide: 0.8, gap: 0.03 }, { font: 'stencil', wide: 1, gap: 0.35 }, { font: 'plain', wide: 1, gap: 0 }, { font: 'thin', wide: 1, gap: 0.45 }];
export const NOTICE = '市泳管字第 014 號';
export const SIDES = {
  'black-pool': ['D-01', '深水黑池'], 'white-arches': ['A-02', '白拱水渠'], 'sky-stair': ['T-03', '螺旋天梯井'], 'hung-pool': ['U-04', '倒懸藍池'], 'great-pipe': ['M-05', '溢流泵室'],
  'shower-woods': ['S-06', '霧淋浴林'], 'eight-mouths': ['C-07', '八洞水廊'], 'slow-orbit': ['R-08', '公轉圓池'], 'locker-hall': ['L-09', '舊更衣廳'], 'guard-tower': ['G-10', '中央救生塔'],
  'red-steam': ['B-11', '朱紅蒸氣室'], 'rose-hall': ['B-12', '粉紋靜水廳'], 'lead-doors': ['E-13', '千門暗廊'], 'ten-windows': ['W-14', '黑鏡十窗堂'], sunset: ['B-15', '夕陽粉池'], 'chess-well': ['K-16', '棋盤池'],
  'rust-tank': ['M-17', '鏽鐵蓄水窖'], 'pearl-vault': ['B-18', '白瓷窟'], 'sick-green': ['L-19', '綠瓷更衣室'], 'black-gold': ['N-20', '黑金水龕'],
};
export const BANS = { 'black-pool': ['04 號舊池', '1987 年起封閉', '非維護人員請勿進入'], 'locker-hall': ['前方水深異常', '本通道未連接出口'], 'red-steam': ['照明故障區域', '請勿獨自深入'], 'lead-doors': ['照明故障區域', '請勿獨自深入'], 'rust-tank': ['前方水深異常', '本通道未連接出口'] };

// how wide a letter is, its height being 1: the other alphabet's are about half as wide as ours
export const wideOf = (text) => { let w = 0; for (const c of text) w += c === ' ' ? 0.28 : c === '—' ? 1 : /[\x20-\x7e°]/.test(c) ? (/[.:/,-]/.test(c) ? 0.36 : 0.6) : 1; return w; };
const LEAD = 1.3, EDGE = 0.55;   // from row to row; round all of it: both in letters
// (a set may know how wide its letters are, `widths`, and have capitals that do not fill the type: high, lead, edge, as in js/field-words-en.js)
export const longOf = (text, set = SETS[3]) => (set.widths ? [...text].reduce((w, c) => w + (c === ' ' ? 0.28 : set.widths.get(c)), 0) : wideOf(text)) * set.wide + ([...text].length - 1) * set.gap;
export function setOut(lines, wide, tall, set = SETS[3]) {
  const long = Math.max(...lines.map(([t, k]) => longOf(t, set) * k)), tall1 = set.high ?? 1, lead = set.lead ?? LEAD;
  // (from row to row: half of each of the two, and the air between)
  const high = lines.reduce((n, [, k]) => n + k * lead, 0) - lead * lines.at(-1)[1] + lines.at(-1)[1] * tall1;
  const edge = set.edge ?? EDGE, em = Math.min(wide / (long + 2 * edge), tall / (high + 2 * edge)), h = em * (high + 2 * edge), rows = [];
  let y = h - em * edge;
  for (const [text, k] of lines) { rows.push({ text, em: em * k, y: y - (em * k * tall1) / 2 }); y -= em * k * lead; }
  return { w: em * (long + 2 * edge), h, em, rows };
}
// what a world writes, of the tales and the rest dealt to it: the main tale first, and among the first two one that changes
export function textsOf({ tales: [main, side], plain }, zone) {
  const of = (tale) => WORDS.filter((q) => q.tale === tale && q.zone === zone), own = of(main).sort((a, b) => (b.then ? 1 : 0) - (a.then ? 1 : 0)), others = of(side), rest = WORDS.filter((q) => plain[zone].includes(q.id));
  return [own[0], others[0], ...own.slice(1), ...rest].filter(Boolean);
}
// every letter there is, for each of the ways to write
const said = (q) => [...q.lines, ...(q.then ?? [])].map(([t]) => t).join('');
export const LETTERS = Object.fromEntries(SETS.map(({ font }, zone) => [font, [...new Set(WORDS.filter((q) => q.zone === zone).map(said).join('') + (zone ? '' : NOTICE) + (font === 'plain' ? [...RULER, ...Object.values(SIDES).flat(), ...Object.values(BANS).flat(), '0123456789公尺'].join('') : ''))].filter((c) => c !== ' ').sort()]));
