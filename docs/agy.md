# 用 agy 執行單一開發計畫

Codex 負責計畫、授權核對、獨立驗收與 Git。agy 負責限範圍實作、聚焦驗證與回報。只在取得委派與額度授權後啟動，依 [專案授權](project-rules.md#授權) 和 [委派程序](procedures/delegation.md) 辦理。指令本身不驗證授權，也不隔離檔案權限。

## 準備

使用 PATH 上已登入的 Antigravity CLI。用 `agy usage` 確認剩餘額度。使用可信任的工作區，記下起始 diff。一次只交付一個可獨立驗收的任務。

建立 `work/agy/<id>/plan.md`。ID 使用 1–64 個小寫英數字、底線與連字號，以英數字開頭。計畫使用 UTF-8，限 12,000 個 UTF-16 碼元。寫清目標、可改路徑、禁止範圍、驗收指令與回報格式。要求最多修三次，無法完成時附錯誤及可用的補丁。不要包含密鑰，內容會以單一命令列參數傳給 agy。

若有任務預算，在同目錄建立 `budget.json`，例如 `{"total_tokens":100000}`。正整數上限只在開始下一次調用前檢查。單次執行可能超額，硬上限任務勿用此方式。

## 操作

在專案根目錄執行，將 `sample` 換成任務 ID。查詢不會啟動模型。

| 指令 | 用途 |
|---|---|
| `npm run --silent agy:run -- sample` | 執行計畫一次，既有紀錄禁止重跑 |
| `npm run --silent agy:status -- sample` | 查待執行、鎖定資訊或最近一次結果 |
| `npm run --silent agy:usage -- sample` | 查歷次用量、毫秒與合計 |
| `npm run --silent agy:resume -- sample` | 有續接授權且符合委派程序時，依序讀取同目錄的 `feedback-1.md`、`feedback-2.md`，沿用記錄的對話 ID |

沿用本機預設模型和工具權限。停用斜線命令展開，單次限 30 分鐘。不自動重試、不自動提交。原有 `npm run --silent agy` 是單次提示入口，不經調度器。

## 驗收與復原

- 檢查退出碼、`result.json` 的每次回覆、診斷及實際 diff。SUCCESS 只表示 CLI 成功回覆。核對越界修改，獨立重跑關鍵案例，再依專案程序提交。原始證據放任務下的 `evidence/`。整個 `work/agy/` 不入 Git。
- `usage.json` 是摘要，查詢從 `result.json` 重算。照 CLI 的 total_tokens 加總，快取與推理分列。缺值顯示 null，總量不明時拒絕續接。寫入中斷先檢查暫存檔及 CLI 紀錄，避免重複消耗。
- `work/agy/active.json` 是全專案互斥鎖。異常中止後先核對 PID、啟動時間、agy 行程及工作區。確認執行已停止才手動解除殘留鎖。沒有有效對話 ID 時不會猜測最近對話。
- 離線驗證用 `npm run lint -- tools/agy.mjs tests/unit/agy.test.mjs`，成功後另跑 `node --test tests/unit/agy.test.mjs`。

## 2026-12-18 霧效接線實測

本機 agy 1.6.0，模型 gemini-4-neon-high。用 `npm run --silent agy:run -- fog-wiring` 委派一次，246.659 秒後成功回覆。CLI 的 usage 如下，推理已含在輸出內，快取讀取另列。

| 輸入 | 輸出 | 其中推理 | 快取讀取 | total_tokens |
|---:|---:|---:|---:|---:|
| 94,978 | 24,885 | 19,882 | 853,231 | 119,863 |

- `node workbench/feel-check.mjs --group fog` 基線 60/60。agy 回報聚焦 lint 通過、霧效組 65/65。Codex 保留原斷言，精簡重複的 shader 字串與欄位數量檢查，最終聚焦 lint 通過、霧效組 63/63。
- Codex 透過 Node 載入鉤子逐項注入錯誤，沒有寫入產品原始碼。顏色歸零、near 取 far、far 取 near、強度歸零、只給 radial 模式綁定 uniforms，原版只抓到強度錯誤，最終版抓到 5/5。驗證範圍是 JS 接線，未驗 GPU 畫面。
- 調度器離線測試 3/3。續接、預算阻擋與錯誤處理用替身驗證。本次只有首次委派使用真實模型，無法用這筆數據推算多輪節省比例。
