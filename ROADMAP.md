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

- [next] **池核生成 1／先排探索動線，再定開闊空間**。以下 1–5 依序實作，限 `?v1render=` 的 `cleanTerrain` 路徑。保留預設 v1、特殊房、四地標、出口、既有移動與設定格式。數字是首版設計值，照片只用來判斷構圖。
  - 在 `js/regions.js` 以世界座標和種子選區域用途。先固定門洞、樓梯、地標入口、主線、必要的回程及設施落點，再沿主路留岸，最後放水、柱牆、設施與護欄。跨區入口由兩側共用同一份邊界決定，禁止依區塊載入先後分配。保留現有必通邊和 `keepClear`。
  - 普通區域的 `isBig` 候選率由 40% 試降至 12%。同時調整 `boundaryStyle`，相鄰大廳之間用偏置門洞、轉角或有頂通廊收窄視線。至少隔一段通廊才再開到大廳。保留必要開口，不靠撒柱或短牆填空。選中的大廳容納至少 16×16 m 的連續室內空間，保留一條長 20 m、淨寬 4 m 的視線，可越過水面。放不下就改小型空間。四座 32 m 地標不縮。
  - 驗收實際開闊感。用第 5 項樣本，於普通可站立格中心眼高向八方量至第一道實牆或封閉邊界的距離，上限 32 m，至少六向達 10 m 算開闊。只統計射線範圍完整的樣點。開闊樣點占比相對改前至少減半，並逐座查保留大廳的尺度。另截取窄廊出口前後兩個視角，確認轉角後才看見完整主池。
- [next] **池核生成 2／一座主池配一條有目的的路**。依 `pictures/` 原照排構圖。普通區域首版相對權重為乾燥過渡 25、完整岸池 30（pool13、20）、淹水柱廳 15（pool1、7、8）、長水道 15（pool5、6、19）、跨房水域 10（pool9、10、15）、純淺水 5。淹水不必開闊，長水道可窄而長。先按尺寸和出口篩選可用類型。保留側欄 Pool frequency 與 Water coverage 的控制，前者調選池機率，後者調可用面積內的目標水量。零值與既有快照語意不變。提高覆蓋率只擴同一池，不以新增碎池補足。
  - 改 `buildCleanPoolRects` 與 `cleanShoreline`。按主軸選一個完整矩形，必要時只加一個共邊至少 4 m 的寬翼。單一主水域至少占本區水面的 85%。普通獨立池至少 36 m²、有效寬至少 4 m，避免小面積被切出或多塊矩形相互逼近。長水道與穿門水域可窄至 2 m，須有連續軸線或連通兩室，門兩端水位對齊。柱子可直接入水，不繞柱留乾地。
  - 把使用者截圖中夾在水面間的突出地坪列為反例。每段保留的乾路都能指出兩端用途，連門、樓梯、上下水口、回程捷徑或有獨特視野的觀景台。主路與雙池間步道淨寬至少 2 m，扣除柱、欄杆與設施後仍能通行。既有門檻、梯口及特殊房另驗可達性。禁止無目的乾島、盲端地舌、一格寬水縫和兩池間殘留的細乾帶。以跨區塊完成面的平面圖檢查，連通元件數無法單獨判斷。
  - 修整順序固定。必要通路不足時退岸到足寬。無用途的地帶在同水位且不破壞通路時併入主池，否則拉直岸線或取消小池。無法形成完整池形就留乾。設施與欄杆放完再檢查一次。B1 保留迷宮通行，另查 `ankle` 和分隔牆切碎的積水。封閉展示池不當作可進入的池子。
