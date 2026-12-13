# 測試退場

觸發：已獲授權的獨立退場任務，或核准的階段移交。讀者：退場專責 agent 與覆核者。

## 接案

1. 先讀 `STATE.md` 與 `docs/testing.md`，核對暫停範圍、案例入口與保留條件。依 `ROADMAP.md` 或本次明確委派鎖定一個入口，記下版本與允許改動的檔案。階段移交例外，範圍依下節。
2. 分清唯讀盤點和執行退場。盤點先看原始碼、斷言、引用與既有紀錄。足以判斷就停，不跑測試或建置。只在獲准執行時改指定測試、相關入口和清單。不要改產品或兼做功能開發。
3. 動手前寫明要降低哪種成本、代表性改動與基準。按相同環境、輸入和驗證需求，比對耗時、實跑案例、資料列和昂貴初始化次數。區分報表行數與實際工作量。
4. 拆看建置、啟動、資料準備和案例耗時，優先處理可安全縮減的最大耗時來源。大部分耗時未定位時，先查既有紀錄，缺分段資料留到下次必要執行再量，不為盤點跑全套。單次取樣不推論趨勢。

## 逐案判斷

一般退場不得淨增常駐案例。按可獨立驗證的行為核對「新增數 − 移除數 ＝ 改後總數 − 改前總數」，不得用 PASS 行數代算。唯一例外是維持既有防護必須以多案替代舊案，列出原故障、替代證據與淨成本變化。發現新覆蓋缺口另記 `ROADMAP.md`，不在退場中補測。舊案未退、只疊加新檢查不算替代。

因無法單跑而接案時，依 `docs/testing.md`〈案例粒度〉評估篩選或拆分。比對同一局部改動前後實際執行的案例與初始化次數，核對完整清單與必要對照不變。能獨立選取就停，不為拆分刪減覆蓋。

精簡資料要逐一重現原故障，確認保留案例各自仍抓得到。一次性探索資料的退場期限不套用到仍有獨立價值的回歸案例。

審查現有測試時，逐項看斷言。同一案裡可能同時有有效和脆弱的檢查。例如 shader 的輸入資料長度正確，不能替逐字比對公式背書。先證明替代檢查能抓到原故障，再換掉字串斷言。多組檢查遍歷同一批房間時，分開看讀檔、解析與各組獨有的行為，別把重複準備當作重複覆蓋。

- 逐條對照「仍有效的契約 → 唯一能抓的故障 → 成本」。先刪失效目標與無效斷言，合併重複覆蓋，保留不同邊界。能下移就用低成本測試重現同一故障，保留必要的真實接線。仍有獨立價值但不必常跑的改為條件觸發，寫明入口與觸發條件。只拆檔或參數化而仍執行所有資料列，不算減少執行量。
- 退場前列出移除理由、替代案例或目標失效依據、失去的覆蓋；替代案例須證明能抓到同一故障。同步更新指令、清單與數量，記錄相關結果和可比耗時。禁止因慢、紅燈或數量多直接刪除、永久 skip、放寬斷言或加大 timeout。有效核心保護不能消失。階段測試優先遵守下方移交與刪除限制。

## 驗證與交接

- 唯讀盤點可交付結論。執行退場須保留有效防護，且證明預定成本下降才算達標。合併 PASS、隱藏輸出或把同一工作移到必跑的建置階段都不算減量。只證明少跑就只報少跑。
- 成本未降、防護流失或證據不足，標「退場未達標」，列原因與下一步。不得以全綠、增加覆蓋或改善可讀性結案。主流程按同一標準核對，不接受未達標的改動作為退場成果。
- 依 `docs/testing.md` 選測表執行。只刪過期案例且沒改共用邏輯時，核對剩餘清單、入口及殘留引用。合併或替換時跑替代案例。改動共用準備時驗受影響的消費者。
- 按「完成項／未完成項／邊界衝突」回報上述證據及未驗範圍。主流程獨立核對 diff、覆蓋與結果，單獨提交。沒有可比數據時不宣稱加速。
- 中斷時把未決案例、版本與已驗證結果留在原待辦。續接先核對授權、版本與差異，只補未完成或已失效的部分。

## 階段移交

本節優先於一般退場流程。專責 agent 不能取代規格核准或獨立審查。測試作者與交付要求見 `docs/testing.md` 的 Phase Tests。

Do not delete a phase test during a phase or immediately after its acceptance.

Use this order at every transition:

1. Finish the current phase and obtain the user's acceptance.
2. Obtain the user's approval of the changes to the next phase spec.
3. Have the independent reviewer compare every resident and retained phase test with the full approved goals of the next phase, including goals inherited from earlier phases.
4. Have the reviewer identify each test whose guarded goal was removed or contradicted. Keep tests whose goals remain valid. Do not treat an inherited protection as removed only because it is not a new feature.
5. Delete all identified tests before development of the next phase. Do not allow a grace period.
6. Commit the deletions. Record each deleted test and its last run log in a dated decision file.
7. Start the next phase only after the deletions and record are complete.

If a file holds both obsolete and valid test cases, have the reviewer deliver a full replacement file and SHA-256 that keeps the valid cases. Save it as delivered during the phase transition. Record the removed test cases, guarded check identifiers and last run logs. Do not let the implementer author a test change.
