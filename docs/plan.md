# 看盤系統實作計畫

- 更新日期：2026-12-27
- 目前階段：Stage 7
- 工作目錄：`/Users/keon/Documents/llm/new-app`（開發工作樹：`/Users/keon/Documents/llm/new-app-stage-7`，分支 `feat/stage-7`）
- 整合分支：`develop`（`2cfed82`）
- 版本控制：git，只在本機，沒有遠端
- 後續開發或修復：以目前 `develop` 為底，另開新分支與 worktree

`plan.md` 只寫大方向。各階段細節寫在對應的 stage 文件。寫程式的人只能勾該 stage 文件裡的任務；只有 `manage` 能勾本檔。

產品原則見 [PRODUCT.md](PRODUCT.md)。安全要求見 [SECURITY.md](SECURITY.md)。

## 目標

自用看盤系統，涵蓋台股、美股、加密貨幣、期貨與選擇權。介面照 TradingView，用現成元件。

## Stage 1

建立專案、放上 TradeCanvas，接上 Yahoo 和 Binance。完成後可用 TradingView 式介面看延遲行情、指標、自選股、畫線與到價警示。細節見 [stage-1.md](plans/stage-1.md)。

### Tasks

- [x] 看盤頁與資料接線
- [x] 市場規則、KD、均線、SNR 指標
- [x] 自選股、版面、畫線與警示改存後端
- [x] 專案骨架、商品清單、轉接器、K 線端點、報價閘道、個人資料

## Stage 2

台股盤後資料、籌碼、條件選股、基本面。完成後可用技術指標和籌碼條件選股，並查看個股籌碼與基本面。細節見 [stage-2.md](plans/stage-2.md)。

### Tasks

- [x] 下方面板、選股、籌碼
- [x] 指標與選股查詢、籌碼查詢
- [x] 金鑰設定、日 K 來源與存檔
- [x] 籌碼改逐檔抓、選股、基本面分頁

## Stage 3

單檔回測。完成後可選一檔和一個策略，看績效與買賣點。細節見 [stage-3.md](plans/stage-3.md)。

### Tasks

- [x] 回測面板、策略版面、SNR 策略版、回測設定
- [x] 回測引擎
- [x] 台股 K 線改用來源還原價，不再自己算

## Stage 4

台指期與選擇權。完成後可看台指期日 K 與選擇權每日行情。細節見 [stage-4.md](plans/stage-4.md)。

### Tasks

- [x] 期貨與選擇權畫面
- [x] 期貨與選擇權資料，改成打開才補
- [x] 富果、即時按鈕、富邦轉接
- [x] 文件和檢查

## Stage 5

修補現有邏輯與安全底線。只做 Stage 5 範圍，不做後續迭代。細節見 [stage-5.md](plans/stage-5.md)。

必守定案：A1 還原日 K 儲存分流、A2 回測區間與往回補、A3 Yahoo 還原開高低維持現況、A4 允許小數股／小數口、D1 選股未還原日報與自訂窗口、D2 第一版過期重抓、D3 盤中最後一根、D6 富邦轉接安全底線。

### Tasks

- [x] 5.0 本機 DB 與測試基線盤點
- [x] 5.1 富邦轉接安全底線
- [x] 5.2 資料新鮮度、時序真相與併發鎖
- [x] 5.3 來源隔離、A1、D2 第一版、D3
- [x] 5.4 選股自訂窗口與收集穩定性
- [x] 5.5 台灣期貨時段與契約一致性
- [x] 5.6 回測引擎修錯與 X48 還原
- [x] 5.7 前端競態、顯示錯誤與測試收尾

## Stage 6

重要不緊急迭代（比照 TradingView 第一版）。納入準優先於遠原則、D9 商品細分類與 `^TWOII`、D2 進階公司行動自動重抓、D4 冷門股無成交日日曆、D10 期貨連續月 `B-ADJ` 價差調整，以及 D7 進階整股整口與保證金追繳引擎。細節見 [stage-6.md](plans/stage-6.md)。

### Tasks

- [x] 6.1 準優先於遠原則與 D9 商品細分類、補收 ^TWOII
- [x] 6.2 D2 進階：減資、面額變更、ETF 分割自動重抓還原日 K
- [x] 6.3 D4 冷門股無一般交易成交日日曆語意
- [x] 6.4 D10 期貨近月連續換月價差調整（TradingView B-ADJ）
- [x] 6.5 D7 進階：整股／整口約束與期貨保證金／維持率追繳引擎

## Stage 7

收尾拋光與穩定性修正（與 `grok` 盤點 `R1–R15` 後直接執行；不重開 Stage XX 暫緩項目）。細節見 [stage-7.md](plans/stage-7.md)。

### Tasks

- [ ] 7.1 工具鏈忽略 `.agents/`、籌碼文案對齊 D9 與 `DayLoader` 競態清理
- [ ] 7.2 回測 UX 收尾：初始資金字串排查與略過進場次數提示
- [ ] 7.3 切換商品殘留上一檔報價排查與緩解

## Stage XX（已分類暫緩項目）

後續尚未排入階段的項目。這些項目不在 Stage 7 實作。

### 緊急重要

（無）

### 重要不緊急

（已全數排入 Stage 6）

### 緊急不重要

（無）

### 不緊急不重要

- [ ] D5：關閉即時後 90 秒租約與分頁 `clientId`／`fate` 多分頁狀態
- [ ] FinMind Sponsor 分 K 是否接入

## 其他文件

- [產品原則](PRODUCT.md)
- [安全要求](SECURITY.md)
- [工作紀錄](worklog.md)
- [Stage 1](plans/stage-1.md)
- [Stage 2](plans/stage-2.md)
- [Stage 3](plans/stage-3.md)
- [Stage 4](plans/stage-4.md)
- [Stage 5](plans/stage-5.md)
- [Stage 6](plans/stage-6.md)
- [Stage 7](plans/stage-7.md)
- [資料源](research/data-sources.md)
- [圖表介面](research/charts.md)
- [框架](research/frameworks.md)
- [fate](research/fate.md)
- [資料庫](research/database.md)
- [SNR 撐壓 Pro](research/snr-indicator.md)
- [X48](research/x48-strategy.md)
- [回測區間](research/backtest-period.md)
