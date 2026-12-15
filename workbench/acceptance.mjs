// The acceptance overview: one page with a picture of every item waiting for the user, its reference picture, what to look at and a link
// that opens it live. node workbench/acceptance.mjs  ->  workbench/out/acceptance/index.html. The items and their text follow
// docs/acceptance-guide.md; change both together. Links need the workbench server: node workbench/serve.mjs (port 8080).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '..'), out = path.join(here, 'out', 'acceptance');
const LIVE = 'http://127.0.0.1:8080/index.html';
const cams = (sheet, names, extra = '') => names.map((c) => ({ q: `sheet=${sheet}&camera=${c}${extra}`, label: c }));

// group, id, title, shots (each {q: query without shot, label}), pics (existing files in out/), ref (pictures/), look (what to check)
const ITEMS = [
  ['元件', '7', '門洞', cams('component-gallery', ['doorway-dry', 'doorway-wet']), [], null, '高的門過得去、矮的門頭被擋；斜坡穿過門洞走得上去。'],
  ['元件', '8', '柱子（圓、方、漏斗）', cams('component-gallery', ['column-round-dry', 'column-square-dry', 'column-funnel-dry', 'column-funnel-wet']), [], null, '三種形狀輪廓清楚；繞柱走會被擋並順著滑開。'],
  ['元件', '9', '窗列與壁龕', cams('component-gallery', ['window-row-dry', 'niche-row-dry']), [], 'ppool12.jpg', '窗能看穿到外面；壁龕有後壁；高度與間距像圖。'],
  ['元件', '10', '拱形開口', cams('component-gallery', ['arch-round-dry', 'arch-segmental-wet']), [], 'pool12.jpg', '拱頂曲線平順；拱下走得過、頭會撞到拱邊。'],
  ['元件', '11', '平台與島', cams('component-gallery', ['platform-dry', 'island-wet']), [], null, '低平台走得上去、高的島走不上去；水中那組露出水面的高度。'],
  ['元件', '13', '入水階梯', cams('component-gallery', ['stairs-dry', 'stairs-wet']), [], null, '每階等高；從乾地一路走進水裡再走出來。'],
  ['元件', '14', '欄杆', cams('component-gallery', ['railing-dry', 'railing-wet']), [], null, '立柱與扶手比例；光從間隙透過；人過不去。'],
  ['元件', '15', '池梯', cams('component-gallery', ['ladder-dry', 'ladder-wet']), [], null, '側桿、踏桿、支架看得出是池梯；人過不去（不能爬是設計如此）。'],
  ['元件', '17', '天花板／地板開口', cams('component-gallery', ['surface-opening-dry', 'surface-opening-wet']), [], null, '天窗透進天空與陽光；地板洞四周有往下的牆；人走不進洞。'],
  ['元件', '18', '螺旋梯', cams('component-gallery', ['spiral-stair-dry', 'spiral-stair-wet']), [], null, '中柱與踏板形狀；踏板之間透光（不能爬是設計如此）。'],
  ['元件', '20', '小道具（方塊、格柵）', cams('component-gallery', ['props-dry', 'props-wet']), [], null, '格柵只做過數值檢查，沒有人放大看過：靠近看橫條是否整齊、透光；高掛的格柵下面走得過。'],
  ['元件', '12+19', '下沉泳池、水井', cams('pool-shaft', ['pool-dry', 'pool-wet', 'shaft-dry', 'shaft-wet']), [], null, '池比地面低、水位比主水面低；井往下看得出深；人走不進井。'],
  ['元件', '16', '曲牆、斜牆', cams('wall-paths', ['main', 'paths-dry', 'paths-wet', 'pool12']), ['item16-vs-pool12.png'], 'pool12.jpg', '斜牆、圓弧、環牆、圓端低牆四種輪廓清楚；磁磚沿牆排、環牆接縫對齊；貼著曲牆走會順著滑。方法 2 下曲牆有三角形色塊是已知問題，不算這項的錯。'],
  ['元件', '38+39', '池梯扶手彎回池岸、截圖比例', cams('pool1-grab', ['main']), [], 'pool1.jpg', '扶手頂端彎回池岸；畫面是 16:9、視角像圖。'],
  ['房間', '3', '每面材質', cams('finish-demo', ['main']), [], null, '不同面的磁磚分得清楚；牆腳色帶高度一致；池邊收邊在對的位置；水面下是池磚。'],
  ['房間', '4', '多個水位', cams('two-pools', ['main']), [], null, '兩個池水面高度不同，各自有倒影。'],
  ['房間', '35', '接合預做房間（要自己走）', cams('joined-demo', ['hall-main', 'pool-main', 'gallery-main']), [], null, '走過大廳、水池、藝廊；門洞接得順、沒卡住（流動性改用長路線試作判斷）。'],
  ['房間', '30', '早期組裝一張圖', cams('pool1', ['main']), [], 'pool1.jpg', '只用現有元件能不能組出這張圖的構圖（外觀還沒調）。'],
  ['房間', '29 pool20', '還原 pool20', cams('pool20', ['main']), [], 'pool20.jpg', '構圖：長方池、方柱、燈板、彎扶手池梯、後牆開口看到另一池。水面、亮度、顏色用側邊欄調。'],
  ['房間', '29 ppool12', '還原 ppool12', cams('ppool12', ['main']), [], 'ppool12.jpg', '構圖：暗廳、遠牆一排窗、天花板上的窗光條紋、水面倒影。左側台階與格柵太暗看不到。'],
  ['房間', '29 pool5', '還原 pool5', cams('pool5', ['main']), [], 'pool5.jpg', '構圖：遠牆高窗、窗下與近處兩道欄杆、右邊開口通往亮房、窗的倒影。'],
  ['房間', '29 pool21', '還原 pool21', cams('pool21', ['main']), [], 'pool21.jpg', '構圖：暗廳淺水、右側走道與三階、兩座池梯、筒燈、後方柱塊與暗走廊。'],
  ['房間', '29 pool12', '還原 pool12', cams('pool12', ['main']), [], 'pool12.jpg', '構圖：左近圓頭牆、中央高台、後牆兩個圓拱與紅點、右後磚牆。渲染比原圖亮很多。'],
  ['房間', '29 pool9', '還原 pool9', cams('pool9', ['main']), [], 'pool9.jpg', '構圖：一串同一直線、一個比一個小的門洞，第一間右側天窗照亮水面。'],
  ['房間', '29 pool6', '還原 pool6', cams('pool6', ['main']), [], 'pool6.jpg', '構圖：中央長泳道、兩側走道與方柱列、柱外的池、天花燈板。'],
  ['房間', '29 pool19', '還原 pool19', cams('pool19', ['main']), [], 'pool19.jpg', '構圖：長拱廊、中央窄水道、兩側矮台與走道。每道拱下的走道有凹口。'],
  ['房間', '29 pool13', '還原 pool13', cams('pool13', ['main']), [], 'pool13.jpg', '構圖：前景深池、後方淺池與扶手、左側方柱與亮窗、天窗、右側天花凹格。'],
  ['房間', '29 pool15-rebuild', '還原 pool15-rebuild', cams('pool15-rebuild', ['main']), [], 'pool15.jpg', '構圖：左側斜陽、右側牆與門洞、正面牆塊、左側一排門框。'],
  ['房間', '29 pool1', '還原 pool1', cams('pool1', ['main']), [], 'pool1.jpg', '只補原圖比例。原圖是水下視角，水下外觀暫停中。'],
  ['房間', '37', '元件材質', cams('component-gallery', ['railing-dry', 'ladder-wet']), ['item37-before-after.png'], null, '欄杆、池梯、格柵是金屬，螺旋梯是素色，分得出來；已知金屬在暗房間接近黑色。'],
  ['光照', '2', '光照方法 1、2 切換', [{ q: 'sheet=light-test-a&method=m1', label: '方法 1' }, { q: 'sheet=light-test-a&method=m2', label: '方法 2' }], [], 'pool12.jpg', '側邊欄 Light 的 light method 切換不出錯；兩種方法下畫面都合理。'],
  ['光照', '2 擴充', '反射光衰減（暗處要暗）', cams('dark-test-d3', ['main']), ['dark-test-compare.png'], null, '暗處夠不夠暗；受光處的水看起來對不對。'],
  ['光照', '暗房斑塊', '牆與天花板的亮斑、暗斑', cams('dark-test-d3', ['turn-dry']), ['ray-before-after.png'], null, '斑塊消失了沒；載入變慢（dark-test 約 6 秒）可不可以接受。'],
  ['光照', '陽光水', '受陽光照的水', cams('dark-test-d3-sunwater', ['south-to-window']), ['sunwater-before-after.png'], null, '受光水面亮起來、其他地方不變。'],
  ['光照', '25 前半', '燈板與紅點', cams('lamp-gallery', ['lamps-dry', 'lamps-wet']), [], 'pool20.jpg', '燈板會照亮房間；紅點只發亮不照明。'],
  ['光照', '25 後半', '燈的影子與接觸暗部', cams('lamp-light', ['column-shadow', 'next-room']), [], 'pool12.jpg', '柱子後面有影子、隔壁間的燈不會穿牆；側邊欄的 cornerShade、lampGain、lampGloss 開了像不像樣。'],
  ['水', '21', '波紋樣式', [], ['item21-waves.png', 'item21-waves-warped.png', 'item21-waves-warped-low.png'], null, 'warped 比原本不規則；細碎程度留給第 24 項。'],
  ['水', '22', '深水染色', cams('deep-gallery-demo', ['deep-wet']), ['item22-off.png', 'item22-deep.png'], null, '深的地方水色較深即可；示範色不是最後的水色。'],
  ['水', '23', '焦散', cams('pool1-caustics', ['main']), [], null, '池底受光處有會動的亮紋（截圖是靜止的，要點開看動）；看起來淡是已知。'],
  ['水', '遠處倒影', '波紋扭曲不隨距離縮小', [], ['dist-compare.png'], null, '0.25、0.5 時遠處窗戶倒影較完整、近處波紋還在。'],
  ['效果', '26', '霧', cams('fog-gallery', ['fog-dry', 'fog-wet']), ['item26-fog-off.png'], null, '遠處漸漸被霧吃掉、近處清楚；水面倒影不加霧。'],
  ['效果', '27', '畫面後製', cams('fog-gallery-finish', ['main']), [], null, '點開後用側邊欄 finish 群組：滑桿能用、按住 A/B 能比較、能用 save all 存回。'],
  ['效果', '40', '磁磚逐片色差', cams('tilevar-demo', ['main']), [], 'pool12.jpg', '色差自然、走動時不閃。'],
  ['效果', '41', '泛光', cams('bloom-demo', ['lamps-wet']), [], 'pool20.jpg', '預設很淡；點開用側邊欄 bloomStrength 調大看是否像樣。'],
  ['效果', '36', '磁磚光澤', [...cams('gloss-demo', ['gloss-dry']), ...cams('gloss-strong', ['gloss-wet'])], ['item36-strong-vs-ppool12.png'], 'ppool12.jpg', '磁磚上看得到窗、天窗的亮反光；已知柱子擋不住反光。'],
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
const roots = [['/vendor/', path.join(repo, 'tools', 'vendor')], ['/pictures/', path.join(repo, 'pictures')], ['/', here]];
const server = http.createServer((q, r) => {
  const url = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  for (const [prefix, dir] of roots) {
    if (!url.startsWith(prefix)) continue;
    const f = path.resolve(dir, url === '/' ? 'index.html' : url.slice(prefix.length));
    if (!f.startsWith(dir + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) continue;
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(r);
    return;
  }
  r.writeHead(404); r.end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });
fs.mkdirSync(out, { recursive: true });
const only = process.argv.slice(2); // optional item ids to re-shoot; the others keep their pictures
const file = (q) => `${q.replace(/[^\w]+/g, '_')}.png`;
const failed = [];
try {
  for (const [, id, , shots] of ITEMS) {
    if (only.length && !only.includes(id)) continue;
    for (const s of shots) {
      const page = await browser.newPage({ viewport: { width: 888, height: 900 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${base}/index.html?${s.q}&shot=1&stage=final`);
      await page.waitForFunction(() => window.__wb && (window.__wb.ready || window.__wb.error), null, { timeout: 300000 });
      const err = (await page.evaluate(() => window.__wb.error)) || errors[0];
      if (err) failed.push(`${s.q}: ${err}`);
      else fs.writeFileSync(path.join(out, file(s.q)), Buffer.from((await page.evaluate(() => window.__wb.still(4.0))).split(',')[1], 'base64'));
      console.log(err ? 'FAIL' : 'ok  ', s.q);
      await page.close();
    }
  }
} finally { await browser.close(); server.close(); }

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
for (const [, , , , pics] of ITEMS) for (const p of pics) { const src = path.join(here, 'out', p); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(out, p)); }
let html = `<!doctype html><meta charset="utf-8"><title>驗收總覽</title><style>
body{margin:16px;background:#111;color:#ddd;font:14px/1.5 system-ui,sans-serif}h1{font-size:20px}h2{font-size:17px;margin:28px 0 6px;border-top:1px solid #333;padding-top:16px}
.item{margin:0 0 26px}.look{color:#fff;margin:4px 0 8px}.row{display:flex;flex-wrap:wrap;gap:8px}figure{margin:0}figure img{height:300px;display:block;background:#000}
figcaption{font-size:12px;color:#aaa}a{color:#8cf}.miss{height:300px;width:290px;display:flex;align-items:center;justify-content:center;background:#311;color:#f99}
</style><h1>驗收總覽</h1><p>每項：截圖、參考圖、要看什麼。點截圖下的連結會開工作臺（先在專案根目錄跑 <code>node workbench/serve.mjs</code>），可以走動、開側邊欄。
怎麼回報見 <code>docs/acceptance-guide.md</code>：每項回「接受」、「不接受＋網址＋問題」或「先擱著＋等什麼」。截圖產生於 ${new Date().toISOString().slice(0, 16).replace('T', ' ')}（方法與畫質照各 sheet 的預設）。</p>`;
let group = '';
for (const [g, id, title, shots, pics, ref, look] of ITEMS) {
  if (g !== group) { html += `<h2>${esc(g)}</h2>`; group = g; }
  html += `<div class="item"><b>${esc(id)}　${esc(title)}</b><div class="look">要看：${esc(look)}</div><div class="row">`;
  for (const s of shots) {
    const f = file(s.q), ok = fs.existsSync(path.join(out, f));
    html += `<figure>${ok ? `<img src="${f}" loading="lazy">` : '<div class="miss">截圖失敗</div>'}<figcaption>${esc(s.label)}　<a href="${LIVE}?${esc(s.q)}&amp;panel=1" target="_blank">開來看</a></figcaption></figure>`;
  }
  for (const p of pics) html += `<figure><img src="${esc(p)}" loading="lazy"><figcaption>對照圖 ${esc(p)}</figcaption></figure>`;
  if (ref) html += `<figure><img src="../../../pictures/${esc(ref)}" loading="lazy"><figcaption>參考圖 ${esc(ref)}</figcaption></figure>`;
  html += '</div></div>';
}
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log(path.join(out, 'index.html'), failed.length ? `\n${failed.length} failed:\n${failed.join('\n')}` : '');
