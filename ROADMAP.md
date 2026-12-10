# Roadmap

制定在建立目標時不可跨越的準則寫在〈硬約束〉。
新想法寫進〈待辦項目〉並標記，不打斷目前任務。

此檔不准自己寫新欄位，不准寫已拍板的決策（寫 `DECISIONS.md`）。

- `[now]` — 阻塞當前任務
- `[next]` — 目前模組穩定後就做
- `[blocked]` — 需要 user 先拍板，見 `QUESTIONS.md`
- `[later]` — 現在做屬於過早設計，等需求明確再說
- `[parked]` — 先記錄，暫不評估

這五個以外的標籤不准用。

`[later]` 條目寫在 `ROADMAP/later.md`，`[parked]` 寫在 `ROADMAP/parked.md`，其餘留在本檔〈待辦項目〉。狀態改了就把條目搬到對應的檔。

格式如下:

### [狀態] {一句話描述}
**具體細節**：{描述問題狀態}
**怎麼做**：{描述解決問題的方法，僅限已知解法的事項}
**會改變什麼**：{明確做了這件事會改到什麼}
**做後回退代價**：{假設這件事做完了，要改回來得額外做什麼——`git revert` 哪個 commit、哪些資料或產出要另外清、有沒有東西回不來。「還沒做所以是零」不算答案}

範例如下:

### [next] 高負載時介面頓不頓，只有人工才測得出來
**具體細節**：2026-xx-xx 已驗證三個背景工作同時跑不逾時（N passed），手感部分 user 還沒實際操作過
**怎麼做**：在背景工作執行期間手動觀察介面的響應時間
**會改變什麼**：確認頓的話要把並行上限設定調成 1；這一步無法自動化，需要 user 實際操作時觀察
**做後回退代價**：結論若是要把並行上限設成 1，回退就是把它改回原值，一行設定；沒有資料或產出受影響

---

## 硬約束

不管在做什麼，這些不能跨過。每條 ≤2 行，且必須寫明誰在強制它。

<!-- - **<一句話規則>** **強制**：<測試名／哨兵／程序>
     長說明放 `docs/troubleshooting.md` 或 `DECISIONS.md`，不要寫在這裡 -->

- **The game must build into one HTML file** **強制**：user direction 2026-11-09 (`DECISIONS.md`)

---

## 已做完，等 user 驗收

<!-- user 2026-12-09 要求：每做完一項就在這裡標記完成並更新相關文件。user 驗收後刪掉該行。agent 不得自稱「已接受」。 -->

