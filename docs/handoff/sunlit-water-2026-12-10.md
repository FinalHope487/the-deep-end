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

1. 水面預設組新增 `sunScatter`（0–2，預設 0）。在 `LOCAL_WATER_LIGHT` 分支：`body += tint * sunCol * sunScatter * clamp(vLocalLight.a, 0, 1)`（加在 DEEP_TINT 之後）。散射色項本身不依賴視角；最終貢獻仍乘 `bodyA = (1-F)(1-T)`，掠射角的 Fresnel 反射會壓低它。
2. 水面預設組新增 `floorPathCap`（1–16，預設 16＝停用）：只在 Method 1（`LOCAL_WATER_LIGHT`）、陽光色大於 0、`vLocalLight.a` 大於 0 的水面生效，`path = depth / max(V.y, mix(0.06, 1.0 / floorPathCap, sunMask))`，上限調小時斜看仍透出池底。16 是停用值，不是代入 1/16：原式的下限是 0.06（最大路徑 16.67 倍深度），1/16 = 0.0625 讓最大吸收路徑短約 4%，預設畫面就無法保證逐像素相同（實際像素差視吸收、haze、Fresnel 而定）；陰影裡的水（`sunMask` 0）也保持原路徑。
3. 兩個參數進 `workbench/js/params.js` 的 water 區，側邊欄可調。預設值下所有既有畫面逐像素不變。
4. 新增預設 `looks/water/` 一組示範值與 sheet `dark-test-d3-sunwater`，用 `turn-wet`、`opening-wet`、`sunlit` 與一個從大廳南端往北看窗的視角（user 截圖的確切相機位置未記錄；可用 (4.5, 1.4, 12.5) 看向 (3.5, 2.6, 0.5)）出前後對照圖。

兩個效果都是藝術近似（沿用水面頂點的陽光可見性，不是沿視線積分的散射，也不是池底的受光遮罩），不是物理模型。對照圖若顯示亮區仍不連續，如實回報，不用加強度掩蓋。

## 驗收

- feel-check 新增檢查：兩個鍵的範圍、預設值、shader 片段存在；mutation 各自讓檢查失敗。
- 既有視角在預設值下與 HEAD 像素相同。
- 對照圖：受光池段從 `turn-wet` 與 user 視角看得出亮且帶水色；陽光照不到的水不變。
- 外觀與數值由 user 用側邊欄調，agent 不稱接受。
