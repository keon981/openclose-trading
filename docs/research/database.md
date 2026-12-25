# 資料庫研究：Void 用 PostgreSQL 或 SQLite

- 查證日期：2026-12-25
- 前提：只在本機開發與使用，不部署
- 信心：高。兩種資料庫都在本機用同一個 App、同一份資料實測，官方文件的說法與實測一致

## 結論

建議改用 **PostgreSQL**。

- **主要理由是不會卡住**。SQLite 執行查詢時，整個 App 會停住，直到查詢結束。看盤系統要一直更新報價，同時又要跑選股，兩件事會互相擋住。PostgreSQL 在另一個程序執行，不會影響報價。
- **不是因為查詢比較快**。大範圍的選股計算，PostgreSQL 在這台機器上反而比較慢。
- **額外成本很低**：這台電腦已經裝好 PostgreSQL 18.6，只是目前沒有啟動。

SQLite 也做得到首版功能，條件見[什麼情況留在 SQLite](#什麼情況留在-sqlite)。

## Void 對兩者的支援

| | SQLite | PostgreSQL |
|---|---|---|
| 設定 | 預設，不用設定 | 指定資料庫種類，加上連線字串 |
| 誰負責執行 | Void | 自己啟動 PostgreSQL 服務 |
| 本機連線 | Void 直接管理本機檔案 | App 直接連本機的 PostgreSQL |
| 資料表定義、查詢寫法、遷移工具 | 相同 | 相同，欄位型別要改用 PostgreSQL 的 |
| fate 即時推送 | 支援 | 支援 |
| 自動化測試 | Void 會準備好測試用資料庫 | 要自己準備測試用資料庫並建表 |
| 觸發器 | 可以寫在資料表定義裡 | 要手寫遷移；本專案目前用不到 |

fate 的離線寫入佇列也有差別：在 PostgreSQL 上，寫入和防重複紀錄屬於同一個交易；SQLite 做不到，重試時有可能重複執行。首版不使用這個功能，所以不影響選擇。

## 本機實測

同一個 Void + fate App 做兩份，只差資料庫。資料是模擬的 2,200 檔、490 天，日線與籌碼各 1,078,000 筆。兩邊選出的股票完全相同。

### 速度

| 項目 | SQLite | PostgreSQL |
|---|---|---|
| 讀取單檔 2 年日線 | 26 毫秒 | 3 毫秒 |
| 選股，指標已先算好 | 約 50 到 75 毫秒 | 約 4 到 20 毫秒 |
| 選股，當場計算最近 90 天 | 約 0.9 到 1.6 秒 | 約 1.0 到 1.1 秒 |
| 選股，當場計算 2 年 | 約 5 到 7 秒 | 約 9.5 到 11 秒 |
| 寫入一個交易日的整個市場 | 平均 228 毫秒 | 平均 29 毫秒 |
| 資料大小 | 237 MB | 263 MB |

PostgreSQL 使用預設設定。加大記憶體或關閉即時編譯，對當場計算的時間沒有明顯幫助。

### 選股時，其他請求最久要等多久

使用建置版，測的是完全不碰資料庫的請求。

| 執行中的查詢 | SQLite | PostgreSQL |
|---|---|---|
| 當場計算最近 90 天 | 1.5 秒 | 12 毫秒 |
| 當場計算 2 年 | 6.9 秒 | 20 毫秒 |

SQLite 的等待時間幾乎等於查詢時間。開發模式的結果相同，報價更新也一樣被擋住。

### 其他情況

| 情況 | SQLite | PostgreSQL |
|---|---|---|
| 外部程式同時讀取 | 正常 | 正常 |
| 外部程式同時寫入 | App 的寫入會失敗，出現 `database is locked`；外部寫完後恢復，檔案沒有損壞 | 報價更新照常 |
| 資料庫服務中斷 | 沒有這個問題 | 報價更新失敗，服務恢復後 5 秒內自動接上 |
| 建置版在本機執行 | 正常 | 正常 |

## 為什麼 SQLite 會卡住整個 App

Cloudflare 的官方文件說明，這種資料庫是單執行緒，一次只處理一個查詢。在本機，資料庫又和 App 跑在同一個程序裡，所以查詢進行時，連不需要資料庫的請求也要等。

這代表**卡住多久取決於最慢的那個查詢**，而不是資料量本身。

## 改用 PostgreSQL 要注意的事

- **服務要先啟動**。PostgreSQL 沒開時，報價無法更新，歷史資料也讀不到。建議設成登入時自動啟動。
- **重設指令很危險**。連的是本機資料庫時，`void db reset` 會直接清空，不會先詢問；依文件，`void db seed` 也會先做同樣的重設。
- **歷史資料放在 `public` 以外的 schema**。實測重設只清空 `public`，其他 schema 的資料會保留。這是 PostgreSQL 比 SQLite 安全的地方。
- **備份方式不同**。SQLite 可以備份資料檔，PostgreSQL 要用匯出工具。
- **連到自己專用的資料庫**，不要和其他專案共用，避免重設時誤刪。

## 兩種資料庫都該做的設計

收盤後先把指標算好存進資料庫，選股時只查結果。實測選股時間從 1 秒左右降到 0.1 秒以內。圖表上的指標由 [TradeCanvas](charts.md) 計算，選股用同一個套件的函式，算法才會一致。

臨時想到的條件如果沒有先算好，仍然要當場計算，這時 PostgreSQL 不會卡住報價的優點才會顯現。

## 什麼情況留在 SQLite

下面都符合時，SQLite 比較省事：

- 不想多開一個服務
- 選股條件固定，指標都先算好
- 所有讀寫都在 App 裡，不會另外用 Python 之類的程式寫入
- 只存日線，不存整個市場的分 K

## 以後的擴充

如果要存整個市場的分 K，每年約 1.5 億筆（2,200 檔 × 每天約 270 根 × 245 天）。PostgreSQL 可以加上 TimescaleDB 處理時間序列，它從 2.23 版起支援 PostgreSQL 18。首版不需要，也沒有實測。

## 沒有驗證

- 電腦睡眠後喚醒，PostgreSQL 連線是否正常
- 長時間執行的連線數量；測試結束後沒有殘留連線
- 整個市場的分 K 與 TimescaleDB
- 真實資料的分布；速度測試用的是模擬資料

## 測試環境

Apple M2、16 GB 記憶體、PostgreSQL 18.6、void 1.19.1、react-fate 3.5.1。測試使用獨立的暫存資料庫，沒有動到原有的 PostgreSQL 資料和 Docker 容器。

## 來源

- [Void 資料庫](https://void.cloud/guide/database)、[Void 的 PostgreSQL](https://void.cloud/guide/database/postgresql)、[Void 的 SQLite](https://void.cloud/guide/database/d1)、[Void 測試](https://void.cloud/guide/testing)
- [Cloudflare D1 限制與並行說明](https://developers.cloudflare.com/d1/platform/limits/)
- [fate 的 Void 整合](https://fate.technology/integrations/void)
- [TimescaleDB 更新紀錄](https://github.com/timescale/timescaledb/blob/main/CHANGELOG.md)
- `void` 套件內附的資料庫指令文件
