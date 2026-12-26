# Stage 5 — 可執行任務清單（Tasks）

- 對應計畫：[stage-5-logic-remediation.md](stage-5-logic-remediation.md)
- 基線分支與 commit：`develop`（`539cb83`、`7e8b244`）
- 狀態：**已收斂定案（Grok 已於 `turn: 30` 覆核通過，待使用者派工後開工；尚未修改程式碼）**
- 建立日期：2026-12-26

> **說明**：`code` 與 `review` 欄位刻意留白，待使用者指派角色後填寫。同一切片的 `code` 作者不得同時擔任唯一 `review`。

---

## 總覽與進度表

| 切片 | 名稱 | 前置依賴 | `code` 負責人 | `review` 負責人 | 狀態 |
|---|---|---|---|---|---|
| `5.0` | 本機 DB 與測試基線盤點 | 無 | — | — | `- [ ]` 待開工 |
| `5.1` | 富邦轉接層安全底線（D6） | `5.0` | — | — | `- [ ]` 待開工 |
| `5.2` | 資料新鮮度、時序真相與併發鎖底座 | `5.0` | — | — | `- [ ]` 待開工 |
| `5.3` | 來源隔離＋A1 還原日 K 分流＋D2 第一版＋D3 盤中最後一根 | `5.2` | — | — | `- [ ]` 待開工 |
| `5.4` | 選股器自訂窗口（D1）與收集／DO 穩定性 | `5.2` | — | — | `- [ ]` 待開工 |
| `5.5` | 台灣期貨時段契約一致性與期權面板正確性 | `5.2` | — | — | `- [ ]` 待開工 |
| `5.6` | 回測引擎修錯與 X48 還原（D7＋A2＋A4） | `5.0` | — | — | `- [ ]` 待開工 |
| `5.7` | 前端競態、顯示錯誤與測試收尾 | `5.0` | — | — | `- [ ]` 待開工 |

---

## Slice `5.0` — 本機 DB 與測試基線盤點（Pre-flight）

- [ ] **5.0.1** 執行 `pnpm test:all`（`vp check && vp test`），記錄基線結果與既有失敗（若有）。
- [ ] **5.0.2** 唯讀查詢本機 PostgreSQL（不可 `DELETE`／`TRUNCATE`）：
  - 盤點 `saved_series`／`saved_bar` 是否存在混源殘列與 `source = 'yahoo' AND is_adjusted = true` 之舊還原日 K 列。
  - 盤點選股日 K 與籌碼目前完成筆數／日期範圍（核對 12-25 快照 `356 / 507`）。
  - 盤點期權相關表（`holder_distribution`、`option_price`、`large_trader_position`、`put_call_ratio`）筆數與最新日期。
  - 產出盤點摘要回填至本階段紀錄，確認舊 Yahoo 還原日 K 清理策略。

---

## Slice `5.1` — 富邦轉接層安全底線（D6）

**驗收指令**：`vp check && vp test`（並補齊 `fubon/` 邊界單元測試）

- [ ] **5.1.1** 隨機共享 Token 與跨站標頭防護
  - 檔案：`fubon/vite-plugin.ts`、`fubon/bridge.ts`、`src/market/brokers.ts`（或後端轉接呼叫點）
  - 規則：`D6`、`SECURITY.md #1`
  - 要求：啟動時產生隨機 Token 傳給轉接進程與後端；拒絕缺Token／錯Token 及跨站 `Origin`／`Sec-Fetch-Site` 標頭之請求。
- [ ] **5.1.2** 先解碼再白名單驗證 `symbol`＋例外防護
  - 檔案：`fubon/bridge.ts`、`fubon/address.ts`
  - 規則：`D6`、`SECURITY.md #2/#5`、`Appendix A.1 #11`
  - 要求：`try/catch` 包住 `decodeURIComponent` 與 `new URL`；解碼後以嚴格白名單驗證 `symbol`（擋 `%2F`）；所有 `.then` 補 `.catch`；驗證 `readStatus` 為合法 HTTP 狀態碼才呼叫 `writeHead`。
