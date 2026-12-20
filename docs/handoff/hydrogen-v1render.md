# 給 Gemini Hydrogen 的工作臺任務

先讀 STATE.md、git status -sb 和 git diff。另讀未追蹤的 js/reference-room.js，git diff 不會顯示它。保留已有修改，禁止整檔回退。使用現有工具，不另開代理、不安裝套件、不推送。先按 docs/procedures/verification.md 對實檔跑聚焦 lint，再執行驗證。

介面任務已撤回，改由 ROADMAP.md〈待辦項目〉記錄 v1 介面需求。不要改介面或設定。

## 先接手 pool15 原房 PoC（未驗收）

使用者要求節省額度，只接已做好的房間，不重做。這輪停在本機工作區，須從同一目錄接手。不要從遠端覆蓋現場。先完成這一間，後面的空池盤點暫緩。

- 直接讀 `workbench/rooms/pool15.room.json`，對照 `pictures/pool15.jpg` 及原工作臺 `/?sheet=m1-pool15-e5&camera=main`。不要重寫房檔、換成 pool15-rebuild、另畫一張平面或新增假場景。1 m 原格、32 × 16 m、原有內牆與方柱都要保留。
- `js/reference-room.js` 選普通 1F 相鄰兩塊，把原平面轉 180°，沿用 30 cm 水深。原西側開口接外部採光庭，側門只開在外牆。現版靠第 5 列的雙格缺口找側門，限這間 PoC。原檔只有主開口，側門與採光庭是這次加的銜接。
- `js/world.js` 透過 referenceRoom 選項保留外圍乾路、分割兩塊並接回 Regions。`workbench/js/v1-render.js` 載入原房與相機，支援既有 jump 查詢，沒有新增介面。從 `node workbench/serve.mjs` 開 `http://127.0.0.1:8080/?v1render=28&jump=pool15`，再換 42、71。移除 jump 驗證自然探索。
- 已跑 `npm run lint -- js/reference-room.js js/world.js workbench/js/v1-render.js` 與 `git diff --check`。Chrome 三種子經真實 Player.update 連續走過主視角、跨塊、側門出入、回望、正門上岸，程序退出 0。主視角與回望地板 -0.32 m，水面 -0.02 m，兩個出口都走到乾地。截圖在本機 `workbench/out/pool15-{28,42,71}-{main,side,return}.jpg`，不要提交。
- 重現路線用 `window.__v1render.world.reference` 的 x1、z1、side。局部 (u,v) 對應世界 (x1-u,z1-v)。起點 (2.5,6.5)，依序走 (27,6.5)、(side+1,6.5)、(side+1,-1)、(side+1,6.5)、(6,6.5)、(-1,6.5)。側門起格依種子為 24、10、17。不要用傳送代替過門。

**未完成，按順序接續**

1. 先比較原房與接入版同機位。初看室內偏白，主光只照門口。現版只接了採光庭，未接原房低角度 sun.dir。曾用 setSunDir 單點試驗，沒有證明已還原。保留光斑與倒影相對位置、色調跟隨區域。不得把整張地圖的太陽或色彩永久改成單房設定。
2. 檢查完整三組截圖、區塊交界、兩側通道、光影和水面。量測外圍到出生點的實際可達性，補測四地標、出口與物品。先跑 `node --test tests/unit/v1-clean-regions.test.mjs tests/unit/world.test.mjs tests/unit/player.test.mjs`，既有案例未傳 referenceRoom，另補帶選項的回歸。若找不到位置或房檔缺失，要能定位原因。不要動上輪的欄杆、樓梯、燈量、滑梯或 v1 UI。
3. 交回同機位前後圖、三種子路徑、未驗項及成本。等使用者驗收後才擴其他房型。長期方向為普通區主景穿插安靜段，依地形調外圍，保留多入口、窄道揭景、跨空間水域和登高回望。

## 定位遮擋與空池，交回可重現站位

此項只讀。允許本機暫存量測腳本與截圖。讀 js/regions.js 的 placeCleanStructures、js/facilities.js 的 addFacilities 和 js/world.js 的區域組裝。若已有 docs/v1render-prefab-inventory.md，沿用其元件清單。禁止改生成器、碰撞、渲染、預設或已暫擱的 journey。

- 取種子 28、42、71，區塊 x、z 各 -5 到 5。固定 cleanTerrain、noScatterPillars 為 true，poolFreq 為 0.60，poolShare 為 0.65。同位置比較 noShortWalls 開與關。分開標出獨立短牆、區域邊界、柱、設施和封閉展示間。短牆開關只管 dashed、stubs。先用對照確認來源，避免把承重牆或通道口誤刪。
- 只統計一般區域。跨區塊以世界座標合併四向連通水面，排除樣本邊界截斷與封閉展示池。列出面積至少 96 平方公尺、池岸 6 公尺內無可用設施的前三座。列種子、樓層、座標、朝向、池面積、現有出口、最近設施距離，附站在岸上和回看入口的截圖。若不足三座，照實回報。
- 每處只推薦一個焦點，優先選已有可碰撞的滑梯塔、跨池通道或可抵達的看台。保留至少 2 公尺通路、梯口及回岸路線。指明現有建構入口、落點與不適用的原因。沒有可用元件就標明缺口，勿自行新增孤塔、裝飾滑梯、短牆或散柱。

交回「完成項／未完成項／邊界衝突」。列出改動檔、驗證指令與退出碼、截圖路徑、可重現站位。涉及地形拓撲、新元件、碰撞或跨區塊調度的決策交回主模型。
