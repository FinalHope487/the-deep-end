# 四區整合世界（`/?journey=<seed>`）

本檔記錄工作臺四區整合世界的入口、架構、驗證指令與新房型生成器接入方式。

## 入口與種子

啟動工作臺伺服器 `node workbench/serve.mjs` 後：

- 從選房頁 `http://127.0.0.1:8080/rooms.html` 頂部入口進入，或直開 `http://127.0.0.1:8080/?journey=28`（可選 `&pace=short|normal|long`，預設 `normal`）。
- 有效種子為整數 `1..2147483647`（例：`1`、`2`、`34`、`28`、`29`、`48`）；無效種子或無效 `pace` 明確報錯。
- 主線房數隨 `pace` 縮放：`short` 11 間、`normal` 15 間、`long` 23 間（Seed 28 實走距離分別為 `238.9 m`、`345.1 m` 含支線、`464 m`）。
- 旅程預設 `reach=2`（相鄰下一間的門已先開，視窗不超出 16 盞燈上限），可傳 `reach=1|2`；其他值或格式錯誤的 `reach`，啟動前明確報錯。`reach=1` 會在換房烘焙完成前把下一間的門封成牆，故不作預設。
- 既有的 `?world=<seed>`（保留 `reach=1..4`）與 `?sheet=<id>`（含所有 `trial-*` 試走）維持原行為。

## 路線、高程與串流

| 區域 | 樓層與基準高程 | 空間與引路重點 |
|---|---|---|
| 起點前廳 | 1F（`3.75 m`） | `rooms/journey-start.room.json`，暖白入口與天窗 |
| 區 1 · 暖白淺水大廳 | 1F（乾岸 `3.75 m`／淺池 `3.50 m`，水位 `3.70 m`） | 暖白磁磚、天窗與淺水（水深 `0.20 m`），含支線藝廊 |
| 區 2 · 陽光天井階梯高低池 | 1F–1.5F（`3.75 m`／`4.50 m`，雙水位 `3.60 m`／`4.42 m`） | 寬天窗階梯高低池、支線平台，接兩段實爬階梯上至 2F |
| 區 3 · 冷色狹窄管道走廊 | 2F（`6.75 m`） | 無天窗、冷藍燈、`wallPipe` 管線、冷色磁磚與支線，接三段折返階梯下至 B1 |
| 區 4 · 深水黑池 | B1（安全乾岸 `1.50 m`／深池 `0.00 m` 與深水井，水位 `1.35 m`） | 無天窗、深色飾面、護欄與高位暖琥珀引導燈（高於人眼 `>= 1.45 m`），含支線棧橋 |
| 發光出口 | B1 聖殿（`1.50 m` 階梯升至 `2.25 m`） | `rooms/journey-exit.room.json`，天窗與暖金光牆 |

- 串流：重用 `workbench/js/world-stream.js` 滑動視窗（`reach=2`）與 `workbench/js/join-rooms.js`（含 `joinRoomsCore`／`attachDecks` 多層 `decks` 平移與合併），預設 `workbench/sheets/journey.json`（`method=m2`、`quality=fast`：0.85 m 光照貼圖格、16 射線、1 次反彈；6 房視窗烘焙約 1.8–4.2 s，瀏覽器實測換房 2.5–5.1 s）於 `bake-worker.js` 背景烘焙，房間編號為 `journey-s<seed>-p<pace>-r<i>`（相容舊版無 `-p<pace>` 格式），並以 `${pace}|${members.join(',')}|${swapKey}` 做 LRU 快取鍵，保留視窗 BFS 順序供折返免重烘。
- 進度：由 `workbench/js/journey-state.js` 依真實座標與樓層高程判定四區抵達；未走過全部四區時進入出口不會通關，走完四區進出口後觸發通關回饋並維持可自由移動與折返。

## 新房間生成器風格接入（已接／尚未接）

