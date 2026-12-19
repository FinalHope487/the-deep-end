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

### [next] 工作臺恢復 v1 鏡頭沾水
**具體細節**：在 `/?v1render=` 沿用 `js/main.js` 的 `WetScreen` 和 `js/wettrigger.js`。直接傳入玩家水深、移動與跑步狀態，避免淺水腳步濺水音效誤觸畫面。
**怎麼做**：驗收水深從 0.89 m 到 0.90 m 立即全強度沾水。持續移動每隔 3 至 8 秒隨機再觸發，步行強度 0.6、跑步 0.85。站定或離開深水後停止計時，水滴自然退去（全強度 4 秒）。再次跨過門檻立刻觸發。對照 v1 高低畫質與暫停行為。
**會改變什麼**：只接回鏡頭水滴與折射，保留現有移動、水面和水下材質。
**做後回退代價**：撤回工作臺後製接線，保留 v1 原模組。

### [next] 預設停生成獨立短牆，按元件類型切換顯示
**具體細節**：依 `DECISIONS.md` 2026-12-20。短牆寫入地圖並併入建築網格，隱藏畫面會留下碰撞和缺地。
**怎麼做**：在 `js/regions.js` 的 `placeCleanStructures` 放完柱子後跳過全部 `dashed`、`stubs` 直段與 L 形短牆。工作臺開關變更後以原種子重載。保留主牆、門垛、邊界、柱子與 B1 迷宮。驗收關閉後原址地面連續且可走，開啟後同種子恢復原配置。
**會改變什麼**：在 `workbench/js/v1-render.js` 只對已有獨立網格的物件（如漂浮物、獨立牆貼）即時顯隱。已載入、新載入和重建的區塊都套用設定。與燈共用網格的導向牌維持顯示。
**做後回退代價**：移除工作臺開關並恢復原生成預設，不拆分建築網格。

### [next] 分別調整泳池生成頻率與水面占比，拉長平直池岸
**具體細節**：圖二至四的岸線有短距離連續轉折、狹長地面突入水中、欄杆跟著折返。用較大的連續水面打斷大片乾地，避免靠密集小池增加數量。
**怎麼做**：工作臺提供兩個獨立百分比控制項。與短牆共用「套用並以原種子重載」，保留所有選值，一次套用多項。相同種子與設定重載須重現相同池形。
- **泳池生成頻率**控制 1F 一般區域抽中 `pools` 的機率，原值 45%，先試 60%。固定面積設定調高頻率時，增加有池區域。保留固定地標與特殊房。
- **水面占比**控制已抽中泳池的區域內，池水占可用開放地面的目標比例。固定頻率調高占比時，保留抽中的區域，擴大連續池面。門口、必要通道和樓梯口優先，受限時顯示實際占比，不用碎池湊數。
- 在 `js/regions.js` 合併相近矩形，在 `cleanShoreline` 整平短凸舌、窄凹口和對角接觸，再配置局部樓梯與欄杆。一般直岸兩次轉折間先以至少 4 m 為目標。
**會改變什麼**：用種子 28 及另外兩組固定種子，在相同範圍比較有泳池的區域比例、實際池水面積占開放地面比例（排除薄積水）、每百米岸線轉折數與不足 4 m 的短邊比例。前兩項上升、後兩項下降。從玩家高度確認跨區塊無鋸齒與斷欄，主線可通、深池能上岸。
**做後回退代價**：移除兩個控制項，還原權重、池形與岸線整理步驟，重載後樓梯及欄杆隨原種子重建。

