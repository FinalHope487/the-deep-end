<!--
本專案專屬規則：規則檔的通用規則在本專案代入的值。
放：專案目錄、各層驗證指令、真依賴與替身、開發服務埠、專案專屬工具的執行方式。
不放：通用規則（寫規則檔）、測試數字（寫 commit message）、決策（寫 DECISIONS.md）。
與規則檔衝突時以規則檔為準，並修正這份。
-->

## 分工與執行授權

1. 每輪先依 [模型選擇程序](procedures/model-selection.md) 拆出可獨立交付的工作。按各項尚待判斷的問題分級選模，別因主模型能做就把整包配給自己。這樣才能看出哪些工作需要 user 決定。
2. 第一則回覆先列完整分工清單，每項一行，格式為「交付物（有檔案就列路徑）｜級別與建議模型｜理由｜已定與可自決事項｜依賴｜放行或待批」。單項或只改一字也要列。缺欄先補齊再執行，讓 user 能在動手前核對分工。
3. 建議模型與主模型不同的項目預設待批。列出項目請 user 明確選擇「派給指定模型、由主模型親做、暫緩」。已有明確授權就按指定範圍與方式執行。催促、認可計畫或沉默都不能決定由誰做。
4. 待批項目及依賴它的工作不得先做、代做、派工或先交部分答案。獨立且已放行的工作繼續做，避免一項待批卡住整輪。追加或改變分工時，先更新受影響的列再執行。
5. 啟動子代理前須有 user 明確同意，並遵守 [委派程序](procedures/delegation.md)。指定模型不可用時保留成果，重新詢問執行方式。原授權不涵蓋自行換模或接手。
6. **常駐助手**（user 2026-12-26：「能給他做的都給這個 sonnet session」「他經常被丟在一邊」）。桌面 App 裡名為「Opus 助手待命」、開在本專案的 Sonnet session，是長期授權的委派對象，不必每次再問，第 3 至 5 點對它不適用：
   - 每收到一件工作，先問「哪些能交給它」，在分工清單標出來。做法已定、改哪些檔講得清楚、對錯驗得出來的都交給它；原因未明、要取捨或要 user 決定的留在主模型。沒有東西可交時，在清單寫一句原因。
   - 交辦照 [委派程序](procedures/delegation.md) 五項寫。兩邊共用同一個工作資料夾，不同時改同一個檔。它不提交、不推送；主模型驗過才提交。
   - 派出前核對它的模型是 Sonnet，不是就問 user。等它做的時候，主模型做別的，不重做同一件。
   - 回報寫出交給它哪些、結果如何。session 編號記在 Claude 的本機記憶 `sonnet-assistant-session`。

## 目錄

- 網頁：repo 根目錄（`index.html`、`js/`、`audio/`），無建置步驟，直接開
- 單獨建置原版（交件版）：`npm run build:delivery` 產生單檔遊戲 `dist/index.html`，可直接開啟，音效與 Three.js 已內嵌。
- Pages 首頁（選版本的進入畫面）：`npm run build:field` 後執行 `npm run build:picker`，把無盡版與原版包進同一個 `dist/index.html`。選擇寫在網址（`?play=new`、`?play=old`），其他舊網址參數直接進原版。畫面在 `tools/picker/`。這會取代 `build:delivery` 產生的同名檔。推送 `main` 時 `.github/workflows/pages.yml` 用同樣兩步發布。
- 工作臺：`node workbench/serve.mjs`，開啟 `/?v1render=28`。發布入口使用同一套渲染與遊戲邏輯。
- 傳統 v1 仍由 `node tools/build.mjs --out <暫存目錄>` 產生，使用獨立目錄以免覆寫交件版。
- Python：只用來跑 `tools/outline.py`

## 驗證指令

選測、入口與時間上限見 `docs/testing.md`。Pages 工作流在推送 main 時自動建置，沒有測試步驟。

- 真依賴：Three.js 走 jsDelivr CDN（測試需要網路）；Chromium 用 GPU（`--use-angle=d3d11`）
- 替身：中階手機用「390×844、DPR 3、觸控、CPU 降速 4 倍」近似；實機 60fps 由 user 人工驗收
- GPU：本機有 Intel Iris Xe 內顯與 RTX 4060 獨顯，Chromium 預設用獨顯；啟動參數加 `--force_low_power_gpu` 改用內顯。內顯在全 DPR 3、不降速 CPU 下仍有 58.9 fps，比中階手機強，只能抓填充率的相對退步
- 效能數字受同機其他工作影響：2026-10-18 同一版（afab71a）基線 59.2 fps，另一個 session 同時工作時重跑只剩 54–56 fps。A11 只在沒有其他測試、建置在跑時採信
- `package.json` 不可設 `"type": "module"`：Playwright 1.49 在 Node 24 載入 ESM 設定檔會卡住
- 在 Node 腳本裡不要呼叫 `python`：Windows cmd 會解析成微軟商店假捷徑

## 地圖生成已定案

