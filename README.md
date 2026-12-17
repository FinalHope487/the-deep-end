# 深水區 The Deep End

池核（poolcore）空間的第一人稱探索網頁。你在一座無止盡的白磁磚泳池建築裡醒來，循著遠處的光與聲音找到四個區域，最後走出發光的出口。前半段放鬆，越往後越安靜、越壓抑。

- 線上遊玩：https://finalhope487.github.io/the-deep-end/
- 單檔版：[`dist/index.html`](dist/index.html)（CSS 與 JS 全部內嵌，音檔在 `dist/audio/`）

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
