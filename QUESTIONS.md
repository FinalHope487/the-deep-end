# 待決問題

**一題 ＝ user 看一次、答一次就結案的問題。** 這裡只寫問題本身與它為什麼存在，不寫選項。

user 答完的題當場刪除，內容依性質搬進 `DECISIONS.md`、`docs/troubleshooting.md` 或 `ROADMAP.md`。
user 答得不清楚時，刪掉原題，把未決的問題點寫成新的問題。

每一題都先寫在本檔，再用內建問答工具問，不要用純文字；沒有這類工具時在回報端上來。user 沒答的題留著，下次開工再問。

規則見 `docs/procedures/questions.md`。

---

## Q48 · 冷審查要不要改用 ChatGPT，並把它寫進 `docs/project-rules.md` 的授權？

**為什麼有這題**：user 要補做 `64802d3`（左鍵拖曳轉視角）的冷審查，並問會不會用 ChatGPT。`docs/cold-review.md` 規定審查者依序選：全新獨立子代理 → 另一個 agent 工具（只有 `docs/project-rules.md` 明列該工具與授權範圍才可用）→ 主 session 自查。`docs/project-rules.md`〈授權〉目前只有「push `main` 放行」，沒列 ChatGPT；新增授權只能來自 user 明說。
**沒答會怎樣**：冷審查照預設用全新的獨立子代理。
