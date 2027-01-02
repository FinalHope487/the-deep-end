# 無盡版的變化、標示與重玩（2027-01 重製）

讀者：要改無盡版外觀、標示、地標或路線的人與 agent。地形怎麼長出來見 [field-world.md](field-world.md)，路牌外觀見 [field-signs.md](field-signs.md)。

## 要守住的

| 要求 | 怎麼判斷 | 為什麼 |
|---|---|---|
| 五區各有自己的磚、石、水、燈 | `js/field-looks.js` 的 `ZONES`；一片開闊處只有一種樣子，換材質只在窄口 | user：「材質什麼都一樣 看起來很無聊」 |
| 各區色調等濾鏡整套保留，可微調 | `/field.html?panel=1`；預設值在 `workbench/js/field-tuned.js` | user：「視覺濾鏡全砍並非理性的方法」 |
| 一張地圖只放一部分內容 | `js/field-deal.js`：20 個特別地點抽 10 個（每區 1 地標、1 稀有房），標示六個系列抽兩個 | 每張都放滿，換種子只是換位置，第二次玩就沒有新東西 |
| 路牌沿路指向大廳，不帶人去特別地點 | 途經點以沒有名字的空間為主，平均只有 2 個特別地點在主線上（`js/field-line.js` `sightsOf`） | 同上；特別地點留給願意岔出去的人 |
| 主線約 3000～3500 公尺 | 八張圖實測 3016～3661 | user 2027-01-02 定的範圍，不必硬塞 |
| 同一句標示每局只出現一次 | `js/field-giants.js`；改文字後跑 `node workbench/field-type.mjs` 重畫字表 | 第二次看到就只是一面牆 |
| 腳邊看得清 | 第 4 區畫面平均亮度 46 以上、第 5 區 38 以上（0～255），紅色警報房除外 | 手機在室外看不到更暗的東西 |
| 深淵跳台廳裡沒有標示 | `hush`，中心 40 公尺內 | 那裡只該看見白窗與人影 |

## 特別地點

- 地標十個在 `js/styles/`（檔名有連字號的），各有第二種樣子 `<名字>-b`（`MOODS`）。稀有房十種是 `RARE`，只有材質與燈不同。
- 引誘人岔出去的只有小牌、禁止牌、濕腳印（`js/field-sides.js`）。去過的小牌會變暗。
- 標題畫面的「巡檢紀錄」記下見過的地方（`workbench/js/field-rounds.js`）。新遊戲從幾個種子裡挑見過的地方最少的。

## 黑色的人

`workbench/js/field-figure.js`。被看著時不動，也不漸隱；看久、走近、轉身或被擋住時才不見，留下三個濕腳印。只站在玩家看過去背後是亮的地方。結尾站在對岸白窗前（`field-finale.js`）。

## 網址參數

| 網址 | 用途 |
|---|---|
| `/?play=new` | 正式版 |
| `/?play=new&test=1` | 測試版：空白鍵跳躍、設定裡可直接到各地標 |
| `/?play=new&panel=1` | 光影工作檯：邊玩邊調濾鏡與燈光，可複製數值 |
| 加 `lang=en` 或 `lang=zh` | 指定語言，之後記住；沒指定時看瀏覽器語言 |

在工作臺伺服器上改用 `/field.html?...`。跳躍只有半公尺高，不能上到走路上不去的地方，也不能翻欄杆或進水池。

## 中英兩版

同一個種子在兩種語言是同一張地圖：標示在地圖裡只有代號與牌子大小，畫的時候才排字。所以加字、改譯文不動地形、不必重錄定版。

| 內容 | 中文 | 英文 |
|---|---|---|
| 巨大標示、小牌、禁止牌 | `js/field-words.js` | `js/field-words-en.js`（每行最多 12 字母） |
| 上面兩者的字形 | `workbench/js/field-type.js` | `workbench/js/field-type-en.js`；改字後跑 `node workbench/field-type.mjs` |
| 牆上小牌與塗鴉 | `art/marks/*.svg` | `node workbench/field-art-en.mjs` 由原圖換字產生 |
| 介面 | 直接寫在程式裡 | `workbench/js/field-english.js`，以中文原句查；程式用 `t('原句')` |

- 英文要像公家機關的公告：全大寫、公制、24 小時制，不翻成美式恐怖片的句子。理由：那是英文版唯一能留住「華語公營泳池」味道的地方。
- 產生字形要的字體檔放 `work/fonts/`（Google Fonts 的 Noto Serif、Oswald、Barlow、Barlow Semi Condensed、Caveat，都是 OFL）。遊戲本身不載入字體。
- 改完跑 `node workbench/field-words-check.mjs` 與 `node workbench/field-lang-check.mjs`；後者會找出漏翻的字。
- 原版（交件版）只有中文。

## 量一次

`work/remake/` 是本機草稿，不在 repo。重玩的量測需要時照本檔〈要守住的〉的數字重寫。
