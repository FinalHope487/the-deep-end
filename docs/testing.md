# 測試選擇與退場

## 先決定跑到哪裡就停

第一次選測看本輪完整 diff（含新增檔），說出「這處改動可能讓哪個可觀察結果出錯」。沿實際依賴找消費者，選能抓到錯誤的最小入口。混合改動取聯集、去重。只改測試時，從測試往使用它的案例追，別把它匯入的產品模組當成也被修改。

重試只補尚未通過的必要案例，加上自上次驗證後受新改動或環境影響的案例。例：`test:fast` 在 Node 的 N03 失敗，僅修其專用資料，就跑 N03，再補被 `&&` 擋下的 Chromium。若 Chromium 已獨立通過且輸入未變，連這一步也省下。commit / push 沿用有效結果，不重跑原套件。

| 改動 | 驗到這裡就停 | 不要順手跑 |
|---|---|---|
| 純盤點、審查或評估測試去留，尚未改檔 | 先查入口、依賴、斷言與既有紀錄。能判斷就停。若仍有具體疑問只能靠執行回答，先說明哪個結果會改變判斷，再跑最小必要案例 | 靜態證據足夠時禁止跑測試或建置。單次綠燈不能證明覆蓋重複，單次計時不能證明耗時趨勢 |
| 只改說明、註解，無執行差異 | T0，`git diff --check` 與相關文件檢查 | 任何行為測試、建置 |
| 只改測試案例、斷言、預期值或案例專用資料 | 跑新增或改動的案例，確認有被選中、執行且結果正確。常駐防護判定有變時依 Mutation Validation 只驗受影響故障 | 改名只核對篩選與執行，不做 mutation。不要連跑同模組其他案例、被測產品的全部消費端或其他層 |
| 只改測試共用 helper、fixture、setup | 只跑直接與間接使用它的案例。若會改共享狀態或順序，合跑受影響的組 | 沒用到它的組、其他環境 |
| 只改測試探索、篩選、runner 或測試指令 | 核對入選清單、數量及排除項。只變選取時用清單或代表例確認；改執行語意時跑所有受影響的組，核對失敗會傳出非零退出碼 | 不受設定控制的套件、發布建置 |
| 只移除或合併測試 | 依〈哪些測試值得寫與保留〉核對保護範圍、入口與殘留引用，執行替代案例。純刪過期案例且無共用變更時只核對剩餘清單 | 為湊回舊數量重跑整套 |
| 產品程式、執行設定、正式資料或建置輸入也變了 | 依 `docs/procedures/verification.md` T1–T3 加入受影響的行為、契約與消費端 | 以「有改測試」縮掉產品驗證，或因檔名含 test 就當成測試專用資料 |

- 只有全域影響或沿依賴追查仍無法界定才升 T4。先列出追過的依賴、未知範圍與為何小集合抓不到。單一入口不能切分時只跑該入口，說明限制；不得擴到別套。另有 user 明示或階段驗收要求時照指定範圍。
- T4 逐一列出涉及的入口與缺口。`test:fast` 只涵蓋遊戲常駐兩層。漏選、跳過、失敗或因暫停而不能執行的必要驗證都不能算通過。

## 本專案的最小入口

| 觸發條件 | 入口與邊界 |
|---|---|
| 遊戲常駐 Node 案例或受保護的行為變動 | 單案入口例如 `node --test --test-name-pattern="N22:" tests/unit/save.test.mjs`。整檔受影響就省略名稱篩選。只有整層受影響才跑 `npm run test:unit`。該指令已指定檔案，尾接檔名不會縮小範圍 |
| 只改發布版 Chromium 案例，或影響 v1 單檔啟動與輸入 | `npm run test:e2e`，已自建暫存版。不要再跑 `npm run build` 或額外跑 Node。建置本身的案例也只用測試自己的暫存輸出 |
| 兩層常駐防護全部受影響 | `npm run test:fast`（`npm test` 同義）。只影響部分 Node 加 Chromium 時分別聚焦。這兩個別名都不含工作臺、階段測試或 v2 真瀏覽器驗收 |
| v2 Worker 協議本身有改動，即使啟動畫面沒改 | 驗受影響的單測與消費端，並依 Conditional V2 Browser Acceptance 做一次真瀏覽器驗收。單測或 v1 Chromium 都不能替代 |
| 工作臺碰撞、房間解析、預設值契約、主程式、面板、水與光照行為，或修改 feel-check 案例 | `node workbench/feel-check.mjs` 目前沒有案例篩選，只跑此入口一次。互動或外觀另取該情境操作或截圖證據。純調色、手感或構圖未動上述契約時只驗該畫面或操作 |
| 工作臺特定流程或對應測試變動 | 只選命中的入口。伺服器存取用 `node workbench/serve-check.mjs`，視窗縮放用 `node workbench/resize-check.mjs`，點燈陰影用 `node workbench/shadow-check.mjs`，串接路線可達性與光照貼圖大小用 `node workbench/route-check.mjs <sheet>`。不成套連跑，不連帶跑遊戲 |
| 階段規格要求的驗收或改動影響保留的階段目標 | 依下方 Phase Tests 用對應的 `npm run test:p0` 或 `npm run test:p1`。目前依 `STATE.md` 暫停，不為一般工作重啟。v2 真 Worker 只依下方觸發條件驗收 |

