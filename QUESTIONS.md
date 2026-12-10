# 待決問題

**一題 ＝ user 看一次、答一次就結案的問題。** 這裡只寫問題本身與它為什麼存在，不寫選項。

user 答完的題當場刪除，內容依性質搬進 `DECISIONS.md`、`docs/troubleshooting.md` 或 `ROADMAP.md`。
user 答得不清楚時，刪掉原題，把未決的問題點寫成新的問題。

每一題都先寫在本檔，再用內建問答工具問，不要用純文字；沒有這類工具時在回報端上來。user 沒答的題留著，下次開工再問。

規則見 `docs/procedures/questions.md`。

---

## 光照要用哪一個方法？
三種方法的比較圖做好了（`workbench/out/light-test/index.html`，重產：`node workbench/light-test.mjs`）。只有你能選；發光物件、牆面反光與泛光都排在這個選擇之後。

## 只用預做房間接起來，流動性夠嗎？
三間示範房接好了（`node workbench/serve.mjs`，網址 `index.html?sheet=joined-demo&panel=1`）。走過才知道要不要加隨機生成。
