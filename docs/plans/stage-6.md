# Stage 6 — 重要不緊急迭代（比照 TradingView 第一版）

- 階段：Stage 6
- 狀態：已完成（`6.1`–`6.5` 全數通過雙重審查、實跑終驗與 `vp run test:all`；`manage: gemini`；`review: grok + gemini`；`code: claude`）
- 更新日期：2026-12-27
- 整合目錄：`/Users/keon/Documents/llm/new-app`（分支 `develop`，基線 `b95ffcb`）
- 開發工作樹：`/Users/keon/Documents/llm/new-app-stage-6`（分支 `feat/stage-6`）
- 大方向與大任務勾選：[plan.md](../plan.md)
- 產品原則：[PRODUCT.md](../PRODUCT.md)
- 安全要求：[SECURITY.md](../SECURITY.md)

本檔是 Stage 6 的小方向與可勾選任務。寫程式的人只能勾本檔；只有 `manage` 能勾 `plan.md`。

Stage 6 承接使用者於 2026-12-27 確認的「重要不緊急」分類，並依指示**「先需要迭代的都先按照 TradingView 做一個版本，不要一直問一堆有範例照抄給你研究的東西」**。

---

## 一、硬邊界與明確不做

### 1.1 本階段核心原則

- **預設相容**：Stage 6 新增的選用行為（如 `B-ADJ` 換月調整、下單數量取整、保證金／維持率追繳引擎）預設維持與 Stage 5 相容，避免破壞既有策略與基線測試。
- **程式碼註解**：所有程式碼註解一律使用英文。
- **角色紀律**：`claude` 僅實作當次指派的單一切片，不得擴張範圍、不得自審、不得勾選 `plan.md`。`grok` 與 `gemini` 必須獨立審查原始碼、金融／架構邏輯、`vp run test:all` 與實跑行為。
- **提交規則**：每通過一個切片之雙重審查後，於 `feat/stage-6` 提交一次（不需再問使用者）；嚴禁提交 `.agents/`、`.env`、`.fubon/`，嚴禁 push。

### 1.2 本階段明確不做

以下項目續留 `plan.md` Stage XX（不緊急不重要），嚴禁順手實作：

- **D5**：關閉「即時」後 90 秒租約與分頁 `clientId`／`fate` 多分頁狀態。
- **FinMind Sponsor 分 K 是否接入**。
- Stage 5 的 8 項 `later_iteration`（保留於 `.agents/` 紀錄，不混入 Stage 6 切片）。

---

## 二、切片依賴與實作順序

```text
6.1 準優先於遠原則與 D9 商品細分類、補收 ^TWOII
 ├── 6.2 D2 進階：減資、面額變更、ETF 分割表自動重抓還原日 K
 ├── 6.3 D4 冷門股無一般交易成交日日曆語意
 ├── 6.4 D10 期貨近月連續換月價差調整（TradingView B-ADJ）
 └── 6.5 D7 進階：整股／整口約束與期貨保證金／維持率追繳引擎
```

### 進度

| 切片 | 名稱 | 前置依賴 | `code` | `review` | 狀態 |
|---|---|---|---|---|---|
| 6.1 | 準優先於遠原則與 D9 商品細分類、補收 `^TWOII` | 無 | claude | grok + gemini | 已完成 |
| 6.2 | D2 進階：減資、面額變更、ETF 分割自動重抓 | 6.1 | claude | grok + gemini | 已完成 |
| 6.3 | D4 冷門股無一般交易成交日日曆語意 | 6.1 | claude | grok + gemini | 已完成 |
| 6.4 | D10 期貨近月連續換月價差調整（`B-ADJ`） | 無 | claude | grok + gemini | 已完成 |
| 6.5 | D7 進階：整股／整口約束與保證金追繳引擎 | 6.1 | claude | grok + gemini | 已完成 |

同一切片的 `code` 作者不得同時擔任唯一 `review`。

---

## Slice 6.1 — 準優先於遠原則與 D9 商品細分類、補收 `^TWOII`

主要檔案：`src/market/types.ts`、`src/market/catalog.ts`、`src/market/daily-series.ts`、`src/market/dividends.ts`、`src/market/chips.ts`、`src/market/trading-costs.ts`、`src/server/catalog.ts`、`src/server/bars.ts`、`src/server/daily-bars.ts`、`src/server/fundamentals.ts`、`src/server/screening.ts`、`durable-objects/quote-gateway.ts`、`src/chart/data-feed.ts`、`src/chart/market-rules.ts`、`src/chart/chip-indicators.ts`、`src/chart/strategy-indicator.ts`

對應測試：新增 `src/__tests__/unit/catalog.test.ts`，並更新既有受影響測試。