## 哪些測試值得寫與保留

審查現有測試時，逐項看斷言。同一案裡可能同時有有效和脆弱的檢查。例如 shader 的輸入資料長度正確，不能替逐字比對公式背書。先證明替代檢查能抓到原故障，再換掉字串斷言。多組檢查遍歷同一批房間時，分開看讀檔、解析與各組獨有的行為，別把重複準備當作重複覆蓋。

- 核心運算、碰撞邊界、存檔往返、狀態轉移、錯誤復原測公開結果與不變量。新契約先證明能失敗，修缺陷先重現再轉綠；已有案例能重現就沿用。重構只補缺少的保護。外部接線只在真邊界留必要的契約或煙霧測試。
- 不為每個房間、種子、預設或 bug 複製同一斷言。禁止以原始碼字串、shader 排列、私有呼叫次數、巨量 mock 或複製實作當答案。明定的匯入禁令可直接檢查依賴邊界。視覺喜好、手感數字與探索原型留一次性證據，不鎖成快照。元件展示仍需依 `docs/components-plan.md` 驗碰撞，可共用案例。
- 每次增改測試先查現有覆蓋，指出新增能獨立抓到的失敗與保留期限。優先擴充共用不變量。一次性驗收通過後移除腳本，保留結果。只在特定流程有價值的慢測試獨立按需執行，不掛進預設測試或建置。遊戲常駐另須符合下方四項條件。改變常駐防護的判定邏輯時，只對變動的故障做下方 Mutation Validation；改名、排版不重做。
- 新增常跑案例、同一入口可比實測時間持續上升、超出下方預算或功能退役時，檢視該入口。用既有日誌對照相同環境、範圍與耗時，分清建置、啟動和案例成本。缺資料就從下次必要執行開始記，不為盤點重跑全套。
- 逐條對照「仍有效的契約 → 唯一能抓的故障 → 成本」。先刪失效目標與無效斷言，合併重複覆蓋，保留不同邊界。能下移就用低成本測試重現同一故障，保留必要的真實接線。仍有獨立價值但不必常跑的改為條件觸發，寫明入口與觸發條件。只拆檔或參數化而仍執行所有資料列，不算減少執行量。
- 退場前列出移除理由、替代案例或目標失效依據、失去的覆蓋；替代案例須證明能抓到同一故障。同步更新指令、清單與數量，記錄相關結果和可比耗時。禁止因慢、紅燈或數量多直接刪除、永久 skip、放寬斷言或加大 timeout。有效核心保護不能消失。階段測試優先遵守下方移交與刪除限制。

## Resident Guard Criteria

Put a test in the resident guard suite only when all conditions are true.

1. One failure can stop the game, block core play, lose valid progress, or break a release.
2. A change in shared code can cause the failure without a direct edit to the affected feature.
3. The test detects the failure through an observable result.
4. The test meets the commit guard time budget.

Do not put a test in the resident guard suite only because its feature is important.

Do not keep resident guards for exact room shapes, random draw shares, decorative values, visual details, or old implementation choices.

A green test that cannot detect its target fault is not a valid guard.

## Resident Test Inventory

The resident set contains nine Node tests and one Chromium test.

