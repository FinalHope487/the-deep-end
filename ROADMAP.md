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

- [next] **工作臺啟動預設**。在 `/?v1render=28&panel=1` 加入英文 `Set as default`，確認後由 `workbench/serve.mjs` 依現有本機寫入限制儲存當前生效值。包含五組 preset 的 ID 與值、分區覆寫、已套用的生成設定、物件顯隱和水滴折射。排除種子、位置、進度、暫停與診斷。保留原有分項儲存和自動儲存，不讓它們悄悄改寫已指定的整組預設。
  - 在 `workbench/js/v1-render.js` 建立世界前載入。無指定預設時沿用舊流程。有指定時以快照為底，網址指定的 preset 僅替換該組，分區依 `js/region-looks.js` 繼承。保留顯式零值，勿再把已存的 `ambientFloor` 歸零。驗證失敗時指出欄位，寫入失敗保留上次有效檔，讀取失敗顯示警告並回退。
  - 用新瀏覽器開 `/?v1render=28`，逐欄比對實際生效值。至少覆蓋全域環境光 0.12、地下層天空光 0、關閉漂浮物、改泳池頻率與一次網址覆寫後還原。另驗證 Movement 的非預設速度確實反映到玩家位移，僅載入 `feel` 物件不算通過。移動接線須遵守 `STATE.md` 的暫停範圍。
- [next] **正式版繼承預設**。待工作臺啟動預設完成、`STATE.md` 允許單檔整合後，在 `tools/build.mjs` 內嵌同一份通過驗證的快照，正式入口在首次建世界前使用相同解析邏輯。不得依賴側欄、伺服器或先前的瀏覽器儲存。用獨立 `--out` 建置，斷網以全新瀏覽器開啟單檔，重跑工作臺的生效值比對。再驗無快照的舊建置、既有存檔續玩及損壞快照的明確報錯。
- [next] **關燈後的導引牌**。以 seed 28 起點右牆、`lampGain=0`、`ambientFloor=0.12` 重現黑塊。在 `js/chunkmesh.js` 將導引牌從燈窗調色路徑分開，於 `workbench/js/v1-render.js` 套用環境受光和遠霧。保留箭頭、底色與文字對比。關閉一般牆貼仍保留導引牌，沒有任何入射光時不自發光。固定鏡位驗證開燈、關燈、全暗、復亮和重載，不得重現黑底方塊或重複牌面。
- [next] **阻止天空光穿牆**。先處理現有開口，不依賴新增側窗。在 `workbench/js/v1-sun.js` 將 `v1OuterSkyAmount` 的距離衰減限制到開口可達處，牆面、道具與水面共用遮蔽結果。關閉燈、環境光與直射光，只切換天空光。並排測同距離的開放格、隔牆密室和隔層密室，只有開放格增亮。開門後門內可受光，重新封閉、跨區卸載再返回不得殘留亮斑。
- [next] **側窗直射**。先在工作臺做一處可直達的高低屋頂交界，沿用 `gatherOpenings` 與現有窗洞投影。只在朝陽、窗外高於鄰房屋頂且通往天空的位置開窗。保留窗下實牆與碰撞。固定視角對照朝陽、背陽、窗外有牆與關閉太陽四種情況，僅朝陽且無遮擋時產生窗形直射光斑。若必須重建世界拓撲才能滿足淨空，交回阻礙與反例，勿批量開窗或用燈泡模擬。
- [next] **日照反射與減燈**。接續天空光遮蔽，用現有天窗即可驗證。從直射光落點沿通行格傳遞一次衰減反射，封閉樓板與實牆截斷。以同一房間固定曝光、關閉燈與天空光，切換反射後比較非直射牆面、天花板、水面與隔壁密室。前三處應增亮，密室不變。只在通過的試驗房減少日間燈具，對照前後燈面數、啟用點光源數、同路線幀時間與暗區可讀性。保留無窗房照明，不全域調低亮度。
- [next] **分開牆面與池底材質**。在 `resolveV1Finishes` 讓牆、地板與池底能分別使用磚尺寸、填縫和顏色，缺值沿用舊外觀。新增可切換的比較預設，牆用低對比大磚、池底用較細磚，水位線沿實際水面高度連續銜接，乾牆不畫。固定 seed 28 普通池區和淺水大廳的鏡位、光源與曝光，交付新舊對照。驗證改牆不改地坪、乾濕邊界與跨區接縫。保留現有預設供使用者挑選。
- [next] **池核探索動線**。在工作臺以既有元件組一段可直達、可折返的試走，不改主線地標與世界種子。從低廊只見轉角牆上的水光，越過轉角才看見挑高淺池，沿階梯抵達能回望入口的高台。依序交付三個站位的截圖與第一人稱往返紀錄，關閉導引仍能走通，無卡牆或單向落差。音效整合解凍後，在同一路線讓水聲先於水面出現，進入大廳後改變回音，折返時還原。
- [next] **圓柱旁破圖**。先建立可重播案例。從 seed 28 普通池區篩出 `FORM_CYL` 靠岸、高差及跨區的柱腳，記錄種子、世界座標、樓層、朝向與俯仰。用相同鏡位比較原畫面、關反射、隱藏水面及純幾何。若缺口仍在，核對 `js/chunkmesh.js` 的 `cylFloorInfo`、補面與 `shaft` 邊界。若只在水面或反射存在，追查 `workbench/js/v1-water.js`。
  - 重現後先留失敗案例，再修已證實的分支。原鏡位及繞柱一周無穿洞、閃爍或水面越岸，乾柱與水中柱均須通過。未重現時交回已查座標和截圖，向使用者索取出錯視角，保留未結案，不憑猜測改地坪。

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
