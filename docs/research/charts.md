# 圖表介面研究：現成的 TradingView 式介面

- 查證日期：2026-12-25
- 前提：介面照 TradingView，不自己設計；要能看台股，並接自己的資料源
- 信心：功能、授權與市場清單來自各家官方文件，為高。TradeCanvas 已在階段 1 安裝使用（3.17.1），下面的限制以實際行為為準；沒有查使用人數

## 結論

用 **TradeCanvas** 的現成介面（ChartWidget）。工具列、畫線側欄、指標選單、商品搜尋和自選股都是內建的，可以接自己的資料，MIT 授權。

TradingView 自己的兩個方案都不能用：

- **嵌入元件**：市場清單沒有證交所和期交所，也不能放自己的資料。
- **Advanced Charts**：功能最完整，但不提供個人用途。

## 比較

| 方案 | 現成介面 | 接自己的資料 | 授權 | 結果 |
|---|---|---|---|---|
| TradeCanvas | 有 | 可以 | MIT，畫面不用放標誌 | **採用** |
| TradingView 嵌入元件 | 有，就是 TradingView 的圖表 | 不行 | 免費 | 台灣只有櫃買中心，而且是延遲資料 |
| TradingView Advanced Charts | 有 | 可以 | 只授權給公司的公開專案 | 個人不能用 |
| KLineChart Pro | 有 | 可以 | Apache 2.0 | 最新版 0.1.1 停在 2023 年 3 月 |
| KLineChart 10 | 沒有，工具列要自己做 | 可以 | Apache 2.0 | 備援。內建 KDJ 等指標和 16 種畫線 |
| Lightweight Charts 5 | 沒有，指標、畫線、搜尋都要自己做 | 可以 | Apache 2.0，要標示來源 | 之前的建議，等於重做一套介面 |

沒有列入比較的：

- **amCharts 5 Stock Chart**：也有工具列、指標和畫線，但授權頁沒有讀到內容。
- **OpenCharts**：是整套 App，不是元件，技術組合也和已定的 Void + fate 不同。

## TradeCanvas 內建的部分

- **圖表類型**：25 種，含 K 線、平均 K 線、Renko、Kagi、圈叉圖和成交明細圖（footprint）。
- **指標**：138 種，可以搜尋、改參數、存成範本。
- **畫線**：76 種工具。
- **商品搜尋**：查自己後端提供的商品，可以依類型和交易所篩選。
- **自選股**：多個清單，可以新增、刪除、拖曳排序。變動時會通知程式，所以能存進自己的資料庫。報價可以由外部送進去，接得上 fate 的即時推送。
- **到價警示**：在瀏覽器裡判斷，頁面關掉就不會觸發。
- **市場規則**：可以自訂漲跌顏色、升降單位、漲跌幅限制、交易時段和時區。查到的內建範本是越南和韓國的交易所，台股要自己設定。
- **資料源**：內建 Binance、Bybit、Coinbase、Kraken、Upbit，都是加密貨幣。股票和期貨要自己接。
- **延遲標示**：資料源可以回報延遲幾分鐘，狀態列會顯示。適合 Yahoo 延遲 20 分鐘的台股。
- **繁體中文**：有內建語系。
- **多圖版面**：同一個套件提供，可以同步商品、週期和十字線。
- **K 線重播與模擬交易**：可以重播歷史走勢，並在重播中用模擬帳戶下單。
- **統計圖**：同一個套件還有長條圖、圓環圖、直方圖等。長條圖可以並排或堆疊，也能依正負上色，適合法人買賣超。

## 回測

TradeCanvas 有獨立的回測套件。系統最後沒有用它，改用自己寫的引擎，成交規則照 TradingView。以下是當時的研究結果。

- **成交方式**：每根 K 棒收盤時判斷，下一根才成交，不會用到未來的價格。市價單用下一根的開盤價；限價和停損單在下一根碰到價格時成交。
- **成本**：手續費可以設固定金額、比例或每股計算，也可以設滑價。台股賣出時的證交稅沒有內建，要自己加。
- **績效**：總報酬、年化報酬、Sharpe、Sortino、Calmar、最大回撤、勝率、獲利因子，還有蒙地卡羅模擬。
- **畫面**：有現成的績效面板，包含權益曲線、回撤和每月報酬。買賣點可以標在 K 線上，也能重播。
- **內建策略**：均線交叉、RSI 反轉、唐奇安突破、布林反轉。其他策略要寫成函式，文件裡沒看到用畫面組策略的功能。