- [ ] **5.1.3** 修正休眠併發 401 重登競態
  - 檔案：`fubon/bridge.ts`
  - 規則：`Appendix A.1 #11`、`SECURITY.md #5`
  - 要求：併發收到 401 時僅單一重登流程刷新 `session.at`，避免誤關即時。
- [ ] **5.1.4** 最小環境變數隔離
  - 檔案：`fubon/vite-plugin.ts`
  - 規則：`D6`、`SECURITY.md #3`
  - 要求：只傳入富邦登入所需環境變數，禁止透傳完整 `process.env`。
- [ ] **5.1.5** 先驗 SHA-256 雜湊再解壓
  - 檔案：`fubon/install.ts`
  - 規則：`D6`、`SECURITY.md #4`
  - 要求：雜湊核對通過前不得解壓覆蓋 `.fubon/`。

---

## Slice `5.2` — 資料新鮮度、時序真相與併發鎖底座

**相關測試檔**：`src/__tests__/unit/daily-series.test.ts`、`src/__tests__/unit/saved-reports.test.ts`、`src/__tests__/unit/finmind.test.ts`、`src/__tests__/unit/daily-bars.test.ts`
**驗收指令**：`vp test src/__tests__/unit/daily-series.test.ts src/__tests__/unit/saved-reports.test.ts src/__tests__/unit/finmind.test.ts src/__tests__/unit/daily-bars.test.ts`

- [ ] **5.2.1** 分離新鮮度時鐘與 `saveQuotes` 比對 `time`
  - 檔案：`src/server/quotes.ts`、`src/market/daily-series.ts`
  - 規則：`Appendix A.1 #3`
  - 要求：`saveQuotes` 的 `setWhere` 納入 `time`；分離「台北時鐘」「來源是否僅出定盤棒」「報價快取抓回時間」，不再以過期 DB `quote` 判斷交易日曆與收盤。
- [ ] **5.2.2** 暫時性錯誤不得推進 `checkedAt` 冷卻
  - 檔案：`src/server/saved-reports.ts`、`src/server/daily-bars.ts`
  - 規則：`Appendix A.1 #3`（相關）
  - 要求：網路錯誤／暫時失敗時不更新 `checkedAt`。
- [ ] **5.2.3** `turns.ts` 鎖權杖與 `dropUnlisted` 共用鎖＋跨清單搬移保護
  - 檔案：`src/server/turns.ts`、`src/server/listed.ts`、`src/server/personal-data.ts`
  - 規則：`Appendix A.1 #8/#13`
  - 要求：鎖超時不誤刪新持有者鎖；`dropUnlisted` 與寫入共用鎖；跨清單搬移不因拆兩步誤刪存檔。
- [ ] **5.2.4** 修正 `readSavedBars` 日期查詢邊界
  - 檔案：`src/server/saved-bars.ts`
  - 規則：`Appendix A.1 #8`
  - 要求：`before` 非 UTC 00:00 時不得少回一天。
- [ ] **5.2.5** 修正 FinMind 402／400／403 錯誤分類
  - 檔案：`src/market/finmind.ts`、`src/server/daily-bars.ts`
  - 規則：`Appendix A.1 #10`
  - 要求：區分 `402`（額度用盡）、`400`（無效權杖）、`403`（IP 封鎖 30 分鐘）；不得把 400／403 混成 `FinMindPlanError` 永久鎖死 `isAdjustedRefused`。
- [ ] **5.2.6** 實查 FinMind 估值／股利 Zod `nullable` 欄位
  - 檔案：`src/market/taiwan-financials.ts`、`src/market/taiwan-dividends.ts`
  - 規則：`Appendix A.1 #10`
  - 要求：依實測回應決定是否放寬 `nullable`，不得盲目全改；補對應單元測試。
- [ ] **5.2.7** `BarRetry.alarm()` 防阻塞 `#queue` 並補付費還原日 K 排程
  - 檔案：`durable-objects/bar-retry.ts`、`src/server/bars.ts`
  - 規則：`Appendix A.1 #7/#13`、`Appendix A.2`
  - 要求：消除 `alarm()` 與 `add()` 共用 `#queue` 的阻塞問題（**候選修法**：每次只補 1 檔即排程下一輪，或拆分物件，實作設計時擇一）；付費來源還原日 K 遇限流也納入補抓佇列（Yahoo 還原日 K 不落庫，不納入）。

