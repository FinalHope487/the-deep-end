# 預製房與舊生成器功能盤點（對照 `?v1render=`）

盤點日期：2026-12-20。目標：對照 `?journey=` 與 `?world=` 的房間拼接與探索機制，列出可獨立接入 `?v1render=` 的能力、碰撞與進度依賴。

> **既有狀態不變**：`?journey=` 與 `?world=` 生成器維持暫擱（見 [`STATE.md`](../STATE.md)、[`ROADMAP.md`](../ROADMAP.md)），本文件只做盤點，不改動兩者程式碼或測試。

---

## 1. 三種接入方式定義

| 分類 | 定義 | 對 `?v1render=` 的耦合度 |
|---|---|---|
| **整房載入** | 以 `parseRoom` + `joinRoomsCore` 載入完整 `*.room.json` 房殼、地形、水體與 `port` 並嵌入世界 | **高**（需座標對齊、雙套碰撞與烘焙管線） |
| **借用單一元件** | 僅擷取 `buildSurfaces` 網格或單一物件參數，丟棄 demo 房殼，掛載在 v1 生成地形上（現有範例：[`v1-landmarks.js`](../workbench/js/v1-landmarks.js) 的 K6 水管與 `pool12` 定位燈） | **低**（僅需本地座標與受光屬性） |
| **材質切換** | 只借用 `finishes` / 預設光色／水色參數，套用到現有 v1 分區或表面（現有範例：[`v1-landmarks.js`](../workbench/js/v1-landmarks.js) 借用 4 個燈光預設色票） | **最低**（零幾何與碰撞改動） |

---

## 2. `?journey=` 與 `?world=` 核心模組盤點

| 模組 | 原本職責 | 可否獨立接入 `?v1render=` | 碰撞依賴 | 進度／狀態依賴 | 備註 |
|---|---|---|---|---|---|
| [`workbench/js/world-gen.js`](../workbench/js/world-gen.js) | 無限拼接預製房目錄（`world.json`：`route-entry` 等 9 房），以 `port` 接縫與 `hop` 窗口展開，主線固定往東、死路加權 | **不可直接接（整房載入）** | 依賴 [`move/world.js`](../workbench/js/move/world.js)（`createWorld`） | 無（純種子決定） | 已暫擱；房間不旋轉不鏡像、換窗烘焙耗時 13–25 秒 |
| [`workbench/js/world-stream.js`](../workbench/js/world-stream.js) | `decide()` 視窗切換、`shiftOf()` / `toWorld()` 座標換算、`worldSun()` 單一太陽驗證 | **不適用** | 依賴 `gen.roomAt(wx, wz)` | 依賴 `members` / `pendingMembers` | v1 連續區域已自帶 `chunks` 串流與 `LEVEL_H` 分層 |
| [`workbench/js/join-rooms.js`](../workbench/js/join-rooms.js) | Format 2 多房合併（`joinRoomsCore`、`attachDecks`），對齊 `unit`/`ceiling`/`floorStep`/`fog` | **不可直接接（整房載入）** | 依賴 `deckCells` 與 `floorHeight` | 無 | 只在需要嵌入整座多房預製區域時才有用 |
| [`workbench/js/journey-gen.js`](../workbench/js/journey-gen.js) | 四區多樓層預製房生成（`1F → 1.5F → 2F → B1 → Exit`），固定 `JOURNEY_CEILING = 9.5`、`FLOOR_STEP = 0.75`、`WATER_LEVEL = 3.7` | **不可直接接（整房載入）** | 依賴 `parseRoom` + `move/world.js` | 提供 `zones`、`exitTrigger`、`mainlineNodes`、`branchNodes` | 已暫擱；v1 已有連續 4 地標與 2F 出口 |
| [`workbench/js/journey-state.js`](../workbench/js/journey-state.js) | 純邏輯四區抵達／高度檢核／早退擋回／支線發現／實走距離狀態機 | **可選擇性借用（邏輯層）** | 無直接幾何碰撞，僅需傳入 `(wx, wy, wz)` | 需要 `gen.roomAt`、`gen.exitTrigger`、`JOURNEY_ZONES` 高度範圍 | `?v1render=` 已實作 `state.visited`、`exitUnlocked`、`exitReached`；若要新增「支線房間發現」或「早退提示＋實走距離」，只需改寫區間判定介面，不必引入 `journey-gen.js` |
| [`workbench/js/journey-hud.js`](../workbench/js/journey-hud.js) | 四區圓點 HUD、載入提示、非阻斷通關橫幅（含 `prefers-reduced-motion`） | **可選擇性借用（UI 層）** | 無 | 僅吃 `snapshot()` 與離散事件陣列 | `?v1render=` 已有 `createV1HUD`；可借用的是「非阻斷通關橫幅＋繼續探索按鈕」與 `prefers-reduced-motion` 樣式 |

