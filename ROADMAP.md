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

**具體細節**：截圖中拱頂兩端與圓角牆面錯位，門側像被挖空。現行 `js/shapes.js` 的 `doorwayAxis` 只看四鄰，未核對圓角裁切後的門垛。根目錄 `js/main.js` 的 `updateGuide` 與 `workbench/js/v1-render.js` 都用遠處光暈，尚未定位可沿用的天上亮點。以下按需求描述設計。

**怎麼做**：

1. **天上亮點與路標**。在視野上方天空方向顯示一顆小亮點，隨玩家轉向水平移動，正對目標時靠上居中，目標在視野外時靠側邊提示。俯仰或進入室內仍能辨向。移除遠處引路光團，亮點不照亮場景、不在水面形成假光斑。保留實體路標、門旁燈和出口本身的發光。亮點與路標共用下一個未訪主線目標，參照 `js/main.js` 的 `currentTarget`，跨樓層先指通往該區的樓梯，換層或抵達後同步更新。四區走完指向出口，抵達後收起。
2. **拱門**。門洞從前口到後口保持同寬、同軸、同一拱形截面。兩端拱面分別與該側牆面齊平，禁止內縮或外凸。左右門垛從地面至拱腳須連續實心，`js/chunkmesh.js` 的圓角切削不得侵入。先檢查整段牆厚、前後立面及側向支撐。無法完整收口時保留原方門通路，不挖側牆或填死通道。
3. **首次進主線**。實際走進新主線區域且樓層相符時，用既有區名在畫面上方中央顯示大字，參照 `index.html` 的 `#toast-zone`。淡入、短暫停留、淡出，不中斷移動。回訪、讀檔和邊界徘徊不重播。第四區大字顯示完再提示出口解鎖，避免兩則互相蓋掉。
4. **正式遊戲**。不建立左側快速跳轉列、收合鈕及快捷鍵說明，不註冊傳送熱鍵、網址跳轉與測試用跳轉入口。工作臺保留快速直達及調參。設定與跳轉分開控制，開設定不會露出跳轉列。
5. **分區調色**。在既有工作臺設定面板加入區域選單，至少包含全域、一般探索區、地下層及四個主線區各自的設定。每區都有獨立的「材質色調」與「燈光色調」色票及色碼輸入，可即時預覽、單項恢復繼承、整區重設及沿用現有 Save all 儲存。材質控制牆、地、天花與池底，保留磚縫及表面細節。燈光控制燈體、投光與對應間接光，亮度另計，保留陽光、導航亮點與路標的識別色。用同一份區域設定取代散落的 `zoneAtmosphere` 與硬編碼燈色。依表面和燈具所在區域套用，主線優先於樓層，再回退到全域。未設定時沿用原外觀，舊預設仍可讀。正式遊戲讀取保存值，無須載入工作臺。

**會改變什麼**：驗收種子 28 及其他有跨樓層路線的種子，桌機與手機各留操作證據。

- 轉向一圈、上下樓、依序及跳序抵達地標、回訪與走到出口。核對亮點、路標、區名與進度一致。遠景無引路光團，亮點與大字不重疊。正式單檔無跳轉列，按數字鍵或帶跳轉參數皆無法傳送，工作臺仍可直達。
- 取截圖同類拱門，從正反面、貼牆斜視、仰視及穿門過程檢查兩端齊平、兩側無洞、無錯層或閃面。測單格、連續門洞、鄰圓角及跨高差案例，通行寬度與碰撞一致。
- 相鄰兩區分別設冷暖材質及相反燈色，逐項切換、跨區回望、重載區塊、存檔重開、重設其中一區。核對兩項可分開調、其他區不被覆寫，水面倒影與實景一致。附面板和同機位前後截圖。

**做後回退代價**：導航介面、拱門和調色可分開回退。保留既有預設欄位及存檔含義，回退調色後區域覆寫不再顯示。

**[next] 連續探索區留出遠景、整理池岸與上下水動線，陽光沿用新版工作臺（2026-12-20）**

**具體細節**：圖 1 的乾地凸進池中，柱牆與欄杆擋住遠景。圖 2 的兩片水只在對角相接，欄杆在空處中止。以下是 `/?v1render=28` 的設計與驗收，截圖位置尚未實機重現。數字是首輪試調值。

**怎麼做**：