| 項目 | 完成日 | commit | 證據 |
|---|---|---|---|
| 6 元件展示房與接觸表 | 2026-12-09 | `cd61cc4`, `7f5eba8` | `node workbench/feel-check.mjs` 93/93；`shots.mjs component-gallery --gallery` 六視角；ChatGPT 審查 PASS |
| 7 門洞建議項（門頂高於天花板、斜坡在門洞內、門頂碰撞） | 2026-12-09 | `191ca6e`, `fdfd361` | feel-check 107/107；五個 mutation 各自只讓對應檢查失敗；ChatGPT 審查 PASS |
| 8 柱子（圓、方、漏斗） | 2026-12-09 | `9aa3353`, `2becb5c` | feel-check 148/148；四個 mutation 各自讓對應檢查失敗；`shots.mjs component-gallery --gallery` 12 視角（888x2932，含三組柱子乾濕視角）；ChatGPT 審查 PASS |
| 9 窗列與壁龕（`windowRow`：穿透窗、有後壁的壁龕） | 2026-12-09 | `ba8d275`, `18c8b3c` | feel-check 189/189（含審查後補的 8 項）；ChatGPT 審查 PASS；五個 mutation 各自讓對應檢查失敗；接觸表 16 視角（888x3880）；未做：低於水位的窗洞水面（留給項目 4） |
| 10 拱形開口（`doorway` 加 `archRise`：半圓與淺弧） | 2026-12-09 | `28d0fd9`, `d9adde6` | feel-check 232/232；ChatGPT 審查 PASS；六個 mutation 各自讓對應檢查失敗；ChatGPT 審查後補淨寬不足與走出較高出口；接觸表 20 視角（888x4828）；沒有拱的三個房間網格與 HEAD 逐位元相同；未做尖拱 |
| 11 平台與島（`platform`：絕對高度的矩形實心地板塊） | 2026-12-09 | `3b106a2`, `fdfd07a` | feel-check 280/280（新增 48 項）；ChatGPT 審查 PASS；五個 mutation 加 gallery 移除檢查 各自讓對應檢查失敗；平台與等價地板數字產出相同 mesh／水面／碰撞；三個舊房間 mesh 與 HEAD 相同；接觸表 24 視角 888x5776；不做圓角、懸空、與斜坡直接相接、鑲邊 |
| 14 欄杆（`railing`：兩端立柱、等距立柱加水平扶手，光線穿過間隙、身體不能穿過） | 2026-12-09 | `2196e76`, `b81656f` | feel-check 392/392（新增 54 項）；ChatGPT 審查 PASS；審查後補格線候選與重疊判斷、衍生尺寸檢查、逐步獨立碰撞斷言、乾濕兩種房間、沿軸立柱退化；14 個 mutation 各自讓對應檢查失敗；舊房間 mesh 與 HEAD 相同；接觸表 28 視角 888x6724；只支援水平直線、單一高度地板，不做轉角、斜向扶手、跨階欄杆 |
| 15 池梯（`ladder`：兩根側桿、等距踏桿、兩根固定支架，高低由地板自動取得；身體不能穿過，不可攀爬） | 2026-12-09 | `d5c9925`, `552085b` | feel-check 452/452（新增 60 項）；ChatGPT 審查 PASS；審查後補：單根側桿退化（unit 1e15）、mesh 工作量上限、斜向行走確實碰到邊界再橫移、五組 mesh 陣列前綴、無梯子的 gallery 與舊 mesh 雜湊相同；14 個 mutation（含 M9b、M12）各自讓對應檢查失敗；舊房間 mesh 與 HEAD 相同；接觸表 30 視角 888x7198；只支援直線方截面、單一高度的高低地板，不做攀爬、彎曲扶手、金屬材質 |
| 17 天花板／地板開口（`surfaceOpening`：矩形、整格；天窗讓天空與陽光進入，地板洞不可進入、周圍有向內的牆） | 2026-12-09 | `72a3025`, `95e4ba3` | feel-check 520/520（新增 68 項）；ChatGPT 審查 PASS（一輪修正）：補梯子與地板洞重疊檢查、地板洞不得在 camera 下、瀏覽器實測 addSun 的遮光頂蓋（中心無命中、旁邊命中 y=4、38 三角形、無縫隙）、sky-only 房間載入並渲染；mutation 各自讓對應檢查失敗（M4 共 11 項）；舊房間與沒有新物件的 gallery 的 mesh、solid、地面、水面雜湊與 HEAD 相同（三個舊房間另含間接光雜湊）；接觸表 32 視角 888x7672；不做圓形開口、屋頂厚度、真正的上下層、掉落、水流 |
| 18 螺旋梯（`spiralStair`：中央柱加真正超過一圈的環形踏板，踏板之間透光；實體與光照用同一組多邊形頂點；身體不能進入外圓柱，不可攀爬、不可從下面走過） | 2026-12-09 | e43b768、6ef4916、5088ce8 | feel-check 611/611（新增 91 項）；ChatGPT 審查 PASS（兩輪修正：逐 slice 尺寸／角度／嚴格凸性驗證、法線由實際邊計算、CCW mesh 檢查、極端座標 fixtures；feel-check 612/612）；mutation：M1–M10、M12、M13、M11b–e、M14、M17 各自讓對應檢查失敗（不可能單獨觸發的總高度檢查已刪除；核心三角形檢查沒有專屬 fixture）；舊房間與沒有螺旋梯的 gallery 的 mesh、solid、地面、水面雜湊與 HEAD 相同（三個舊房間另含間接光雜湊）；接觸表 34 視角 888x8146；實際高度：乾 0.9 到 3.3、濕 0.3 到 2.7；未做：攀爬、上層平台、曲線扶手、從高踏板下方通過 |
| 20 小道具（`prop`：獨立方塊 `block`、釘在實牆上的橫條格柵 `grille`；網格與光照用同一組實際方塊，光穿過橫條間隙；碰撞用外框，高掛的格柵可從下面走過） | 2026-12-09 | 144f6d4、9899666 | feel-check 697/697（新增 85 項）；ChatGPT 審查 PASS（一輪修正：生成後工作量檢查、接觸後滑行、逐步 state／腳高／水深檢查、梯子與相鄰方塊 fixtures）；mutation：M1–M18 各自讓對應檢查失敗（M10d、M10e 補 fixture 後）；舊房間與沒有道具的 gallery 雜湊與 HEAD 相同；接觸表 36 視角 888x8620；偏離：與鄰物的重疊以支撐矩形判斷，格柵不放在窗口上；未做：文字、貼圖、金屬、植物、懸空物、可移動道具、真排水孔；**格柵外觀只用數值驗證，未目視放大，待 user 驗收** |
| 26 霧（`fog`：房間檔頂層欄位，顏色、近、遠、強度、`radial`／`depth` 兩種距離；磁磚與水面在色調映射後加霧，水面保留自己的 alpha，反射畫面不加霧，天空不加霧；沒有 `fog` 或強度 0 時不加任何 shader 程式碼） | 2026-12-09 | c0c3b10、59c3b2d | feel-check 757/757（新增 60 項）；瀏覽器 GPU 探針 21/21（距離公式、離軸 radial／depth、水面 premultiplied alpha、反射目標無霧、跨相機平面三角形、真實 viewer 反射與重建時的霧強度、真實磁磚像素）；ChatGPT 審查 PASS（一輪修正：depth 改在插值後逐片段截斷、null 安全 fixtures、resolve 與間接光不變性、真實 viewer 探針）；mutation：node 端 M1–M15、M19、瀏覽器端 M13–M18、M20、M21 各自讓對應檢查失敗；舊房間 39 視角像素與基準相同（聚合 sha1 e1cf4192050a；`stairs-dry` 首次基準擷取曾不一致，重擷兩次皆等於新版）；效能無穩定差異；展示房 `fog-gallery`（乾濕各一視角，另有無霧、depth 對照圖 `item26-fog*.png`）；GPU 探針是暫存腳本，未進版本庫，第 27 項動著色流程時要重跑；未做：天空霧、完整反射光路霧量、與第 27 項色調整合；**外觀只由 user 驗收** |
| 27 畫面後製（`finish` 預設組：調色強度／對比／飽和／色調，加可選的邊緣平滑；在已合成的畫面之後處理，不重新色調映射；中性時不多一次拷貝或繪製，曝光仍在 light 預設） | 2026-12-09 | d61113c、44e5459 | feel-check 775/775；瀏覽器 GPU 探針 57 項（調色公式與方向、先混合後截斷、邊緣平滑 89／166、平滑先於調色、真實霧＋水場景 638 個樣本誤差 0.54 色階、複製與繪製次數、重建後仍每幀一次、尺寸與 render target 防呆）；真實側邊欄流程（編輯、預設切換、A/B 按住、重設、下載 JSON）；資源生命週期無洩漏；ChatGPT 審查 PASS（一輪修正：finish／feel 的 apply 不再進入場景重建）；mutation 皆讓對應檢查失敗；舊房間 39 視角與霧展示間 2 視角像素與基準相同；桌面幀時間在雜訊內 | 側邊欄 `finish` 區調；`workbench/sheets/fog-gallery-finish.json`；證據圖 `workbench/out/item27-*.png` |
| 13 入水階梯（`stairs`：等高差踏階，編譯成與 `platform` 相同的高度表） | 2026-12-09 | `98e0ae2`, `11625f5` | feel-check 338/338（新增 58 項）；ChatGPT 審查 PASS；ChatGPT 審查後補行走終點、生成高度、Float32 接合高度；六個 mutation 與 gallery 移除檢查各自讓對應檢查失敗；階梯與三個等價 platform 產出相同 mesh／水面／行走；三個舊房間 mesh 與 HEAD 相同；接觸表 26 視角 888x6250；不做螺旋、轉折、懸空、與斜坡或門洞直接相接 |
| 21 波紋樣式（水面預設組 `rippleStyle` 加 `warped`：用兩層慢速雜訊彎曲五個正弦波的相位，排列不再規則；`warped-low` 只留三個最大的正弦波，是低成本形態；不改水色） | 2026-12-09 | `0badb56` | feel-check 775/775（含波紋樣式檢查）；ChatGPT 審查 PASS（2026-12-09 補審）；pool15 只換樣式的三張對照圖 `workbench/out/item21-waves.png`、`-warped.png`、`-warped-low.png`；成本（RTX 4060）waves 1.38 ms、warped 約 2 ms；細碎程度屬調整範圍，留給第 24 項 |
| 22 深水染色（水面預設組加 `deepTint`、`deepStrength`、`deepDepth`：水體顏色依水面到池底的垂直深度偏向深水色；預設強度 0，不加 shader 分支、不改任何既有畫面；吸收、透明度、反射不變；只做機制，水色等光照選定後由 user 調） | 2026-12-09 | `513809a`, `2e8cee2` | feel-check 796/796（新增 21 項）；ChatGPT 審查 PASS（一輪修正：深度檢查擋 null、文字與空洞；使用者匯出的預設組可設強度）；GPU 公式探針 13/13、檢視器探針 6/6（強度 0→0.8→0 畫面雜湊復原）；15 個 mutation 各自讓檢查失敗；42 個既有視角與 ecc4621 逐張相同；展示房 `deep-gallery`：`workbench/out/item22-off.png`、`item22-deep.png`；桌機效能無穩定差異；示範色 `deep-demo` 不是水色選擇 |
| 2（方法 1 擴充）反射光衰減（光照預設組 `bounceFalloff`：反射光依距離減半，不再把整間房的平均亮度灌進沒有光的地方；水面用當地光照，暗處是暗鏡面；預設 0＝舊算法，畫面不變；暗房測試房 `dark-test`） | 2026-12-10 | `2ad8f23` | feel-check 822/822（新增 26 項）；ChatGPT 審查 DONE（一輪修正：光線追蹤精度、房間出口邊界、記憶體上限）；GPU 水面探針 7/7、檢視器探針 7/7；21 個 mutation（解算 10、邊界 7、水面 shader 4）各自讓檢查失敗；44 個既有視角與 3c26fe9 逐張相同；比較圖 `workbench/out/dark-test-compare.png`、`dark-test-floor001.png`，數字在 `docs/handoff/item-02-light-test-2026-12-09.md`；暗度與受光處的水由 user 看圖決定 |
| 受陽光照的水（水面預設組加 `sunScatter` 0–2 預設 0、`floorPathCap` 1–16 預設 16＝停用；只在 Method 1 且陽光照到的水面生效；牆底掠射陽光不變；示範預設 `sunwater-demo`、sheet `dark-test-d3-sunwater`、相機 `south-to-window`） | 2026-12-10 | `08ffb06`, `2cc32a8` | feel-check 834/834（新增 10 項）；六個 mutation 各自讓對應檢查失敗；38 張既有畫面（Method 1 關／開、深水、霧、finish、pool15）預設值下與修改前逐像素相同（changedPixels 0）；四個視角矩陣：A、B 各自有差異，Method 1 關時六組設定全同，改回預設完全恢復；側邊欄「sunlit water」群組、滑桿可調、無 console 錯誤；補測：sunStrength 0 加 ambientFloor 0.08（畫面可見，平均亮度 67.7）六組設定 changedPixels 0；正常陽光下遠端走廊水面（x 8.2–16.8、z 12.2–16.8，頂點陽光旗標全 0，26284 像素，該處本來近乎全黑，只證明沒有漏光）六組 changedPixels 0，同一畫面其他處約 22 萬像素有變；sunScatter 2 與 floorPathCap 1 無錯誤；對照圖 `workbench/out/sunwater-before-after.png`、`sunwater-A-B-only.png`；ChatGPT 審查 DONE（兩輪：補 sunStrength 0 與陰影 ROI 實測、改文件兩處措辭）；已知限制：亮暗交界是水面網格格子的硬邊（逐頂點陽光旗標），效果 B 很弱（cap 2 最大差 2、cap 1 最大差 8），外觀由 user 用側邊欄調 |
| 暗房牆面與天花板的亮斑、暗斑（user，2026-12-10） | 2026-12-10 | `5966fa4` | feel-check 839/839（新增射線數政策與絕對亮度檢查；五個突變測試都被抓到）；局部反射光（`bounceFalloff` > 0）每頂點射線數由 40 改為 400，頂點多的房間依 4,000,000 條連結上限遞減，最低 40，連 40 都不夠才拒絕（`localRayCount`）；舊解法（`bounceFalloff` 0）不動；改 `workbench/js/kit/indirect.js`、`workbench/feel-check.mjs`。演算法正確性通過；暗房斑塊在 dark-test-d3 的三個視角確認消失（對照圖 `workbench/out/ray-before-after.png`，上 40、中 200、下 400 條；200 條在這三個視角已看不到塊狀，400 條更平滑；其他房間與視角沒驗）；牆與天花板 3408 個頂點對 800 條的 RMSE：40 條 0.00625、200 條 0.00175、400 條 0.00111，平均亮度 0.0184；代價是載入與側邊欄調光變慢：dark-test 的表面 0.78→5.6 秒、水面 0.07→0.5 秒（Chromium 內三次取中位數：表面 40 條 0.66 秒、200 條 2.9 秒、400 條 5.6 秒，水面 0.05／0.26／0.49 秒）；component-gallery（23,386 頂點）不論目標 200 或 400 都只有 171 條、約 18 秒，目標降低對大房間沒有幫助（光是追蹤就要約 5 秒，40 條也一樣）；同步計算會卡住主執行緒，側邊欄調光有 250 毫秒延遲但不是非同步，尚未量側邊欄實際卡頓；互動效能的取捨（400 條、200 條、調整時低品質／出圖時高品質）要 user 決定，目前先留 400；頂點 9,858–23,386 的房間（fog-gallery、pool15、feel-test、component-gallery）要 13–19 秒，記憶體約 128 MB；大房間射線數會降到 400 以下（17,100 頂點約 233 條、23,386 頂點約 171 條），斑塊不保證全消；ChatGPT 審查 DONE（兩輪；已知：效能取捨與側邊欄實測待後續，改目標值時 feel-check 的政策期望值要一起改） |
| 波紋扭曲不隨距離縮小（2026-12-10；水面預設組加 `distortFalloff` 0–1 預設 0，單位 1/公尺：離相機超過 1/`distortFalloff` 公尺後，反射取樣的位移按 1/距離縮小；0 就是原本的做法） | 2026-12-10 | `4b37095` | feel-check 844/844（新增 5 項；六個突變測試都被抓到）；改 `workbench/js/kit/water.js`、`workbench/js/params.js`、`workbench/feel-check.mjs`；預設值下 61 張既有畫面（dark-test 系列、陽光水、deep-gallery-demo、fog-gallery-finish、pool15 e5/f31/f51/f61/g1/h1/k1、component-gallery）與修改前逐像素相同；`distort` 0、`rippleAmp` 0、`reflection` 0 時開關 `distortFalloff` 畫面全圖相同，改回 0 恢復原樣；對照圖 `workbench/out/dist-compare.png`（dark-test-d3 的 south-to-window、opening-wet；0、0.25、0.5、平靜水面）：遠處窗戶倒影在 0.25 起較完整，0.5 更完整，近處波紋保留；限制：這是藝術上的近似，不是物理反射，也不處理遠處細波紋縮小造成的閃爍；沒做：GPU 直接讀出衰減係數、三個時間點、近場 ROI 零差異、側邊欄與渲染成本實測；參數值（建議先試 0.25 與 0.5）由 user 在側邊欄調，外觀未接受；ChatGPT 審查 DONE（一輪，沒有阻塞；未測項不宣稱零效能損耗或近場全部不變） |
| 23 焦散（水面預設組加 `caustics` 0–1 預設 0、`causticScale`、`causticSpeed`、`causticFade`：陽光照到水下表面時，直射陽光變成會動的亮線網，平均亮度不變；只改磁磚材質的直射陽光，反射光、天光、水色不變；0 時 shader 不加任何程式碼） | 2026-12-10 | `d0b6de2` | feel-check 856/856（新增 12 項，CPU 與 shader 字串檢查）；GPU 實測（暫存腳本）：既有 58 個 sheet 渲染前後逐位元相同；開→關→開與第一次開相同；水下受光區換回線性光後平均亮度比 0.990–1.002（強度 0.8、1，三個時間點，無截斷）；乾燥區三個視角、無陽光、`causticSpeed` 0 時都 0 像素變化；未受光像素 76579 個中 2 個變（軟陰影邊緣）；每幀 0.79 對 0.84 ms。示範 sheet `pool1-caustics`。透過水看得淡，主要受水的外觀（第 24 項）與光照（第 2 項）影響 |
| 30 早期組裝一張圖（`pool1`：只用已做好的元件——兩根圓柱、池梯、穿透窗列、平台當池邊、陽光；沒有調外觀） | 2026-12-10 | `d0b6de2` | `node workbench/shots.mjs pool1 --stage=final --out=pool1`；房間檔與格式都能組出這張圖的構圖；找到的缺口寫進 `docs/components-plan.md` 第 38、39 項 |
| 32 分析 `pool12`、`pool20`（含 `ppool12`）缺什麼（第二輪）：新增第 40 項磁磚逐片色差、第 41 項 bloom（排在步驟 4）、第 42 項底片顆粒／邊緣色差／暗角（不排進順序，第 29 項後再決定）；第 4 項設計補上低於水位的窗洞水面規則 | 2026-12-10 | `58b8814` | ChatGPT 審查 DONE（四輪；它只讀得到圖片的中繼資料，圖片比對是 Opus 看圖做的）；`tools/hooks/doc_check.py` 通過 |
| 31 文件檢查 | 2026-12-09 | `9100c4e` | 沿用 kit 的 pre-commit hook，實測 40 KB 的 Markdown 被擋（結束碼 1）；偏離見 `DECISIONS.md` |
| 5 面分類標籤（每個頂點帶一個固定的面類別 `aFace`，供之後的材質與圖層檢視使用；畫面不變） | 2026-12-10 | `f06c19c` | feel-check 867/867（新增 12 項）；八個房間的舊網格資料雜湊不變；26 張畫面前後逐像素相同；13 個 mutation 各自讓檢查失敗；ChatGPT 審查 DONE |
| 28 圖層檢視（網址 `&view=` 或側邊欄 diagnostics：面分類、表面顏色、直射光、間接光、關水面、關霧、關成像處理；預設畫面不變） | 2026-12-10 | `699fdb6` | feel-check 874/874（新增 7 項）；31 張畫面前後逐像素相同；7 個 mutation 各自讓檢查失敗；真實 Chromium 切換八種視圖後回到原畫面零差異；ChatGPT 審查 PASS（建議級兩項：程式入口 `__wb.setView` 不會同步側邊欄選單；`feel-check` 不涵蓋繪製分支，只由瀏覽器探測驗過） |
| 33 接口與外框（房間格式 2：外牆開口 `port`，解析時算出中心、寬、朝向、地板高與水位；`footprint`；`portsMatch` 判斷兩接口能否接合；接房間是第 35 項） | 2026-12-10 | `2d290a3` | feel-check 882/882；format 1 網格雜湊不變；ChatGPT 審查四個阻擋意見已修（修正於下一輪複查未再提出） |
| 3 每面材質（格式 2：`finish`、牆腳帶 `band`、池邊 `rim`，水面下用池磚；外觀在 material 預設的 `finishes`；展示 `?sheet=finish-demo`） | 2026-12-10 | `234d65e` | feel-check 901/901；format 1 網格雜湊與 31 張畫面不變；ChatGPT 審查五輪後 PASS；已知：曲面上區域邊界最多偏 0.1 mm |
| 4 多個水位（格式 2：`water` 網格與物件；各池各自水深、倒影、焦散；窗洞水下規則；每幀最多兩個水位做倒影，其餘只有水色與波紋；展示 `?sheet=two-pools`） | 2026-12-10 | `eb7df89` | feel-check 910/910；33 張畫面逐像素不變；ChatGPT 審查五個阻擋意見，四個已修、一個記為偏離後 PASS；未驗：三個以上水位的實際畫面、手機幀時間 |
| 37 元件材質（欄杆、池梯、格柵＝金屬，螺旋梯＝素色，柱與方塊仍是牆磁磚；磁磚／素色／石材／金屬四種；preset `componentFinish` 與格式 2 物件 `finish` 可覆寫；前後對照 `workbench/out/item37-before-after.png`，本機） | 2026-12-10 | `c794baa` | feel-check 921/921；沒有這些元件的房間畫面逐像素不變，有的（展示廊、`pool1`）外觀改變；ChatGPT 審查三輪後 PASS；金屬在暗房間裡看起來接近黑色，要調改 preset；光澤等第 36 項 |
| 38 池梯扶手彎回池岸（`ladder` 鍵 `grab`，預設關）；39 截圖比例與視角（sheet 鍵 `view.aspect`／`view.fov`，預設 888×900、70°）。看：`node workbench/shots.mjs pool1-grab`（`pool1` 的 16:9 版） | 2026-12-10 | `5b5a946` | feel-check 925/925；現有房間與 sheet 不變；ChatGPT 審查三輪後 PASS |
| 40 磁磚逐片色差（磁磚飾面鍵 `tileVariation` 0 到 1，預設關；只在格式 2 房間。看：`?sheet=tilevar-demo`） | 2026-12-10 | `913add0` | feel-check 966/966；舊畫面 33 張逐像素不變；走動閃爍量測與關閉時相同；ChatGPT 審查 DONE |
| 25 前半 房間檔裡的燈與發光點（格式 2 物件 `lamp`；`lights: false` 只發亮不照明。看：`?sheet=lamp-gallery&camera=lamps-wet`） | 2026-12-10 | `d533d8f` | feel-check 974/974；舊畫面 33 張不變；紅點亮度由設計的 6 改 2（6 會洗成白色）；展示房一扇窗台墊高到 0.65 m；ChatGPT 審查 DONE |
| 41 泛光（完成後畫面鍵 `bloomStrength`、`bloomThreshold`、`bloomRadius`，預設關。看：`?sheet=bloom-demo&camera=lamps-wet&panel=1`） | 2026-12-10 | `e868d5f` | feel-check 980/980；舊畫面 33 張不變；示範改用燈板展示房（設計指定的房間沒有亮窗）；預設數值下光暈很淡；幀時間中位數（無頭桌面 Chromium、888×900、含讀回）full 關 31.4／開 34.3 ms，low 關 27.7／開 22.5 ms（差距在雜訊內），手機未量；ChatGPT 審查 DONE |
| 2 光照：保留方法 1、2，側邊欄 Light 下的 `light method` 切換（對照 `workbench/out/m12/index.html`，本機） | 2026-12-10 | `0b21d59` | feel-check 982/982；舊畫面 33 張不變；6 視角×高低畫質，切換後畫面與直接載入差最多 1 階；高畫質每幀 方法 1 2.5–3.2、方法 2 1.8–2.7 ms，載入 5.8–25.9／3.2–15.3 s（無頭桌面瀏覽器，手機未量）；低畫質方法 1 的燈後來照 user 要求保留（`6bcac6a`，燈板房平均亮度 18 → 49；這一步 983/983、ChatGPT 審查 DONE）；ChatGPT 審查 DONE |
| 2 光照三方法測試圖＋34 兩房場景（方法 1 頂點反射光＋即時燈、方法 2 光照貼圖、方法 3 全即時光；各有低成本版；沒有逐圖調整，也沒有代選）。看：`workbench/out/light-test/index.html`，重產 `node workbench/light-test.mjs`；單看某一種：工作臺網址 `?sheet=light-test-a&method=m2` | 2026-12-10 | `4720236` | feel-check 935/935；原有 33 張畫面逐像素不變；方法 1、2、3 各經 ChatGPT 審查後 PASS；數字量自本機無頭 Chromium，未量手機；方法 3 除太陽外沒有遮擋，光會穿牆 |
| 35 接合預做房間（sheet 的 `assembly`：房間檔依 port 對接成一間；示範三間：大廳、水池、藝廊）。走看看：`node workbench/serve.mjs`，網址 `index.html?sheet=joined-demo&panel=1`。要看的是只用預做房間夠不夠有流動性 | 2026-12-10 | `e7dac38` | feel-check 945/945（含模擬身體來回走過兩個門洞）；原有 33 張畫面逐像素不變；ChatGPT 審查後 PASS；user 2026-12-10 走看回報水坑起不來、不能跑，已加踏階與 Shift（未提交時以 git 為準）；示範載入約 11 秒（光照方法 1；方法 2 約 7 秒、方法 3 約 1.5 秒） |
| 12 下沉泳池＋19 水井（泳池不需新物件：高台、較低的第二水體、樓梯；水井是地板洞加 `depth`，格式 2，最深 20 m）。看：`?sheet=pool-shaft`，鏡頭 `pool-dry`、`pool-wet`、`shaft-dry`、`shaft-wet` | 2026-12-10 | `553b553` | feel-check 956/956；原有 33 張畫面逐像素不變；ChatGPT 三輪審查後 PASS；示範房放在新房間（不改元件展示房）、0.5 m 格；載入約 17 秒（光照方法 1） |
| 36 磁磚光澤（磁磚反射房間的亮開口：牆上開口、通到外面的窗列、天窗；鍵 `gloss` 0–5、`glossRoughness`，放飾面或 material 預設，預設關；只在格式 2，元件不反射。看：`?sheet=gloss-demo&camera=gloss-dry&panel=1`、`gloss-strong`；對照 `workbench/out/item36-strong-vs-ppool12.png`，本機） | 2026-12-11 | `68f1627`、`e2d9bcc` | feel-check 1007/1007；抽 12 張舊畫面逐像素比對，11 張不變（方法 2 那張未改程式也會變）；四種光照方法高低畫質都能編譯；ChatGPT 三輪審查後 DONE；沒有遮擋（柱子擋不住窗的反光）；幀時間差在雜訊內，手機未量；gloss 1 以下亮度追不上 `ppool12`，所以上限放到 5 |