- [x] **6.1.1** 鎖定「準優先於遠」原則（`daily-series.ts`、`bars.ts`、`quote-gateway.ts`）
  - `getDailySources`：當 `type === 'index'` 時回傳 `[...brokers, 'yahoo']`（有券商金鑰優先用券商 `IX0001`/`IX0043`，失敗或無金鑰再回退 Yahoo）。
  - `src/server/bars.ts`：移除 `index` 週／月 K 優先走 Yahoo 的特例，有券商金鑰時統一走券商優先、Yahoo 備援。
  - `durable-objects/quote-gateway.ts`：非即時模式（`taiwan`）呼叫 `fetchYahooQuotes` 後，若有台股指數（如 `^TWOII`）未被 Yahoo 回傳且 `getLiveBroker()` 可用，針對缺漏的指數補查 `fetchBrokerQuotes`；無金鑰時安全回傳不報錯。
  - `src/server/daily-bars.ts`（L1）：已存台股指數日 K 的 `state.source` 若不是目前最佳來源 `sources[0]`（例如已存 Yahoo、現在有券商金鑰），不應因 `isSeriesCurrent` 早退或沿用舊來源，須改從 `sources` 整份重抓升級；若券商失敗或仍回退同來源，須進入冷卻並保留舊序列不報錯。個股仍維持 `PRODUCT.md` 第 7 條（按「重新抓取」才換來源）。
- [x] **6.1.2** D9 商品清單細分類與補收 `^TWOII`（`types.ts`、`catalog.ts`、`server/catalog.ts`）
  - `InstrumentType` 擴充為 `'bond_etf' | 'crypto' | 'etf' | 'etn' | 'futures' | 'index' | 'preferred' | 'reit' | 'stock' | 'tdr'`，並匯出語意輔助函式（`isTaiwanFundType`、`isTaiwanEquityType`、`isTaiwanSecurityType`）。（DB `instrument.type` 為 `text`，不需 migration。）
  - `src/market/catalog.ts` 補收 `TPEX_INDEX`（`id: '^TWOII'`, `name: '櫃買指數'`, `exchange: 'TPEx'`, `sourceSymbol: '^TWOII'`, `type: 'index'`；註：Yahoo 無 `^TWOII`，無券商金鑰時搜得到但開不出圖，有券商金鑰即走 `IX0043`），並實作 `classifyTaiwanInstrument(id)`：
    - `/^00\d{3}[BCD]$/` → `'bond_etf'`（涵蓋被動債券 `B`、外幣債券 `C`、主動式債券 `D`）
    - `/^02\d{3}[\dBLR]$/` → `'etn'`（第六碼含流水數字及 `B`/`L`/`R`）
    - `/^01\d{3}T$/` → `'reit'`
    - `/^0/` → `'etf'`
    - `/^91\d{2,4}$/` → `'tdr'`
    - `/^[1-9]\d{3}[A-Z]\d?$/` → `'preferred'`
    - 其餘 → `'stock'`
  - `src/server/catalog.ts`：`hasInstruments` 同步檢查 `^TWII` 與 `^TWOII`，確保既有 DB 自動觸發 `syncCatalog` 補收 `^TWOII` 並重分類既有台股商品。
- [x] **6.1.3** 連動所有 `InstrumentType` 消費端
  - `src/chart/data-feed.ts`：`TYPE_NAMES` 補齊 `債券 ETF`、`ETN`、`特別股`、`REIT`、`TDR`。
  - `src/chart/market-rules.ts`：`etf`/`bond_etf`/`etn`/`reit` 用 `TAIWAN_FUND_STEPS` + `volumeUnit: 1000`（僅 `reit` 設 10% 漲跌停）；`stock`/`preferred`/`tdr` 用 `TAIWAN_STOCK_STEPS` + `volumeUnit: 1000` + 10% 漲跌停；`getMarketConfig` 給 `@tradecanvas/chart` 的 `type` 維持 `'crypto' | 'futures' | 'stock'`。
  - `src/market/dividends.ts`：`paysDividends` 支援 `stock`/`etf`/`bond_etf`/`reit`/`preferred`/`tdr`（不含 `etn`）。
  - `src/market/chips.ts` 與 `src/chart/chip-indicators.ts`：支援全部 7 種台股有價證券。
  - `src/server/fundamentals.ts`：`isCompany` 維持僅 `market === 'tw' && type === 'stock'`。
  - `src/server/screening.ts`：產業別 SQL 依細分類顯示 `'債券 ETF'`、`'ETF'`、`'ETN'`、`'REIT'`、`'特別股'`、`'TDR'`。
  - `src/market/trading-costs.ts`：`stock`/`preferred` 稅 `0.3%`；`etf`/`etn`/`tdr` 稅 `0.1%`；`bond_etf`/`reit` 稅 `0%`（依《不動產證券化條例》第 49 條與債券 ETF 停徵證交稅規定，D 類主動式債券 ETF 不另做日期切換）；`strategy-indicator.ts` 的 `hasDividends` 改複用 `paysDividends`。

