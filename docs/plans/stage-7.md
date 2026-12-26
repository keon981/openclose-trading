# Stage 7 — 收尾拋光與穩定性修正

- 階段：Stage 7
- 狀態：已完成（`manage: gemini`；`review: grok` 負責程式碼／測試／瀏覽器實跑，`gemini` 僅審查金融與架構邏輯；`code: claude`）
- 更新日期：2026-12-27
- 整合目錄：`/Users/keon/Documents/llm/new-app`（分支 `develop`，基線 `2cfed82`）
- 開發工作樹：`/Users/keon/Documents/llm/new-app-stage-7`（分支 `feat/stage-7`）
- 大方向與大任務勾選：[plan.md](../plan.md)
- 產品原則：[PRODUCT.md](../PRODUCT.md)
- 安全要求：[SECURITY.md](../SECURITY.md)

本檔是 Stage 7 的小方向與可勾選任務。寫程式的人只能勾本檔；只有 `manage` 能勾 `plan.md`。

---

## 一、角色與審查分工（2026-12-27 02:18 起生效）

- **`manage`（`gemini`）**：維護 `plan.md`、逐片派工與提交，審查階段**僅檢視 `claude` 的金融邏輯與系統架構邏輯**（不再跑 `vp run test:all` 或瀏覽器）。
- **`review`（`grok`）**：負責程式碼審查、**全部單元／型別／格式測試驗證（`vp run test:all`）**，以及**全部瀏覽器實跑測試**。
- **`code`（`claude`）**：僅實作當次指派切片，英文註解，不自審、不勾 `plan.md`。
- **明確不做**：`R1`（D5 90 秒租約）、`R2`（FinMind Sponsor 分 K）、`R5`–`R9`、`R14`（配息型 ETN）、`R15`（不擅自殺 `6001` 或刪舊 worktree）。

---

## 二、進度

| 切片 | 名稱 | `code` | 邏輯 `review` | 測試／瀏覽器 `review` | 狀態 |
|---|---|---|---|---|---|
| 7.1 | 工具鏈忽略 `.agents/`、籌碼文案對齊 D9 與 `DayLoader` 競態清理 | claude | gemini | grok | 已完成 |
| 7.2 | 回測 UX 收尾：初始資金字串排查與略過進場次數提示 | claude | gemini | grok | 已完成 |
| 7.3 | 切換商品殘留上一檔報價排查與緩解 | claude | gemini | grok | 已完成 |

---

## Slice 7.1 — 工具鏈忽略 `.agents/`、籌碼文案對齊 D9 與 `DayLoader` 競態清理

主要檔案：`vite.config.ts`、`src/chart/chip-indicators.ts`、`src/panel/chips-panel.tsx`、`src/chart/day-loader.ts`、`src/chart/daily-indicator.ts`、`src/chart/chip-strategy.ts`

對應測試：`src/__tests__/unit/day-loader.test.ts`、`src/__tests__/unit/chips.test.ts` 等受影響測試。

- [x] **7.1.1** `vite.config.ts`：`fmt.ignorePatterns` 與 `lint.ignorePatterns` 皆補 `.agents/**`（修復 `develop` 跑 `vp run test:all` 被未追蹤 `.agents/` 檔擋住）。
- [x] **7.1.2** `src/chart/chip-indicators.ts`、`src/panel/chips-panel.tsx`（及測試）：不適用提示文案同步涵蓋全部台股上市櫃有價證券（不再只寫「個股與 ETF」）。
- [x] **7.1.3** `src/chart/day-loader.ts`：新增待重載旗標（`reload(key)` 若遇 `loading.has(key)` 改標記待重載，當前 `load` 結束後立刻再載一次，不靜默略過）；補上 `release(instanceId)` 清理 `readers` 防止只增不減，並由 `daily-indicator.ts`／相關指標釋放時呼叫。

---

## Slice 7.2 — 回測 UX 收尾：初始資金字串排查與略過進場次數提示

主要檔案：`src/market/backtest.ts`、`src/chart/strategy-indicator.ts`、`src/panel/backtest-report.tsx`、`src/panel/backtest-panel.tsx`

對應測試：`src/__tests__/unit/backtest.test.ts`、`src/__tests__/unit/strategies.test.ts` 等。

- [x] **7.2.1** **R4** 唯讀查詢本機 DB `user_data.layout` 查明 `1,000,00` 來源：若純屬舊版面手動誤輸入字串，記錄實查證據不硬改使用者已存字串；若為程式 bug 則修正。
- [x] **7.2.2** **R13** `src/market/backtest.ts` 新增選填 `Backtest.skippedEntries?: number`（`runBacktest` 恆回傳數字：當 `enter` 訊號觸發但因 `lotSize` 取整歸零或 `margin` 原始保證金不足而被 `fitQuantity` 略過進場時累加；預設關閉取整與保證金時維持 `0`）。於 `src/panel/backtest-report.tsx` 當 `skippedEntries > 0` 時顯示「略過進場次數（取整／保證金不足）」。

---

## Slice 7.3 — 切換商品殘留上一檔報價排查與緩解

主要檔案：依 `grok` 對 `R3` 的實測診斷結果定案（候選：`src/chart/market-widget.ts`、`src/chart/follow-instrument.ts`、`src/chart/data-feed.ts` 與對應測試）。

- [x] **7.3.1** **R3** 依 `grok` 重現與定位結果：若我方端有競態或舊報價推送則精準修補並補測試；若 100% 屬 `@tradecanvas/chart` 內部行為且我方端無安全無副作用修法，則記錄結論於本檔，不硬做 hack。
  - 結論（`grok` 實測定位，2026-12-27）：切換商品後標題先變，MA 圖例短暫沿用上一檔的數值。主因是 `@tradecanvas/chart` 的內部時序：`setSymbol` 先執行 `updateUI` 才執行 `connectStream`，舊序列留到新歷史資料到達才換掉，而 `loading.begin` 延遲 200 ms 才顯示遮罩。我方端沒有串檔，因此不改程式，列為外部套件的已知限制。

---

## 全階段最終驗收

- [x] `grok` 獨立驗證 `vp run test:all` 全綠（且未追蹤 `.agents/` 不會阻擋 `vp fmt`/`vp check`）。
- [x] `grok` 獨立瀏覽器實跑驗證通過：5 類 D9 新商品（`preferred`/`REIT`/`TDR`/`ETN`/`債券 ETF`）籌碼頁、籌碼提示文案、在畫面上實際觸發「保證金追繳強平次數」與「略過進場次數」報表列、切換商品實測。
- [x] 每個切片皆經 `gemini`（金融／架構邏輯）與 `grok`（程式碼／測試／實跑）雙重通過且各自提交於 `feat/stage-7`。
- [x] `git status` 與 `git diff` 確認未混入 `.env`／`.fubon/`／`.agents/`。