| File | Cases | Protected failure |
|---|---:|---|
| `tests/unit/build.test.mjs` | 2 | Release build loses required modules or overwrites source files |
| `tests/unit/chunks.test.mjs` | 1 | Required chunks never finish loading |
| `tests/unit/world.test.mjs` | 2 | V1 generation changes with query order or required objectives are unreachable |
| `tests/unit/save.test.mjs` | 1 | Valid saved progress is lost or an invalid position is trusted |
| `tests/unit/gen2.test.mjs` | 1 | The default v2 world changes with query order or its spawn is blocked |
| `tests/unit/player.test.mjs` | 1 | A v1 or v2 player enters solid geometry |
| `tests/unit/gen2-s2-client.test.mjs` | 1 | Failed Worker requests cannot reject and recover |
| `tests/e2e/core-release.spec.js` | 1 | A fresh single-file v1 release fails to start or accept player input |

Total: nine Node tests and one Chromium test.

The browser resident test covers the v1 release.

It does not cover v2 browser activation or a real v2 Worker startup.

This is an explicit time-budget reduction.

The unit tests still cover the default v2 spawn, v2 collision, and S2 Planner failure recovery.

Do not describe these unit tests as a substitute for real browser Worker activation.

## Run Commands and Limits

The limits include process startup, build time, and browser startup.

| Command | Maximum wall-clock time |
|---|---:|
| `npm run test:unit` | 15 seconds |
| `npm run test:e2e` | 35 seconds |
| `npm run test:fast` | 60 seconds |

Only for a full resident run, expect:

- Node: nine passed, zero failed, zero skipped.
- Chromium: one passed, zero failed, zero skipped.
- Total: ten tests.

For a commit that changes code or behavior covered by a retained phase test, run every affected retained test through its official acceptance command before the commit. Do not commit when a required test fails or has not run.

Do not increase a timeout to hide slow tests.

The browser test uses a fresh release build.

It waits for the real page to become ready.

A page that has not become ready is not a passed browser test.

If the release cannot start within the required time, report the failure.

Do not replace a real boot check with an assertion that only checks the HTML file or HTTP status.

Do not claim compliance without measured wall-clock results.

## One-Time Acceptance Tests

Use a one-time test when a feature change needs proof.

Examples include:

- A new room form.
- A special stair, ladder, or slide.
- A new S2 bridge or S3 room connection.
- A mesh face or visual effect.
- A multi-seed world corpus.
- A GPU or memory performance target.
- A changed save or load flow.
- A v2 browser Worker startup or activation change.

Choose the smallest test that can detect the expected error.

Run it during feature acceptance.

For phase work that adopts the Phase Tests section, follow that section.

For all other work, remove a one-time test after acceptance unless it meets all four Resident Guard Criteria.

Keep the test result and Git history.

Do not require one permanent test for each former N01-N26 invariant.

## Phase Tests

Apply this section to each phase of work whose approved spec or user decision names this section.

Each phase test guards a goal of the approved spec. Keep the test while that goal remains valid. Remove obsolete tests only during the approved phase transition described below.

### Test authorship

Before development of each step, fix the current spec goal and its observable test contract.

Have an independent reviewer write the test before the implementer builds the step. The reviewer is a person or agent other than the implementer.

Require the reviewer to deliver the full test file, the acceptance check identifiers it guards and its SHA-256 hash.

List the guarded check identifiers in each reviewer-written test file.

Save the file exactly as delivered. Verify its SHA-256 before the first run and before the final commit.

Run the test and record the output. Show that the test detects its intended failure.

Do not let the implementer edit a reviewer-written test.

If a test is wrong or unclear, send its check identifier, spec reference and failing output to the reviewer.

Only the reviewer may deliver a corrected test file and new SHA-256. Save that replacement exactly as delivered and verify it before use. Do not remove test coverage to fix an incorrect test.

If the spec rules conflict, stop the affected step and ask the user. Do not change a test to avoid the conflict.

### Retention and execution

Keep each phase test while its guarded goal remains in the effective spec, including goals inherited from earlier phases.

Do not remove a phase test after phase acceptance or because it fails the resident guard criteria.

Put a test in the resident suite only when it meets all four Resident Guard Criteria above and the command time limits above.

Retain other phase tests outside the resident suite. Run them through a separate official acceptance command.

Add that command when the tests are created.

