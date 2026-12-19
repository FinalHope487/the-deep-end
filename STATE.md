# 現況

最後更新：2026-12-19。沿革見 git 與 `DECISIONS.md`。上限 6 KiB。

## 目標

- **最終目標**：以新版工作臺渲染美學（建築、材質、水面、光影）與新空間生成器，做出「像 v1 那樣完整可探索、含 4 個主線區域與發光出口」的第一人稱泳池探索遊戲（起點 → 1F 淺水大廳 → 1F–1.5F 階梯高低池 → 2F 狹窄管道走廊 → B1 深水黑池 → 發光出口，附支線；參考尺度見 `archive/docs/spec.md`）。多數玩家用手機，唯一硬約束是打包成單一 HTML（`dist/index.html`），不設失敗條件。
- **現階段重點**：以四區整合世界（`/?journey=<seed>`，見 `workbench/journey.md`）為主軸，依序推進：① 植入池岸／池庭／立體交錯新生成器風格；② 動態調整主線區間距離（短／標準／長）；③ 補齊光聲引導、探索回報與氛圍遞進；④ 串流效能、手機操作、存檔與單檔 HTML 打包。
- **美術基礎**：`pictures/` 21 張圖還原與元件庫轉作各區參照，不再阻擋世界整合。
- **驗收**：只有 user 能驗收；agent 不得自稱「已接受」。

## 生效中的契約

| 契約 | 內容 |
|---|---|
| 開工分工 | 先讀 [分工與執行授權](docs/project-rules.md#分工與執行授權)，首則回覆列分工清單。跨模型項目待 user 明確指定才做。 |
| 世界結構 | 四區整合世界（`/?journey=<seed>`）為主軸，沿用新版 Format 2 房間、渲染與真實移動，禁用舊生成器。不同種子須有實質建築與動線差異；各區經 `JOURNEY_ZONE_BUILDERS` 抽換並預留距離調整。保留 `?world=` 與試走對照。 |
| 工作臺定位 | 上限測試與整合場。房間、元件、生成器、渲染、碰撞進單檔遊戲；側邊欄、圖層檢視、接觸表、伺服器不進，前者不得依賴後者。 |
| 房間檔 | `workbench/rooms/<id>.room.json`（Format 2 為主）。物件表在 `workbench/js/room.js` 的 `OBJECTS`，鍵名只增不改。 |
| 元件優先 | 新空間形狀先抽可複用元件（座標＋參數），不為單房寫特例。 |
| 調外觀 | user 用側邊欄（`?panel=1`）調並 save all 存回預設檔（saved looks 管理）。agent 不多輪猜色。 |
| 光照 | 保留方法 1（即時燈）與方法 2（光照貼圖）側邊欄切換；方法 3 留碼不列切換。水色＝染色×環境光。 |
| 效能 | 先求上限並留各效果下限形態；整合階段同步解決換房烘焙與手機流暢度，最終交付單檔 HTML。 |
| 暫停 | 根 `js/`、P0、P1、其他移動手感、入水回饋、水下外觀暫不動（P1 不可改），待四區世界穩定再切回單檔打包。 |

## 下一步

- **待驗收**：[四區整合世界](workbench/README.md#四區整合世界)（`/?journey=28`，Z1 池庭、Z2 池岸、支援 `&pace=short|normal|long`）與[三主題試走](workbench/README.md#三主題試走)（總表見 `ROADMAP/review.md`）。
- **四區世界推進（後續階段開工待 user 確認）**：
  1. **階段 A（植入新生成器）**：A1 已完成（池庭接區 1、池岸接區 2）；待 A2（補 `join-rooms.js` 多層 `decks` 平移與 `floorStep` 換算後，`weave-v2` 接區 2–4）。
  2. **階段 B（主線距離可調）**：已完成（`short` 11／`normal` 15／`long` 23 房）。`reach=2`＋`m2-fast`，1..1024 種子皆可通行；烘焙 1.8–4.2 s。
  2b. **v1 還原（Phase B）**：已實作待 user 驗收（`join-rooms.js` 合併 `decks`；補齊螺旋梯、Z2 2F 樓板迴廊、觀景窗、Z3 低天花＋空池室＋通風柵、Z4 門檻＋池梯＋浮環）。
  3. **階段 C（探索體驗）**：光聲引導、支線／死路回報、四區情緒遞進與結局演出。
  4. **階段 D（效能與單檔化）**：換房烘焙加速與預編譯、手機操作／實機效能、存檔、打包 `dist/index.html`。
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
