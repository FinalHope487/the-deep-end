<!--
本專案專屬規則：規則檔的通用規則在本專案代入的值。
放：專案目錄、各層驗證指令、真依賴與替身、開發服務埠、專案專屬工具的執行方式。
不放：通用規則（寫規則檔）、測試數字（寫 commit message）、決策（寫 DECISIONS.md）。
與規則檔衝突時以規則檔為準，並修正這份。
-->

## 目錄

- 網頁：repo 根目錄（`index.html`、`js/`、`audio/`），無建置步驟，直接開
- 單檔版：`dist/index.html`（手動由 `node tools/build.mjs` 產生；Playwright 常駐測試使用 `--out` 建立獨立暫存發布版，不重建或覆寫此檔）
- Python：只用來跑 `tools/outline.py`

## 驗證指令

| 層 | 指令 | 說明 |
|---|---|---|
| 內層 | `npm run test:unit` | 7 個檔案、9 條核心防護，實測上限 15 秒 |
| user 層 | `npm run test:e2e` | 1 條真 Chromium 發布版防護；使用專用暫存輸出，上限 35 秒 |
| commit 前 | `npm run test:fast` | 執行上述兩層，完整上限 60 秒；一次性驗收另依功能風險執行 |

- 真依賴：Three.js 走 jsDelivr CDN（測試需要網路）；Chromium 用 GPU（`--use-angle=d3d11`）
- 替身：中階手機用「390×844、DPR 3、觸控、CPU 降速 4 倍」近似；實機 60fps 由 user 人工驗收
- GPU：本機有 Intel Iris Xe 內顯與 RTX 4060 獨顯，Chromium 預設用獨顯；啟動參數加 `--force_low_power_gpu` 改用內顯。內顯在全 DPR 3、不降速 CPU 下仍有 58.9 fps，比中階手機強，只能抓填充率的相對退步
- 效能數字受同機其他工作影響：2026-10-18 同一版（afab71a）基線 59.2 fps，另一個 session 同時工作時重跑只剩 54–56 fps。A11 只在沒有其他測試、建置在跑時採信
- `package.json` 不可設 `"type": "module"`：Playwright 1.49 在 Node 24 載入 ESM 設定檔會卡住
- 在 Node 腳本裡不要呼叫 `python`：Windows cmd 會解析成微軟商店假捷徑

## 開發服務埠

| 埠 | 用途 |
|---|---|
| 8080 | 手動試玩（`node tools/serve.mjs 8080`，`.claude/launch.json` 的 `deep-end`） |
| 8090 | Playwright 專用，測試自己起、跑完關 |

## 專案專屬工具

- `tools/outline.py`：在 repo 根目錄跑 `python tools/outline.py <檔> --min 20`
- `tools/build-audio.sh <來源資料夾>`：從 CC0 原始檔重建 `audio/*.mp3`，需要 ffmpeg；來源見 `audio/CREDITS.md`

## 資料格式

- 工作臺的房間檔與預設檔：物件類型與參數鍵只增不改名（`STATE.md`〈生效中的契約〉）。必須改名或刪除時，在 `DECISIONS.md` 加一行並改 `STATE.md`。

## 授權

- push `main` 放行（user 2026-11-20：「允許直推 main」）。push `main` 會立刻發布 GitHub Pages。force push 仍要先問。
- 冷審查可用 ChatGPT（user 2026-12-09：「授權 ChatGPT」）：透過 agents-with-chatgpt 連接器，只讀，每次新開一個 ChatGPT 對話、審完刪除；用 user 的 ChatGPT 訂閱，不另設上限。它看不到已 commit 的 diff，所以在 commit 前送審（`git_diff` 讀工作區）。
