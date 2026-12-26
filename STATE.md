# 現況

最後更新：2026-12-24。沿革見 git 與 `DECISIONS.md`。上限 6 KiB。

## 目標

- **最終目標**：以新版工作臺渲染美學（磁磚材質、水面反射、光影與後製）直接搭配根 `js/world.js` 最新連續區域 v1 生成器（去除碎地形與 `scatter` 亂柱），做出「完整可探索、含 4 個 32 m 主線地標、特殊房、設施滑梯與發光出口」的第一人稱泳池探索遊戲。多數玩家用手機，唯一硬約束是打包成單一 HTML（`dist/index.html`），不設失敗條件。
- **現階段重點**：以交件版 `f2e791a` 作為 `main` 開發基準。Pages 首頁是選版本畫面：無盡版（連續世界，見 `docs/field-world.md`）或原版（交件版，預設種子 28）。建置見 [`docs/project-rules.md`](docs/project-rules.md)〈目錄〉，舊版入口見 [README](README.md)。
- **美術基礎**：`pictures/` 21 張圖還原與元件庫轉作各區參照，不再阻擋世界整合。
- **驗收**：只有 user 能驗收；agent 不得自稱「已接受」。

## 生效中的契約

| 契約 | 內容 |
|---|---|
| 開工分工 | 先讀 [分工與執行授權](docs/project-rules.md#分工與執行授權)，首則回覆列分工清單。跨模型項目待 user 明確指定才做。 |
| 世界結構 | 以 `/?v1render=<seed>`（根 `js/world.js` 最新連續區域＋opt-in 去碎地形與去 `scatter` 亂柱＋工作臺現版渲染）為主軸；保留傳統 v1 入口、 `?journey=`、`?world=`、`?sheet=` 與既有試走。 |
| 工作臺定位 | 上限測試與整合場。房間、元件、生成器、渲染、碰撞進單檔遊戲；側邊欄、圖層檢視、接觸表、伺服器不進，前者不得依賴後者。 |
| 房間檔 | `workbench/rooms/<id>.room.json`（Format 2 為主）。物件表在 `workbench/js/room.js` 的 `OBJECTS`，鍵名只增不改。 |
| 元件優先 | 新空間形狀先抽可複用元件（座標＋參數），不為單房寫特例。 |
| 調外觀 | user 用側邊欄（`?panel=1`）調並 save all 存回預設檔（saved looks 管理）。agent 不多輪猜色。 |
| 光照 | 保留方法 1（即時燈）與方法 2（光照貼圖）側邊欄切換；方法 3 留碼不列切換。水色＝染色×環境光。 |
| 效能 | 先求上限並留各效果下限形態；整合階段同步解決換房烘焙與手機流暢度，最終交付單檔 HTML。 |
| 地圖生成已定案 | 不可不經意改變。改到決定地圖的檔（含舊 `js/regions.js`、`js/rng.js`）先跑 `node workbench/field-guard.mjs`，否則提交會被擋。見 [規則](docs/project-rules.md#地圖生成已定案)。 |
| 暫停 | P0、P1、`/?journey=` 仿造 v1 補修、其他移動手感、入水回饋、水下外觀（水下出口除外）暫不動（P1 不可改）。 |

## 下一步

- **待驗收**：無盡版（v1 連續空間重做版，已上線）。無盡延伸、多樓層、滑梯、主畫面與存檔都在 `/field.html`；規則與未做項目見 [`docs/field-world.md`](docs/field-world.md)。與原版並存，由首頁選擇。2026-12-24 地圖重新定版（牆面平整、樓梯底面、牌子密度）；另有 13 種空間風格可在設定逐項開關，**等 user 挑要留哪些**，見 [風格清單](docs/field-world.md#整片換一種樣子的空間jsstyles)。
- **待驗收**：無盡版載入。起始區事先算好、近處先鋪、有進度條、重新開始不重載頁面，見 [載入](docs/field-world.md#載入)。
- **待驗收**：[v1 連續世界 × 新版渲染](workbench/README.md#v1-連續世界--新版渲染)（`/?v1render=28`，去碎地形與 `scatter` 亂柱，含直達四地標／特殊房／普通連通區／出口面板與 `&panel=1` 即時調參）。
- **暫擱**：`/?journey=28` 仿造 v1 還原補修（依 2026-12-19 決策暫擱，原入口與測試保留不刪）。
- **待驗收**：在手機實機檢查首頁、觸控移動、聲音與繼續遊戲。B 方案暫停，程式只在本機備份 `work/old-branches-2026-12-23/`。
- **其他清單**：元件順序見 `docs/components-plan.md`；零星待辦見 `ROADMAP.md`。

## 停損訊號

| 訊號 | 動作 |
|---|---|
| 本輪讓原本好的變差，或沒產出可驗證的探索／畫面推進 | 回退本輪，不往上疊 |
| 同類問題連發、修一處壞一處或超輪數 | 停手，重審契約 |
| 有側邊欄後兩輪仍調不出可接受的水或光 | 重審方向 |
| 連 3 輪花在工具，沒推進主線世界或畫面 | 重審方向 |
| 房型需要網格做不出的形狀 | 改更小單位或回報 user |

## 檔案地圖

「人」＝中文自然語言。「agent」＝結構化寫法。

| 檔案 | 讀者 | 何時讀 |
|---|---|---|
| `AGENTS.md`、`STATE.md` | 人、agent | 每次開工，已載入不重讀 |
| `DECISIONS.md` | 人、agent | 查決策時 |
| `ROADMAP.md`、`ROADMAP/` | 人、agent | 選工作時 |
| `QUESTIONS.md` | 人、agent | 有待決題時 |
| `docs/components-plan.md` | 人、agent | 選元件、排順序時 |
| `docs/how-to-ask.md` | 人 | agent 不讀 |
| `docs/acceptance-guide.md` | 人 | 驗收與更新驗收項時 |
| `docs/procedures/` | agent | `AGENTS.md`〈程序〉觸發時 |
| `DESIGN.md` | 人、agent | 涉及 UI／UX／視覺時 |
| `docs/handoff/` | agent | 被委派該里程碑時 |
| `workbench/README.md` | 人、agent | 操作工作臺、[三主題試走](workbench/README.md#三主題試走) |
| `docs/testing.md` | agent | 選測、寫測或提報退場 |
| `docs/test-retirement.md` | agent | 專責退場或階段移交時 |
| `docs/project-rules.md` | agent | 開工讀分工，其餘按需查 |
| `docs/process-slimming.md` | 人、agent | 搬結構到範本時 |
| `archive/` | 無 | 非現行文件 |

## 測試

獨立入口依 [平行跑測試](docs/testing.md#平行跑測試) 同批啟動。缺套件查 [免問範圍](docs/project-rules.md#授權)。委派測試設計或退場須先讀 `STATE.md` 與 `docs/testing.md` 並附依據；退場另派專責 agent。選測讀 `docs/testing.md` 選測表，新增讀〈哪些測試值得寫與保留〉。只改測試碼時驗受影響案例即停；commit、push 不加跑。
