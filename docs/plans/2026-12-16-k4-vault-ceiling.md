# K4 設計：曲面與斜面天花、喇叭柱頂

觸發：實作 `docs/plans/2026-12-15-picture-rebuild.md` 表 3b 的 K4，或重建 `pool10`、`pool7`。
讀者：實作的 agent（Sonnet）。本檔定契約與做法；局部實作自定。

## 1. 要做出的樣子

| 圖 | 要的形狀 | 用本檔哪一項 |
|---|---|---|
| `pool10` | 一側牆往上彎成天花（斜坡或圓弧），牆上一排斜切壁龕 | `vault` 的 `slope`、`cove`；壁龕是 K8，不在本檔 |
| `pool7` | 漏斗柱頂部像喇叭一樣圓滑展開接到平天花；圓形天花開口；拱門列 | `column.flare`；圓開口是 K1，拱門用既有 `doorway.archRise` |
| （之後可用） | 長廊筒拱 | `vault` 的 `barrel` |

## 2. 新物件類型 `vault`（只在 format 2）

一個矩形區域內，天花從 `room.ceiling` 往下降成一條固定剖面，沿一個軸不變。

| 鍵 | 型別 | 預設 | 意義 |
|---|---|---|---|
| `x`、`z` | range（格，含兩端） | 必填 | 區域 |
| `profile` | `"barrel"`、`"cove"`、`"slope"` | 必填 | 剖面 |
| `spring` | positive（m，世界高度） | 必填 | 剖面低邊的天花高度；必須 < `room.ceiling` |
| `side` | `N E S W` | `cove`、`slope` 必填；`barrel` 不可給 | 低邊在哪一側 |
| `axis` | `"x"`、`"z"` | `barrel` 必填；`cove`、`slope` 不可給（由 `side` 推得：低邊沿線方向） | 剖面不變的方向 |
| `finish` | name | null | 同其他物件 |

剖面高度 `h(t)`，`t` 是橫向位置，0 = 低邊、1 = 另一邊（`barrel` 時 0 和 1 都是低邊），`R = room.ceiling - spring`：

- `slope`：`h = spring + R·t`
- `cove`：`h = spring + R·sqrt(1 - (1 - t)²)`（四分之一橢圓：低邊處接近垂直，另一邊水平接平天花）
- `barrel`：`h = spring + R·sqrt(1 - (2t - 1)²)`（半橢圓，中線最高）

`t` 用區域的實際公尺寬度算，不是格數。

### 2a. 剖面只有一份：折線

照 `workbench/js/door-profile.js` 的做法：放在新檔 `workbench/js/vault.js`（純函式，無 three.js），把上面的公式取樣成一條折線剖面 `[(s, h)...]`，弦誤差 ≤ 0.005 m、每段 ≤ 0.25 m。網格、`makeSolid`、碰撞都只讀這條折線，不直接算公式。理由：光照貼圖的取樣點落在網格上，若實心判斷用解析曲線，弦與曲線的差會讓取樣點落進實心而變黑（`lightmap.js` `standAt` 只容許約 1 mm）。

`ceilingAt(x, z)`：該點在某 vault 內時回傳折線在該橫向位置的高度，否則 `room.ceiling`。

### 2b. 驗證（parser，失敗訊息照既有格式；只在房裡有 vault 時才跑，舊房的合法性不變）

- 區域內每格都是普通空格：不是 `#`、`=`，不是 doorway、天花或地板開口、窗格。
- 兩個 vault 不重疊（可以相鄰）。
- 區域內不得有天花開口：`room.ceilingOpeningCells` 與 K1 圓形開口切到的 `room.ceilingEdgeCells` 都要查。
- 工作量上限照 `door-profile.js`（`MAX_SEGMENTS = 4096`，超過就報錯）：剖面折線、喇叭柱半徑折線都有段數上限；輸入不是有限數就報錯。
- 區域內任何東西的最高點都低於該處 `ceilingAt` 至少 0.001 m：地板格高度、ramp、platform、stairs、railing（含 K2 的斜扶手）、ladder、spiralStair、prop、wallPath、lamp、相機位置、水面（每格用它所屬水體的水位，`geometry.js` `surfaceLevel`，不是只看 `room.waterLevel`）。之後新增的物件類型也要加進這份清單。column 不得在 vault 區域內。
- 區域周邊鄰格上的 doorway、`opening`（`=` 格）、`port`、`windowRow`：頂端不得高過接觸邊的天花高度。

### 2c. 用到形狀的地方

