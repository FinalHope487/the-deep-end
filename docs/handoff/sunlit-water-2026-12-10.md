# 受陽光照的水：設計（2026-12-10）

讀者：實作的 Sonnet＋ChatGPT。觸發：ROADMAP〈受陽光照的水太暗，牆底那塊陽光顯得孤立〉開工時。

## 已定（`DECISIONS.md` 2026-12-10）

- 建在方法 1（`bounceFalloff` > 0，shader 有 `LOCAL_WATER_LIGHT`）上。`bounceFalloff` = 0 的舊路徑不變。
- dark-test 東牆底的掠射陽光保留原樣。
- 做兩個現象：A 水中散射、B 池底亮區透上來。不做細碎閃光、空氣光束。

## 現況（`workbench/js/kit/water.js` 片段 shader）

- 水體色 `body` 只由 `vLocalLight.rgb`（局部反射光）決定；`vLocalLight.a` = 1 表示陽光照得到這點，目前只用來關閉閃光。
- `path = depth / max(V.y, 0.06)`：斜看時路徑可到 16 倍深度，`T` 趨近 0，池底被水體色蓋掉；暗房裡水體色是暗的，所以受光池底從遠處看不見。

## 要做

1. 水面預設組新增 `sunScatter`（0–2，預設 0）。在 `LOCAL_WATER_LIGHT` 分支：`body += tint * sunCol * sunScatter * clamp(vLocalLight.a, 0, 1)`（加在 DEEP_TINT 之後）。與視角無關，所以從旁邊看也亮。
2. 水面預設組新增 `floorPathCap`（1–16，預設 16＝現狀）：`path = depth / max(V.y, 1.0 / floorPathCap)`，上限調小時斜看仍透出池底。
3. 兩個參數進 `workbench/js/params.js` 的 water 區，側邊欄可調。預設值下所有既有畫面逐像素不變。
4. 新增預設 `looks/water/` 一組示範值與 sheet `dark-test-d3-sunwater`，用 `turn-wet`、`opening-wet`、`sunlit` 與一個從大廳南端往北看窗的視角（user 截圖的確切相機位置未記錄；可用 (4.5, 1.4, 12.5) 看向 (3.5, 2.6, 0.5)）出前後對照圖。

## 驗收

- feel-check 新增檢查：兩個鍵的範圍、預設值、shader 片段存在；mutation 各自讓檢查失敗。
- 既有視角在預設值下與 HEAD 像素相同。
- 對照圖：受光池段從 `turn-wet` 與 user 視角看得出亮且帶水色；陽光照不到的水不變。
- 外觀與數值由 user 用側邊欄調，agent 不稱接受。