- **已接**：四區均以新版 Format 2 元件產房，且區 1（`z1:hall`、`z1:branch`）已植入 `court`（池庭）風格（圓柱、圓形天窗、雙庭／三灣／列柱多池），區 2（`z2:courtyard`、`z2:branch`）已植入 `shore`（池岸）風格（四角登陸、遮景牆、高低雙池 `b`/`c`、K4 漏斗柱、圓形天窗、護欄與入水階梯）。所有程序房建構函式集中在 `workbench/js/journey-gen.js` 的共用註冊表 `JOURNEY_ZONE_BUILDERS`（鍵值為 `z1:hall`、`z1:branch`、`z2:courtyard`、`z2:branch`、`z2:ascent`、`z3:pipe`、`z3:branch`、`z3:descent`、`z4:cistern`、`z4:branch`）。
- **尚未接**：尚未植入 `workbench/js/trials/weave-v2.js` 的立體交錯房型（`join-rooms.js` 已支援執行期多層 `room.decks` 平移與合併；待批次 A2）。
- **v1 主房間要素（四區）**：
  - 1F 暖白淺水大廳（Z1）：壓低入口門檻、淺池與鐵欄、保底 ≥2 根圓柱、圓／方天窗、隔牆觀景窗列（`windowRow`）與池畔浮環／沙灘球（`roundProp`）。
  - 1F–1.5F 陽光天井階梯高低池（Z2）：雙水位池 `b`/`c`、漏斗柱與雙天窗（中央圓天窗＋西北樓梯天窗）、Z 軸可走 2F 樓板迴廊（`decks`：`y = 6.75 m`＋低矮緣石）、螺旋梯（`spiralStair`）、東北封閉陽光觀景池室（`windowRow`）與池梯（`ladder`）。
  - 2F 冷色狹窄管道走廊（Z3）：低天花（`decks` 壓至淨高 `2.60 m`）、無天窗、中央封閉發光空池觀景室（南北 `windowRow`）、管線（`wallPipe`）與通風柵（`grille`）。
  - B1 深水黑池（Z4）：暗黑壓低入口門檻、深水井（`floorShaft`）、池梯（`ladder`）、漂浮暗色救生圈（`roundProp`）、低照度暖琥珀引路燈（避開門檻與視線）。
- **如何替換區域房型**：因 `workbench/js/join-rooms.js` 在主頁面與 `workbench/js/bake-worker.js` 中都依房間 ID 內的 `seed` 與 `pace` 呼叫 `createJourneyGen(seed, { pace })` 重建房間，**跨視窗與背景烘焙都會讀取共用註冊表 `JOURNEY_ZONE_BUILDERS`**。後續單換任一區風格時，直接修改 `workbench/js/journey-gen.js` 中 `JOURNEY_ZONE_BUILDERS` 的對應條目即可，不須重寫主線規劃或串流層。
- **主線房距調整**：已支援 `&pace=short|normal|long`（預設 `normal`）；`pace` 已與 `seed` 一併寫入房間 ID `journey-s<seed>-p<pace>-r<i>`、快取鍵與背景烘焙。
- **植入既有 `trials` 房型須對齊的四項契約**：
  1. **地板高度**　`floorStep` 在立體試走（`weave.js`、`weave-v2.js`）是 0.25 m，在池岸（`shore.js`）與池庭（`court.js`）是 0.30 m，在四區世界是 0.75 m。`joinRooms` 要求同一視窗使用相同單位。接入時先換算地板高程，細階與淺池可用 `platform` 和 `stairs` 指定絕對高度。
  2. **共用屬性**：同視窗內房間須共享 `unit: 1`、`ceiling: 9.5`、`floorStep: 0.75`、`fog`（關閉）與 `sun: [0.32, -1, 0.28]`。
  3. **門位與接口（`port`）**：依規劃器傳入的 `ports` 在指定外牆開出寬 `3` 格、高 `2.6 m` 的乾岸門洞，保持門洞及內側 2 格平地無水且通過 `portsMatch`。
  4. **高程與多層樓板**：對齊 1F 門洞 `'5'`（`3.75 m`）、2F 門洞 `'9'`（`6.75 m`）、B1 門洞 `'2'`（`1.50 m`）；`workbench/js/join-rooms.js` 已透過 `joinRoomsCore`／`attachDecks` 支援 `decks` 座標平移與合併。

## 驗證指令

- 本機程式檢查（全批種子與實走）：`node workbench/journey-check.mjs`（含全批 1..1024 種子每間主線房的實體可走性 BFS；烘焙時間檢查需在無其他重負載下跑；可加 `--no-bake` 略過烘焙、`--seeds=28,29,48` 聚焦種子、`--corpus=0` 略過全批；輸出可重播路線至 `work/agy/four-journey/evidence/replay-routes.json`）。
- 契約與回歸檢查：`node workbench/feel-check.mjs --group journey --group world`。
