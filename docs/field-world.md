# 連續世界（`js/field.js`）

從 v1 的不規則區域長出來的多層連續空間。狀態：POC，待 user 實走驗收。

## 不可退讓

- 沒有「房間」這個單位。不先生成房間再用走道連接。連續空間要占可走面積 85% 以上，窄通道 8% 以下，樓梯與環廊另計。
- 全世界同一種磁磚。明暗與色調只由位置和光決定，不屬於任何區域或樓層。
- 畫面、碰撞、光都讀同一個 `column(x, z)`。

## 檔案

| 檔 | 負責 |
|---|---|
| `js/field.js` | 地面高低、實體、水、柱、窗、燈，以及 `column()` 與玩家介面 |
| `js/field-layers.js` | 上層的大片地面、天井與樓梯。樓梯由上層邊緣向外搜尋，接得到才蓋 |
| `js/field-line.js` | 主線，以及每一處回主線的方向（`far`、`home`） |
| `js/field-light.js` | 光在空氣裡擴散，回傳玩家周圍的光體積 |
| `workbench/field.html`、`workbench/js/field-*.js` | 可走頁面、網格、著色 |

## 指令

| 用途 | 指令 |
|---|---|
| 開頁面 | `node workbench/serve.mjs --port=8093`，開 `/field.html?seed=28` |
| 結構檢查 | `node workbench/field-check.mjs [種子…]`，加 `--controls` 跑破壞測試，加 `--maps=<目錄>` 畫圖 |
| 截圖與每幀時間 | `NODE_MODULES=<有 playwright 的 node_modules> node workbench/field-shots.mjs` |

## 還沒做

- 視野隨時間變差與異常（舊分支 `codex/block-gen` 的 `js/block-dread.js`、`workbench/js/block-anomaly.js` 可搬）。
- 參考圖的拱、斜牆、曲面天花；《POOLS》整理出的遠處亮拱門、深水步道、高窄水巷、沉入黑水的樓梯。
- 後三個地標沒有碰撞。水面只映光與燈，不映幾何。手機實機與單一 HTML 未驗。
- 範圍固定 384 × 384 m，生成約 6–12 秒。
