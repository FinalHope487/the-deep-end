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

見 [`ROADMAP/review.md`](ROADMAP/review.md)。

## 待辦項目

<!-- 條目照本檔開頭的格式。做完的移到 `ROADMAP/review.md`。 -->

- [next] **最高優先／消除站位引起的光影跳變**。以工作區 2026-12-20 的 `?v1render=28&shot=1`，`__v1render.jumpTo('zone1')`、`__wb.still(2)`，依序 `teleport(x,-91.5,0,0)`，x 取 7.5、7.6、7.5。Chromium 實測四盞亮燈之一的水平座標從 (4,-99.5) 換成 (11,-99.5) 再換回。已證實換燈，對畫面亮差的貢獻待隔離。查 `workbench/js/v1-render.js` 的 `updatePointLights` 距離排序硬取四盞、跨牆選燈和跨塊重複燈。以世界座標去重，先判遮蔽，再按貢獻平滑交接，保留手機燈數預算。勿讓移動使整面牆突然換色。
  - 固定時間、曝光、朝向和同一塊牆面取樣，依次隔離即時燈、日照、反射、霧。另查 `workbench/js/v1-sun.js` 的 8 m 陰影重定位、光場原點取整、天窗與側窗候選截斷，及 16 m 區塊載入、換層。記錄燈座標、強度、遮蔽、霧距與同一世界點亮度。慢走、快速折返、停留、反向載入都要測，排除水面視角反光。交付前後亮度曲線和同鏡位對照，換燈或重定位幀不應出現孤立亮度尖峰，折返穩定後恢復原值。
- [next] **接回 v1 的區域及時間氛圍**。先追 `js/main.js` 的 fogK、megaK、caustics.amount 和 `js/atmosphere.js` 的 Atmosphere.update。舊版以 min(1,max(已訪地標數/4,遊玩秒數/1500)) 驅動漸暗、冷色、燈光、水、陽光與焦散，B1 和巨大房平滑改霧距。核對 `js/chunkmesh.js` 的 ZONE_TINT、B1_DIM 與歷史版本，尚未證實每個地標另有全域調色，先找原接線再移植。
  - 新版 updateAtmosphere 已算 T，但按當前區塊直接換霧距（普通 54−18T、巨大房 40、B1 30、黑池 36）。沿用單一 T 和原版緩動，按實際樓層與入口平滑混合，將全域倍率同步送進牆地、物件、燈、太陽、反射水與焦散。避免重複套分區色、覆寫手調或重建整區。保留黑霧與顯式零值，舊閃燈獨立驗證。測 0、12.5、25 分鐘與 0–4 地標、暫停恢復、跨門折返，區分永久進度與可逆區域效果。
- [next] **四主線房接縫複查**。seed 28 先修 `js/world.js` 的 zoneShallowHall。z=-80，x=12→13，實測 visibleWater 由 -0.02 降到 -0.62 m。深側 h=-1 的 SHALLOW 缺 FORM_DEEPER。核對 `js/tiles.js`、水面網格和角色涉水高度，坡兩端與跨塊水面須齊平，深側實深 0.98 m，保留柱腳、拱門與出水管。另三處為抽查線索，逐處走查後才判缺陷。階梯池 (106.5,-181.5) 查梯腳水面過亮及上下層遮光，管道廊 (52.5,-331.5) 查鐵欄與實牆兩側漏光、轉角通路，黑池 (195.5,-284.5) 查平台接岸、暗門與 B1 霧距切換。驗四房可進出折返。
- [next] **英文設定內快速套用材質候選**。實測 /presets.json 已列四款。沿用 `workbench/js/panel.js` 的 setOptions、pick 和現有材質選單，在 Presets → Material 標出 Split Pool & Wall（split-pool-wall）、Original（tilevar-demo）、Aqua Mosaic（aqua-mosaic）、Cream（pool20-cream）。保留其他選項。只切材質，即時預覽且顯示目前選擇。確認分區覆寫提示、重設、Set as default 後重開與網址 material 覆寫。預覽不得自動存檔或改光線。

No item starts before the user says so in chat. Item numbers, tiers and the order of work: `docs/components-plan.md`. The order is in that file only.

