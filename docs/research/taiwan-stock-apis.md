# 台股 API 來源盤點

查詢日期：2026-12-25。這份只列事實，不含選擇結果；要用哪一家待使用者決定。

驗證程度分三種：

- **實測**：當天實際打過 API，拿到資料。
- **官方文件**：只看過官方文件或價格頁，沒有帳號或金鑰可測。
- **待確認**：官方頁面沒寫清楚，或只有第三方說法。

## 1. 不用開證券戶

| 來源 | 日 K | 分 K | 還原價 | 即時報價 | 費用與額度 | 驗證 |
|---|---|---|---|---|---|---|
| FinMind | 1994 年起 | 付費（Sponsor） | 付費（Backer），1994-10 起；免費版有除權息結果、減資、分割、面額變更的參考價，可以自己算 | 付費（Sponsor） | 免費 300 次／時，註冊後 600 次／時，逐檔查。Backer NT$699／月、Sponsor NT$999／月 | 日 K、分割表實測；還原價與分 K 實測被擋（需升級） |
| 富果 Fugle | 上市櫃 2010、指數 2015、興櫃 2024 年起 | 2023-05-23 起，1 到 60 分 | 有（日週月；現金增資不還原） | 有，WebSocket 免費版 5 個訂閱 | 免費，註冊拿金鑰；日內、歷史各 60 次／分；單次區間小於 1 年 | 官方文件 |
| 證交所**網站**查詢端點 | 個股日成交 2010-01-04 起，一次一檔一個月；每日收盤行情 2004-02-11 起，一次全市場一天 | 無 | 無，要用除權息與減資等報表自己算 | 無 | 免費、免金鑰；條款禁止未經同意用程式下載（第 5 節） | 起始日為官方頁面；專案的收集程式用過 |
| 櫃買中心**網站**查詢端點 | 個股日成交 1994-01 起，一次一檔一個月；全市場每日行情 2007 年起，2003-08 到 2006-12 在另一頁 | 無 | 無，同上 | 無 | 同上 | 起始日為官方頁面；專案的收集程式用過 |
| 證交所 OpenAPI | 只有最新一天，全上市；規格內 143 個端點都不收參數，不能指定日期 | 無 | 無 | 無 | 免費、免金鑰 | 實測，1,406 筆 |
| 櫃買中心 OpenAPI | 只有最新一天，全上櫃；規格內 225 個端點都不收參數 | 無 | 無 | 無 | 免費、免金鑰 | 實測：`tpex_mainboard_daily_close_quotes` 13,776 筆（含權證等）；`tpex_mainboard_quotes` 1,024 筆（主板股票與 ETF，專案商品清單採用此端點） |
| 證交所網路資訊商店 | 每日收盤行情，2003-12-01 起 | 另售成交檔、揭示檔 | 無 | 無 | 每日收盤行情內部使用 NT$1,000／月；可用 API 下載 | 官方文件 |
| 櫃買中心交易資訊商店 | 有日報表與歷史資料分類 | 待確認 | 待確認 | 另有即時交易資訊 | 每日行情價格待確認 | 官方文件（部分） |
| FinLab | 付費 2010 年起；免費只到 2023-12-31 | 待確認 | 有 | 無（日更新） | VIP NT$888／月，最少 12 個月 | 官方文件 |
| TW Market Data | 免費 1 個月、US$20 為 3 年、US$100 為 10 年、US$200 完整 | 無 | 待確認 | 無 | 上櫃歷史仍在補 | 官方文件 |
| TEJ API | 有未調整股價（日）資料表 | 待確認 | 有，見第 7 節 | 待確認 | 可申請試用，價格未公開 | 官方文件（部分） |
| Blave | 1994-10 起 | 有，1 分到 60 分 | 有 | 有 | API 方案 US$52.4／月 | 官方文件 |
| Yahoo（目前使用） | 看商品：2330 是 2000-01，0050 是 2009-01 | 有，回溯短 | 有，但部分分割、減資和股利不對，見第 7 節 | 有 | 免費，非官方 | 專案內已實測 |

## 2. 要開該券商的證券戶

下列頁面都沒有列出行情月費，但也沒有明寫免費，是否收費要在申請時確認。