---

## Slice `5.3` — 來源隔離、A1 還原日 K 分流、D2 第一版與 D3 盤中最後一根

**相關測試檔**：`src/__tests__/unit/daily-bars.test.ts`、`src/__tests__/unit/brokers.test.ts`、`src/__tests__/unit/yahoo.test.ts`、`src/__tests__/unit/exchange-tables.test.ts`、`src/__tests__/unit/dividends.test.ts`
**驗收指令**：`vp test src/__tests__/unit/daily-bars.test.ts src/__tests__/unit/brokers.test.ts src/__tests__/unit/yahoo.test.ts src/__tests__/unit/exchange-tables.test.ts src/__tests__/unit/dividends.test.ts`

- [ ] **5.3.1** 來源隔離與快取鍵納入來源
  - 檔案：`src/server/daily-bars.ts`、`src/server/bars.ts`
  - 規則：`Appendix A.1 #1/#13`
  - 要求：`fetchDays`／`fetchBrokerDays` 嚴格使用已存 `source`（補新日子與往回補均不靜默換券商）；`rememberBars` 快取鍵納入來源。
- [ ] **5.3.2** 實作 A1 還原日 K 儲存分流
  - 檔案：`src/server/daily-bars.ts`、`src/server/bars.ts`
  - 規則：`A1`
  - 要求：**僅當來源為券商（`fugle`／`fubon`）或 FinMind 付費版時**，自選股還原日 K 才寫入 `saved_bar`／`saved_series`；**Yahoo 還原日 K 一律不落庫**（含未填金鑰與已填 FinMind 免費金鑰改走 Yahoo 的情況），改採即時查詢＋當次記憶體快取（可沿用 `heldStore` 模式）。未還原日 K 仍依原規則落庫。
- [ ] **5.3.3** 實作 D2 第一版（僅適用已落庫自選股還原日 K）
  - 檔案：`src/market/ex-dates.ts`、`src/market/exchange-tables.ts`、`src/server/daily-bars.ts`
  - 規則：`D2`、`A1`、`Appendix A.1 #2`
  - 要求：消除空結果快取 30 分鐘誤推進 `newest`，並在觸發整檔重抓前確認來源已完成重算。以下具體做法為**候選設計**（非使用者逐字拍板，開工設計時確認）：
    - 候選端點：上市改用英文端點 `/rwd/en/exRight/TWT49U`（同步更新英文欄名索引與標題，如 `Date`、`Security Code`）；上櫃維持現行中文 `exDailyQ`。
    - 候選防漏：空結果不快取 30 分鐘；重查最近 2～3 個交易日。
    - 候選重算確認：命中後向同一來源整檔重抓還原日 K，比對同一重疊日還原收盤價（已變才 `replace`；未變不 `replace` 也不 `append` 事件後新棒）。
    - 候選防卡死上限：連續重試未變即停抓並保留舊序列與事件標記、提示手動重抓或換來源（`N`、間隔與文案留待實作設計，不代填）。
- [ ] **5.3.4** 落實 D3 TradingView 盤中最後一根並移除冗餘 `feed.refresh`
  - 檔案：`src/market/daily-series.ts`、`src/server/daily-bars.ts`、`src/server/broker-bars.ts`、`src/market/yahoo.ts`、`src/chart/market-widget.ts`、`src/chart/data-feed.ts`
  - 規則：`D3`、`A3`、`Appendix A.1 #4/#13`
  - 要求：禁止未還原或過期報價寫入還原圖／覆蓋週月 K 較新收盤／餵籌碼日曆；僅「即時開啟且盤中、同基準已重算完成、當日有效報價」於未存檔回傳層疊加最後一根；修正 `yahoo.ts:140,147-148` 缺收盤硬補邏輯；移除 `market-widget.ts` 每次報價呼叫 `feed.refresh` 重打最後兩根。
