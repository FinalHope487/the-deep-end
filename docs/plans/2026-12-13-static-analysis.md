# 靜態分析補強交接計畫

## 目標與狀態

步驟 1–6 已做完（2026-12-13），結果與未決項見〈結果〉。先讓開發者在執行慢測試前看見可重現的錯誤，保留指定檔案的低成本入口。依 [驗證程序](../procedures/verification.md)〈靜態分析〉與 [選測規定](../testing.md) 判斷。沒有可靠案例就交回缺口，不為湊數新增規則。

## 改動邊界

先讀 [模型分級](../procedures/model-selection.md)。下列皆為候選，實際委派依 [委派程序](../procedures/delegation.md) 確認授權。共用能力回 kit，本專案的案例、設定與架構邊界留在本專案。只讀分析不改檔。未取得另行同意前，不動相依套件、預設掃描範圍、測試入口、CI、hook、建置、阻擋條件或 P1。

## 步驟與驗證

先做 1，再做 2。3 至 6 可分開接手。只有目標本身出現衝突才交 M4（Astra／Fable／Gemini 4 Carbon）釐清該保留哪些保障、能接受多少等待，交回取捨供決定。

| 步驟與交付物 | 級別與候選 | 前置、判斷與交付界線 |
|---|---|---|
| 1. 既有命中清單 | M1 · Luna／Haiku | 唯讀。從 eslint.config.mjs 與歷史修正 ad4ff51 整理已啟用規則、壞例與修正位置。按檔列證據，缺資料就標缺，不重跑舊測試。 |
| 2. 基礎正確性提示 | M2 · Sonnet／Gemini 4 Hydrogen | 依 1 與實際缺陷比對 ESLint 內建規則，先查重複鍵、不可達程式等。只在 eslint.config.mjs 逐條啟用符合授權的 warn。未定義變數須先釐清 Node 與瀏覽器全域，禁止整包開啟。 |
| 3. 型別檢查可行性 | M3 · Opus／Sol／Gemini 4 Neon | 用一個工作臺模組界定 checkJs 能多抓的錯誤、相依範圍與成本，提出保留 JS 的方案及不導入條件。先交評估，不安裝工具。 |
| 4. 重算漏報分析 | M3 · Opus／Sol／Gemini 4 Neon | 對照 tools/lint-indexed-call.mjs，查一般迴圈與間接呼叫有無實例。交出能判斷的資料依賴、反例及無法確定的副作用。判準成立後交 M2 依契約改規則，禁止自動外移。 |
| 5. 測試品質缺口 | M3 · Opus／Sol／Gemini 4 Neon | 從 workbench/checks 的斷言與跳過條件找真實失效例。區分合法條件跳過與無效測試。先查現有規則，能可靠辨識才交 M2 實作提示，不順手退場。 |
| 6. 架構依賴邊界 | M3 · Opus／Sol／Gemini 4 Neon | 唯讀參考 tests/unit/p1-boundaries.test.mjs。依 STATE.md 的工作臺契約列合法與越界依賴，分清直接與間接引用。未確認的設計假設交回決定，不據此阻擋。 |

步驟 4、5 的 M2 候選同 2。派工前列明可改的規則與樣本路徑、正反例及停止條件。驗證責任依驗證程序另列，實作交接不附全套測試。每條提示需能區分壞例、修正例與合法近例，記錄位置、退出碼及額外耗時。評估項交付可追溯的證據與採用條件即可。

## 結果

步驟 1、2 由主 session 做，3–6 由 ChatGPT 唯讀評估（沒有執行測試）。歷史掃描＝git 裡 1186 個 JS 版本（不含 vendor、dist、archive）在記憶體中跑 ESLint。

### 1. 既有規則與命中

| 規則 | 壞例 | 修正 | 歷史命中 |
|---|---|---|---|
| `kit/indexed-call`（warn，`eb69701` 加入） | 舊 `workbench/feel-check.mjs:3032:120`，`every` 回呼裡呼叫 `sampleWater` | `ad4ff51`，現在在 `workbench/checks/lamps.cases.mjs:122` | 只有這 1 處 |

### 2. 基礎正確性提示

- 加了 `no-restricted-syntax`（warn）：沒有大括號、也沒有自己 `else` 的外層 `if` 裡有帶 `else` 的 `if`。實例是 `workbench/checks/room.cases.mjs` 的 `defaults` 案，補預設值那段檢查從未執行，本次一併修好。歷史上只命中這一個缺陷。只涵蓋直接巢狀與中間隔一層迴圈，兩層迴圈、標籤等寫法抓不到。
- 驗證（`npm run lint -- <檔>`；改前未啟用、退出碼 0）：