---

## 3. Format 2 預製房物件（`room.js` `OBJECTS`）與接入建議

對照 [`workbench/js/room.js`](../workbench/js/room.js) 與 [`workbench/js/component-finishes.js`](../workbench/js/component-finishes.js)：

| 類別 | 物件／資源 | 接入分類 | 在 `?v1render=` 的現況 | 碰撞依賴 | 進度依賴 | 獨立接入條件與風險 |
|---|---|---|---|---|---|---|
| 已接入 | `wallPipe`（K6 水管） | 借用單一元件 | **已接入**（[`v1-landmarks.js`](../workbench/js/v1-landmarks.js) 讀 `k6-demo.room.json`） | 無（壁掛裝飾，離頭高 2.24 m） | 無 | 需 `aInd`/`aSkyScale` 綁定 `mats.prop` 受光 |
| 已接入 | `lamp` 點燈（`pool12` 定位燈） | 借用單一元件 | **已接入**（Zone 3 黑池） | 無 | 無 | 受 `look.lampGain` 控制，0 時不產生 |
| 已接入 | 4 組燈光預設色票（`cream-sun` 等） | 材質切換 | **已接入**（`z0..z3` 基礎色） | 無 | 無 | 僅取色，保留即時曝光與陰影控制 |
| 可獨立借用 | `spiralStair`（螺旋梯） | 借用單一元件 | 未接入 | **高**：`move/world.js` 有圓形階梯高度，v1 `Player` 目前只吃 `chunkmesh` 的方格 `FLOOR`/`RAMP` | 無 | 須同時替 `Player` 補上螺旋梯高度查詢，否則會穿模或走不上去 |
| 可獨立借用 | `column`、`roundPlatform`、`roundProp`、`wallPath` | 借用單一元件 | 未接入（v1 已有方/圓柱） | **高**：依賴 `columnContact` / `pathContact` / `footprintContains` | 無 | 純視覺裝飾可免碰撞（如高掛飾件）；落地物件需補 `Player` 圓柱／路徑碰撞 |
| 可獨立借用 | `railing`、`stairRailing` | 借用單一元件 | 未接入（v1 有內建低牆/欄杆） | **中**：須與池邊通行寬度對齊 | 無 | 若只作視覺替換，需先確保與 v1 `wall` 碰撞一致 |
| 可獨立借用 | `prop`（靜態道具）、`band`、`rim` | 借用單一元件 / 材質切換 | 未接入 | **低**（裝飾帶/邊條無碰撞；落地道具中） | 無 | 可用 `v1-landmarks.js` 同模式抽網格並接 `mats.prop` |
| 需先改材質系統 | `finish`、`COMPONENT_DEFAULTS`（磁磚／石材／金屬等表面參數） | 材質切換 | 部分接入（已有分區 `archColor`/`waterColor`） | 無 | 無 | v1 `chunkmesh` 依 `SURF_*` 分組（牆/地/頂/池/金屬/管/板）；直接接 `component-finishes.js` 需把 `paintComponents` 屬性對應到 `v1-render.js` 的著色器，而非直接改 `room.js` 規則 |
| 需先補移動能力 | `ladder`（池梯） | 借用單一元件 | 未接入 | **高**：目前工作臺 `ladder` 也**不可攀爬**（見 `ROADMAP.md` `pool20` 問題） | 無 | 須先實作攀爬狀態與碰撞才能拿來當出水口 |
| 不建議單獨搬入 | `doorway`、`opening`、`surfaceOpening`、`windowRow`、`vault`、`port` | 整房結構 | v1 已有對應拱門／高側窗／天井 | **高**：與體素網格開洞及 `v1-sun.js` 遮蔽場耦合 | 無 | 搬入會造成雙套幾何裁切與漏光 |
| 需整房載入（成本最高） | `pool1..pool21`、`route-*`、`poolcore-route`、`journey-*`、`k1..k8-demo` | 整房載入 | 未接入 | **極高**：整房採 `move/world.js`（任意 `floorStep` + `platform` + `ramp` + `deckCells`），與 v1 `js/world.js`（16 m 區塊 + 固定層高 `LEVEL_H`）互不相容 | `journey-*` 綁四區進度；`route-*` 無 | 目前已有 `poolcore-route.room.json` 供獨立試走。若未來要將某間預製房塞進 v1 地圖，須在該區塊挖空並寫座標／碰撞橋接層，維護成本遠高於借用元件或重寫 v1 地標 |

