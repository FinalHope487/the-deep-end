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

No item starts before the user says so in chat. Item numbers, tiers and the order of work: `docs/components-plan.md`. The order is in that file only.

**[next] 天上方向亮點、主線大字、正式版介面、拱門與分區調色（2026-12-20）**

**具體細節**：截圖中拱頂兩端與圓角牆面錯位，門側像被挖空。現行 `js/shapes.js` 的 `doorwayAxis` 只看四鄰，未核對圓角裁切後的門垛。天上亮點以先前否決的四區旅程生成器（`/?journey=28`）為參照。對照 `workbench/js/journey-gen.js` 的高處引路燈與 B1 門洞上方亮點，只取導引行為，沿用現行連續世界。

**怎麼做**：

1. **天上亮點與路標**。先在旅程版與現版對照進門、轉身及上下樓時的亮點位置、遮擋與可見距離。沿用旅程版高處亮點指向下一段通路，取消遠處引路光團，不另設固定在螢幕上緣的方向提示。保留實體路標、門旁燈與出口發光。亮點與路標共用下一個未訪主線目標，參照 `js/main.js` 的 `currentTarget`，跨樓層先指通往該區的樓梯，換層或抵達後同步更新。四區走完指向出口，抵達後收起。
2. **拱門**。門洞從前口到後口保持同寬、同軸、同一拱形截面。兩端拱面分別與該側牆面齊平，禁止內縮或外凸。左右門垛從地面至拱腳須連續實心，`js/chunkmesh.js` 的圓角切削不得侵入。先檢查整段牆厚、前後立面及側向支撐。無法完整收口時保留原方門通路，不挖側牆或填死通道。
3. **首次進主線**。實際走進新主線區域且樓層相符時，用既有區名在畫面上方中央顯示大字，參照 `index.html` 的 `#toast-zone`。淡入、短暫停留、淡出，不中斷移動。回訪、讀檔和邊界徘徊不重播。第四區大字顯示完再提示出口解鎖，避免兩則互相蓋掉。
4. **正式遊戲**。不建立左側快速跳轉列、收合鈕及快捷鍵說明，不註冊傳送熱鍵、網址跳轉與測試用跳轉入口。工作臺保留快速直達及調參。設定與跳轉分開控制，開設定不會露出跳轉列。
5. **分區材質、水色與燈光**。在工作臺面板選全域預設、一般探索區、地下層或四個主線區中的任一區。以下每個控制項都能分區覆寫，依表面、水域與燈具所在區域套用。逐項先取主線設定，再取所在樓層或一般區設定，最後取全域。未調整時保留原外觀。

   | 順序 | 獨立控制項 | 範圍 |
   |---|---|---|
   | 先做 | 牆面色調（建築共用底色） | 涵蓋所有可見建築表面，包含天花板、牆面、地面、內外角、圓角、柱身與柱腳、拱門、樓梯及補面。保留磚縫與表面細節 |
   | 先做 | 水下材質色調 | 池底與水下池壁預設跟隨建築共用底色，沿用地面磚型，可分區單獨覆寫 |
   | 先做 | 水體顏色 | 沿用水色與深水染色參數，保留深淺過渡、反射及焦散，不改池底材質 |
   | 先做 | 燈光亮度、燈光色調 | 亮度滑桿與色票分開控制，燈體、投光及對應間接光同步，保留陽光與導引識別色 |
   | 後續 | 牆面、地板、天花板分項調色 | 三項可獨立覆寫，未指定或重設的項目跟隨共用底色。柱身、拱門及轉角跟隨所屬表面 |

   色彩提供色票及色碼輸入。沿用即時預覽、Save all 與舊預設，支援單項恢復繼承及整區重設。正式遊戲直接讀取儲存值。共用同一水位的不同區域仍各用自己的水色，跨界時不得整池跳色。

**會改變什麼**：驗收種子 28 及其他有跨樓層路線的種子，桌機與手機各留操作證據。

- 轉向一圈、上下樓、依序及跳序抵達地標、回訪與走到出口。核對亮點、路標、區名與進度一致。遠景無引路光團，亮點與大字不重疊。正式單檔無跳轉列，按數字鍵或帶跳轉參數皆無法傳送，工作臺仍可直達。
- 取截圖同類拱門，從正反面、貼牆斜視、仰視及穿門過程檢查兩端齊平、兩側無洞、無錯層或閃面。測單格、連續門洞、鄰圓角及跨高差案例，通行寬度與碰撞一致。
- 相鄰兩區分別設定不同牆色、水下磚色、水色、燈色與亮度。逐項調整，確認其他參數不變，調暗燈不改燈色，調水色不覆寫池底，調共用底色時逐面檢查天花、牆地、角落、柱腳、拱門與樓梯，沒有漏色或接縫，已覆寫的分項保持原值。跨區回望、重載區塊、Save all 後重開、重設其中一區，核對另一區不受影響、倒影與實景一致。附面板和同機位前後截圖。

**做後回退代價**：導航介面、拱門和調色可分開回退。保留既有預設欄位及存檔含義，回退調色後區域覆寫不再顯示。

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