user 2026-12-23：連續世界的地圖生成大致定案，不可不經意改壞。

- 決定地圖的檔（`js/field*.js` 多數、`js/regions.js`、`js/rng.js`、`workbench/js/field-mesh.js` 等，完整清單在 `workbench/field-guard.json` 的 `sources`）改過後，跑 `node workbench/field-guard.mjs`。通過代表地圖和定版一模一樣，會自動記下，連同 `workbench/field-guard.json` 一起提交。
- 沒比對就提交會被 git hook 擋下。不用 `--no-verify` 繞過。
- 結果顯示地圖變了，而這次工作不是要改地圖：改回去，不要重錄。
- 只有 user 要求改地圖，或修好已確認的錯非改不可時，才用 `--accept="理由"` 重錄。重錄前看過受影響位置的畫面，並在回報裡告訴 user 哪裡變了、為什麼。理由：重錄等於宣布新地圖是對的，工具判斷不了好不好看。
- 新內容（聲音、水光、擺設）優先疊在生成結果之後做，不改生成器。
- user 2026-12-29：無盡版新遊戲不限種子；測試照舊只跑 `js/field-save.js` 的 `SEEDS` 十個，不為其他種子擴充。

## 開發服務埠

| 埠 | 用途 |
|---|---|
| 8080 | 手動試玩（`node tools/serve.mjs 8080`，`.claude/launch.json` 的 `deep-end`） |
| 8090 | Playwright 專用，測試自己起、跑完關 |
| 8093 | 給 user 玩的連續世界（`.claude/launch.json` 的 `field`） |
| 8097 | 協作 session 走查與截圖 |

- 開伺服器一律有閒置上限。`tools/serve.mjs` 與 `workbench/serve.mjs` 預設 30 分鐘沒人用就自己關，用 `--idle=<分鐘>` 調整。不要用 `--idle=0`，除非 user 要求常駐。理由：忘記關的伺服器會一直占用記憶體，也一直對外開著。
- 用其他工具起伺服器時，用 `timeout 60m <指令>` 包住，達到同樣效果。
- 自己開的伺服器，用完當輪就關，不等閒置上限。關 8093 時一併關掉手機用的轉接：`tailscale serve --http=8093 off`。
- 長時間檢查一次只跑一輪，最多同時 2 項。開新的一輪前先停掉舊的。理由：兩輪疊著跑會開出十幾個 `sh.exe` 和好幾 GB 的 `node`，拖慢 user 的電腦。

## 專案專屬工具

- `tools/outline.py`：在 repo 根目錄跑 `python tools/outline.py <檔> --min 20`
- `tools/build-audio.sh <來源資料夾>`：從 CC0 原始檔重建 `audio/*.mp3`，需要 ffmpeg；來源見 `audio/CREDITS.md`

## 資料格式

- 工作臺的房間檔與預設檔：物件類型與參數鍵只增不改名（`STATE.md`〈生效中的契約〉）。必須改名或刪除時，在 `DECISIONS.md` 加一行並改 `STATE.md`。

## 授權

- 補裝本機缺少的專案既有套件免問。依 manifest、鎖檔或專案實際引用與版本證據還原，保留既有版本與本機資料。例如只缺 npm 套件 `three`，就依鎖檔補回該套件，不改依賴宣告。名稱或來源不明時先查證，避免誤裝同名套件。
- 本輪驗證需要、現有工具無法滿足的免費測試套件，直接加到本專案的 `devDependencies`，同步鎖檔並核對差異。免問只涵蓋測試用途。移除、升級既有依賴、增加產品依賴、改工具鏈或 CI、付費與提權仍依原授權處理。
- 只維護 `main`，直接在 `main` 工作，不留長期分支或額外工作樹（user 2026-12-23：「合併分支到main 不要維護多個版本」）。`report/` 有自己的 git，只在本機，不進本專案也不推送。
- push `main` 放行（user 2026-11-20：「允許直推 main」）。push `main` 會立刻發布 GitHub Pages。force push 仍要先問。
- 冷審查可用 ChatGPT（user 2026-12-09：「授權 ChatGPT」）：透過 agents-with-chatgpt 連接器，只讀，每次新開一個 ChatGPT 對話、審完刪除；用 user 的 ChatGPT 訂閱，不另設上限。它看不到已 commit 的 diff，所以在 commit 前送審（`git_diff` 讀工作區）。這台電腦沒有這個連接器或連不上時，照 `docs/cold-review.md` 審。
- 美術諮詢可用 agy 的 Gemini Neon（user 2026-12-22：「單就在美術設計且agy可用時使用他有效諮詢意見」），範圍內免問。只問構圖、比例、光色、材質、氛圍、空間表現與介面視覺，只讀，不交給它製作、改檔或驗證。每個美術問題問一次，必要時追問一次，每輪合計最多 2 次。只送提問、相關截圖與參考圖，不送密鑰或個資。用不了就自己判斷並在回報註明，不換模型。問法照 [美術諮詢](agy.md#美術諮詢)。
