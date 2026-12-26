# Stage 5 — 邏輯修補與架構收斂計畫

- 階段：**Stage 5**（接續已完成之階段 1～4）
- 基線分支與 commit：`develop`（程式碼基線 `539cb83`、核心文件基線 `7e8b244`；原資料夾 `/Users/keon/Documents/llm/new-app` 維持 `feat/stage-2-to-4` 未動）
- 狀態：**已收斂定案（Grok 已於 `turn: 30` 覆核通過，待使用者指派分工並確認開工；尚未修改程式碼）**
- 建立日期：2026-12-26
- 配套文件：
  - 可執行任務清單：[stage-5-tasks.md](stage-5-tasks.md)
  - 產品原則：[PRODUCT.md](../PRODUCT.md)
  - 安全要求：[SECURITY.md](../SECURITY.md)
  - 決策與已鎖定事實來源：[user-decisions.md](../collaboration/user-decisions.md)（附錄 A.1）

> 本文件為 **Stage 5 專屬、自包含之實作計畫**。後續進場實作的新對話只需讀本檔、[stage-5-tasks.md](stage-5-tasks.md) 與必要的目標原始碼，不需重讀舊版 `docs/plan.md` 的階段 1～4 歷史章節。

---

## 一、硬邊界與已定案規格（一頁速查）

### 1.1 本輪必守定案（禁止違背或擅改）

