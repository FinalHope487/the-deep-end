# Parked

### [parked] Movement feel, K13 (water entry feedback), K14 (underwater look)
**具體細節**：Parked until the target is reached (`STATE.md`, the row for paused work).
**怎麼做**：Not planned.
**會改變什麼**：`workbench/js/move/`, `workbench/js/kit/`.
**做後回退代價**：Not known before a plan.

### [parked] Layout generator and game work (P0, P1, phase plan, v2, v3)
**具體細節**：Paused by the user on 2026-11-11 (`DECISIONS.md`). The old todo list: `archive/ROADMAP.md`.
**怎麼做**：Needs a new user decision. Then move the necessary files back from `archive/`.
**會改變什麼**：Game code in `js/`.
**做後回退代價**：Not known before a plan.

### [parked] 交件版未移植的主線改動（user 答「不做」，保留紀錄，2026-12-21）
**具體細節**：B1 新版日照、B2 間接採光、B4 牆地池底獨立材質、單一 HTML 打包（含 C10 外觀參數帶入）、D1 柱牆避讓、D2 16×16 密度限制、D3 柱池成組生成、D5 平底泳池、D6 固定 2 m 寬樓梯、D7 欄杆重新分配、D9 移除短牆、D10 泳池頻率與面積、D12 池核生成、D13 淺水大廳重做、D14 滑梯塔與設施重排、D15 拆牆擴池、D16 上下階高度可調。B9 焦散維持開著，不跟主線關閉。B11 高側窗 user 答「做」，但主線沒有在地圖上放窗，只有 B1 日照系統裡的檢查函式與除錯介面，B1 不做就沒有可移植的內容。
**怎麼做**：來源是 `main` 上 `18b8753` 之後的提交。
**會改變什麼**：B、打包不改地圖；D 會改地圖。
**做後回退代價**：逐項獨立提交，`git revert` 該提交。