Before phase acceptance, run all applicable retained phase tests and record their results. Follow the Run Commands and Limits section for commit and push checks.

Do not omit a required test because it is slow. Do not increase the resident limits to include it.

Record each test file, check identifier, command, result, elapsed time and execution output.

Keep frame-rate, network-speed and real-browser checks as separate acceptance procedures when they do not meet all four resident criteria. Keep their evidence in the phase report.

### Removal at a phase transition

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

## Conditional V2 Browser Acceptance

The resident browser test does not boot v2.

A cold v2 Worker activation can exceed the resident time budget.

Run a separate one-time v2 browser acceptance when a change affects:

- `js/gen2-s2-client.js` or its Worker protocol.
- Worker file paths or module loading.
- The v2 activation and loading flow.
- V2 player movement or chunk loading.
- The release build of v2 modules.
- Save continuation into v2.

Use the real release or source page, as appropriate to the change.

Confirm that v2 becomes ready, can enter play, loads required chunks, and accepts actual movement.

Use a timeout based on the feature acceptance requirements. Do not force this slow acceptance into the 35-second resident browser limit.

Record the actual elapsed time and result.

Remove the one-time test after acceptance.

## Mutation Validation

A resident guard must fail for a representative critical fault.

A mutation audit must:

1. Apply one fault in an isolated worktree.
2. Run the target test.
3. Confirm that the target test fails for the intended reason.
4. Restore the source.
5. Confirm that the target test passes again.
6. Confirm that no production source diff remains.

Do not run two mutations at once.

A killed mutation proves sensitivity to that fault. It does not prove full coverage of all related faults.

The initial consolidation uses ten mutations, M01-M10.

When a resident guard changes, validate only its affected faults. Do not repeat the initial audit for unrelated changes.

## Safe Release Build Testing

Do not rebuild the user's `dist/index.html` during a Playwright test.

The resident browser test calls `tools/build.mjs` with an explicit `--out` path.

Each run uses a new directory under:

    work/.resident-release-*

The existing `tools/serve.mjs` provides HTTP access.

The test checks the fresh HTML and required Worker files.

It runs the v1 application in real Chromium.

On completion, it removes only its own output directory.

At startup, it may remove old test-owned directories with this prefix directly under `work/`.

The `work/` directory is shared with other project tasks.

Do not remove the entire `work/` directory.

Do not remove unrelated files or directories under `work/`.

Do not move, reset, overwrite, or delete the user's existing `dist/index.html`.

Do not use a Playwright global setup that rebuilds the default `dist/` directory.

## Failure and Recovery

If a resident guard fails, do not commit the result as accepted.

If a browser boot times out, collect page errors, console errors, resource failures, and page state.

Distinguish a real startup error from a slow cold startup when the evidence permits.

Do not claim that a timeout alone proves either cause.

If a test uses an API that does not exist, report the exact error.

Do not skip a selected resident guard.

Do not change production code to make a test consolidation pass.

Do not silently remove a failure condition.

When execution and planning roles are split, only the planning owner writes corrected test content.

## Manual and Conditional Acceptance

Resident guards do not cover every game feature.

Run a focused acceptance check when a change can affect:

- Long-distance world connections.
- Special stairs, ladders, slides, or water movement.
- Mesh geometry and visible surfaces.
- Long-play resource use.
- Worker races across seed changes.
- Real v2 browser activation.
- Save compatibility beyond the core format.
- Physical-device frame rate and touch input.

Use a real browser for interactive behavior.

Use a real device for physical-device performance claims.

Do not treat a fixed-seed green test as proof that all generated worlds are valid.

## Change and Reporting Rules

Report the commands and actual outputs.

Report pass, fail, and skip counts.

Record wall-clock time for commands actually run.

For mutation audits, record results and the clean source check.

When retiring tests, record deletions and the retained inventory.

Do not report a test as passed unless it ran.

Do not claim v2 browser coverage from the v1 resident test.

Do not modify unrelated user files.

Keep the resident policy small. Any expansion needs a specific game-wide failure and a test that can detect it.

## Retired Test Policy

The former N01-N26 retention rule is retired.

The old smoke, full unit, full desktop, and automatic performance tiers are retired.

Historical test names and results may remain in Git history, handoff documents, and older devlog entries.

Historical references do not make old tests active.
