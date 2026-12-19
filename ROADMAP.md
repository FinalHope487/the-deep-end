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

**[next] 隨機標牌與塗鴉只貼平牆，隨牆面一同淡入霧中（2026-12-20）**

**具體細節**：`js/levels.js` 的 `autoSigns` 以牆格選址，可能選到圓柱。`wallRun` 已排除圓柱，但各入口仍需核對完整貼圖範圍。`js/chunkmesh.js` 的 `signQuad` 向外偏移 1.5 cm，與燈具共用網格。`workbench/js/v1-render.js` 對牆套用 `applyRoomFog`，標牌所在的燈具材質未套用同一層霧。

**怎麼做**：一般、上層及大型隨機貼圖共用平面檢查。依實際牆面裁切後的範圍扣除圓角、拱洞與空隙。整張矩形須在連續同向的共面牆上，排除圓柱、弧面、跨角及懸空。放不下就換候選，無合格面就略過，不改牆。沿用圖集，將隨機貼圖與發光燈具分開繪製，貼齊牆面並用深度偏移防閃爍，保留深度測試與正面遮擋。同步牆面的受光、動態霧色、距離衰減及區塊卸載，不另設固定顯示距離。

**會改變什麼**：驗收直牆、圓柱、短牆圓角、拱門及跨格大圖。貼牆斜看無縫、無閃爍，繞到背面不可見。從遠處走近，字圖不能早於牆面浮現。切換地上、地下及水面倒影重驗，保留燈具、出口與導航功能。
**做後回退代價**：可分別回退選址與繪製，恢復原有貼圖位置和遠距顯示，無須變更建築資料。

**[next] 高處滑水道增加直降造型，優先處理無入口展示管（2026-12-20）**

**具體細節**：`js/levels.js` 的 `decoSlide` 固定半徑 1.25 m、繞 1.6 圈，隨機改方向仍是同一輪廓。可滑的 `tryAddSlide` 另選直線、單彎或螺旋。兩類都增加直線走向，讓人在池畔從側面也能認出不同款式。入口是否可用維持原狀。

**怎麼做**：先讓世界照原流程選址、放好設施，再替既有滑道試配新路徑。沿用圓管、管徑、配色與 `pts` 介面。俯視走向和側視坡度分開決定，直線款全程維持同一水平朝向。每段平滑接合，全程不爬升，末端水平出管。

| 側視款式 | 從上往下的輪廓 | 適用空間 |
|---|---|---|
| 直落短嘴 | 高處近直落，僅底部轉平，出口短 | 展示優先，窄高空間 |
| 斜撐直管 | 斜跨空地，長直段佔主體，兩端緩接 | 低天花展示管、可滑直道 |
| 上急下緩 | 前段吃掉大半落差，下段貼近水面或地面滑出 | 有足夠出口淨空的兩類滑道 |
| 懸挑末降 | 高處先水平伸出，再集中下降，底端轉平 | 高處有淨空且下方無通道衝突 |
| 雙段落差 | 陡降、短緩坡、再陡降，側面呈兩級台階 | 高差足夠的展示管或長直道 |
| 三段緩急坡 | 三段坡度交替，俯視仍是一條直線 | 既有長距離可滑直道，短場地不硬塞 |