## 待辦項目

<!-- 條目照本檔開頭的格式。做完的移到上面〈已做完，等 user 驗收〉。 -->

No item starts before the user says so in chat. Item numbers, tiers and the order of work: `docs/components-plan.md`. The order is in that file only.

### [next] Connection ports, the two-room light scene, and the joined-rooms walk (items 33 to 35)
**具體細節**：The user wants the player to walk from room to room without end, and judges connections by flow, not by a fixed ratio (`DECISIONS.md`, 2026-11-17). The room file has no ports. The light test has no scene with two rooms in view.
**怎麼做**：Item 33 design, with items 3 and 4: `docs/handoff/room-format-2-items-3-4-33-2026-12-09.md`. Item 34 is a scene for item 2. Item 35 follows item 30.
**會改變什麼**：The room file format (`workbench/js/room.js`), one test scene, one joined set of rooms.
**做後回退代價**：Ports are added keys; remove them and `git revert` the round. No stored data depends on them.

### [next] Small trials for the reasons to keep walking, and the photo purpose
**具體細節**：The user chose four things to test in the workbench: the pull of the next room, the feel of movement in water, sound, and a reward at dead ends and branches. The player's purpose is to find a good view and take a photo (`DECISIONS.md`, 2026-11-17). These trials have no item number in `docs/components-plan.md`; the user did not ask to add them.
**怎麼做**：The blueprint is `docs/handoff/keep-walking-trials-2026-11-17.md`. Each trial has one question that the user answers after a walk. The pull of the next room uses item 35.
**會改變什麼**：Trial rooms and small workbench parts (a sound layer, a photo capture, a water movement preset). The game body stays paused.
**做後回退代價**：`git revert` each trial. Trials are separate rooms and parts.