- [next] **池核生成後續收斂（殘餘小池 27 座）**。2026-12-20 已完成「池核生成 1–5」首版（5 種子 `-5..5` 區塊實測：淺水占比 `77.5% → 35.6%`、大池雙深度占比 `1.1% → 76.6%`、開闊樣點 `66.1% → 20.7%`、純淺大池 `153 → 29`、缺坡壓淺 `7`、`roomStart` 已移除角落池、`zoneShallowHall` 已改單側淺台＋2 m 坡道＋中央平底＋貼岸平台、`v1render` 已關閉裝飾滑梯並限制孤塔，預設 v1 與 `v1-clean-regions.test.mjs` 6/6 全綠）。另仍測得跨 5 種子共 27 座非水道 `<36 m²` 連通水域（含封閉展示池與邊界截斷水域，如 seed 28 共 5 座），待下一輪細分封閉展示池與可進入小池並補齊雙視角截圖驗收。

- [next] **池核探索動線（音效部分待解凍）**。可直達、可折返的試走房間與預設已建於 `workbench/rooms/poolcore-route.room.json`、`workbench/sheets/poolcore-route.json`（`route-check.mjs` 通過，含 `entry`／`reveal`／`overlook` 三站位截圖）。待音效整合解凍後，在同一路線補上「水聲先於水面出現、進入大廳改變回音、折返還原」。
- [next] **圓柱旁破圖（待補重現視角）**。2026-12-20 已於 seed 28 查驗 `FORM_CYL` 淹水高差柱 `(38, -53)`、靠岸高差柱 `(-29, -18)` 與鄰近高差點柱 `(-57, -94)` 的四模式畫面（原畫面／關反射／隱水面／純幾何），未重現破洞或水面越岸（`item5` 闇場圖左柱下方黑三角實為圓角實牆轉角底面採樣 `tSkyField` 實牆格 `0`，開燈與純幾何均完整）。保留未結案，不憑猜測改地坪，待 user 提供實際出錯座標與視角。

### [next] `/?journey=` 仿造 v1 的補修工作暫擱（2026-12-19）
**具體細節**：2026-12-19 user 決策改為直接以根 `js/world.js` 最新連續區域 v1 生成器（opt-in 去除碎地形與 `scatter` 亂柱）套用工作臺現版渲染製作 `/?v1render=28`；原 `/?journey=` 仿造 v1 的補修不再推進，入口與程式暫保留對照。
**怎麼做**：維持 `/?journey=` 現狀不修改，待 user 驗收 `/?v1render=28` 後決定是否清理或留存對照。
**會改變什麼**：無程式碼變動；僅避免在舊路線投入重工。
**做後回退代價**：若要重啟 `/?journey=` 補修，直接自現有 `workbench/js/journey-*.js` 繼續開發即可，無遺失。

### [next] 還原房間的池子掉進去爬不出來（2026-12-15）
**具體細節**：`pool20`、`pool5`、`pool1`（舊房）的池底比走道低 1.2–1.35 m，超過 `mid` 的跨步高度 0.35 m；原圖只有池梯（`ladder` 不能爬）或沒有出水口，`node workbench/route-check.mjs pool20` 報 NO WAY BACK。單看畫面不影響，接進 `?world=` 就會卡住。
**怎麼做**：二選一，user 決定：讓池梯可以爬（新功能），或在畫面外加出水階梯（每間房各改）。
**會改變什麼**：前者改移動與 `ladder`；後者只改房間檔。
**做後回退代價**：前者 `git revert` 該 commit，房間檔不用改；後者回退各房間檔。

### [next] 陽光光斑邊緣精算成平整多邊形（user，2026-12-13）
**具體細節**：陽光穿過天窗、門窗的光斑，邊緣原本是陰影圖的格子階梯。user 要邊緣平整的多邊形。天花板開口、光井、所有窗、壁龕、`=` 開口、port、門洞、拱門，以及方柱和道具的影子都已做（2026-12-13，`workbench/js/kit/sun-mask.js`）；剩 user 驗收、不符條件而退回陰影圖的開口，和圓柱、欄杆、樓梯、牆路徑等物體的影子（順序見設計文件〈第四步〉）。
**怎麼做**：見 `docs/handoff/exact-sun-patches-2026-12-13.md`。
**會改變什麼**：有陽光的房間，光斑邊緣變直；柱子、欄杆等物體的影子不變。
**做後回退代價**：`git revert`。

### [next] 無限世界（`?world=`）的已知缺口（user，2026-12-14）
**具體細節**：每次換一組房間要在背景重算光：PC 上方法 1 約 13–16 秒、方法 2 約 13–25 秒（超過上限的組改用 low）；走得快會先走到還是舊光照的房間。方法 1 換房時著色器重新編譯，畫面停約 1 秒；方法 2 停 0.1–0.4 秒。房間不旋轉、不鏡像，變化少；每個種子平均只有 0.6 個環路。`route-outlook` 東側有房間時，它的東窗會被封起來。手機沒量。
**怎麼做**：每間房的光照依「房間＋相鄰房」快取，只重算有變的房；換房前先預編譯著色器；預做房間加鏡像版本。
**會改變什麼**：換房更快、停頓更短、路線更多樣；只影響 `?world=` 頁。
**做後回退代價**：`git revert`；快取若存進檔案，要另外刪。

