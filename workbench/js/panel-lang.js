// Chinese / English switch for the right-side panel (#wbp). The panel modules keep writing English; this
// swaps the text on screen and puts the English back when switched off. A string with no entry stays English.
const KEY = 'wb-panel-lang';

const ZH = {
  // parameter labels (params.js)
  'Sun colour': '陽光顏色', 'Sun strength': '陽光強度', 'Sky top colour': '天頂顏色', 'Sky horizon colour': '天際顏色',
  'Sky strength': '天光強度', 'Bounce gain': '反彈光增益', 'Bounce half-distance (m)': '反彈光半衰距離 (m)',
  'Bounce mix (room mean under local)': '反彈光混合（房間平均）', 'Ambient floor': '環境光下限', 'Exposure': '曝光',
  'Tone mapping': '色調映射', 'Lamp gain': '燈光增益', 'Lamp shadow map size': '燈光陰影圖尺寸', 'Panels in the gloss': '燈板映在光澤上',
  'Corner shade': '牆角暗部', 'Corner shade radius (m)': '牆角暗部半徑 (m)', 'Shadow softness': '陰影柔和度',
  'Shadow map size': '陰影圖尺寸', 'Sun patch edges': '光斑邊緣', 'Tint colour': '水色', 'Tint weight': '水色比重',
  'Deep water tint': '深水色', 'Deep tint strength': '深水色強度', 'Full tint depth (m)': '完全上色深度 (m)',
  'Ambient tint': '環境染色', 'Sky mix': '天光混合', 'Absorption': '吸收', 'Haze': '混濁', 'Sun scattering': '陽光散射',
  'Sunlit floor path cap': '受光池底路徑上限', 'Caustics (share of sun in the pattern)': '焦散（陽光占比）',
  'Caustic cell size (m)': '焦散格大小 (m)', 'Caustic speed': '焦散速度', 'Caustic fade depth (m)': '焦散消失深度 (m)',
  'Reflection strength': '反射強度', 'Reflection at face-on (f0)': '正視反射率 (f0)', 'Reflection resolution': '反射解析度',
  'Reflection distortion': '反射扭曲', 'Distortion distance falloff (1/m)': '扭曲距離衰減 (1/m)',
  'Reflection blur (rough water)': '反射模糊（粗糙水面）', 'Ripple style': '波紋樣式', 'Ripple scale': '波紋尺度',
  'Ripple height': '波紋高度', 'Ripple direction (deg)': '波紋方向（度）', 'Ripple stretch (crest length)': '波紋拉長（波峰長）',
  'Ripple speed': '波紋速度', 'Glint strength': '閃光強度', 'Glint tightness': '閃光集中度', 'Wall colour': '牆面顏色',
  'Ceiling colour': '天花板顏色', 'Floor colour': '地面顏色', 'Grout colour': '磚縫顏色', 'Tile size (m)': '磁磚尺寸 (m)',
  'Grout width (m)': '磚縫寬度 (m)', 'Roughness': '粗糙度', 'Grout depth': '磚縫深度',
  'Tile gloss (format 2; finishes without their own)': '磁磚光澤（格式 2；未自訂的材質）', 'Gloss blur': '光澤模糊',
  'Finishes': '材質清單', 'Component finishes': '元件材質', 'Grade strength': '調色強度', 'Contrast': '對比',
  'Saturation': '飽和度', 'Grade tint': '調色色調', 'Bloom strength': '泛光強度', 'Bloom threshold': '泛光門檻',
  'Bloom radius': '泛光半徑', 'Lift dark areas': '暗部提亮', 'Additional anti-aliasing': '額外反鋸齒',
  'Walk speed (m/s)': '走路速度 (m/s)', 'Speed up (m/s^2)': '加速度 (m/s^2)', 'Slow down (m/s^2)': '減速度 (m/s^2)',
  'Body radius (m)': '身體半徑 (m)', 'Eye height (m)': '眼睛高度 (m)', 'Step height (m)': '可跨高度 (m)', 'Walk-up height (m)': '可走上高度 (m)', 'Walk-down height (m)': '可走下高度 (m)',
  'Step smoothing (s)': '跨階平滑 (s)', 'Look sensitivity': '視角靈敏度', 'Bob height (m)': '走路晃動幅度 (m)',
  'Bob speed (Hz)': '走路晃動頻率 (Hz)', 'Stop at drops higher than step height (1 on, 0 off)': '高落差前停步（1 開，0 關）',
  'Frame time (mean, p99)': '影格時間（平均、p99）', 'Layer view': '圖層檢視',
  // group headings (params.js)
  'sun': '太陽', 'sky': '天空', 'bounce': '反彈光', 'exposure': '曝光', 'lamps': '燈具', 'corner': '牆角', 'shadow': '陰影',
  'colour': '顏色', 'deep water': '深水', 'clarity': '清澈度', 'sunlit water': '受光水面', 'caustics': '焦散',
  'reflection': '反射', 'ripple shape': '波紋形狀', 'motion': '動態', 'glints': '閃光', 'tile': '磁磚', 'surface': '表面',
  'gloss': '光澤', 'finishes': '材質', 'colour grade': '調色', 'bloom': '泛光', 'brightness': '亮度',
  'anti-aliasing': '反鋸齒', 'pace': '步調', 'body': '身體', 'look': '視角', 'bob': '晃動', 'diagnostics': '診斷',
  'light': '光照', 'water': '水', 'material': '材質', 'finish': '後製', 'feel': '移動',
  // panel.js
  'Lighting': '光照', 'Water': '水', 'Materials': '材質', 'Post-processing': '後製', 'Movement': '移動',
  'Advanced': '進階', 'Auto-save': '自動儲存', 'Save presets': '儲存預設', 'save all': '全部儲存', 'keep as A': '記為 A',
  'hold: show A': '按住看 A', 'reset all': '全部重設', 'saved looks': '已存外觀', 'name · sheets that use it': '名稱 · 使用中的房間數',
  '+ save as new': '＋ 另存新檔', 'edited': '已修改', 'Compare presets': '比較預設', 'nothing changed': '沒有變更',
  '(P: open / close)': '（P：開／關）', '(none)': '（無）', 'reset to the default': '重設為預設值',
  'every value back to the default': '所有數值回到預設值', 'Save presets 1.5 seconds after each change': '每次修改 1.5 秒後儲存',
  'rename': '改名', 'delete': '刪除', 'parameters (P)': '參數 (P)', 'Close settings (P)': '關閉設定 (P)', 'Open settings (P)': '開啟設定 (P)',
  'Split Pool & Wall': '池牆分色', 'Original': '原版', 'Aqua Mosaic': '水藍馬賽克', 'Cream': '米白',
  // region-panel.js
  'Set as default': '設為啟動預設', 'Default saved.': '已存為預設。', 'Layout': '場景配置', 'Generate short walls': '生成短牆',
  'Pool frequency': '水池出現率', 'Water coverage': '水面占比', 'Rebuild with same seed': '同種子重建', 'Visit change': '前往變動處',
  'Go back': '返回', 'Visibility': '顯示', 'Floats, boards and balls': '浮具、浮板與球', 'Wall decals and signs': '牆面貼圖與標示',
  'Route markers stay visible.': '路線標示維持顯示。', 'Lens droplets': '鏡頭水滴', 'High-quality refraction': '高品質折射',
  'Region overrides': '分區覆寫', 'All regions': '全部區域', 'Exploration areas': '探索區', 'Basement (B1)': '地下一層 (B1)',
  '1 · Shallow hall': '1 · 淺水大廳', '2 · Tiered pools': '2 · 階梯水池', '3 · Pipe corridor': '3 · 管道走廊', '4 · Deep pool': '4 · 深水池',
  'Tile colour': '磁磚顏色', 'Water tint': '水色', 'Deep tint': '深水色', 'Lamp colour': '燈光顏色', 'Min height (m)': '最低高度 (m)',
  'Max height (m)': '最高高度 (m)', 'Height shifts (%)': '高度變化 (%)', 'Reset': '重設', 'Use inherited value': '沿用上層數值',
  'Reset region': '重設此區', 'Save regions': '儲存分區', 'Previewing unsaved changes': '預覽中，尚未儲存',
  'Inherited value restored': '已還原為上層數值', 'Region reset. Changes not saved.': '此區已重設，尚未儲存。',
  'Saved to region-overrides.json': '已存到 region-overrides.json', 'Apply changes in World to rebuild ceilings.': '到「場景配置」重建後天花板才會更新。',
  'Ceilings unchanged.': '天花板未變動。', 'Fixed room unchanged.': '固定房間未變動。', 'Same settings. No changes nearby.': '設定相同，附近沒有變動。',
  'Game settings': '遊戲設定', 'Volume': '音量', 'Quality': '畫質', 'Auto': '自動', 'High': '高', 'Mid': '中', 'Low': '低',
  'Mute': '靜音', 'Unmute': '取消靜音', 'Background music (BGM)': '背景音樂 (BGM)', 'Show FPS': '顯示 FPS',
  'Shared with the main game (browser storage). Does not overwrite scene defaults.': '與主遊戲共用（存在瀏覽器），不覆蓋場景預設。',
  'Overwrite these presets with the current values?': '用目前數值覆寫這些預設嗎？', 'Delete this preset? No sheet uses it.': '刪除這個預設嗎？沒有房間使用它。',
  // the panel's own scene box
  'Rooms': '回房間面板', 'Far fog': '遠處霧色', 'Grey fog': '灰霧', 'Black fog': '黑霧',
  'Save current effective presets, region overrides, applied layout settings, visibility, and lens refraction as the workbench startup default?\n\nExcluded: seed, position, progress, pause, and diagnostics.': '把目前的預設、分區覆寫、已套用的場景配置、顯示項目與鏡頭折射存成啟動預設嗎？\n\n不包含：種子、位置、進度、暫停與診斷。',
};

