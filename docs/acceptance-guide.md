# 驗收指南

讀者：user。只列要人看才能判斷的項目。每一項寫：在哪裡看、跟什麼比、要看什麼、回報什麼。項目清單與完成紀錄在 `ROADMAP/review.md`；驗收後由 agent 刪掉那一列。

## 一頁看完：驗收總覽

`workbench/out/acceptance/index.html`：每項一組截圖、參考圖、要看什麼，截圖下的「開來看」直接開那個場景（要先跑下面第 1 步的伺服器）。重產：`node workbench/acceptance.mjs`；只重拍某幾項：`node workbench/acceptance.mjs 16 36`。項目與文字在 `workbench/acceptance.mjs` 的 `ITEMS`，和本檔一起改。

## 怎麼打開

1. 在專案根目錄跑 `node workbench/serve.mjs`。
2. 用內建瀏覽器打開 `http://127.0.0.1:8080/index.html?sheet=<sheet 名>&camera=<相機名>`。
   - 加 `&panel=1` 打開側邊欄（調數值、切光照方法、切圖層檢視）。
   - 加 `&method=m1` 或 `&method=m2` 切光照方法；加 `&quality=low` 看低成本版。
   - 不加 `camera` 時從 `main` 開始；可以用鍵盤走動，Shift 跑。
3. 「本機圖」指 `workbench/out/` 底下的檔案，直接打開看。它們不進版本庫，要重產請叫 agent。
4. 參考圖在 `pictures/`。

## 共通基準

- 元件類（契約〈元件優先〉）：參數涵蓋參考圖裡出現的變體，而且在展示房裡輪廓清楚，就算過。不要求像某張圖的整體畫面；外觀數值（顏色、亮度）之後用側邊欄調。
- 外觀機制類（霧、焦散、光澤、泛光……）：預設值下舊畫面不變；打開後效果認得出來、方向對、沒有破圖。最後的數值是你用側邊欄調，不是這次驗收的範圍。
- 碰撞類：走過去會被擋，不會卡住、不會穿過去、不會被彈到別處。

## 怎麼回報

每項回一句，三選一：

- **接受**：例「16 接受」。
- **不接受**：寫出網址（含 `sheet`、`camera`、`method`）和看到的問題，例「16 不接受：`?sheet=wall-paths&camera=paths-wet`，環牆頂面在水裡那側有一條黑線」。能附截圖更好。
- **先擱著**：要等別的項目（例如光照調好）才判斷得了的，寫等什麼。

一次回很多項可以用清單。

---

## 元件（形狀、碰撞）

元件展示房 `component-gallery`：左半乾、右半在水裡，每個元件兩個相機 `<名>-dry`、`<名>-wet`。

| 項目 | 看哪裡 | 基準 | 要看的 |
|---|---|---|---|
| 7 門洞 | 相機 `doorway-dry`、`doorway-wet` | 門頂可以高到天花板；斜坡穿過門洞；頭會撞門頂 | 走過門洞：高的門過得去，矮的門頭被擋；斜坡走得上去 |
| 8 柱子 | `column-round-*`、`column-square-*`、`column-funnel-*` | `pictures/` 中的圓柱、方柱、上寬下窄的柱 | 三種形狀輪廓清楚；繞柱走會被擋、會順著滑開 |
| 9 窗列與壁龕 | `window-row-*`、`niche-row-*` | 參考圖的一排長窗、牆上凹格 | 窗能看穿到外面；壁龕有後壁；高度與間距像圖 |
| 10 拱形開口 | `arch-round-*`、`arch-segmental-*` | `pool12` 的半圓拱、淺弧拱 | 拱頂曲線平順；拱下走得過、頭會撞到拱邊 |
| 11 平台與島 | `platform-*`、`island-*` | 池邊平台、水中島 | 低平台走得上去，高的島走不上去；水中那組露出水面的高度 |
| 13 入水階梯 | `stairs-*` | 參考圖走入池中的階梯 | 每階等高；從乾地一路走進水裡、再走出來 |
| 14 欄杆 | `railing-*` | 參考圖池邊欄杆 | 立柱與扶手比例；光從間隙透過；人過不去 |
| 15 池梯 | `ladder-*` | 參考圖的不鏽鋼池梯 | 兩根側桿、踏桿、支架看得出是池梯；人過不去（不能爬是設計如此） |
| 17 天花板／地板開口 | `surface-opening-*` | 天窗、地板洞 | 天窗透進天空與陽光；地板洞四周有往下的牆；人走不進洞 |
| 18 螺旋梯 | `spiral-stair-*` | 參考圖的螺旋梯 | 中柱與踏板形狀；踏板之間透光（不能爬是設計如此） |
| 20 小道具 | `props-dry`、`props-wet` | 方塊、牆上的橫條格柵 | **格柵只做過數值檢查，沒有人放大看過**：靠近看橫條是否整齊、透光；高掛的格柵下面走得過 |
| 12 下沉泳池＋19 水井 | `?sheet=pool-shaft`，相機 `pool-dry`、`pool-wet`、`shaft-dry`、`shaft-wet` | 參考圖中比周圍低的池、往下很深的井 | 池比地面低、水位比主水面低；井往下看得出深；人走不進井 |
| 16 曲牆、斜牆 | `?sheet=wall-paths`，相機 `main`、`paths-dry`、`paths-wet`、`pool12`；本機圖 `item16-vs-pool12.png` | `pool12` 左邊那道彎牆 | 斜牆、四分之一圓弧、環牆、圓端低牆四種輪廓清楚；磁磚沿牆排、環牆接縫對齊；貼著曲牆走會順著滑；`&method=m2` 下曲牆有三角形色塊是已知問題（記在 `ROADMAP/later.md`），不算這項的錯 |
| 38 池梯扶手彎回池岸 ＋ 39 截圖比例 | `?sheet=pool1-grab`；或 `node workbench/shots.mjs pool1-grab --stage=final --out=pool1-grab` | 參考圖的彎頂扶手；16:9 畫面 | 扶手頂端彎回池岸；截圖是 16:9、視角像圖 |