### [next] 靜態分析補強
**具體細節**：步驟 1–6 與型別檢查試驗已做完。剩下是否逐檔導入型別檢查，以及架構依賴邊界。
**怎麼做**：見 [分級交接計畫](docs/plans/2026-12-13-static-analysis.md)〈結果〉。型別檢查的導入要 user 決定；依賴邊界要 user 確認契約。
**會改變什麼**：視 user 決定。
**做後回退代價**：移除對應的工具或檢查。

### [next] 工作臺測試改驗渲染結果，盤點重複的房間處理成本
**具體細節**：2026-12-13 取樣（檔案拆分前）：`workbench/feel-check.mjs` 整支 425 秒，其中間接光求解（`buildLocalIndirect`）380 秒；房間解析不到 1 秒，不做解析結果共用。同樣的 15 個求解呼叫點，另一次取樣只用 165 秒，所以秒數受同機其他工作影響，不能當比較基準。fog、caustics、gloss、layer views、corner shade 的字串斷言驗 GLSL 語意，Node 沒有 GPU，沒有等價替代，保留。未補的覆蓋缺口（退場任務不補測，要補另案）：gloss 矩形陣列內容、corner shade 綁定的 uniform。這兩項的寫法在提交 `3218f40`。
**怎麼做**：下一個降本目標是重複的間接光求解，先盤點哪些呼叫的房間、燈與參數完全相同。依 `docs/test-retirement.md` 比較同一改動前後的實跑量與耗時，量基準時不要同時跑其他工作。要退掉剩下的字串斷言，先證明真實渲染檢查能抓到同一故障。
**會改變什麼**：用到間接光求解的案例與整支的耗時。真實渲染若需另開入口，計入整體成本。
**做後回退代價**：還原對應檢查。

### [next] Small trials for the reasons to keep walking, and the photo purpose
立體試走若進入正式製作，整理 `workbench/js/trials/weave-v2.js` 開闊組轉角處共面的樓板、低頂與牆體相交處的多餘面，並讓 `workbench/js/weave-plans.js` 的低頂陰影避開實牆，以減少重複繪製與牆色偏差。

讓 `workbench/rooms.html` 的立體試走按數字排序並沿用 `workbench/courts.html` 的分區，避免第 10 間排在第 2 間前面。
**具體細節**：The user chose four things to test in the workbench: the pull of the next room, the feel of movement in water, sound, and a reward at dead ends and branches. The player's purpose is to find a good view and take a photo (`DECISIONS.md`, 2026-11-17). These trials have no item number in `docs/components-plan.md`; the user did not ask to add them.
**怎麼做**：The blueprint is `docs/handoff/keep-walking-trials-2026-11-17.md`. Each trial has one question that the user answers after a walk. The pull of the next room uses item 35.
**會改變什麼**：Trial rooms and small workbench parts (a sound layer, a photo capture, a water movement preset). The game body stays paused.
**做後回退代價**：`git revert` each trial. Trials are separate rooms and parts.

### [next] Water: ripple styles, deep tint, caustics, then the final look by the user (items 21 to 24)
**具體細節**：Items 21, 22 and 23 are done (see the done table); item 22 is a mechanism, off by default; over a floor hole (item 17) its depth uses the floor height under the hole, decide with item 4 (more than one water body). Water colour is tint times ambient light, so it follows the light choice. Parked preset sets G, H, K (`workbench/sheets/m1-pool15-g*`, `-k*`) are committed (2026-12-13); they render without errors, the look is not judged. Each effect needs a low-cost form (example from the user: no reflection, but the water still shows change).
**怎麼做**：Then the user tunes with the sidebar (`?panel=1`) and saves with "save all" (written back into the preset file; "saved looks" manages the files).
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
**怎麼做**：After item 2 and the components. Tier B. Item 25 designs: `docs/handoff/item-25a-glow-objects-2026-12-10.md` (built), `docs/handoff/item-25b-lamp-light-2026-12-11.md` (built). Item 29 (rebuild of the 21 pictures): `docs/plans/2026-12-15-picture-rebuild.md`.
**會改變什麼**：`workbench/js/kit/`, `workbench/rooms/`, `workbench/sheets/`.
**做後回退代價**：`git revert` each round.