| 券商 | 日 K | 分 K | 還原價 | 額度 | 環境 |
|---|---|---|---|---|---|
| 永豐 Shioaji | 文件只有 1 分 K，要自己合成 | **2020-03-02 起**，另有逐筆 | 文件沒有 | 每日 500 MB（有成交可提高）；每 10 秒 50 次；分 K 單次最多 30 天；盤中查分 K 最多 270 次；即時訂閱 200 個 | Python、CLI、本機 HTTP 服務（Node 可直接呼叫） |
| 富邦新一代 API | 2010 年起 | 2023-05-23 起 | 有 | 日內 300、快照 300、歷史 60 次／分；WebSocket 300 訂閱 × 7 條 | Python、Node.js、C# |
| 台新 Nova（原元富） | 有，參數與富果相同 | 有 | 有 | 待確認 | Python、Node.js |
| 玉山 | 2010 年起 | 文件寫近五日 | 文件沒有 | 待確認 | Python、Node.js |
| 元大 SPARK | 最多 10 年 | 1 分 K 20 天；5 到 60 分 K 100 天 | 文件沒有 | 無財力或交易量門檻 | .NET 元件，範例含 Python；範例註明 Linux、Mac 要指定路徑 |
| 凱基 SuperPy | 有日週月 | 有 1／3／5／15／30／60 分 | 有 | 待確認 | Python；文件有 Linux 說明，Mac 待確認 |
| 兆豐 Speedy | 有日週月 | 待確認 | 有 | 待確認 | Python |
| 群益 | 有，歷史範圍有限 | 有 | 待確認 | 待確認 | **只支援 Windows**，這台 Mac 不能直接跑 |
| 統一 | 有報價元件，歷史 K 線待確認 | 待確認 | 待確認 | 待確認 | 附 C# 範例 |

- 富邦、台新的行情欄位與富果幾乎相同。富邦文件寫明資料來自時報資訊與富果，並包含快照、股務事件與盤後籌碼；這三項在富果要付費方案。
- 玉山行情實際連到富果 API，這個說法只有一個第三方開源專案提到。
- 永豐禁止盤中輪詢快照與 K 線當即時報價，即時資料要用訂閱。
- 國泰、華南永昌、第一金：這次沒有找到官方行情 API 文件，不代表沒有。

## 3. 國外行情商

| 來源 | 台股範圍 | 費用 |
|---|---|---|
| EODHD | 上市（TW）與上櫃（TWO）。日 K 標示 30 年以上；非美股 5 分與 1 小時 K 自 2020-10 起，1 分 K 不保證 | 免費每日 20 次、1 年；日 K US$19.99／月；含分 K US$29.99／月 |
| Infoway | 約 2,340 檔上市櫃，即時。日 K 完整；分 K 依方案 1 到 3 年 | 7 天試用；以 USDT 計價，金額這次沒有取得 |
| Twelve Data | 上市與上櫃，只有盤後 | 最低 Pro 方案，US$99／月起 |
| ICE | 上市即時、盤後與歷史，機構用途 | 要洽詢 |
| iTick | 自家部落格寫支援 TWSE | 待確認 |

Alpha Vantage、Financial Modeling Prep、Marketstack、Interactive Brokers：這次沒有找到官方頁面確認台股範圍。

## 4. 開源專案

- `twstock`：從證交所抓資料，會遇到與自己抓網站相同的條款問題。
- `tw-kline-data`：GitHub 上的 K 線檔，只有台指期、加權指數、0050、2330 等少數商品，資料轉自永豐、FinMind 與 Yahoo。
- TradingView 非官方下載套件：沒有找到可用的官方授權說明，待確認。

## 5. 使用條款

- 證交所與櫃買中心**網站**禁止未經同意用程式自動下載；OpenAPI 與付費商店不在此限。
- FinMind 免費版、Backer、Sponsor 只能非商業使用，要標示來源，不能再散布原始資料。
- 富果服務條款禁止未經同意重製、散布。

## 6. 修正先前的說法

- 「個股分鐘 K 沒有公開來源」是錯的：富果、永豐、富邦、元大、凱基都有。
- 「永豐不採用」是沒問過使用者就下的結論；它的 1 分 K 從 2020-03-02 起，不收費的來源裡是這次查到最早的；付費的 FinMind Sponsor 從 2018-12-07 起。
- 「歷史日 K 要自己從交易所網站回補」不成立：FinMind 免費版有 1994 年起的日 K，以及計算還原價需要的事件資料。
- 第一版只列了交易所的 OpenAPI，寫「只有最新一天」，漏列交易所網站可以查歷史的端點，會讓人以為證交所沒有歷史資料。兩者是不同的服務，已補上。
- FinMind 額度少列了一級：註冊後是每小時 600 次。

## 7. 還原價逐家比較