// lines that carry values
const RULES = [
  [/^(light|water|material|finish|feel):$/, (m, k) => `${ZH[k]}：`],
  [/^Sample near spawn · Pools (\S+) · Water (\S+) · Turns (\S+) · Short edges (\S+)$/, (m, a, b, c, d) => `出生點附近取樣 · 水池 ${a} · 水面 ${b} · 轉角 ${c} · 短邊 ${d}`],
  [/^Rebuilt · Short walls (on|off) · Pools (\S+) · Water (\S+)$/, (m, a, b, c) => `已重建 · 短牆${a === 'on' ? '開' : '關'} · 水池 ${b} · 水面 ${c}`],
  [/^Local changes \(17 × 17\) · Terrain\/water (\d+) · Ceiling (\d+)$/, (m, a, b) => `附近變動 (17 × 17) · 地形／水 ${a} · 天花板 ${b}`],
  [/^Fixed room unchanged\. (\d+) cells changed nearby\.$/, (m, n) => `固定房間未變動，附近有 ${n} 格變動。`],
  [/^Local area unchanged\. (\d+) cells changed nearby\.$/, (m, n) => `身邊未變動，附近有 ${n} 格變動。`],
  [/^(saved|auto-saved): (.*)$/, (m, a, b) => `${a === 'saved' ? '已儲存' : '已自動儲存'}：${b}`],
  [/^(Save|Rebuild|Default) failed: (.*)$/, (m, a, b) => `${{ Save: '儲存', Rebuild: '重建', Default: '設定預設' }[a]}失敗：${b}`],
  [/^not saved: (.*)$/, (m, a) => `未儲存：${a}`],
];