---

## 4. 預製房清點摘要（`workbench/rooms/`，共 62 檔）

- **還原圖房（24 檔）**：`pool1`–`pool21`（缺 `pool17`，共 20 檔，另含 `pool1-grab`、`pool15-doorways`、`pool15-rebuild`、`ppool12`）— 適合當視覺構圖與「材質／單一道具」來源；其中 `pool1`/`pool5`/`pool20` 池底無可行出水口，整房載入前必先解 `ladder` 或加階梯。
- **路線與拼接房（11 檔）**：`route-entry`、`route-corridor`、`route-hall`、`route-climb`、`route-return`、`route-terrace`、`route-cistern`、`route-grotto`、`route-outlook`、`join-hall`、`join-pool` — 原為 `?world=` 設計；其「開闊 → 狹窄 → 折返 → 高處回望」節奏可轉寫成 v1 生成規則，不建議直接整房拼入。
- **探索試走與元件展示房（27 檔）**：`poolcore-route`、`k1..k8-demo`、`component-gallery`、`deep-gallery`、`feel-test`、`finish-demo`、`fog-gallery`、`join-gallery`、`journey-start`、`journey-exit`、`lamp-gallery`、`lamp-light`、`light-test-a..d`、`pool-shaft`、`two-pools`、`wall-paths`、`dark-test` — 最適合抽單一元件（如 `k6-demo` 已抽水管）或對照材質／燈光參數。

---

## 5. 結論：建議接入順序（不影響暫擱項目）

1. **優先（零碰撞風險）**：材質切換（從 `finish-demo` / `tilevar-demo` / `pool*` 擷取牆面、池底、邊條 `rim` 與燈光預設色票）與高掛免碰撞元件（沿用 `v1-landmarks.js` 模式）。
2. **次優先（純邏輯/UI）**：自 `journey-state.js` / `journey-hud.js` 借用「非阻斷通關橫幅＋繼續探索」與「早退提示／實走距離」，直接餵入 `?v1render=` 既有 `state.visited` 與 `world.exit`。
3. **高成本（需改 `Player` 碰撞）**：`spiralStair`、`ladder`（攀爬）、落地 `roundProp`/`wallPath` 等須先對齊 v1 碰撞層再接入。
4. **維持暫擱**：`?journey=` 與 `?world=` 整房串流與換窗烘焙不接入 `?v1render=`。
