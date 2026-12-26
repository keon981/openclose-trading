# 回測區間：常見的起始時間與長度

- 查證日期：2026-12-25
- 信心：中。沒有官方標準，依據是公開的回測實例與教學
- 來源：台股回測網站與文章 10 個、國外長度建議 6 個（多為部落格）、TradingView 與 XQ 的說明文件

## 結論

預設從 **2015-01-01 到最新一根**，開始日與結束日都可以改。理由：

- **最常見**：FinLab 公開的 35 支台股策略，從 2013、2015、2018 年開始的各 8 支，並列最多，中位數是 2014 年。另外兩篇獨立的台股回測文章也從 2015 年 1 月開始。
- **夠長**：到現在約 12 年，超過多數建議的 5 到 10 年。
- **含多次下跌**：2015、2018、2020、2022 年都在裡面，符合「至少一次完整多空」的要求。
- **資料連續**：台股的官方行情從 2011 年開始，區間之前還有 4 年可以算長天期均線。

## 台股實例

| 來源 | 起點 | 備註 |
|---|---|---|
| FinLab 策略頁，台股 35 支 | 2013、2015、2018 年各 8 支，2010 年 5 支，2014 年 3 支，2007、2008、2019 年各 1 支 | 同頁的美股 7 支：2016 年 5 支、2017 年 2 支 |
| FinLab 均線擇時 | 2015-01-30 到 2026-09-30 | |
| vocus 回測實驗室 | 2015-01-05 到 2026-12-09 | |
| gorich.tw 的 XQ 教學 | 2014-01-02 到 2026-11-02 | 0050 還原權值日 K，前 60 根暖機 |
| homuchen | 2010 年以後 | 建議至少含一次完整多空 |
| Smart 智富 | 2010 年起 | |
| CT 財經知識庫 | 日 K 至少 3 到 5 年 | 建議至少一個多空循環 |
| FinLab 0050 定期定額 | 近 5、10、15 年 | 用含息還原價 |
| TEJ TQuant Lab | 資料從 2005 年起 | |

## 國外的長度建議

| 來源 | 建議 |
|---|---|
| DNS Research | 最少 5 年，建議 10 年 |
| Puravida Edge | 波段 3 到 5 年，長線 7 到 10 年 |
| Quant StackExchange | 持有數月的策略 15 年，一週內 7 到 8 年，日內 3 到 5 年 |
| MavenEdge | 15 到 20 年 |
| CoinQuant（加密貨幣） | 至少 2 年，比特幣從 2017 年起 |

## 其他軟體怎麼做

- **TradingView**：深度回測可以自選日期範圍，從區間起點開始算，最多 200 萬根。還原由使用者自己開啟。
- **XQ 全球贏家**：可以自訂開始與結束日期，也有 5 年、12 年的預設，價格可以選原始或還原。手機版最多 3 年，用還原價。
- **FinLab**：預設用還原收盤價。

系統照 TradingView 的做法：區間自選，價格跟著圖上的「還原」按鈕。

## 各週期實際能測多久

區間從 2015 年開始，但歷史不夠長的週期會從最早的 K 線開始，面板右上角會寫出實際日期與根數。

| 商品 | 週期 | 最早 |
|---|---|---|
| 台股 | 日、週、月 | 早於 2015 年的部分用來算指標；填了富果或富邦時還原價從 2010 年起 |
| 台股，有富果或富邦的金鑰 | 分鐘、1 小時 | 2023-05-23 起，但一次最多 20,000 根：1 分約 75 個交易日 |
| 台股、美股、美國期貨 | 1 小時 | 約 2 年 |
| 同上 | 5 到 30 分 | 約 60 天 |
| 同上 | 1 分 | 約 30 天 |
| 加密貨幣 | 全部 | 2017 年起，但一次最多 20,000 根：1 小時約 2 年多，15 分約 7 個月 |
| 台灣期貨 | 日、週、月 | 2010 年起；微台指 2024-07-29 起 |

- **法人連買連賣策略**：買賣超資料從 2012 年 5 月起（以 2330 為例），更早的日子沒有訊號。
- **區間之前的 K 線**：只用來算指標，不成交。圖上會自動載入到區間之前還有 1,000 根。

## 來源

- 台股實例：[FinLab 策略頁](https://finlab.finance/strategies)、[均線擇時](https://finlab.finance/blog/moving-average-taiwan-timing)、[0050 定期定額](https://finlab.finance/blog/0050-annual-return-dca-backtest)、[vocus 回測實驗室](https://vocus.cc/article/6b1f8a3ffd8978000108ace2)、[gorich.tw](https://gorich.tw/xq-backtest-tutorial)、[homuchen](https://homuchen.com/posts/what-is-backtesting)、[CT 財經知識庫](https://ctyeh.com/stock/knowledge/12919)、[Smart 智富](https://smart.businessweekly.com.tw/Channel/IndepArticle.aspx?id=6000634)、[TQuant Lab](https://tquant.tejwin.com/about)
- 國外的長度建議：[DNS Research](https://digitalninjasystems.wpcomstaging.com/2026/05/19/how-long-should-your-backtesting-period-be-for-reliable-results)、[Puravida Edge](https://puravidaedge.com/blog/how-long-should-you-backtest)、[Quant StackExchange](https://quant.stackexchange.com/questions/10666/backtesting-period)、[MavenEdge](https://mavenedgefinance.com/learn/portfolio-backtesting-guide)、[CoinQuant](https://www.coinquant.ai/blog/how-to-backtest-a-crypto-strategy-step-by-step-guide)
- 軟體：TradingView [深度回測](https://www.tradingview.com/support/solutions/43000666199)、[根數上限](https://www.tradingview.com/support/solutions/43000668210)、[起點的算法](https://www.tradingview.com/support/solutions/43000666266)、[還原股利](https://www.tradingview.com/support/solutions/43000590597-how-to-adjust-data-for-dividends/)；XQ [電腦版](https://www.xq.com.tw/learning/選股中心：選股回測與策略回測教學)、[手機版](https://www.xq.com.tw/lesson/xqapp/winstockapp)；[FinLab 回測函式](http://studio.finlab.finance/docs/reference/backtest)