- [ ] **5.3.5** 券商 360 天切段 `mergeBars`、盤中左捲補早盤與美股分 K 左捲還原係數
  - 檔案：`src/server/broker-bars.ts`、`src/server/bars.ts`、`src/market/dividends.ts`
  - 規則：`Appendix A.1 #6/#13`
  - 要求：切段對齊週／月邊界並再呼叫 `mergeBars`；盤中左捲分 K 補上當日分 K；美股分 K 左捲還原係數不得硬從 `1` 起算。

---

## Slice `5.4` — 選股器自訂窗口（D1）與收集／DO 穩定性

**相關測試檔**：`src/__tests__/unit/screening.test.ts`、`src/__tests__/unit/stock-metrics.test.ts`、`src/__tests__/unit/daily-reports.test.ts`、`src/__tests__/unit/quote-gateway.test.ts`
**驗收指令**：`vp test src/__tests__/unit/screening.test.ts src/__tests__/unit/stock-metrics.test.ts src/__tests__/unit/daily-reports.test.ts src/__tests__/unit/quote-gateway.test.ts`

- [ ] **5.4.1** 選股預設 250 天開放設定自訂＋修正警語
  - 檔案：`src/server/collection/screening-jobs.ts`、`src/server/screening.ts`、`src/panel/screener-panel.tsx`、`src/panel/collection-note.tsx`、`routes/api/start-screening.ts`、`routes/api/get-screening-status.ts`
  - 規則：`D1`
  - 要求：預設 250 個交易日並開放設定自訂天數（偏差由使用者自負）；警語明確寫明窗口內曾除權息、減資或分割者中長期指標皆會失真。
- [ ] **5.4.2** 修正選股收集日期／休市／進度錯誤與大戶週增減 `percents[15]` 缺值
  - 檔案：`src/server/collection/exchange-jobs.ts`、`src/server/collection/screening-jobs.ts`、`src/server/screening.ts`（第 44、99 行）、`src/market/stock-metrics.ts`（第 130～131 行）
  - 規則：`Appendix A.1 #9`
  - 要求：三張日報各自獨立取 `newest`；過去某日空行情表不誤標休市（`row_count = 0`）；進度計算不倒退；修正 `percents[LARGEST_LEVEL]` 缺第 15 級時 `null - null = 0%`，並在大戶週增減計算前核對實際間隔日期；補 `stock-metrics.test.ts` 與 `screening.test.ts` 測試。
- [ ] **5.4.3** `MarketCollector` alarm 遺失保護＋`QUIET_POLLS` 時間化
  - 檔案：`durable-objects/market-collector.ts`、`durable-objects/quote-gateway.ts`
  - 規則：`Appendix A.1 #7/#13`、`Appendix A.2`（嚴守 `D5`：不動 90 秒 `liveUntil` 租約）
  - 要求：處理 `state.run` 留存且 alarm 遺失時的卡死問題（**候選修法**：`MarketCollector.start()` 檢查 `storage.getAlarm()`，實作設計時確認）；`QUIET_POLLS = 100` 改用時間判斷。
- [ ] **5.4.4** 修正 `<Activity>` 切回停在 `FirstRun` 與無退避重試
  - 檔案：`src/panel/use-screening.ts`、`src/panel/screener-panel.tsx`
  - 規則：`Appendix A.1 #12`
  - 要求：切回拿到 `isRunning: false` 時正確呼叫 `onDone()`；`catch` 輪詢加入退避重試。

---

## Slice `5.5` — 台灣期貨時段契約一致性與期權面板正確性

**相關測試檔**：`src/__tests__/unit/sessions.test.ts`、`src/__tests__/unit/taiwan-futures.test.ts`、`src/__tests__/unit/derivative-jobs.test.ts`、`src/__tests__/unit/derivatives.test.ts`、`src/__tests__/unit/option-chain.test.ts`
**驗收指令**：`vp test src/__tests__/unit/sessions.test.ts src/__tests__/unit/taiwan-futures.test.ts src/__tests__/unit/derivative-jobs.test.ts src/__tests__/unit/derivatives.test.ts src/__tests__/unit/option-chain.test.ts`

