# 待決問題

**一題 ＝ user 看一次、答一次就結案的問題。** 這裡只寫問題本身與它為什麼存在，不寫選項。

user 答完的題當場刪除，內容依性質搬進 `DECISIONS.md`、`docs/troubleshooting.md` 或 `ROADMAP.md`。
user 答得不清楚時，刪掉原題，把未決的問題點寫成新的問題。

每一題都先寫在本檔，再用內建問答工具問，不要用純文字；沒有這類工具時在回報端上來。user 沒答的題留著，下次開工再問。

規則見 `docs/procedures/questions.md`。

---

### 要把「開工檢查 kit 新版」的逾時風險回報給 collab-kit-init 嗎？
`tools/hooks/collab_hook.py:763-777` 先把待答題記為「已列給 user」，再連網查新版，最後才輸出。網路和機器都很慢、超過 hook 的 10 秒上限時，那一次開工會看不到待答題，結束時也不會再提醒。這是 kit 的檔，在本專案改會被重裝蓋掉。