---

## Slice 6.2 — D2 進階：減資、面額變更、ETF 分割表自動重抓還原日 K

主要檔案：`src/market/ex-dates.ts`、`src/server/daily-bars.ts`

對應測試：`src/__tests__/unit/ex-dates.test.ts`、`src/__tests__/unit/daily-bars.test.ts`

- [x] **6.2.1** 實測並擴充交易所 4 類公司行動參考價表（`ex-dates.ts`）
  - 動手前先以本機 `fetch` 實測確認線上 `fields` 索引與欄名未變動，並以實測結果為準：
    - 上市（`twse`）：除權息 `/rwd/en/exRight/TWT49U`（維持英文版）、減資 `/rwd/zh/reducation/TWTAUU`、變更面額 `/rwd/zh/change/TWTB8U`、ETF 分割 `/rwd/zh/split/TWTCAU`。
    - 上櫃（`tpex`）：除權息 `/www/zh-tw/bulletin/exDailyQ`、減資 `/www/zh-tw/bulletin/revivt`、變更面額 `/www/zh-tw/bulletin/pvChgRslt`、ETF 分割 `/www/zh-tw/bulletin/etfSplitRslt`。
  - 合併查詢回傳 `Map<string, ExDay[]>`（每筆可帶事件類型 `kind`，同日多事件保留不覆蓋），沿用既有 `closeBefore` 驗證邏輯。
- [x] **6.2.2** 錯誤隔離、快取與循序節流（`ex-dates.ts`、`daily-bars.ts`）
  - 四張表任一張發生網路或格式錯誤時不可靜默略過，須拋錯讓上層進入冷卻、不推進 `newest`/`checkedAt`。
  - 四張表皆空（`size === 0`）時快取 TTL 維持 `0`。
  - 查詢同一交易所 4 支表時循序請求並視需要短間隔避免限流（測試可注入節流／fetch）。

---

## Slice 6.3 — D4 冷門股無一般交易成交日（`open/close = 0`）的日曆語意

主要檔案：`src/market/taiwan-prices.ts`、`src/server/chips.ts`、`src/server/screening.ts`、`src/market/stock-metrics.ts`

對應測試：新增 `src/__tests__/unit/taiwan-prices.test.ts`，並更新 `chips.test.ts`、`taiwan-chips.test.ts`、`screening.test.ts`、`stock-metrics.test.ts`。

- [x] **6.3.1** 消除未還原與付費還原日 K 日曆分叉（`taiwan-prices.ts`）
  - 維持不把 `open <= 0 || close <= 0` 畫進 K 線圖。
  - 同時過濾付費還原表在無一般交易成交日沿用前收產生的假平盤零量棒（`volume === 0 && open === high && high === low && low === close`），保留有成交量的一字漲跌停（`volume > 0` 必保留），與 `yahoo.ts` 口徑一致。
- [x] **6.3.2** 籌碼日曆對齊市場開市日（`server/chips.ts`）
  - `fetchDays` 傳給 `readChipDays` 的 `tradingDates` 改以市場交易日曆（例如大盤 `^TWII` 的交易日或 `market_data.collection` 中交易所開市日與個股 `bars` 之聯集）補齊掛牌區間內所有市場開市日，避免冷門股無成交日被跳過導致近 5／20 日法人合計與連買連賣失真。
- [x] **6.3.3** 選股器保留最新日無一般成交的冷門股（`server/screening.ts`、`stock-metrics.ts`）
  - 移除 `having max(bar.date) = newest` 與只抓 `daily_price where date = newest` 的限制，納入試算視窗 `[oldest, newest]` 內有有效成交且仍在 `instrument` 清單內的台股標的。
  - 最新有效成交日早於 `newest` 時：當日 `volume` 與 `turnover` 記為 `0`（不可沿用數日前量額）；價位與技術指標沿用有效歷史收盤序列；`volumeRatio` 以今日量 `0` 計算。

---

## Slice 6.4 — D10 期貨近月連續換月價差調整（TradingView `B-ADJ`）

主要檔案：`src/market/taiwan-futures.ts`、`src/server/futures.ts`、`src/server/bars.ts`、`src/chart/adjustment-switch.ts`、`src/chart/data-feed.ts`、`src/chart/strategy-indicator.ts`、`src/panel/backtest-panel.tsx`

對應測試：`src/__tests__/unit/taiwan-futures.test.ts`、`server-bars.test.ts`、`data-feed.test.ts` 等。