| 用途 | 檔 | 做法 |
|---|---|---|
| 光照與陰影 | `geometry.js` `makeSolid` | 格在 vault 內：`y > ceilingAt(x, z)` 為實心。照拱門那行（`room.archCells`）；用 `room.vaultCells` Map 查 |
| 網格：曲面 | `geometry.js` 天花迴圈 | vault 格不出平面 quad。每個 vault 出一片曲面：沿 `axis` 每格一段，橫向照折線分段；法線朝下指向房內。面類別 `FACE.ceiling` |
| 網格：封口 | 同上 | 區域的每條邊，鄰格不是 `#` 時（普通空格、另一個 vault、門洞），出一片垂直封口：下緣是這邊在本 vault 的天花線，上緣是鄰格那一側的天花線（鄰格是平天花就是 `room.ceiling`，是另一個 vault 就是它的線）；只出上緣高於下緣的部分，面朝鄰格，類別 `FACE.soffit`。鄰格是 `#` 時不出封口：牆照舊建到 `room.ceiling`，高出曲面的部分在房外，被曲面擋住 |
| 碰撞（頭頂） | `move/world.js` | 照 `archContacts` 加 `vaultContacts`，同時接進 `blocked`（147 行附近）與 `resolve`（182 行附近）兩處。頭頂高度用 `max(feetY, 即將踏上的地板)` + `bodyHeight`，橫向只把淨高不足的那段當成阻擋矩形，對它做 `rectContact`（身體半徑只算一次）。不要照搬 `archContacts` 在可通行寬度小於身體直徑時整塊阻擋的捷徑（`world.js` 103 行附近）：`cove` 的高邊接平天花，身體可以一半在 vault 外 |
| 拼房 | `join-rooms.js` | `MOVE` 表加 `vault`：`x`、`z` 格範圍跟著平移 |
| 材質 | `component-finishes.js` | vault 有 `finish` 時，它的曲面與封口用該 finish；沒有時照天花原本的規則 |

不用改的：光照貼圖的 chart（`lightmap.js` 已讓斜面、曲面三角形各有 chart，並讓共邊取樣點共用）。

## 3. 柱頂喇叭 `column.flare`（format 2，只增不改）

| 鍵 | 型別 | 預設 | 意義 |
|---|---|---|---|
| `flare` | number ≥ 1 | 1 | 只用於 `shape: "funnel"`：半徑隨高度的曲線指數 |

- `flare = 1`：程式路徑完全不動，舊柱逐位相同。
- `flare > 1`：在 `column.js` 取樣一份半徑折線（高度方向，弦誤差 ≤ 0.005 m），`columnHalfSizeAt` 在折線上線性內插。`geometry.js` 柱子迴圈（253 行附近，現在自己算固定 `slope`）改成照同一份折線出每一圈，每圈的法線用該段的局部斜率。`makeSolid` 與碰撞都經 `columnHalfSizeAt`，因此三者一致。
- `flare` 的檢查（有限數、≥ 1、只用於 funnel、半徑折線段數上限）只要有 `flare` 鍵就跑，不看房裡有沒有 vault。
- `t^flare` 在柱頂仍有斜率，不會與平天花真正相切；目標是看起來像喇叭口，不是幾何相切。

## 4. 驗收

- 展示房 `k4-demo`：三種剖面各一段、一個 vault 的端邊接普通空格（看封口）、兩個相鄰 vault、一根 `flare` 柱、一個靠近 vault 的天窗；乾的和淹水的各一張截圖，看過才交。
- 碰撞（feel-check 新案例）：`cove` 低邊走不進去、中間走得過；`barrel` 中線走得過；從低台階踏上時頭頂照踏上後的高度算。
- 解析：每條 2b 的限制各一個會失敗的房間片段；沒有 vault 的既有房全部仍能解析。
- 拼房：含 vault 的房經 `join-rooms` 平移後，vault 範圍跟著移。
- 喇叭柱：`flare` 柱的網格每圈半徑與 `columnHalfSizeAt` 差 ≤ 0.001 m。
- 光照（兩種方法各一次，在 `k4-demo`）：曲面與封口上沒有落進實心而變黑的取樣點（統計 `standAt` 回傳 null 的比例，與平天花同級）；曲面共邊兩側的光照差小於相鄰平面格之間的差；斜射日光經天窗打到曲面時無漏光。
- 光照貼圖資源：`k4-demo` 的 atlas 尺寸與 link 數不超過現有上限，記下數字。
- 沒有 `vault`、`flare` 的房逐像素不變：`pool20`、`pool6`、`pool9` 改前改後比對，忽略底部說明列。
- `node workbench/feel-check.mjs` 受影響的組通過（`env-haze` 兩項既有失敗除外）。

## 4a. 兩張圖怎麼用這些元件

- `pool10`：一個 `slope` 或 `cove` vault 沿右側長牆（低邊靠牆），左側接平天花處由封口銜接；牆上斜切壁龕等 K8。
- `pool7`：中間平天花 + `flare` 柱頂接平天花 + K1 圓形開口（已由 Sonnet 實作，在工作區；都在平天花區）；四周牆邊各一條 `cove` vault 讓天花彎下接牆；牆上的拱門用既有 `doorway.archRise`，拱頂高度必須低於 cove 的 `spring`。四條 cove 不交叉：每個轉角由其中一條占住，轉角處以封口銜接，不是連續圓角；接受這個近似，不為此做交叉 vault。圓開口與 `flare` 柱都不得落在 vault 區域內。

## 5. 不做

- 兩個 vault 交叉（十字拱、穹頂）。
- 曲面上開天窗。
- 拱與牆之間的圓角（除了 `cove` 本身）。