回報例：「8 接受；15 不接受：`ladder-wet` 踏桿太粗」。

## 房間格式與接房間

從[三主題試走](../workbench/README.md#三主題試走)進入，逐組比較四個種子。泳池廳看池岸和中央步道是否帶來不同構圖。連續室內試著穿拱門去、繞牆回。跨層池沿樓梯換高度，看看有沒有想停下拍照的位置。回報主題、種子和卡住或想再看的地方。

| 項目 | 看哪裡 | 基準 | 要看的 |
|---|---|---|---|
| 3 每面材質 | `?sheet=finish-demo` | 參考圖：牆、地、池內用不同磁磚，牆腳一條色帶，池邊一圈收邊 | 不同面的磁磚分得清楚；色帶高度一致；池邊收邊在對的位置；水面下是池磚 |
| 4 多個水位 | `?sheet=two-pools` | 兩個池各自水位 | 兩個池水面高度不同，各自有倒影 |
| 35 接合預做房間 | `?sheet=joined-demo&panel=1`，自己走 | 你的感覺：一間接一間走，想不想繼續走 | 走過大廳、水池、藝廊三間；門洞接得順、沒有卡住（流動性改用下一列的長路線判斷） |
| 長路線試作 | `?sheet=long-route&panel=1`，自己走（不在驗收總覽頁） | 你的感覺：想不想繼續走 | 主線、環路、兩條死路全部至少走兩遍，寫下用的裝置；回答：走這條路線時，你有沒有想看下一間、有沒有自己走進支線？另看：天窗讀得出是往上的洞、陽光照到的地板沒有條紋、牆頂與天花板接縫沒有亮線 |
| 天窗光斑精算 | `?sheet=long-route&camera=corridor-photo&panel=1`、`hall-photo`；Light → advanced → `Sun patch edges` 切 `exact`／`map` | 兩個設定互相對照 | 天窗、光井落在地上與牆上的光斑邊緣是直線、沒有階梯；柱子、欄杆影子還在；光井牆被照到的那面不會暗一半；通到外面的窗與牆上開口（`?sheet=component-gallery&camera=opening-dry`、長路線 `outlook-main`）的光斑邊緣也是直線；室內門洞、拱門照出的光斑也是直線，拱門的是圓弧；站在陽光裡的方柱、方塊、格柵，影子邊緣也是直線 |
| 無限世界 | `?world=1&panel=1`（換種子：`world=2`；方法 2：`&method=m2`），自己往前走 | 你的感覺：能不能一直走下去、想不想看下一間 | 每走進一間，背景要重算光約 15–25 秒，算完才換上以這間為中心的一組房間，換的那一刻畫面停一下；走太快會走到還沒接上的牆；腳下位置不跳；側邊欄照常可調；走回頭路也正常 |
| 30 早期組裝一張圖 | 本機圖 `pool1.png`，或 `?sheet=pool1` | `pictures/pool1` | 只用現有元件能不能組出這張圖的構圖（外觀還沒調） |
| 29 還原參考圖（批次 A 11 張） | `?sheet=<名稱>&panel=1`，名稱：pool20、ppool12、pool5、pool21、pool12、pool9、pool6、pool19、pool13、pool15-rebuild、pool1；本機對照圖 `workbench/out/<名稱>.png`（左渲染、右原圖）；每張的已知差異在 `ROADMAP/review-pictures.md` | `pictures/` 同名圖 | 構圖：建築元素都在、位置比例對、水位對、倒影在、最亮的區域對。光、水、顏色是你用側邊欄調的範圍。各張都用到和其他房間共用的預設（pool20 只有光和材質是自己的，水是共用的），save all 會一起改到那些房間 |
| 37 元件材質 | 本機圖 `item37-before-after.png`；`?sheet=component-gallery` 的 `railing-*`、`ladder-*`、`props-*` | 欄杆、池梯、格柵是金屬；螺旋梯是素色 | 材質分得出來；已知金屬在暗房間接近黑色，要另外調 preset |

## 光照

| 項目 | 看哪裡 | 基準 | 要看的 |
|---|---|---|---|
| 2 光照方法 1、2 切換 | 本機頁 `m12/index.html`；或任一 sheet 加 `&panel=1`，側邊欄 Light 的 `light method` | 你 2026-12-10 選的：方法 1、2 都留、可切換 | 切換不出錯；兩種方法下畫面都合理。舊的三方法比較頁 `light-test/index.html` 是當時選方法用的，跟這列一起接受即可 |
| 2（擴充）反射光衰減 | 本機圖 `dark-test-compare.png`、`dark-test-floor001.png`；`?sheet=dark-test-d3` | 沒有光的地方要暗 | 暗處夠不夠暗；受光處的水看起來對不對 |
| 暗房亮斑、暗斑 | 本機圖 `ray-before-after.png`；`?sheet=dark-test-d3` | 牆與天花板上不該有一塊塊的斑 | 斑塊消失了沒；載入變慢（dark-test 約 6 秒）可不可以接受 |
| 受陽光照的水 | 本機圖 `sunwater-before-after.png`；`?sheet=dark-test-d3-sunwater&camera=south-to-window` | 陽光照到的水面該亮 | 受光水面亮起來、其他地方不變 |
| 25 前半 燈與發光點 | `?sheet=lamp-gallery&camera=lamps-wet`、`lamps-dry` | `pool20` 天花板燈板；`pool12` 的紅點 | 燈板會照亮房間；紅點只發亮不照明 |
| 25 後半 燈的影子與接觸暗部 | `?sheet=lamp-light&camera=column-shadow&panel=1`、`camera=next-room` | `pool12` 的低燈、柱影、牆角暗部 | 柱子後面有影子、隔壁間的燈不會穿牆；側邊欄 Light 的 `cornerShade`（建議先試 0.6）、`lampGain`、`lampGloss` 開了像不像樣 |

## 水

| 項目 | 看哪裡 | 基準 | 要看的 |
|---|---|---|---|
| 21 波紋樣式 | 本機圖 `item21-waves.png`、`item21-waves-warped.png`、`item21-waves-warped-low.png` | 參考圖的水面波紋不規則 | `warped` 比原本不規則；細碎程度留給第 24 項，不在這次 |
| 22 深水染色 | 本機圖 `item22-off.png`、`item22-deep.png`；`?sheet=deep-gallery-demo` | 深的地方水色較深 | 機制有效即可；示範色不是最後的水色 |
| 23 焦散 | `?sheet=pool1-caustics` | 池底被陽光照到處有會動的亮紋 | 亮紋在動、只在受光的水下；看起來淡是已知（受第 24 項與光照影響） |
| 波紋扭曲不隨距離縮小 | 本機圖 `dist-compare.png` | 遠處窗戶倒影不該碎掉 | 0.25、0.5 時遠處倒影較完整、近處波紋還在 |

## 畫面效果

| 項目 | 看哪裡 | 基準 | 要看的 |
|---|---|---|---|
| 26 霧 | `?sheet=fog-gallery`，相機 `fog-dry`、`fog-wet`；本機圖 `item26-fog.png`、`item26-fog-off.png`、`item26-fog-depth.png` | 參考圖遠處的霧感 | 遠處漸漸被霧吃掉、近處清楚；水面倒影不加霧 |
| 27 畫面後製 | `?sheet=fog-gallery-finish&panel=1`，側邊欄 finish 群組 | 調色、對比、飽和、邊緣平滑能調 | 滑桿能用、按住 A/B 能比較、能用 save all 存回 |
| 40 磁磚逐片色差 | `?sheet=tilevar-demo` | `pool12` 每片磁磚顏色略不同 | 色差自然、走動時不閃 |
| 41 泛光 | `?sheet=bloom-demo&camera=lamps-wet&panel=1` | 亮的燈板周圍有光暈 | 預設很淡，用側邊欄 `bloomStrength` 調大看是否像樣 |
| 36 磁磚光澤 | `?sheet=gloss-demo&camera=gloss-dry&panel=1`、`?sheet=gloss-strong&camera=gloss-wet`；本機圖 `item36-strong-vs-ppool12.png` | `ppool12` 天花板磁磚上窗戶的反光條 | 磁磚上看得到窗、天窗的亮反光；已知柱子擋不住反光 |