- [next] **池核生成 3／大片平底與局部連續坡面**。由 `depthOf` 選主池深度，降低初期對緊張度的依賴。普通池優先選 0.9–1.2 m，偏深池 1.2–1.4 m。淺台 0.20–0.38 m，過渡水深 0.60–0.80 m 由坡面經過。2.38 m 的 `DEEP` 只留給已有繞行或安全出路的特殊深池。保留現行涉水速度和視點。
  - 每池最多兩個主要平底高度，平底合計至少占 75% 水域。可選單側漸深、靠一側保留水下走道、中央深池配單側淺台。淺台集中一側，中央深池也不沿四邊逐圈降階。禁止按離岸格數挖同心階梯、逐格抖動高度或把每段水深做成一階。小池放不下坡面時用單一平底，靠不同池子改變深度。
  - 先保留至少 2 m 寬的進出坡和落腳面，再定池形。沿用 `js/regions.js` 的 `addFlatPoolStairs` 與 `js/tiles.js` 的 `RAMP`、`FORM_DEEPER`，相鄰坡格端點齊平，每米高差不超過 0.42 m。水下坡格明確設濕，整池使用樓層共用水面。核對 `js/chunkmesh.js`、`workbench/js/v1-water.js` 與角色碰撞的坡面高度，水面不得裂開或出現逐格立面。入水樓梯只在明確入口局部使用（pool3、16、21）。
  - 每個可下水池至少一條雙向出路，大池優先兩處。坡道失敗先換邊、縮池或改等深可安全進出的池型，再失敗就取消。記錄退回原因，禁止整批默默改成 0.38 m。以角色實走驗證能上岸，任一可進入的水下平台都能回主路。
  - 在 `js/world.js` 的 `roomStart` 移除兩個固定 12 m² 角落池，保留出生點及四向通路，改一側完整池或乾燥前廳。若用乾廳，第一段路仍要能看見或到達主池。修改 `zoneShallowHall`，移除五次隨機填乾地，保留四柱、出水管、八座拱門與環岸。入口一側淺台接一片較深的中央平底，乾平台貼岸。入口與柱腳近看不得露縫。
- [next] **池核生成 4／讓梯子、平台和滑梯接入路線**。在 `js/facilities.js` 的 `addFacilities`、`js/world.js` 的獨立裝飾滑梯分支和 `js/levels.js` 的樓梯房分別檢查。先找有效端點再生成，取消普通區域隨機從天花垂下的純裝飾滑梯。保留有用途的上下層梯、池梯和特殊房機關。
  - 梯子頂端必須接可站立平台，平台還須連到另一條通路、上層入口或看見下方入口看不到的下一段主池或地標。只接一座滑梯的孤塔、沒有出口的池中梯、重複觀景台整組略過，連同底座、護欄缺口和碰撞一起取消。池梯另驗上下水端點。
  - 可乘滑梯從已有高岸、上層走道或側廊出發，落到可離開的下一區或形成可折返捷徑。先驗入口、淨空、落點、出水與步行替代路徑。普通區域同一視線內最多一組，兩個相鄰區域不得重複相同起點類型與落點關係。用固定座標排序解決競爭，放不下就留白。跨種子至少實走兩種不同路線，避免用刪光設施達標。
- [next] **池核生成 5／同種子對照與放行**。以 `tests/unit/v1-clean-regions.test.mjs` 為起點，固定種子 28、1、7、42、123，初始緊張度 0、Pool frequency 60%、Water coverage 65%、Short walls 關。每軸區塊 -5 至 5，僅計普通連續區域，另列 B1、出生房、地標與特殊房。水面以 `visibleWater` 同高四鄰跨區塊合併，面積計全部樣本，連通池排除碰到取樣外框者。
  - 前測水域 68,200 m²，其中 52,832 m² 深度不超過 0.40 m（77.5%）。完整水域 297 座，14 座小於 16 m²。至少 64 m² 的 190 座中，153 座全淺，僅 2 座同時有至少 15% 面積深度 ≤0.40 m 和至少 15% 面積深度 ≥0.85 m。首版目標為淺水占 30–45%，上述大池至少 60% 同時達到兩個深度門檻。扣除第 2 項明列的水道、穿門水域和展示池，普通獨立池小於 36 m² 的數量須為零。另列水域總量、各類型數量與退回原因，防止靠去水達標。
  - 比較正反載入、負座標、區塊接縫、重建、設定極值及緊張度 0／1。驗四地標、出口、八拱門、設施與回程可達，預設 v1 不變。交付同鏡位改前後圖，含出生房、淺水大廳、雙池間道路、坡底側視、跨門水面、窄廊進大廳和滑梯上下站。原截圖沒有座標，另保存能重現同類窄縫的種子、座標與朝向，勿宣稱定位到原景。由 user 實走判斷重複感。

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