- **無入口展示管**：沿用 `js/world.js` 既有 5×5 m 乾地與避塔條件，優先在軸向或對角線內試配前五款。依當地天花高度決定可見落差，上端貼合實心天花，避開天窗，下端留在原空地。保留 `entry: null`、`land: null`，不新增平台、樓梯、開洞或水池。先試 85% 直向、10% 單彎、5% 螺旋。
- **可滑管**：涵蓋樓梯房、地標、塔台與並排管。鎖定入口位置、方向、欄杆缺口、出管方向與淺水落點。優先替原直道換坡型，只有起終點共線且朝向相容才能拉直彎道。保留塔台禁螺旋限制。相容時先試 75% 直向、15% 單彎、10% 螺旋。保留現行滑行速度，驗證視線不穿管。兩組比例皆為候選權重，另統計實際放置結果。
- **建築隔離**：用世界種子、地點及滑道序號獨立抽款，不額外消耗建築亂數。用同一座標系檢查管徑外緣、轉彎半徑、自交、鄰管、牆柱、樓板及頭部淨空。可滑管先保持 `tubeBlocks` 低空占格不變。展示管在設施之後放置，保留放置前的阻擋格，只疊加新管占格，確認原通路仍連通才採用。逐款試配，全部不合才保留原管。
- **管身完整性**：`js/chunkmesh.js` 的 `buildTube` 以水平切線建立截面，完全垂直會使截面退化。首版保留微小水平前進量，限制最小彎曲半徑大於管半徑，按曲率加密取樣。逐環檢查無縮管、翻面、裂隙或零長段。

**會改變什麼**：只換滑道輪廓。以種子 28 加固定多種子樣本比對改前後牆柱、池岸、天花、樓板、塔台、出入口與通行。分兩類列出候選、成功、回退數及原因。展示管實際直向須過半，至少看得到三種直向側影。可滑管逐條試入口、全程與落水後離開，展示管不得觸發滑行。交付同機位側視及俯視截圖。
**做後回退代價**：停用路徑替換即可回到原輪廓。若另改占格策略，須連同碰撞一起回退，重驗相同種子的通路。

**[next] `/?v1render=28` 柱牆避讓、短牆破面、池底與岸邊柱腳（2026-12-20）**

**具體細節**：接續 `18b8753` 的驗收。圖號依本次四張截圖，圖 3 為 1F 連續探索區。以下為原始碼對照，尚未逐點重現。

- 圖 1、4｜圓柱緊貼短牆，牆腳與池岸形成尖角、窄縫。現行 `js/regions.js:419–454` 逐格寫入柱、隔牆、區域邊界，後寫的格子可切斷先前的物件。
- 圖 2、4｜池底與水下池壁的藍色小馬賽克改用地面同款磁磚，沿用地面底色、磚距、填縫與色差。保留水體染色、深淺過渡、反射與焦散。查 `workbench/js/v1-render.js` 的 `resolveV1Finishes`，池底與水下立面共用 `SURF_POOL`，須保留水下效果所需的分類。
- 圖 1、3｜分別查短牆圓角底部的三角形異色和窄道盡頭牆頂的藍灰矩形。核對 `js/chunkmesh.js` 的 `roundC`、牆面頂高、天花高差補面及 `bandTop`。從兩側檢查有無漏面、背面剔除或材質斷層，不能只靠移走相鄰柱子驗收。
- 圖 4｜柱腳只有一側鄰水，水面卻向岸上多伸一格。`workbench/js/v1-water.js:193–215` 在 `cnt > 0` 時補整格水，`js/chunkmesh.js:281–293` 的 `cylFloorInfo` 又取鄰格最低地板。讓柱底與水面共用放柱前的池岸判定。岸上柱不延伸水面，池中柱不留方洞。驗收零至四側鄰水，包含兩側相鄰、兩側相對與跨區塊案例。

**怎麼做**：採方案 B。先保留主牆、區域邊界、門口、必要通道與池岸，再依序放柱列及獨立短牆。以整根柱、整段直牆或整個 L 型牆判定，衝突就捨棄整件，禁止截短或留下單格殘牆。獨立物件彼此及與主牆、門口之間先試留 2 m 淨空，同組柱廊與牆體內部沿用原間距。短牆不跨乾濕邊界。用世界座標、種子與固定優先序處理跨區塊衝突，正反載入順序應產生相同布局。

**會改變什麼**：限新版連續世界。比對同種子柱牆密度、通道可達性、岸線及碰撞，保留預設 v1 與特殊房既有布局。
**做後回退代價**：生成規則回退會改變同種子柱牆位置。材質可獨立回退，柱腳地板與水面判定須同步回退以免再露底。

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
