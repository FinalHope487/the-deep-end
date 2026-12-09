# 待決問題

**一題 ＝ user 看一次、答一次就結案的問題。** 這裡只寫問題本身與它為什麼存在，不寫選項。

user 答完的題當場刪除，內容依性質搬進 `DECISIONS.md`、`docs/troubleshooting.md` 或 `ROADMAP.md`。
user 答得不清楚時，刪掉原題，把未決的問題點寫成新的問題。

每一題都先寫在本檔，再用內建問答工具問，不要用純文字；沒有這類工具時在回報端上來。user 沒答的題留著，下次開工再問。

規則見 `docs/procedures/questions.md`。

---

## Q46 · 要不要把 12/07 安裝 collab-kit 的兩個本機 commit 和這輪的水面改動一起推上 main？

**為什麼有這題**：本輪的水面 commit（`0badb56`、`5ae9714`）排在兩個 2026-12-07 的本機 commit 之後：`ffa655e` 安裝 collab-kit（含 `tools/hooks/` 的 hook 程式與 `.claude/settings.json`）、`c8cb54b` 更新文件路徑。它們不是本輪做的。`docs/project-rules.md` 放行直推 main，但推 main 會立刻發布 GitHub Pages，而推本輪的 commit 必然連帶推出那兩個。
**沒答會怎樣**：四個 commit 都留在本機不推。水面改動在本機可用，只是 GitHub 上看不到。