### [next] Shape components (items 12, 16, 19, tiers A and B)
**具體細節**：Sunken pool, railings, ladder, curved walls, openings, spiral stair, water shaft, props. Each is one object type with a coordinate and parameters.
**怎麼做**：Tier A in builder rounds; tier B after a ChatGPT plan. Item 16 design: `docs/handoff/item-16-wall-paths-2026-12-09.md`. Items 12 and 19 design: `docs/handoff/items-12-19-sunken-pool-water-shaft-2026-12-10.md` (item 12 needs no new type). Evidence: gallery picture, dry and in water, and the collision check. A new component goes into the gallery room first, not into a picture room.
**會改變什麼**：The `OBJECTS` table in `workbench/js/room.js`, geometry and collision.
**做後回退代價**：`git revert` each round; rooms that use a removed type do not load.

### [next] Water: ripple styles, deep tint, caustics, then the final look by the user (items 21 to 24)
**具體細節**：Items 21, 22 and 23 are done (see the done table); item 22 is a mechanism, off by default; over a floor hole (item 17) its depth uses the floor height under the hole, decide with item 4 (more than one water body). Water colour is tint times ambient light, so it follows the light choice. Parked preset sets G, H, K are not committed and not verified. Each effect needs a low-cost form (example from the user: no reflection, but the water still shows change).
**怎麼做**：Then the user tunes with the sidebar (`?panel=1`) and exports a preset.
**會改變什麼**：`workbench/js/kit/water.js`, `workbench/js/params.js`, water presets.
**做後回退代價**：`git revert`; exported presets stay valid only if the parameter keys stay.