1. **偶爾幾根柱，視線能穿過大廳。** `js/regions.js` 的 `placeCleanStructures` 已留 2 m 淨空，但邊界柱列另按每 2 m 一根生成。保留避讓，普通柱陣、獨立短牆、邊界柱列與柱池共用密度限制。先用世界座標下滑動的 16×16 m 範圍試算，普通區多數範圍留空，其餘至多 2 根獨立柱和 1 段短牆，短牆按整件取捨。柱池只保留少量成對或三根一組的柱子，避免多排重疊。從門口、樓梯與主要池岸朝下一個出口留出視線，跨區塊也計入相鄰物件。保留承重外觀所需的主牆、必要分隔及手工地標。
2. **縮短大片連續乾地，保持池形完整。** 先找主要步道以外最大空白地面，優先平移或拉長附近矩形池，仍過空才試一座完整淺池。保留乾地通路與停留平台，不設水面比例下限，不靠加柱或碎水窪填空。矩形池經區域邊界、保留通路和設施裁切後再檢查最終岸線。遇到 2×2 格乾濕交錯、單格凸舌或狹縫，優先拉齊整段直岸。能合池就留有寬度的水道，必須分池就用連續乾岸隔開。動到必要通路時退縮或重選池位，禁止只靠對角接觸。跨區塊及濕地、淺池交界同查。
3. **不能直接往返的池只在幾處設樓梯。** `js/regions.js` 現用離岸距離 `dW` 每圈下降 `POOL_STEP`。改以平整池底和直立池壁為主。依實際雙向通行判定，包含上跨 0.45 m、下跨 0.7 m、欄杆及落腳空間。可直接往返的淺岸不加階。高差池先選 2 處相隔的直岸，大池依繞行距離增至 3–4 處。優先對齊主通道、門口與池畔平台，避開角落、柱腳及滑道落點。每處先試寬 2 m，沿單一方向下到可站立池底，頂底各留平臺，其餘岸線不繞階。放不下就調池位或減淺，禁止留下只進不出的水區。沿用既有樓梯幾何與通行規則，同步水面、柱底和碰撞。
4. **欄杆隨最終岸線收口。** `js/regions.js` 預選小池缺口時用的是候選柱牆，`js/levels.js` 的 `autoRails` 另按高差補欄。`js/chunkmesh.js` 每段只畫起點立柱，末段可能沒有支撐。按完成後的池岸與樓梯統一列出合法開口，沿世界座標串接欄段。樓梯口按淨寬留空，保留既有通道、梯口與設施出入口。每個自由端補端柱或接實牆，轉角共柱，區塊接縫不漏段、不重疊。碰撞與可見欄杆共用同一組邊。
5. **陽光沿用新版渲染器。** 依 `workbench/js/main.js` 的 `addSun`、`createSunMask` 與陰影流程，將既有天窗、外牆開口與遮擋物轉成工作臺需要的資料。沿用同一方向、色溫、強度、開口邊緣模式及陰影設定。讓 `v1-render.js`、`v1-water.js`、池底與牆地共用日照判定。新版路徑停用重複的頂點亮斑、假光束及獨立方向光，保留室內燈與間接光。跨區塊載入或切換光照設定時更新遮擋，避免漏光和陰影跳動。

**會改變什麼**：只調新版連續探索區與新版日照，保留預設 v1。驗收分三組：

- 種子 28 加固定多種子，從相同入口與池岸拍改前後對照。記錄近景可見柱牆數、最長連續空白乾地及俯視池形。確認視野更開闊、長空地縮短，無對角接池、凸舌或碎池，主路仍可走通。
- 逐池檢查合法開口與端柱。實走每處樓梯上下水、由池內各可站立區回岸。驗證短邊、角落、跨區塊、不同載入順序及只能下不能上的高差。無整圈階梯、懸空欄杆或隱形碰撞。
- 以新版工作臺同設定對照天窗、側窗、無窗室、柱影跨池及跨區塊視角。核對光斑方向與邊緣、遮擋、水面高光、池底明暗。關閉陽光後無殘留直射亮斑，室內燈仍正常。附同機位截圖及移動時的陰影穩定性檢查。

**做後回退代價**：稀疏化與陽光可各自回退。池形、階梯、欄杆及碰撞須一起回退，再驗同種子通行與落水點。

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
