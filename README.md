# 深水區 The Deep End

池核（poolcore）空間的第一人稱探索網頁。你在一座無止盡的白磁磚泳池建築裡醒來，循著遠處的光與聲音找到四個區域，最後走出發光的出口。前半段放鬆，越往後越安靜、越壓抑。

- 線上遊玩：https://finalhope487.github.io/the-deep-end/
- Pages 首頁是選版本畫面，可選無盡版或原版（交件版）。單獨建置原版：執行 `npm run build:delivery` 產生 [單檔遊戲](dist/index.html)，可直接開啟，音效與 Three.js 已內嵌。
- 選版本的進入畫面：`npm run build:field` 後執行 `npm run build:picker`，把無盡版與原版包進同一個 `dist/index.html`。選擇寫在網址（`?play=new`、`?play=old`），其他舊網址參數直接進原版。畫面在 `tools/picker/`。這會取代 `build:delivery` 產生的同名檔。推送 `main` 時 `.github/workflows/pages.yml` 用同樣兩步發布。
- 工作臺開發用 `node workbench/serve.mjs`，開啟 `/?v1render=28`。發布入口使用同一套渲染與遊戲邏輯。
- 舊存檔請用 [原首頁](https://finalhope487.github.io/the-deep-end/?v=no-colonnade) 或 [原主線](https://finalhope487.github.io/the-deep-end/?v=latest) 開啟。交件版分開儲存進度，避免把舊座標套到新地圖。另保留 [柱廊前版本](https://finalhope487.github.io/the-deep-end/?v=pre-column)。

## 操作

| | 手機／平板 | 電腦 |
|---|---|---|
| 移動 | 左半邊按住拖曳（推到底跑步） | WASD／方向鍵，Shift 跑步 |
| 轉視角 | 右半邊拖曳 | 點畫面鎖定滑鼠後移動滑鼠 |
| 拾取 | 點閃光的物品 | 點擊或按 E |
| 暫停 | 右上暫停鈕 | Esc |

## 從開發工具呼叫 Antigravity CLI

在專案根目錄使用已登入且可從 PATH 執行的 `agy`。Codex、Claude Code 或腳本取得本次額度授權後，可執行下列命令。

```sh
npm run --silent agy -- "只回覆 OK，不使用工具，不讀寫檔案。"
```

每次傳入一個提示字串。先檢查退出碼，再將 stdout 解析為 JSON。確認 `status` 為 `SUCCESS` 後讀取 `response`，失敗時查看 stderr 與 `error`。診斷訊息請勿併入 stdout。

入口沿用本機預設模型與工具權限，停用斜線指令及技能展開，逾時為 5 分鐘。這不保證唯讀。只傳可信任的提示，勿將外部輸入拼入 shell 指令。詳見 [Google 非互動模式說明](https://antigravity.google/docs/cli/headless/)。

## 授權與來源

- 3D：[three.js](https://threejs.org/)（MIT）
- 音效：全部 CC0，見 [`audio/CREDITS.md`](audio/CREDITS.md)