### [next] 分區設定天花板最低高度、最高高度與斷層生成頻率，保留長直高差
**具體細節**：`js/regions.js` 的 `ceilOf` 依區域定高，`ceilT` 沿用 4 m 方格組成的不規則區界。`js/chunkmesh.js` 逐格補高低差立面。種子 28、1F 區塊 -3 至 3 的一般區域，沿兩軸合併兩側高度相同的連續交界，排除外框截斷段及牆格，254 段中有 201 段不超過 4 m。牆柱也會截短可見段，不能把每個短段都算成鋸齒。
**怎麼做**：工作臺沿用全域預設、一般探索區、B1 和四個主線區。各區分別設定「最低高度（m）」「最高高度（m）」「斷層生成頻率（%）」，每項可單獨恢復繼承。與短牆、泳池共用「套用並以原種子重載」，保留所有選值，一次重建。
- 高度從該樓層基準地面起算，避免天花板跟著池底起伏。上下限相同時整區固定高度。若繼承與覆寫合併後下限高於上限，或上限無法容納必要設施淨高，標出衝突分區與原因，保留原場景供調整。
- 頻率控制合格長直交界換高的機率。0% 時區內不產生隨機斷層，100% 時仍須符合淨高、間距和長直條件。相鄰分區高度範圍不重疊時，沿分區交界做必要的平直銜接，另計這類固定高差。
- 優先沿長牆、走廊軸線或大廳邊界整排換高，兩側各保持同一高度。開放空間的斷層先以直走至少 12 m 或完整貫穿較短房間為目標。合併密集平行短帶、孤島和反覆凹凸，轉折收在牆端或房間交界。無法留下完整直段時，局部同高。
**會改變什麼**：跨區塊用世界座標決定同一排高度。讓天窗、燈具、牆柱頂端與設施淨高共用整理後的 `ceilT`，保護樓梯和滑道空間。保留地面、水池及主線配置。相同種子比較開放區短段占比和每百米轉折數，兩者都應下降。沿走廊仰視及大廳斜看，確認保留長直高差、無階梯鋸齒、成團小塊、懸空燈或漏縫。
- 驗收同種子、同設定重載兩次，高度與斷層位置一致。只改一區時，該區高度落在設定範圍，鄰區內部保持原狀。固定有高低差的範圍，在有多段合格交界的地圖比較 0%、50%、100%，確認隨機斷層從零開始，整體隨頻率增加。
**做後回退代價**：移除三項控制並恢復逐區高度，重載同種子後重新計算依賴淨高的設施與燈位。

### [next] 分區控制環境光與天空光，讓窗光照進室內、封閉房間能全黑
**具體細節**：`/?v1render=28` 關閉室內燈及直射陽光後，1F 天窗下 (-42.8, 1.6, -22.8) 與無窗 B1 (-87.5, -2.9, 104.5) 向下取樣。天空光關閉時，環境光 0 和 0.04 的平均 RGB 通道值相同（1F 44、B1 42）。環境光設 0，天空光升至 1，兩處都變亮（106、78）。現有半球光未依窗洞遮蔽，封閉區也吃到天空光。
**怎麼做**：在 `js/region-looks.js` 與 `workbench/js/region-panel.js` 沿用全域、一般區、B1、四個主線區的繼承與儲存機制。新增「環境光」「天空光」兩個獨立亮度滑桿，即時預覽。明設 0 關閉該項，按「繼承」才回到上層。依受光表面所屬區域套用，跨區同框時不隨玩家位置整場跳亮。
- **環境光**（`ambientFloor`）控制暗部補光。讓無窗區也能自行調出牆角、樓梯與池底輪廓。移除 `v1-render.js` 建築與貼圖的 0.04 下限，水面也不留固定底亮。封閉區預設補光為 0，調高後才保留暗部細節。
- **天空光**（`skyStrength`）利用 `workbench/js/v1-sun.js` 已收集的天窗、側窗，參考 `workbench/js/kit/indirect.js` 的遮蔽與反射做法。在區塊載入時估算並快取窗洞可見度與一次漫反射，調亮度時只改倍率。讓窗下地面、對面牆和池水最亮，光沿開放通道逐漸減弱，轉角有柔和反光，隔牆與隔層不漏光。取代無遮蔽的全域半球補光，保留獨立直射陽光與陰影。沿用現有建築，不另挖窗。
- **水面與材質**共用分區受光結果。`v1-water.js` 按水面格套用，避免同水位跨區共用全域亮度。檢查黑池固定色、焦散、遠霧、反射與貼圖，無光時不可自行補亮。
**會改變什麼**：用上述兩個機位固定曝光，分別測 0、低值與高值。環境光從 0 調至 0.04 兩處都應可見差異。單調天空光只影響有採光路徑處，無窗 B1 維持原亮度。關閉室內燈與環境光且無外光時，建築、池底與水面全黑。驗收分區覆寫 0 在儲存重載、跨區折返後仍有效，鄰區不受影響。移動時窗光不閃爍，恢復設定後畫面復原。
**做後回退代價**：撤下分區控制與窗光快取，還原全域半球光和固定底光，封閉室內會再次殘亮。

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