- [ ] **5.5.1** 統一 `futures.ts` K 線與報價換月契約
  - 檔案：`src/server/futures.ts`
  - 規則：`Appendix A.1 #5`（僅修換月契約不一致純 bug，不做 `D10` 價差調整）
- [ ] **5.5.2** 修正 `sessions.ts` 台指期 +6h 位移
  - 檔案：`src/market/sessions.ts`
  - 規則：`Appendix A.1 #5`
  - 要求：修正週五 15:00–17:59 算回週五、18:00 起落週六問題。
- [ ] **5.5.3** 為 `isBeforeOpening` 補齊真實日／夜盤時段判斷
  - 檔案：`src/market/taiwan-futures.ts`
  - 規則：`Appendix A.1 #5`
  - 要求：正確處理 13:45–15:00 休息空檔、盤前與未入庫最新夜盤之週末狀態。
- [ ] **5.5.4** 修正法人部位夜盤重檢與補傳 `isLimited`
  - 檔案：`src/server/collection/derivative-jobs.ts`、`src/server/derivatives.ts`
  - 規則：`Appendix A.1 #9`
  - 要求：移除無夜盤法人部位之 `NIGHT_CHECK = 6h`；`loadPositionDays` 回傳 `isLimited`。
- [ ] **5.5.5** 修正期權面板日期與選擇權跨日增減
  - 檔案：`src/panel/derivatives-panel.tsx`、`src/panel/option-chain-view.tsx`、`src/server/derivatives.ts`
  - 規則：`Appendix A.1 #9`
  - 要求：面板日期不取 `contracts[0]`；選擇權未平倉增減核對實際間隔日（大戶週增減與 `percents[15]` 已移至 `5.4.2`）。

---

## Slice `5.6` — 回測引擎修錯與 X48 還原（D7＋A2＋A4）

**相關測試檔**：`src/__tests__/unit/backtest.test.ts`、`src/__tests__/unit/trading-costs.test.ts`、`src/__tests__/unit/backtest-history.test.ts`、`src/__tests__/unit/strategies.test.ts`、`src/__tests__/unit/strategy-status.test.ts`
**驗收指令**：`vp test src/__tests__/unit/backtest.test.ts src/__tests__/unit/trading-costs.test.ts src/__tests__/unit/backtest-history.test.ts src/__tests__/unit/strategies.test.ts src/__tests__/unit/strategy-status.test.ts`

- [ ] **5.6.1** 補齊美國期貨 `contractMultiplier`
  - 檔案：`src/market/backtest.ts`、`src/chart/strategy-indicator.ts`
  - 規則：`D7`
- [ ] **5.6.2** 拆開台指期期交稅與補券商手續費
  - 檔案：`src/market/trading-costs.ts`、`src/panel/backtest-report.tsx`、`src/panel/trades-table.tsx`
  - 規則：`D7`
  - 要求：把原裝在 `feePercent: 0.002` 的期交稅拆回 `taxPercent`，補券商手續費欄位與計算。
- [ ] **5.6.3** 統一 CAGR、買進持有與左右報表口徑
  - 檔案：`src/market/backtest-report.ts`、`src/panel/backtest-report.tsx`、`src/panel/backtest-panel.tsx`
  - 規則：`D7`
- [ ] **5.6.4** 修正反手爆倉與 `capital = 0`（`Infinity`／`NaN`）
  - 檔案：`src/market/backtest.ts`、`src/market/backtest-report.ts`
  - 規則：`Appendix A.1 #12`
  - 要求：反手平倉後重查帳戶是否歸零；`capital = 0` 安全防呆，維持 A4（允許小數股／小數口）。
- [ ] **5.6.5** 修正 `backtest-history.ts` 換商品殘留與清空開始日保護
  - 檔案：`src/chart/backtest-history.ts`
  - 規則：`Appendix A.1 #12`、`A2`
  - 要求：換商品清 30 秒 `retry`；清空開始日不盲目補到 20,000 根；維持 `2015-01-01` 預設自動往回補至多 20,000 根。