export function zh(text) {
  const [, head, body, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (Object.hasOwn(ZH, body)) return head + ZH[body] + tail;
  for (const [re, make] of RULES) if (re.test(body)) return head + body.replace(re, make) + tail;
  return text;
}

const read = () => { try { return localStorage.getItem(KEY) === 'zh'; } catch { return false; } };
let chinese = false;
export const tr = (text) => (chinese ? zh(text) : text); // for confirm() boxes, which are not in the document

// Adds the switch to `bar` and keeps every text and title under `root` (and `extra` elements) in the chosen language.
export function mountPanelLang(root, bar, extra = []) {
  chinese = read();
  const seen = new WeakMap(); // node -> { en, shown }
  const put = (node, key, now, write) => {
    const all = seen.get(node) || {};
    const was = all[key];
    const en = was && was.shown === now ? was.en : now; // anything else was written by the panel: a new English text
    const shown = tr(en);
    all[key] = { en, shown };
    seen.set(node, all);
    if (shown !== now) write(shown);
  };
  const visit = (node) => {
    if (node.nodeType === 3) { put(node, 'data', node.data, (v) => { node.data = v; }); return; }
    if (node.nodeType !== 1) return;
    if (node.title) put(node, 'title', node.title, (v) => { node.title = v; });
    for (const child of node.childNodes) visit(child);
  };
  const button = Object.assign(document.createElement('button'), { type: 'button', id: 'wbp-lang' });
  bar.append(button);
  const watched = [root, ...extra];
  const options = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title'] };
  const observer = new MutationObserver(() => draw());
  function draw() {
    observer.disconnect();
    for (const el of watched) visit(el);
    button.textContent = chinese ? 'English' : '中文';
    for (const el of watched) observer.observe(el, options);
  }
  button.addEventListener('click', () => {
    chinese = !chinese;
    try { localStorage.setItem(KEY, chinese ? 'zh' : 'en'); } catch { /* private mode: lasts for this page */ }
    draw();
  });
  draw();
}
