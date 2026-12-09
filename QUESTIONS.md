# 待決問題

**一題 ＝ user 看一次、答一次就結案的問題。** 這裡只寫問題本身與它為什麼存在，不寫選項。

user 答完的題當場刪除，內容依性質搬進 `DECISIONS.md`、`docs/troubleshooting.md` 或 `ROADMAP.md`。
user 答得不清楚時，刪掉原題，把未決的問題點寫成新的問題。

每一題都先寫在本檔，再用內建問答工具問，不要用純文字；沒有這類工具時在回報端上來。user 沒答的題留著，下次開工再問。

規則見 `docs/procedures/questions.md`。

---

## Q50 · 照「抽象程度」分工後，第 1 步先開工哪幾項、Sonnet 用什麼方式跑？

**為什麼有這題**：user 答 Q49 時要求先分工：哪些只有 Opus 做得到，哪些 Sonnet 搭配 ChatGPT 就能完成，判斷標準之一是任務夠不夠抽象。分工結果在 `docs/components-plan.md` 第 2 節的「Who builds」欄。開工仍要 user 在對話裡說（`docs/components-plan.md`）。另一個限制：agents-with-chatgpt 開著時 hook 會擋掉子代理，所以 Sonnet 只能另開一個 session 跑，而開新 session 要 user 主動要求。
**沒答會怎樣**：第 1 步不開工。