| 樣本 | 提示 | 退出碼 |
|---|---|---|
| `if (a) if (b) f(); else g();` | 1:8 | 0 |
| 隔一層 `for` 的壞例 | 3:5 | 0 |
| 舊版 `room.cases.mjs` | 51:53 | 0 |
| 修正例、新版 `room.cases.mjs` | 無 | 0 |
| 合法近例：`else if` 串、迴圈內 `if/else`、早期 return、有大括號、外層自己有 `else` | 無 | 0 |

- 耗時：單檔 lint 改前 838–1041 ms，加規則後 968–1051 ms。
- `defaults` 修正：在隔離副本讓 `fillDefaults` 多回傳一個未登記的鍵。舊寫法 7/7 通過（漏掉），新寫法 3/7 通過、4 項失敗；還原後 7/7。實際專案 `--case defaults` 7/7。
- 不加重複鍵、不可達程式等內建規則：掃描零命中。
- 不加 `no-undef`：回報的名字全是 Node 或瀏覽器全域。
- 不加 `curly`：現有檔案 222–334 個排版警告。
- 不加 `no-self-assign`：只命中兩個沒有作用的敘述（`materials.cases.mjs:252`、`openings.cases.mjs:51`），沒有造成錯誤。
- 有命中但屬刻意寫法：`no-self-compare`（判斷 NaN）、`no-promise-executor-return`、`require-atomic-updates`。

### 3. 型別檢查

已試（user 2026-12-13 同意安裝）。TypeScript 7.0.2 裝在 session 暫存區，專案沒加相依套件。是否導入待 user 決定。

參數：`tsc --allowJs --checkJs --noEmit --strict false --strictNullChecks true --target es2022 --module esnext --moduleResolution bundler --lib es2022,dom`。

| 範圍（`workbench/js/`） | 診斷數 |
|---|---|
| `door-profile.js` 單檔 | 0（約 0.3 秒） |
| 加呼叫端 `move/world.js` | 581，多數在牽進來的 `room.js` |
| 全部 38 檔（不含 vendor） | 844，其中 `room.js` 571；19 檔無診斷 |
| 改用 `--checkJs false`，只在 `door-profile.js`、`move/world.js`、`kit/lamp-math.js` 加 `// @ts-check` | 1（誤報） |

- 抽看約 20 個少見錯誤碼的診斷，沒有真 bug。
- 在副本對 `door-profile.js` 注入四種誤用（沒查 null、少一個參數、傳字串、參數對調）：不寫 JSDoc 抓到 1 種，寫了抓到 4 種。
- 建議（ChatGPT 與執行者一致）：不做全目錄檢查。要導入就逐檔 `// @ts-check` 加 JSDoc 試行，只挑穩定的純函數與共用介面，不加入建置或阻擋條件。
- 沒量過：實際缺陷命中率、JSDoc 維護成本。

### 4. 重算漏報

現有規則抓不到：一般 `for` 迴圈、先存進區域變數、包一層函式、以名稱傳入回呼。沒找到值得為此擴充的昂貴實例，規則不改。小型重複準備：`workbench/checks/rails.cases.mjs:97`（3 次）。

### 5. 測試品質缺口

- 懸掛 `else`：已修（步驟 2）。
- 三個斷言缺口已修，各在隔離副本注入一個故障驗證（舊寫法 → 新寫法 → 還原）：

| 案例 | 故障 | 舊 | 新 | 還原 |
|---|---|---|---|---|
| `lamp-water` 比長度 | `sampleWater` 回傳空陣列 | 1/1 通過 | 失敗 | 1/1 |
| `faces` 查索引範圍 | 多一個越界三角形 | 「每個三角形一種分類」通過（另一項檢查有抓到） | 兩項失敗 | 10/10 |
| `defaults` 查鍵填齊 | `fillDefaults` 不填值 | 7/7 通過 | 4 項失敗 | 7/7 |
- 不做通用的「`every` 前要檢查長度」規則：空集合常是合法結果。

### 6. 架構依賴邊界

不加規則。「可進遊戲的部分不得依賴工作臺部分」在 `STATE.md` 是推論，user 未確認。現行只在 `finish.cases.mjs:70` 用字串查直接引用，間接引用抓不到。沒找到實際越界（未做完整依賴圖）。

## 切換與回退

每項提示獨立提交。若誤報或成本超出約定，交回該項證據與回退提案，依驗證程序取得停用授權。不可用全域忽略消除警告。