2026-12-25 重新查。只有 Yahoo 和 FinMind 的權限有實際打過，其他都是讀官方文件。

### 有還原價的來源

| 來源 | 會處理什麼 | 最遠 | 條件 |
|---|---|---|---|
| FinMind | 除權息、減資、分割、面額變更 | 文件寫 1994-10-01；品質報告的資料期間寫 1999-01-05 | 付費：Backer NT$699／月起。不帶金鑰實測回「Your level is free」 |
| 富果 | 現金股利、股票股利、減資、面額變更、ETF 分割與反分割；不處理現金增資 | 個股 2010、指數 2015、興櫃 2024 | 註冊拿金鑰；日、週、月 K。文件沒寫這個選項要付費，沒有金鑰所以沒實測 |
| 富邦 | 文件沒列項目；資料由富果技術提供，推測相同 | 同富果 | 證券戶加官方 SDK（2.2.8 版起） |
| 台新 | 文件沒列項目，參數和富果相同 | 同富果 | 證券戶加官方 SDK |
| 凱基 | 有還原日、週、月 K，沒寫項目 | 沒查到 | 證券戶，Python |
| 兆豐 | 有還原日、週、月 K，沒寫項目 | 沒查到 | 證券戶，Python、C++、C# |
| FinLab | 除權息、減資、面額變更、ETF 分割；不處理現金增資 | 2010（定價頁）或 2007（部落格） | 免費版只到 2023-12-31；VIP NT$888／月，最少 12 個月。它是最早的價格不動，和其他家相反 |
| TEJ | 資料表名稱是「除權息調整」 | 說明寫 1971 或上市日起，但 API 的資料起訖寫「近五年」 | 要申請，價格未公開 |
| Blave | 日 K 與分 K 都有，沒寫項目 | 日 K 範例從 1994-10-01 起 | API 方案 US$52.4／月。它是最早的價格不動 |
| EODHD | 分割和股利；沒提減資 | 台股沒查到 | 免費只有 1 年；US$19.99／月起 |
| Yahoo | 分割和股利，有錯，見下 | 看商品，2000 到 2009 年起 | 免費、免金鑰、非官方 |

### 沒有還原價的來源

- 證交所、櫃買中心：只公布除權息、減資當天的參考價。
- 玉山、元大：K 線文件沒有還原參數。
- 永豐、群益：讀到的文件沒有提到還原。

### 還不能下結論

- Twelve Data：台股要 Pro 方案，只有盤後；台股的還原品質沒查到。
- Alpha Vantage、Financial Modeling Prep、Tiingo、Marketstack、Finnhub：沒找到官方頁面確認台股範圍。
- TW Market Data、FinBridge：官網讀不到內容。

### Yahoo 還原價實測

這是自己比對的結果，不是外部報告。拿 Yahoo 還原價跨過事件日的漲跌幅，和交易所公布的參考價算出的漲跌幅比，差 1 個百分點以上算不對。範圍是 2023-02 到 2026-12；除權息隨機抽 100 筆，其中 1 筆 Yahoo 沒有資料，其他三種全部比。

| 事件 | 比對 | 不對 | 例子 |
|---|---|---|---|
| 除權息 | 99 | 5 | 4747，2023-06-12：Yahoo +1.2%，應為 −8.5% |
| 減資 | 132 | 20 | 4946，2023-11-20：Yahoo +82.3%，應為 −8.9% |
| 變更面額 | 16 | 2 | 6949，2026-09-07：Yahoo −95.5%，應為 −9.9% |
| ETF 分割 | 13 | 3 | 0053，2026-12-08：Yahoo −88.4%，應為 −7.0% |

- 更早的 0050（2014-01）、0052（2025-11）也有分割沒調整完的斷層。
- 0050、0052、0053 在 2011 到 2014 年間有幾次除息，還原價等於沒扣。
- 2607 減資（2025-10-07）前後的還原價是對的：−1.7%。但停牌期間 Yahoo 補了假的 K 棒，又把退還的 10 元記在停牌第一天，圖上會看到先漲 16.7% 再跌 15.7%。
- 最近一個月的未還原價（2026-11-25 到 12-24，10 檔，和 FinMind 比）：有資料的日子開高低收全部一致；0050、0053 少了 12-21 一天；成交量多半偏少，2330 在 12-09 少 18%，原因沒查。
- 正常的例子：2412 在 2026-07-08 的還原收盤，Yahoo 和台新文件範例都是 134.3，等於除息參考價。

## 8. 來源