- [ ] **5.6.6** X48 還原共用顯示模組＋舊 `'權益 %'` 安全降級檢查
  - 檔案：`src/chart/x48-strategy.ts`、`src/chart/strategy-indicator.ts`
  - 規則：`D7`、`Appendix A.1 #12`
  - 要求：移除覆蓋市場預設本金 `200`／手續費 `0.1%` 之設定；確認舊版面若存 `'權益 %'` 的安全提示或處理。

---

## Slice `5.7` — 前端競態、顯示錯誤與測試收尾

**既有相關測試檔**：`src/__tests__/unit/replay-bar.test.ts`、`src/__tests__/unit/fundamentals.test.ts`、`src/__tests__/unit/taiwan-financials.test.ts`
**驗收方式**：
- 跑既有測試：`vp test src/__tests__/unit/replay-bar.test.ts src/__tests__/unit/fundamentals.test.ts src/__tests__/unit/taiwan-financials.test.ts`
- **必補新單元測試**（或元件驗證）：涵蓋 `use-request.ts`（`aborted` 成功分支不寫回）、`refetch-button.tsx`（切股重置狀態）、`day-loader.ts`（失敗不寫 `loadedAt`）、`small-charts.tsx`（`SignedBars` 年增率保留年份）、`financial-figures.ts`（`getGrowth` 負基期符號）、`fundamentals-panel.tsx`（不只放過 `'EPS'`）、`live-switch.ts`（開啟即時遭拒無雙重重載且 `isLiveKnown` 復位）。
- 若上述前端元件互動不便純單元測試，須於實作 PR／審查紀錄寫明對應手動驗證步驟與結果，最後一併跑過 `pnpm test:all`（`vp check && vp test`）。

- [ ] **5.7.1** `use-request.ts` 成功分支補 `aborted` 檢查
  - 檔案：`src/panel/use-request.ts`
- [ ] **5.7.2** `refetch-button.tsx` 補 `key` 防跨股狀態殘留
  - 檔案：`src/panel/refetch-button.tsx`（及呼叫它的面板）
- [ ] **5.7.3** `day-loader.ts` 失敗時不寫入 `loadedAt`
  - 檔案：`src/chart/day-loader.ts`
- [ ] **5.7.4** 修正 `SignedBars` 年份、`getGrowth` 負基期與財報 `'EPS'` 過濾
  - 檔案：`src/panel/small-charts.tsx`、`src/market/financial-figures.ts`、`src/panel/fundamentals-panel.tsx`
- [ ] **5.7.5** 修正 `live-switch.ts` 遭拒雙重重載／`isLiveKnown` 殘留與 `replay-bar` 測試 `12/31/1969`
  - 檔案：`src/chart/live-switch.ts`、`src/chart/replay-bar.ts`、`src/__tests__/unit/replay-bar.test.ts`

---

## 本輪明確排除清單（Do Not Touch）

- `D2 進階`：減資、面額變更、ETF 分割表自動重抓
- `D4`：冷門股 `open/close = 0` 日曆語意修改
- `D5`：90 秒 `liveUntil` 租約清零與 `clientId`／`fate` 多分頁重構
- `D7 進階`：整股／整口約束與完整台指期保證金／維持率追繳引擎
- `D9`：商品細分類（`00xxxB`、REIT、ETN、特別股、TDR）與補收 `^TWOII`
- `D10`：期貨近月連續價差調整／後復權連續月
- 舊路徑：`/Users/keon/Documents/llm/new-app/`（含舊 `docs/collaboration/`）

## 全階段最終驗收

- [ ] `pnpm test:all`（`vp check && vp test`）全部通過。
- [ ] 每個切片皆經非作者之 `review` 角色確認符合 [stage-5-logic-remediation.md](stage-5-logic-remediation.md) 且未越界碰觸 Backlog。
- [ ] 以 `git status` 與 `git diff` 確認未改動舊路徑、未混入 `.env`／`.fubon/`、`docs/collaboration/` 維持 uncommitted。
