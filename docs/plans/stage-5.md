# Stage 5 — 邏輯修補與安全底線

- 階段：Stage 5
- 狀態：角色已指派（manage: grok；review: grok + gemini；code: claude）；尚未修改程式碼；開工待確認
- 更新日期：2026-12-26
- 工作目錄：`/Users/keon/Documents/llm/new-app`
- 整合分支：`develop`（`0fdd2bd`）
- 大方向與大任務勾選：[plan.md](../plan.md)
- 產品原則：[PRODUCT.md](../PRODUCT.md)
- 安全要求：[SECURITY.md](../SECURITY.md)
- 決策紀錄：[user-decisions.md](../../.agents/user-decisions.md)

本檔是 Stage 5 的小方向與可勾選任務。寫程式的人只能勾本檔；只有 `manage` 能勾 `plan.md`。

後續迭代不在本檔實作，清單在 [plan.md](../plan.md) 的 Stage XX。

後續若繼續開發或修復，以目前 `develop` 為底另開新分支與 worktree。本輪文件重排尚未開那條分支。

---

## 一、硬邊界與已定案規格

### 1.1 本輪必守定案

| 編號 | 規則 |
|---|---|
| **A1** | 還原日 K 儲存分流：沒填金鑰時 Yahoo 還原日 K 不存進 PostgreSQL，改採即時查詢＋當次記憶體快取；僅有填富果／富邦／FinMind 付費金鑰時，自選股還原日 K 才存入資料庫。 |
| **A2** | 單檔回測區間與往回補：維持預設 `2015-01-01` 至最新（起訖可改）；開始日前不足 1,000 根暖身指標時自動往回補歷史（上限 20,000 根）。不另設「僅用已載入」開關。 |
| **A3（D8）** | Yahoo 還原開高低顯示：維持現況，將無金鑰時 Yahoo `adjclose/close` 同日開高低等比換算視為已揭露來源限制例外（[data-sources.md](../research/data-sources.md#L148)）。 |
| **A4（D7）** | 回測小數單位：維持現行 TradingView 做法（允許小數股／小數口），整股／整口列日後迭代。 |
| **D1** | 選股日 K：維持免費證交所／櫃買官網未還原日報；預設 250 個交易日並開放設定自訂天數；修正畫面警語；排除「富果＋交易所」拼接。 |
| **D2** | 還原日 K 過期重抓（第一版）：適用於有填券商／付費金鑰而落庫的自選股還原日 K。 |
| **D3** | 盤中當日 K 棒（比照 TradingView）：開即時盤中時僅畫面最後一根跟隨同基準當日有效報價即時跳動；關即時或還原歷史尚未完成重算時絕不硬拼。 |
| **D6** | 富邦轉接安全底線：填入真實富邦憑證前必修（詳見 [SECURITY.md](../SECURITY.md)）。 |

### 1.2 本輪明確不做

以下項目嚴禁在 Stage 5 順手實作。它們列在 `plan.md` 的 Stage XX，象限待使用者分類：

- D2 進階：減資、面額變更、ETF 分割表自動重抓還原日 K
- D4：冷門股無一般交易成交日（`open/close = 0`）的日曆語意
- D5：關閉「即時」後 90 秒租約與分頁 `clientId`／`fate` 多分頁狀態（本輪維持 90 秒租約不單獨清零）
- D7 進階：整股／整口約束，以及完整台指期保證金／維持率追繳引擎
- D9：商品清單細分類與補收 `^TWOII`
- D10：期貨近月連續價差調整／後復權連續月（本輪僅修 K 線與報價換月契約不一致）

---

## 二、切片依賴與實作順序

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

### 進度

| 切片 | 名稱 | 前置依賴 | `code` | `review` | 狀態 |
|---|---|---|---|---|---|
| 5.0 | 本機 DB 與測試基線盤點 | 無 | claude | grok + gemini | 待開工 |
| 5.1 | 富邦轉接層安全底線（D6） | 5.0 | claude | grok + gemini | 待開工 |
| 5.2 | 資料新鮮度、時序真相與併發鎖底座 | 5.0 | claude | grok + gemini | 待開工 |
| 5.3 | 來源隔離＋A1＋D2 第一版＋D3 | 5.2 | claude | grok + gemini | 待開工 |
| 5.4 | 選股器自訂窗口（D1）與收集／DO 穩定性 | 5.2 | claude | grok + gemini | 待開工 |
| 5.5 | 台灣期貨時段契約一致性與期權面板正確性 | 5.2 | claude | grok + gemini | 待開工 |
| 5.6 | 回測引擎修錯與 X48 還原（D7＋A2＋A4） | 5.0 | claude | grok + gemini | 待開工 |
| 5.7 | 前端競態、顯示錯誤與測試收尾 | 5.0 | claude | grok + gemini | 待開工 |

同一切片的 `code` 作者不得同時擔任唯一 `review`。

---

## Slice 5.0 — 本機 DB 與測試基線盤點

- 目標：動程式碼前建立可比基線。12-25 對話快照的 `356 / 507` 選股與混源殘列尚未重查。
- 禁止：本切片不做任何 `DELETE`／`TRUNCATE`。

- [x] **5.0.1** 執行 `pnpm test:all`（`vp check && vp test`），記錄基線結果與既有失敗。
- [x] **5.0.2** 唯讀查詢本機 PostgreSQL：
  - 盤點 `saved_series`／`saved_bar` 是否存在混源殘列與 `source = 'yahoo' AND is_adjusted = true` 之舊還原日 K 列。
  - 盤點選股日 K 與籌碼目前完成筆數／日期範圍。
  - 盤點期權相關表筆數與最新日期。
  - 產出盤點摘要，確認舊 Yahoo 還原日 K 清理策略。

## Slice 5.1 — 富邦轉接層安全底線（D6）

主要檔案：`fubon/address.ts`、`fubon/bridge.ts`、`fubon/vite-plugin.ts`、`fubon/install.ts`

驗收：`vp check && vp test`，並補齊 `fubon/` 邊界單元測試。

- [x] **5.1.1** 隨機共享 Token 與跨站標頭防護
  - 檔案：`fubon/vite-plugin.ts`、`fubon/bridge.ts`、`src/market/brokers.ts`
  - 規則：D6、SECURITY.md #1
  - 要求：啟動時產生隨機 Token 傳給轉接進程與後端；拒絕缺 Token／錯 Token 及跨站 `Origin`／`Sec-Fetch-Site` 標頭。
- [x] **5.1.2** 先解碼再白名單驗證 `symbol`＋例外防護
  - 檔案：`fubon/bridge.ts`、`fubon/address.ts`
  - 規則：D6、SECURITY.md #2／#5
  - 要求：`try/catch` 包住 `decodeURIComponent` 與 `new URL`；解碼後以嚴格白名單驗證 `symbol`；所有 `.then` 補 `.catch`；驗證合法 HTTP 狀態碼才呼叫 `writeHead`。
- [x] **5.1.3** 修正休眠併發 401 重登競態
  - 檔案：`fubon/bridge.ts`
  - 規則：SECURITY.md #5
  - 要求：併發收到 401 時僅單一重登流程刷新 `session.at`，避免誤關即時。
- [x] **5.1.4** 最小環境變數隔離
  - 檔案：`fubon/vite-plugin.ts`
  - 規則：D6、SECURITY.md #3
  - 要求：只傳入富邦登入所需環境變數，禁止透傳完整 `process.env`。
- [x] **5.1.5** 先驗 SHA-256 雜湊再解壓
  - 檔案：`fubon/install.ts`
  - 規則：D6、SECURITY.md #4
  - 要求：雜湊核對通過前不得解壓覆蓋 `.fubon/`。

## Slice 5.2 — 資料新鮮度、時序真相與併發鎖底座

主要檔案：`src/server/quotes.ts`、`src/market/daily-series.ts`、`src/server/saved-bars.ts`、`src/server/saved-reports.ts`、`src/server/turns.ts`、`src/server/listed.ts`、`src/server/personal-data.ts`、`src/market/finmind.ts`、`src/server/daily-bars.ts`、`src/server/bars.ts`、`durable-objects/bar-retry.ts`

相關測試：`daily-series.test.ts`、`saved-reports.test.ts`、`finmind.test.ts`、`daily-bars.test.ts`

- [x] **5.2.1** 分離新鮮度時鐘與 `saveQuotes` 比對 `time`
  - 檔案：`src/server/quotes.ts`、`src/market/daily-series.ts`
  - 要求：`saveQuotes` 的 `setWhere` 納入 `time`；分離「台北時鐘」「來源是否僅出定盤棒」「報價快取抓回時間」，不再以過期 DB `quote` 判斷交易日曆與收盤。
- [x] **5.2.2** 暫時性錯誤不得推進 `checkedAt` 冷卻
  - 檔案：`src/server/saved-reports.ts`、`src/server/daily-bars.ts`
  - 要求：網路錯誤／暫時失敗時不更新 `checkedAt`。
- [x] **5.2.3** `turns.ts` 鎖權杖與 `dropUnlisted` 共用鎖＋跨清單搬移保護
  - 檔案：`src/server/turns.ts`、`src/server/listed.ts`、`src/server/personal-data.ts`
  - 要求：鎖超時不誤刪新持有者鎖；`dropUnlisted` 與寫入共用鎖；跨清單搬移不因拆兩步誤刪存檔。
- [x] **5.2.4** 修正 `readSavedBars` 日期查詢邊界
  - 檔案：`src/server/saved-bars.ts`
  - 要求：`before` 非 UTC 00:00 時不得少回一天。
- [x] **5.2.5** 修正 FinMind 402／400／403 錯誤分類
  - 檔案：`src/market/finmind.ts`、`src/server/daily-bars.ts`
  - 要求：區分 `402`、`400`、`403`；不得把 400／403 混成 `FinMindPlanError` 永久鎖死 `isAdjustedRefused`。
- [x] **5.2.6** 實查 FinMind 估值／股利 Zod `nullable` 欄位
  - 檔案：`src/market/taiwan-financials.ts`、`src/market/taiwan-dividends.ts`
  - 要求：依實測回應決定是否放寬 `nullable`，不得盲目全改。
- [x] **5.2.7** `BarRetry.alarm()` 防阻塞 `#queue` 並補付費還原日 K 排程
  - 檔案：`durable-objects/bar-retry.ts`、`src/server/bars.ts`
  - 要求：消除 `alarm()` 與 `add()` 共用 `#queue` 的阻塞。候選修法：每次只補 1 檔即排程下一輪，或拆分物件，實作設計時擇一。付費來源還原日 K 遇限流也納入補抓；Yahoo 還原日 K 不落庫，不納入。

## Slice 5.3 — 來源隔離、A1、D2 第一版與 D3

主要檔案：`src/server/daily-bars.ts`、`src/server/broker-bars.ts`、`src/server/bars.ts`、`src/market/ex-dates.ts`、`src/market/exchange-tables.ts`、`src/market/yahoo.ts`、`src/market/dividends.ts`、`src/chart/market-widget.ts`、`src/chart/data-feed.ts`

相關測試：`daily-bars.test.ts`、`brokers.test.ts`、`yahoo.test.ts`、`exchange-tables.test.ts`、`dividends.test.ts`

- [x] **5.3.1** 來源隔離與快取鍵納入來源
  - 檔案：`src/server/daily-bars.ts`、`src/server/bars.ts`
  - 要求：`fetchDays`／`fetchBrokerDays` 嚴格使用已存 `source`；`rememberBars` 快取鍵納入來源。
- [x] **5.3.2** 實作 A1 還原日 K 儲存分流
  - 檔案：`src/server/daily-bars.ts`、`src/server/bars.ts`
  - 要求：僅當來源為券商（`fugle`／`fubon`）或 FinMind 付費版時，自選股還原日 K 才寫入資料庫。Yahoo 還原日 K 一律不落庫，含未填金鑰與已填 FinMind 免費金鑰改走 Yahoo 的情況。未還原日 K 仍依原規則落庫。
- [x] **5.3.3** 實作 D2 第一版（僅適用已落庫自選股還原日 K）
  - 檔案：`src/market/ex-dates.ts`、`src/market/exchange-tables.ts`、`src/server/daily-bars.ts`、`src/market/types.ts`、`src/chart/source-status.ts`
  - 要求：消除空結果快取 30 分鐘誤推進 `newest`，並在觸發整檔重抓前確認來源已完成重算。
  - 第一版實作設計（功能細節，使用者已要求先做一版；下列數字與文案是本輪實作選擇，不是使用者另一次拍板）：
    - 上市改用英文端點 `/rwd/en/exRight/TWT49U`，欄名 `Date`、`Security Code`；上櫃維持現行中文 `exDailyQ`。
    - 空結果不快取 30 分鐘；查詢起日取「已存最新日的下一天」與「最近 3 個交易日」中較早者。非空結果仍可沿用現行 30 分鐘快取。
    - 命中後向同一已存來源整檔重抓還原日 K。比對除權息日前一根，不比已存最新日：回查 3 日可能找到已存過的除權息日，那時最新日已在除權息之後，價格本來就不會變。
    - 確認來源已重算：新抓序列中除權息日前一根的還原收盤價，須已離開交易所公布的除權息前收盤價，差額達 `0.005`。存檔價等於新抓價不能當成已還原。未確認不 `replace`，也不 `append` 事件後新棒，且不推進 `newest`。已存最新日已在除權息日當天或之後，也一樣。
    - 確認已重算後：已存前收與新抓同一天不同才 `replace`；相同則只補之後新棒。
    - 來源還沒有除權息當天的日 K 時，不計次、不 replace。未確認時沿用現行未公布重試間隔 30 分鐘。同一事件連續 3 次未確認即停止自動重抓，保留舊序列與既有除權息標記，並提示：`還原日 K 尚未完成重算，請按重新抓取或更換來源`。
    - 使用者按「重新抓取」後清除該檔停止狀態。Yahoo 未落庫還原日 K 不走這套已存序列重抓。減資、面額變更、ETF 分割自動偵測仍列日後迭代。
- [x] **5.3.4** 落實 D3 TradingView 盤中最後一根並移除冗餘 `feed.refresh`
  - 檔案：`src/market/daily-series.ts`、`src/server/daily-bars.ts`、`src/server/broker-bars.ts`、`src/market/yahoo.ts`、`src/chart/market-widget.ts`、`src/chart/data-feed.ts`
  - 要求：禁止未還原或過期報價寫入還原圖／覆蓋週月 K 較新收盤／餵籌碼日曆；僅「即時開啟且盤中、同基準已重算完成、當日有效報價」於未存檔回傳層疊加最後一根；修正 `yahoo.ts` 缺收盤硬補；移除 `market-widget.ts` 每次報價呼叫 `feed.refresh`。
- [x] **5.3.5** 券商 360 天切段 `mergeBars`、盤中左捲補早盤與美股分 K 左捲還原係數
  - 檔案：`src/server/broker-bars.ts`、`src/server/bars.ts`、`src/market/dividends.ts`
  - 要求：切段對齊週／月邊界並再呼叫 `mergeBars`；盤中左捲分 K 補上當日分 K；美股分 K 左捲還原係數不得硬從 `1` 起算。

## Slice 5.4 — 選股器自訂窗口（D1）與收集／DO 穩定性

主要檔案：`src/server/collection/exchange-jobs.ts`、`src/server/collection/screening-jobs.ts`、`src/server/screening.ts`、`src/market/stock-metrics.ts`、`durable-objects/market-collector.ts`、`durable-objects/quote-gateway.ts`、`src/panel/screener-panel.tsx`、`src/panel/use-screening.ts`、`src/panel/collection-note.tsx`、`routes/api/start-screening.ts`、`routes/api/get-screening-status.ts`

相關測試：`screening.test.ts`、`stock-metrics.test.ts`、`daily-reports.test.ts`、`quote-gateway.test.ts`

- [x] **5.4.1** 選股預設 250 天開放設定自訂＋修正警語
  - 規則：D1
  - 要求：預設 250 個交易日並開放設定自訂天數；警語寫明窗口內曾除權息、減資或分割者中長期指標皆會失真。
- [x] **5.4.2** 修正選股收集日期／休市／進度錯誤與大戶週增減 `percents[15]` 缺值
  - 檔案：`exchange-jobs.ts`、`screening-jobs.ts`、`screening.ts`、`stock-metrics.ts`
  - 要求：三張日報各自獨立取 `newest`；過去某日空行情表不誤標休市；進度不倒退；修正缺第 15 級時 `null - null = 0%`，並核對大戶週增減實際間隔日。
- [x] **5.4.3** `MarketCollector` alarm 遺失保護＋`QUIET_POLLS` 時間化
  - 檔案：`durable-objects/market-collector.ts`、`durable-objects/quote-gateway.ts`
  - 規則：嚴守 D5，不動 90 秒 `liveUntil` 租約。
  - 要求：處理 `state.run` 留存且 alarm 遺失時的卡死。候選修法：`MarketCollector.start()` 檢查 `storage.getAlarm()`。`QUIET_POLLS = 100` 改用時間判斷。
- [x] **5.4.4** 修正 `<Activity>` 切回停在 `FirstRun` 與無退避重試
  - 檔案：`src/panel/use-screening.ts`、`src/panel/screener-panel.tsx`
  - 要求：切回拿到 `isRunning: false` 時正確呼叫 `onDone()`；`catch` 輪詢加入退避重試。

## Slice 5.5 — 台灣期貨時段契約一致性與期權面板正確性

主要檔案：`src/server/futures.ts`、`src/market/sessions.ts`、`src/market/taiwan-futures.ts`、`src/server/collection/derivative-jobs.ts`、`src/server/derivatives.ts`、`src/panel/derivatives-panel.tsx`、`src/panel/option-chain-view.tsx`

相關測試：`sessions.test.ts`、`taiwan-futures.test.ts`、`derivative-jobs.test.ts`、`derivatives.test.ts`、`option-chain.test.ts`

- [x] **5.5.1** 統一 `futures.ts` K 線與報價換月契約
  - 要求：僅修換月契約不一致，不做 D10 價差調整。
- [x] **5.5.2** 修正 `sessions.ts` 台指期 +6h 位移
  - 要求：修正週五 15:00–17:59 算回週五、18:00 起落週六問題。
- [x] **5.5.3** 為 `isBeforeOpening` 補齊真實日／夜盤時段判斷
  - 檔案：`src/market/taiwan-futures.ts`
  - 要求：正確處理 13:45–15:00 休息空檔、盤前與未入庫最新夜盤之週末狀態。
- [x] **5.5.4** 修正法人部位夜盤重檢與補傳 `isLimited`
  - 檔案：`derivative-jobs.ts`、`derivatives.ts`
  - 要求：移除無夜盤法人部位之 `NIGHT_CHECK = 6h`；`loadPositionDays` 回傳 `isLimited`。
- [x] **5.5.5** 修正期權面板日期與選擇權跨日增減
  - 檔案：`derivatives-panel.tsx`、`option-chain-view.tsx`、`derivatives.ts`
  - 要求：面板日期不取 `contracts[0]`；選擇權未平倉增減核對實際間隔日。

## Slice 5.6 — 回測引擎修錯與 X48 還原（D7＋A2＋A4）

主要檔案：`src/market/backtest.ts`、`src/market/backtest-report.ts`、`src/market/trading-costs.ts`、`src/chart/strategy-indicator.ts`、`src/chart/x48-strategy.ts`、`src/chart/backtest-history.ts`、`src/panel/backtest-panel.tsx`、`src/panel/backtest-report.tsx`、`src/panel/trades-table.tsx`

相關測試：`backtest.test.ts`、`trading-costs.test.ts`、`backtest-history.test.ts`、`strategies.test.ts`、`strategy-status.test.ts`

- [x] **5.6.1** 補齊美國期貨 `contractMultiplier`
- [x] **5.6.2** 拆開台指期期交稅與補券商手續費
  - 要求：把原裝在 `feePercent: 0.002` 的期交稅拆回 `taxPercent`，補券商手續費欄位與計算。
- [x] **5.6.3** 統一 CAGR、買進持有與左右報表口徑
- [x] **5.6.4** 修正反手爆倉與 `capital = 0`
  - 要求：反手平倉後重查帳戶是否歸零；`capital = 0` 避免 `Infinity`／`NaN`；維持 A4。
- [x] **5.6.5** 修正 `backtest-history.ts` 換商品殘留與清空開始日保護
  - 規則：A2
  - 要求：換商品清 30 秒 `retry`；清空開始日不盲目補到 20,000 根；維持預設自動往回補至多 20,000 根。
- [x] **5.6.6** X48 還原共用顯示模組＋舊 `'權益 %'` 安全降級檢查
  - 要求：移除覆蓋市場預設本金 `200`／手續費 `0.1%` 之設定；確認舊版面若存 `'權益 %'` 的安全提示或處理。

## Slice 5.7 — 前端競態、顯示錯誤與測試收尾

主要檔案：`src/panel/use-request.ts`、`src/panel/refetch-button.tsx`、`src/chart/day-loader.ts`、`src/panel/small-charts.tsx`、`src/market/financial-figures.ts`、`src/panel/fundamentals-panel.tsx`、`src/chart/live-switch.ts`、`src/chart/replay-bar.ts`、`src/__tests__/unit/replay-bar.test.ts`

既有測試：`replay-bar.test.ts`、`fundamentals.test.ts`、`taiwan-financials.test.ts`

必補新單元測試或寫明手動驗證：`use-request.ts`、`refetch-button.tsx`、`day-loader.ts`、`small-charts.tsx`、`financial-figures.ts`、`fundamentals-panel.tsx`、`live-switch.ts`。

- [x] **5.7.1** `use-request.ts` 成功分支補 `aborted` 檢查
- [x] **5.7.2** `refetch-button.tsx` 補 `key` 防跨股狀態殘留
- [x] **5.7.3** `day-loader.ts` 失敗時不寫入 `loadedAt`
- [x] **5.7.4** 修正 `SignedBars` 年份、`getGrowth` 負基期與財報 `'EPS'` 過濾
- [x] **5.7.5** 修正 `live-switch.ts` 遭拒雙重重載／`isLiveKnown` 殘留與 `replay-bar` 測試 `12/31/1969`

---

## 三、開發與審查流程

- 每個切片必須有 `code` 與 `review` 分工；切片作者不得是該切片唯一審查者。
- 每切片：新增或更新對應單元測試；整套 `vp check && vp test` 通過；`review` 核對未越界碰觸 Stage XX。
- 寫程式的人只能勾本檔任務。只有 `manage` 能勾 `plan.md`。
- `.agents/` 討論檔不進 git commit。程式碼每完成一個通過 review 的切片，待使用者確認後再 commit。

## 四、開工前仍待實作設計的 4 個點

1. D2 連續重試未變的停抓上限與冷卻：具體 `N` 次與間隔由實作前拍板寫入常數。
2. 本機 DB 殘留舊 Yahoo 還原日 K 列：Slice 5.0 先唯讀盤點；若有殘留，一次性明確確認清理，或不靜默處理。
3. `BarRetry.alarm()` 與 `MarketCollector.start()` 候選修法：實作設計時確認採用方案。
4. FinMind 估值／股利 Zod `nullable`：只對證實會回 `null` 的欄位放寬。

## 全階段最終驗收

- [x] `pnpm test:all` 全部通過。
- [x] 每個切片皆經非作者之 `review` 確認符合本檔且未越界。
- [x] `git status` 與 `git diff` 確認未混入 `.env`／`.fubon/`，`.agents/` 討論檔維持 uncommitted。