### [next] Eye adaptation in the dark (user, 2026-12-10)
**具體細節**：Exposure follows the average brightness of the picture over a few seconds, with a small limit (about one stop): a dark place gets a little brighter, a bright exit glares first. No torch, no flash.
**怎麼做**：After the user has chosen the still darkness from the `dark-test` pictures. Then pictures before and after a few seconds of waiting.
**會改變什麼**：`workbench/js/main.js` (exposure per frame), the light preset.
**做後回退代價**：`git revert`; the preset key defaults to off.

### [next] Player brightness setting for phones (user, 2026-12-10)
**具體細節**：Near-black places can turn fully black on a phone in daylight. A player setting lifts only the darkest part and leaves bright areas alone; off by default.
**怎麼做**：When the game itself restarts (it is paused). Not in the workbench now.
**會改變什麼**：The game's settings and its final picture pass.
**做後回退代價**：Remove the setting.

### [next] Light details, then the rebuild of the pictures (items 25, 29)
**具體細節**：Glowing panels, local lamps, contact shade, fog, exposure and grade; the rest of item 25; then rooms for the 21 pictures made from the components. The user judges each room.
**怎麼做**：After item 2 and the components. Tier B.
**會改變什麼**：`workbench/js/kit/`, `workbench/rooms/`, `workbench/sheets/`.
**做後回退代價**：`git revert` each round.