限制：

- **一次只能測一檔**，同時只有一個部位。多檔組合在它的規劃中，還沒推出。
- **預覽版**：作者說明只用模擬資料驗證過，建議和其他工具對照結果。

## 還是要自己做的部分

- 把 K 線、商品搜尋和報價接到自己的後端。
- 選股與籌碼面板，用 shadcn/ui。
- 台灣慣用的 KD，以及可調條數與類型的均線，加成自訂指標，會出現在同一個指標選單。
- 選擇權報價表（階段 4）。

選股用 TradeCanvas 的核心套件（`@tradecanvas/core`）在後端計算，它不需要瀏覽器，圖表和選股的算法才會一致。

## 限制

- **很新，改版快**：1.0 在 2026-07-01 發布，目前用的是 3.17.1，文件也預告了 4.0 的改動。要鎖定版本。
- **自選股、版面、畫線與警示預設只存在瀏覽器**。可以改接自己的後端：版面提供列出、讀取、儲存、刪除四個動作，自選股在變動時通知程式。
- **側邊面板可以放自訂內容**（更正，先前寫不能）：可以加自訂的側邊頁，和自選股、警示並列。其他擴充點有工具列按鈕與選單、側欄按鈕、狀態列項目、右鍵選單和圖表上的覆蓋層。
- **漲跌停線的標示不能翻譯**：固定顯示 CE（漲停）、FL（跌停）、REF（參考價）。
- **警示只判斷目前顯示的商品**：切到別的商品，或關掉頁面，就不會觸發。
- **只響一次的警示，響過就算完成**：重新整理或切換商品後會從清單消失。設成重複觸發的會留著。
- **警示只看最後一根 K 棒**：自訂指標要在收盤後才給訊號時，要把訊號帶到下一根，否則不會觸發。
- **指標的設定視窗一個參數一列**：不能分組，也不能依其他參數顯示或隱藏。均線指標的「一條均線一列」是用樣式排出來的，升級套件後要看一次版面。
- **圖例的指標名稱只帶前 3 個數字參數**：均線指標固定顯示前 3 條的長度，和哪幾條有開無關。
- **React 版元件只有圖表本身**，不含工具列和自選股。要用完整介面，得把 ChartWidget 直接掛進 React 頁面。
- **樣式是它自己的**，不是 shadcn/ui。可以用它的樣式變數把顏色、圓角調成一致。

## 來源

- TradeCanvas：[說明與授權](https://github.com/bonguynvan/tradecanvas)、[入門](https://tradecanvas.dev/docs/getting-started/)、[功能清單](https://tradecanvas.dev/audit/)、[指標](https://tradecanvas.dev/docs/indicators/)、[圖表類型](https://tradecanvas.dev/docs/chart-types/)、[畫線工具](https://tradecanvas.dev/docs/drawing-tools/)、[回測](https://tradecanvas.dev/docs/analytics/)、[回測套件的限制](https://github.com/bonguynvan/tradecanvas/blob/main/packages/analytics/README.md)、[資料源與報價](https://tradecanvas.dev/docs/realtime/)、[市場規則](https://tradecanvas.dev/docs/api/)、[React 元件](https://tradecanvas.dev/docs/frameworks/)、[版本紀錄](https://github.com/bonguynvan/tradecanvas/blob/main/CHANGELOG.md)、[線上展示](https://tradecanvas.dev/chart/)
- TradingView：[嵌入元件的資料限制](https://www.tradingview.com/widget-docs/faq/data/)、[亞太市場清單](https://www.tradingview.com/widget-docs/markets/asia-pacific)、[圖表庫比較](https://www.tradingview.com/free-charting-libraries/)、[Lightweight Charts 授權](https://tradingview.github.io/lightweight-charts/docs)
- KLineChart：[KLineChart](https://klinecharts.com/en-US/guide/introduction)、[KLineChart Pro](https://github.com/klinecharts/pro)