- FinMind：<https://finmind.github.io/Pricing/>、<https://finmind.github.io/tutor/TaiwanMarket/Technical/>、<https://finmind.github.io/DataQuality/TaiwanStockPriceAdj/>
- 富果：<https://developer.fugle.tw/pricing>、<https://developer.fugle.tw/docs/data/http-api/historical/candles>、<https://www.fugle.tw/service>
- 交易所：<https://openapi.twse.com.tw/>、<https://www.tpex.org.tw/openapi/>、<https://eshop.twse.com.tw/zh/product/detail/cfec9a1470e448ec91bfde006db361e8>、<https://eshop.tpex.org.tw/zh/>
- 交易所網站歷史查詢：<https://www.twse.com.tw/zh/trading/historical/stock-day.html>、<https://www.twse.com.tw/zh/trading/historical/mi-index.html>、<https://www.tpex.org.tw/zh-tw/mainboard/trading/info/stock-pricing.html>、<https://www.tpex.org.tw/zh-tw/mainboard/trading/info/pricing.html>
- OpenAPI 規格：<https://openapi.twse.com.tw/v1/swagger.json>、<https://www.tpex.org.tw/openapi/swagger.json>
- 網站條款：<https://www.twse.com.tw/zh/terms/use.html>、<https://www.tpex.org.tw/zh-tw/gtsm_disclaimer.html>
- 永豐：<https://sinotrade.github.io/zh/tutor/market_data/historical/>、<https://sinotrade.github.io/zh/tutor/limit/>、<https://sinotrade.github.io/zh/tutor/prepare/open_account/>
- 富邦：<https://www.fbs.com.tw/TradeAPI/en/docs/market-data/intro/>、<https://www.fbs.com.tw/TradeAPI/en/docs/market-data/rate-limit>、<https://www.fbs.com.tw/TradeAPI/en/docs/market-data/http-api/historical/candles>
- 台新：<https://ml-fugle-api.tssco.com.tw/FugleSDK/docs/market-data/http-api/historical/candles>
- 玉山：<https://www.esunsec.com.tw/trading-platforms/api-trading/>、<https://www.esunsec.com.tw/trading-platforms/api-trading/docs/market-data/http-api/historical/candles>、<https://github.com/iMK88/tw-trading-dashboard/pull/2>
- 元大：<https://www.yuanta.com.tw/file-repository/content/API/page/index.html>、<https://www.yuanta.com.tw/file-repository/content/sparkapi_docs/%E8%A1%8C%E6%83%85/K%E7%B7%9A%E6%9F%A5%E8%A9%A2/index.html>
- 凱基：<https://superpy.kgieworld.com.tw/kgipythonapi/guide/tw/getTable>、<https://superpy.kgieworld.com.tw/kgipythonapi/faq>
- 兆豐：<https://www.emega.com.tw/emega/upload/megaapi/teach3-4.html>
- 群益：<https://www.capital.com.tw/campaign/stock/API/index.html>
- 統一：<https://www.pscnet.com.tw/pscnetStock/menuMain.do?main_id=3804ce433b000000f7bbe088ac19ce76&sub_id=38a8a25e550000000dc48c0c223267c3>
- FinLab：<https://finlab.finance/en/pricing>；TW Market Data：<https://twmarketdata.com/en/pricing>；TEJ：<https://api.tej.com.tw/columns.html?idCode=TWN/APRCD1>
- FinLab 還原方式：<https://finlab.finance/blog/finlab-backtest-return-calculation>；Blave：<https://blave.org/docs/en/api_twstock>、<https://blave.org/pricing>
- EODHD：<https://eodhd.com/pricing>、<https://eodhd.com/exchange/TW>、<https://eodhd.com/financial-apis/api-for-historical-data-and-volumes>、<https://eodhd.com/financial-apis/intraday-historical-data-api>
- Infoway：<https://docs.infoway.io/en-docs/readme/other-stock-markets/taiwan-stock-data-api>、<https://infoway.io/pricing>
- Twelve Data：<https://twelvedata.com/exchanges>、<https://twelvedata.com/exchanges?level=pro>、<https://twelvedata.com/pricing>
- ICE：<https://developer.ice.com/fixed-income-data-services/catalog/taiwan-stock-exchange-twse>
- iTick：<https://blog.itick.org/en/stock-api/global-stock-market-realtime-quotes-for-quantitative-trading>
- 開源：<https://github.com/mlouielu/twstock>、<https://github.com/xswcde12345-byte/tw-kline-data>