- [x] **6.4.1** 實作後復權加減價差演算法（`taiwan-futures.ts`、`server/futures.ts`）
  - 新增純函式 `adjustFuturesRollover`（TradingView Additive Back-Adjustment）：最新近月契約維持真實價格（累積價差為 `0`）。
  - 每次由舊契約換月到新契約（發生於 `d_new`，前一個交易日為 `d_prev`）時，從 `futures_price` 取 `d_prev` 同日新舊契約日盤結算價（缺結算價則取日盤收盤價）差值 `delta = P(new, d_prev) - P(old, d_prev)`；若 `d_prev` 缺新契約資料則該次差為 `0` 不捏造。
  - 由新往舊累積 `delta`，在**合併日／週／月 K 之前**於 session 層調整 `open / high / low / close`（`volume` 不變），再執行 `mergeBars`。
- [x] **6.4.2** 狀態列 `B-ADJ` 開關與前後端接線
  - `src/chart/adjustment-switch.ts`：為 `taifex` 提供獨立儲存鍵 `market-watch:futures-adjusted`（預設 `false`），右側狀態列對 `taifex` 顯示 `B-ADJ`（`label: '換月調整（B-ADJ）：以價差法消除歷史換月跳空，維持最新契約真實價格'`）；台美股／ETF 維持原本 `還原` 按鈕。
  - `data-feed.ts` 與 `server/bars.ts`：查 `taifex` K 線時將 `isFuturesAdjusted()` 經 `isAdjusted` 傳給 `loadFuturesBars`。
  - `strategy-indicator.ts` 與 `backtest-panel.tsx`：回測副標在 `taifex` 標示「已調整換月價差（B-ADJ）」或「未調整換月價差」。

---

## Slice 6.5 — D7 進階：整股／整口約束與期貨保證金／維持率追繳引擎

主要檔案：`src/market/backtest.ts`、`src/market/taiwan-futures.ts`、`src/chart/strategy-indicator.ts`、`src/panel/backtest-report.tsx`

對應測試：`src/__tests__/unit/backtest.test.ts`、`strategies.test.ts`、`strategy-status.test.ts`、`taiwan-futures.test.ts`。

- [x] **6.5.1** 下單數量取整（`orderRounding`）
  - 於 `describeProperties` 新增 `orderRounding`：`'不限制（允許小數）'`（預設，完全相容 Stage 5）、`'依市場（整股／整口）'`（台美股／ETF 整股 `floor`、期貨整口 `floor`、加密貨幣維持小數）、`'台股整張（1,000 股）'`。
  - 取整後 `quantity <= 0` 則跳過本次進場。
- [x] **6.5.2** 保證金與維持率追繳引擎（`marginMode`、`marginPercent`、`maintenanceMarginPercent`）
  - `src/market/taiwan-futures.ts`：為 5 種台指期商品補上期交所參考原始／維持保證金（每口金額）。
  - `describeProperties` 新增 `marginMode`（`'關閉'` 預設、`'依市場預設'`、`'自訂百分比 %'`）、`marginPercent`（預設 `'100'`）、`maintenanceMarginPercent`（預設 `'75'`，不超過原始保證金 %）。
  - `src/market/backtest.ts`：`AccountRules` 擴充選用 `lotSize` 與 `margin`（支援 `fixed` 每口金額與 `percent` 合約價值百分比）。實作開倉保證金檢查（反手開倉須先結算舊倉再檢查新倉保證金與取整）與盤中維持率強平（`marginCallPrice` 計入交易成本，走既有 `getPath`＋滑價，`note: '保證金不足強平'`，累計 `Backtest.marginCalls`）。
  - `src/panel/backtest-report.tsx`：`backtest.marginCalls > 0` 時於 `SummaryTable` 顯示「保證金追繳強平次數」。

---

## 三、開發與審查流程

- 每個切片必須有 `code` 與 `review` 分工；切片作者不得是該切片唯一審查者。
- 審查重點包含金融與系統架構邏輯、`vp run test:all`（`vp check && vp test`）、檔案範圍未越界，以及必要的實跑驗證。
- 寫程式的人只能勾本檔任務；只有 `manage` 能勾 `plan.md`。
- `.agents/` 討論檔不進 git commit。每通過一個切片雙重審查後即於 `feat/stage-6` 提交一次（不需問使用者），不 push。

## 全階段最終驗收

- [x] `vp run test:all` 全部通過（含新增測試）。
- [x] 每個切片皆經 `grok` 與 `gemini` 雙重獨立審查通過且已各自提交於 `feat/stage-6`。
- [x] 獨立工作樹瀏覽器實跑驗證通過（`^TWOII` 與細分類搜尋標籤、`TXF1!` `B-ADJ` 切換、回測設定取整與保證金選項、選股與籌碼頁無報錯）。
- [x] `git status` 與 `git diff` 確認未混入 `.env`／`.fubon/`／`.agents/`。