| 編號 | 規則 |
|---|---|
| **A1** | **還原日 K 儲存分流**：沒填金鑰時 Yahoo 還原日 K **不存進 PostgreSQL**，改採即時查詢＋當次記憶體快取；僅有填富果／富邦／FinMind 付費金鑰時，自選股還原日 K 才存入資料庫。 |
| **A2** | **單檔回測區間與往回補**：維持預設 `2015-01-01` 至最新（起訖可改）；開始日前不足 1,000 根暖身指標時自動往回補歷史（上限 20,000 根）。**不另設「僅用已載入」開關**。 |
| **A3（D8）** | **Yahoo 還原開高低顯示**：維持現況，將無金鑰時 Yahoo `adjclose/close` 同日開高低等比換算視為已揭露來源限制例外（[data-sources.md](../research/data-sources.md#L148)）。「不自己算」是指不爬交易所表重算多年還原價。 |
| **A4（D7）** | **回測小數單位**：維持現行 TradingView 做法（允許小數股／小數口），整股／整口列日後迭代。 |
| **D1** | **選股日 K**：維持免費證交所／櫃買官網未還原日報；預設 **250 個交易日**並開放設定自訂天數（偏差由使用者自負）；修正畫面警語為「窗口內曾除權息、減資或分割者中長期指標皆會失真」；排除「富果＋交易所」拼接。 |
| **D2** | **還原日 K 過期重抓（第一版）**：適用於有填券商／付費金鑰而落庫的自選股還原日 K；先出第一版再迭代。 |
| **D3** | **盤中當日 K 棒（比照 TradingView）**：開即時盤中時僅畫面最後一根跟隨同基準當日有效報價即時跳動（不存定盤庫、不覆蓋週／月 K 較新收盤、不餵籌碼日曆）；關即時或還原歷史尚未完成重算時絕不硬拼。（原理：最近一次已完成重算的公司行動之後同基準；當日若有新事件，須等來源完成重算。） |
| **D6** | **富邦轉接安全底線**：填入真實富邦憑證前必修（詳見 [SECURITY.md](../SECURITY.md)）。 |

### 1.2 本輪明確不做（Out of Scope / 日後迭代 Backlog）

以下項目**嚴禁在 Stage 5 順手實作**：

- **D2 進階**：減資、面額變更、ETF 分割表自動重抓還原日 K。
- **D4**：冷門股無一般交易成交日（`open/close = 0`）的日曆語意改動（目前不預填具體修法）。
- **D5**：關閉「即時」後 90 秒全域租約清零、以及分頁 `clientId`／`fate` 多分頁即時狀態重構（本輪維持 90 秒租約不單獨清零）。
- **D7 進階**：台股與期貨整股／整口約束、完整台指期保證金／維持率追繳引擎。
- **D9**：商品清單細分類（債券 ETF `00xxxB`、REIT、ETN、特別股、TDR）與補收 `^TWOII`。
- **D10**：期貨近月連續價差調整／後復權連續月（本輪僅修「K 線與報價換月契約不一致」純 bug）。

---

## 二、切片依賴與實作順序總表

```text
5.0 Pre-flight（測試基線 + 本機 DB 實查）
 ├── 5.1 D6 富邦轉接安全底線（完全獨立，可最先或並行）
 ├── 5.2 資料新鮮度、時序真相與併發鎖底座
 │    ├── 5.3 來源隔離 + A1 還原日 K 分流 + D2 第一版 + D3 盤中最後一根
 │    ├── 5.4 選股自訂窗口（D1）+ 收集／DO 穩定性
 │    └── 5.5 台灣期貨時段契約一致性 + 期權面板正確性
 ├── 5.6 回測引擎修錯 + X48 還原共用顯示模組（D7＋A2＋A4）
 └── 5.7 前端競態、顯示錯誤與測試收尾
```

### Slice `5.0` — 本機 DB 與測試基線盤點（Pre-flight）

- **目標**：在動任何程式碼前建立可比的基線，確認本機 PostgreSQL 現況（12-25 對話快照的 `356 / 507` 選股與混源殘列尚未重查）。
- **範圍**：
  - 執行 `vp check && vp test` 記錄起始通過／失敗狀態。
  - 唯讀查詢本機 PostgreSQL：`saved_series`／`saved_bar` 是否有混源殘列與 `source = 'yahoo' AND is_adjusted = true` 的舊還原日 K 列；選股日 K／籌碼完成筆數與日期分布；期權表是否為空或最新日期。
- **禁止**：本切片不做任何 `DELETE`／`TRUNCATE`，僅盤點並記錄清理方案。

### Slice `5.1` — 富邦轉接層安全底線（D6）

- **主要檔案**：`fubon/address.ts`、`fubon/bridge.ts`、`fubon/vite-plugin.ts`、`fubon/install.ts`
- **對應問題**：`SECURITY.md` 5 項加固 + Appendix A.1 #11。
- **修補重點**：
  1. 啟動時產生隨機共享 Token（`fubon/vite-plugin.ts` 注入轉接進程與後端），拒絕缺Token／錯Token 及帶跨站 `Origin`／`Sec-Fetch-Site` 標頭的請求。
  2. `fubon/bridge.ts`：先 `try/catch decodeURIComponent`，再以嚴格白名單驗證 `symbol`（防 `%2F` 穿透 `@fugle/marketdata` 字串拼接 URL）；`new URL` 與非同步 `.then` 全補 `catch`；限制 `readStatus` 合法 HTTP 狀態碼才呼叫 `writeHead`。
  3. 休眠併發 401 修正：避免多個同時失敗的請求誤觸重複重登或錯誤刷新 `session.at`。
  4. `fubon/vite-plugin.ts`：僅傳入富邦登入所需的最小環境變數，禁止透傳完整 `process.env`。
  5. `fubon/install.ts`：改為先驗證 SHA-256 符合後才解壓覆蓋 `.fubon/`。

### Slice `5.2` — 資料新鮮度、時序真相與併發鎖底座

- **主要檔案**：`src/server/quotes.ts`、`src/market/daily-series.ts`、`src/server/saved-bars.ts`、`src/server/saved-reports.ts`、`src/server/turns.ts`、`src/server/listed.ts`、`src/server/personal-data.ts`、`src/market/finmind.ts`、`src/server/daily-bars.ts`、`src/server/bars.ts`、`durable-objects/bar-retry.ts`
- **對應問題**：Appendix A.1 #3、#7（`BarRetry`）、#8、#10、#13（`BarRetry` 漏補付費還原日 K）。
- **修補重點**：
  1. **新鮮度與時序**：`saveQuotes` 的 `setWhere` 納入 `time`；`daily-series.ts` 分離「台北時鐘」「來源是否僅出定盤棒」「報價快取抓回時間」，不再把過期 DB `quote` 當最新交易日與收盤時鐘。
  2. **錯誤不誤推冷卻**：`saved-reports.ts` 與 `daily-bars.ts` 不得在暫時性網路錯誤時推進 `checkedAt`。
  3. **鎖與自選移除競態**：`turns.ts` 改為持有者權杖安全釋放（避免 10 秒超時搶鎖後 `finally` 誤刪他人鎖）；`dropUnlisted` 與寫入共用同一鎖；`personal-data.ts` 跨清單搬移採單一原子狀態判斷，避免兩步操作誤刪存檔。
  4. **日期查詢邊界**：`saved-bars.ts` `readSavedBars` 修正 `before` 非 UTC 00:00 時的少一天問題（候選：`lte(savedBar.date, toDate(before - 1))` 或統一正規化）。
  5. **FinMind 錯誤分類與 Zod**：`finmind.ts` 區分 HTTP `402`（額度上限）、`400`（`TokenIllegal` 等）、`403`（IP 封鎖暫緩），避免把 400／403 混為 `FinMindPlanError` 鎖死 `isAdjustedRefused` 至行程重啟。估值／股利 Zod 欄位先確認實際 FinMind 回應是否可能含 `null` 後再決定 `nullable`。
  6. **`BarRetry` 防阻塞與補抓覆蓋**：消除 `BarRetry.alarm()` 共用 `#queue` 阻塞 `add()` 的問題（**候選修法**：每次 `alarm()` 只處理單檔並排程下一輪，或拆分物件）；補齊付費來源還原日 K 的補抓排程支援（Yahoo 還原日 K 不落庫，不納入）。

### Slice `5.3` — 來源隔離、A1 還原日 K 儲存分流、D2 第一版與 D3 盤中最後一根

- **主要檔案**：`src/server/daily-bars.ts`、`src/server/broker-bars.ts`、`src/server/bars.ts`、`src/market/ex-dates.ts`、`src/market/exchange-tables.ts`、`src/market/yahoo.ts`、`src/market/dividends.ts`、`src/chart/market-widget.ts`、`src/chart/data-feed.ts`
- **對應問題**：A1、A3（維持現況）、D2 第一版、D3、Appendix A.1 #1、#2、#4（`yahoo.ts:140,147-148`）、#6、#13（`rememberBars` 鍵、`market-widget.ts` `feed.refresh`、美股分 K 左捲還原係數）。
- **修補重點**：
  1. **來源隔離**：`daily-bars.ts` `fetchDays`／`fetchBrokerDays` 鎖定已存 `source`（補新日子與往回補歷史皆不靜默換券商）；`bars.ts` `rememberBars` 快取鍵納入來源。
  2. **A1 還原日 K 儲存分流**：**只有來源是券商（`fugle`／`fubon`）或 FinMind 付費版之自選股還原日 K 才存入資料庫**；Yahoo 還原日 K **一律不落庫**（包含未填金鑰，以及已填 FinMind 免費金鑰而改走 Yahoo 的情況；改採即時查詢＋當次記憶體快取，例如沿用 `heldStore` 模式）。未還原日 K 仍依原規則存入資料庫。
  3. **D2 第一版過期重抓（僅適用已落庫之自選股還原日 K；以下具體路徑與防卡死做法為候選設計，非使用者逐字拍板）**：
     - 候選端點：`ex-dates.ts` 上市改用證交所英文端點 `/rwd/en/exRight/TWT49U`（同步改英文欄名解析，如 `Date`、`Security Code`）；上櫃維持現行中文端點 `exDailyQ`。（註：`exchange-tables.ts` 的 `parseDate` 已支援 4 位西元年、`NOTHING_FOUND` 已含 `'Data Not Found'`。）
     - 候選防漏：空結果不快取 30 分鐘；即使 `newest` 已前進，仍重查最近 2～3 個交易日。
     - 候選重算確認：命中後向已存同一來源整檔重抓還原日 K，比對同一重疊日還原收盤價（**不本地自算還原係數**）：已變才 `replace`；未變則視為尚未重算，不 `replace` 也不 `append` 事件後新棒。
     - 候選防卡死上限：同一事件連續重試仍未變時，停止自動重抓、保留舊序列與事件標記，並提示使用者手動重抓或換來源（`N`、間隔與文案留待實作設計，不代填；見第四節設計點 ①）。
  4. **D3 TradingView 盤中最後一根**：`addQuoteBar`／`addQuote`／`yahoo.ts:140,147-148` 嚴格禁止把未還原或過期報價寫進還原圖／覆蓋週月 K 較新收盤／餵籌碼日曆；僅當「即時開啟且盤中、同基準（最近一次已重算完成公司行動後）、當日有效報價」時於回傳層疊加最後一根且不落庫；移除 `market-widget.ts` 每收到報價就呼叫 `feed.refresh` 重抓最後兩根的冗餘請求。
  5. **券商切段與左捲邊界**：`broker-bars.ts` 360 天切段對齊週／月邊界並補回 `mergeBars`；盤中左捲分 K 補上當日分 K（`fetchBrokerToday`）；修正美股分 K 左捲還原係數從 `1` 起算的問題。

### Slice `5.4` — 選股器自訂窗口（D1）與收集／DO 穩定性

- **主要檔案**：`src/server/collection/exchange-jobs.ts`、`src/server/collection/screening-jobs.ts`、`src/server/screening.ts`、`src/market/stock-metrics.ts`、`durable-objects/market-collector.ts`、`durable-objects/quote-gateway.ts`、`src/panel/screener-panel.tsx`、`src/panel/use-screening.ts`、`src/panel/collection-note.tsx`、`routes/api/start-screening.ts`、`routes/api/get-screening-status.ts`
- **對應問題**：D1、Appendix A.1 #7（`MarketCollector`）、#9（選股收集與大戶週增減／`percents[15]`）、#12（`<Activity>` 切回與退避）、#13（`QUIET_POLLS`）。
- **修補重點**：
  1. **D1 自訂天數與警語**：選股保存窗口預設 **250 個交易日**並開放設定自訂天數（連同 `start-screening`／狀態回傳與剪裁邏輯）；畫面誠實標示「未還原價；窗口內曾除權息、減資或分割者，60／240 日漲跌幅、60／240 日線乖離、均線排列與距一年高低點皆會失真」。
  2. **收集正確性與大戶週增減**：三張日報各自獨立取 `newest`；過去某日空行情表不誤標為休市（`row_count = 0`）；進度計算改單調遞增不倒退；修正選股路徑 `screening.ts:44,99`（`percents[LARGEST_LEVEL]`）缺第 15 級時與 `stock-metrics.ts:130-131`（`bigHolders`／`bigHoldersChange`）`null - null = 0%`，並核對大戶週增減實際間隔日。
  3. **DO 穩定性**：處理 `MarketCollector` 在 `state.run` 留存且 alarm 遺失時卡死（**候選修法**：`start()` 改查 `storage.getAlarm()`，無 pending alarm 則重掛）；`quote-gateway.ts` 的 `QUIET_POLLS = 100` 改為以實際經過時間判斷（**嚴禁修改 90 秒 `liveUntil` 租約行為，符合 D5**）。
  4. **前端收集狀態**：修正 React `<Activity>` 切回拿到 `isRunning: false` 時未呼叫 `onDone()`（可能停在 `FirstRun`）；`catch` 輪詢補退避重試，取代固定每 3 秒無退避重打。

### Slice `5.5` — 台灣期貨時段契約一致性與期權面板正確性

- **主要檔案**：`src/server/futures.ts`、`src/market/sessions.ts`、`src/market/taiwan-futures.ts`、`src/server/collection/derivative-jobs.ts`、`src/server/derivatives.ts`、`src/panel/derivatives-panel.tsx`、`src/panel/option-chain-view.tsx`
- **對應問題**：Appendix A.1 #5、#9（期權部位與選擇權增減）。
- **修補重點**：
  1. **換月契約一致（純 bug，非 D10 價差調整）**：統一 `futures.ts` K 線（`L36-43`）與報價（`L60-66`）的近月契約選擇口徑。
  2. **時段與開休市判定**：修正 `sessions.ts` 台指期 `getTradingDate` +6h 位移（避免週五 15:00–17:59 算週五、18:00 起落週六）；為 `taiwan-futures.ts:74-75` 的 `isBeforeOpening` 補上真實日／夜盤與 13:45–15:00 休息時段概念。
  3. **期權收集與面板**：`derivative-jobs.ts` 移除法人部位無夜盤卻套 `NIGHT_CHECK = 6h` 的重檢；`loadPositionDays` 補回傳 `isLimited`；期權面板日期修正不取 `contracts[0]`；選擇權未平倉增減核對實際間隔日（大戶週增減與 `percents[15]` 已移至 Slice `5.4`）。

### Slice `5.6` — 回測引擎修錯與 X48 還原（D7＋A2＋A4）

- **主要檔案**：`src/market/backtest.ts`、`src/market/backtest-report.ts`、`src/market/trading-costs.ts`、`src/chart/strategy-indicator.ts`、`src/chart/x48-strategy.ts`、`src/chart/backtest-history.ts`、`src/panel/backtest-panel.tsx`、`src/panel/backtest-report.tsx`、`src/panel/trades-table.tsx`
- **對應問題**：D7、A2、A4、Appendix A.1 #12（回測邊界）。
- **修補重點**：
  1. **成本與乘數**：補齊美國期貨 `contractMultiplier`；拆開台指期期交稅（原錯置於 `feePercent: 0.002`）並補上券商手續費欄位。
  2. **績效與報表口徑統一**：統一 CAGR 起算基準、買進持有基準價（移除含滑價偏差），以及左右兩側報表含／不含未平倉口徑。
  3. **數值邊界保護**：反手平倉後重查帳戶是否歸零；`capital = 0` 時避免產生 `Infinity`／`NaN`。
  4. **回測載入保護（守 A2）**：`backtest-history.ts` 換商品時清除 30 秒 `retry` 計時器；清空開始日時避免誤觸補到 20,000 根；維持 `2015-01-01` 預設與不足 1,000 根暖身棒自動往回補（不做「僅用已載入」開關）。
  5. **X48 還原**：移除 X48 示範預設本金 `200`／自訂手續費 `0.1%` 覆蓋市場預設的行為，還原為共用顯示模組；**維持 A4**（允許小數股／小數口，不做整股／整口與保證金引擎）。
  6. **舊版面相容檢查**：若舊版面殘留已移除之 `'權益 %'` 字串，確認是否給予清楚提示或安全降級（不靜默回傳 0 筆交易）。

### Slice `5.7` — 前端競態、顯示錯誤與測試收尾

- **主要檔案**：`src/panel/use-request.ts`、`src/panel/refetch-button.tsx`、`src/chart/day-loader.ts`、`src/panel/small-charts.tsx`、`src/market/financial-figures.ts`、`src/panel/fundamentals-panel.tsx`、`src/chart/live-switch.ts`、`src/chart/replay-bar.ts`、`src/__tests__/unit/replay-bar.test.ts`
- **對應問題**：Appendix A.1 #12（前端競態與顯示）、#13（`day-loader`、財報 `'EPS'`、重播列測試）。
- **修補重點**：
  1. `use-request.ts` 成功分支補 `aborted` 檢查。
  2. `refetch-button.tsx` 補 `key`（或重設狀態）避免跨商品殘留。
  3. `day-loader.ts` 請求失敗不得寫入 `loadedAt`。
  4. `small-charts.tsx`（`SignedBars`）修正年增率圖裁掉年份；`financial-figures.ts`（`getGrowth`）修正負基期符號反轉；`fundamentals-panel.tsx` 修正財報顯示只放過 `'EPS'` 的過濾問題。
  5. `live-switch.ts` 修正開啟即時遭拒時的雙重重載與 `isLiveKnown` 殘留。
  6. `replay-bar.ts`／`replay-bar.test.ts` 修正重播列測試印出 `12/31/1969` 的時區／時間起點問題。

---

## 三、開發與審查流程規範

- **分支與工作樹**：統一在 `/Users/keon/Documents/llm/new-app-develop`（`develop`）進行；若同時有多個 `code` 角色，依 `multi-ai-collab` `develop.md` 開立獨立 worktree，再整合回 `develop`。
- **角色隔離**：每個切片必須有 `code` 與 `review` 分工，**切片作者不得是該切片唯一審查者**。
- **每切片必過驗收**：
  1. 新增或更新對應單元測試，跑 `vp test <對應測試檔>` 通過。
  2. 整套 `vp check && vp test`（即 `pnpm test:all`）通過。
  3. `review` 核對切片未越界碰觸 Backlog（見 1.2 節）。
- **協作紀錄維持 uncommitted**：`docs/collaboration/` 不進 git commit；程式碼每完成一個通過 review 的切片，待使用者確認後再 commit（遵循 Angular 格式，subject ≤ 35 字元）。

---

## 四、開工前與 Grok 收斂之 4 個具體實作設計點（提案，待覆核）

1. **D2 連續重試未變的停抓上限與冷卻**：建議同一事件日於重疊日收盤價連續未變時採退避重試，達到上限即停止自動重抓、記錄「等待來源重算／疑似來源漏調」狀態並保留舊序列與事件標記，UI 顯示手動重抓／換來源提示。具體 `N` 次與間隔由實作前拍板寫入常數。
2. **本機 DB 殘留舊 Yahoo 還原日 K 列的處理（A1 落地後）**：建議於 Slice `5.0` 先唯讀盤點筆數；若有殘留，實作 Slice `5.3` 時提供一次性明確確認的清理步驟或執行時忽略 `source = 'yahoo' AND is_adjusted = true` 的舊列（不靜默 `TRUNCATE`）。
3. **`BarRetry.alarm()` 與 `MarketCollector.start()` 候選修法（沿用 Appendix A.2）**：`BarRetry.alarm()` 候選為單輪處理 1 檔並排程下一輪（或拆分物件）以避免阻塞 `add()`；`MarketCollector.start()` 候選為改查 `storage.getAlarm()`，若 `state.run` 留存但無 pending alarm 則重掛 alarm。實作設計時確認採用方案。
4. **FinMind 估值／股利 Zod `nullable`**：不在無實證下全面改 `nullable`；於 Slice `5.2` 先查本機或官方實例確認實際回傳是否出現 `null`，只對證實會回 `null` 的欄位放寬。
