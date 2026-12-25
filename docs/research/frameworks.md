# 框架研究：Next.js、TanStack Start、Void

- 查證日期：2026-12-25
- 前提：只在本機開發與使用，不部署
- 信心：功能差異來自各家官方文件，Void 與 TanStack Start 另有本機實測，為高；「適合這個專案」是判斷
- 資料串接的選擇另見 [fate 研究](fate.md)

## 結論

採用 **Void**，搭配 fate。前端用 React + TypeScript，看盤介面用 [TradeCanvas](charts.md)，shadcn/ui 輔助。這取代全域規則中「Full Stack 用 Next.js」的預設。

**更正**：這份文件的前一版以「要部署才能完整使用」為由排除 Void，這是錯的。實測在本機、沒有登入 Cloudflare 的情況下，資料庫、即時推送和背景工作都能用。

## 比較

| | Next.js | TanStack Start | Void |
|---|---|---|---|
| 查證時版本 | 16.5.3 | 1.170.3 | 1.20.0 |
| 設計重心 | 伺服器渲染、內容型網站 | 前端互動為主，需要時才用伺服器 | 全端應用，資料庫與後端功能內建 |
| 本機執行環境 | Node | Node，透過 Nitro | Cloudflare 的執行環境，在本機跑 |
| 資料庫 | 自己接 | 自己接 | 內建 SQLite，也可接 PostgreSQL，附遷移工具 |
| 即時推送、背景工作 | 自己組 | 自己組 | 內建；排程（cron）在本機要手動觸發 |
| 前端讀取資料 | Server Actions 逐一送出，平行讀取要用 Route Handler | 伺服器函式支援 GET／POST，型別直通前端 | 有型別化的 API 呼叫 |
| 與 Vite+ 搭配 | 開發與建置用自己的工具 | 以 Vite 建置 | 以 Vite 建置，fate 的 Void 範本預設用 Vite+ |
| 成熟度 | 最成熟 | 1.0 於 2026-10-13 發布 | 2026 年 10 月宣布開源 |

## 為什麼是 Void

- **需要的後端功能都內建**：看盤系統要有資料庫連線與遷移、背景輪詢和即時推送，另外兩個框架都要自己組。
- **fate 有官方整合**：有範本和專用套件，不必自己維護接合的部分。
- **工具鏈一致**：開發、建置、測試、lint 都走 Vite+。

## Void 的代價

- 開源不久，範例和現成解法比 Next.js 少。
- 程式跑在 Cloudflare 的執行環境，不是一般的 Node，依賴 Node 原生模組的套件可能不能用（推論，沒有實測）。目前選的資料源都走 HTTP，不受影響。
- 如果改以 Node 為目標執行，資料庫、儲存、登入等功能都不能用，所以要維持預設的執行方式。

## shadcn/ui 與 Void

可以搭配，但官方沒有現成的組合。以下只查了文件，沒有實際安裝。

- **官方支援清單沒有 Void**：shadcn/ui 列出的是 Next.js、Vite、Laravel、React Router、Astro、TanStack Start。Void 以 Vite 建置，所以用「現有 Vite 專案」的方式安裝。
- **需要的條件**：Tailwind CSS 4 和 `@/` 路徑別名。fate 的官方 Void 範本已經有 Tailwind 4，以及 shadcn/ui 常用的樣式工具和圖示庫，只要補上路徑別名。
- **別名的限制**：Void 的設定檔和環境變數檔不支援路徑別名，其他程式碼不受影響。
- **底層元件**：2026 年 7 月起，新專案預設用 Base UI。Radix 仍完整支援，也可以選 React Aria。
- **表格**：Data Table 建在 TanStack Table 9 上，適合選股結果和選擇權報價表。
- **圖表**：Chart 建在 Recharts 3 上，這個專案不用它。K 線、自選股和籌碼長條圖都用 [TradeCanvas](charts.md)。
- **純前端頁面**：Void 可以逐頁關閉伺服器渲染，K 線圖所在的頁面用這個方式。

## 什麼情況該選另外兩個

- **TanStack Start**：想用一般的 Node 環境，或需要 Node 原生套件，並願意自己組資料庫和背景工作。穩定版才兩個多月，Nitro 的 Vite 外掛也仍在積極開發，要鎖定版本。
- **Next.js**：更在意熟悉度和生態系，而不是工具鏈一致與內建功能。

## 來源

- [Void 簡介](https://void.cloud/guide/)、[本機資料庫](https://void.cloud/guide/database/d1)、[排程](https://void.cloud/guide/jobs)、[Node 支援範圍](https://void.cloud/integrations/nodejs-bun-deno)、[開源公告](https://blog.cloudflare.com/deploy-with-void)
- [shadcn/ui 安裝](https://ui.shadcn.com/docs/installation)、[在 Vite 專案安裝](https://ui.shadcn.com/docs/installation/vite)、[預設改為 Base UI](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default)、[Data Table](https://ui.shadcn.com/docs/components/base/data-table)、[Chart](https://ui.shadcn.com/docs/components/base/chart)
- [Void 頁面路由與純前端頁面](https://void.cloud/guide/pages-routing/overview)
- [TanStack Start 1.0](https://tanstack.com/blog/tanstack-start-1-0)、[執行環境](https://tanstack.com/start/latest/docs/framework/react/guide/hosting)、[伺服器函式](https://tanstack.com/start/latest/docs/framework/react/guide/server-functions)
- [Next.js Server Actions](https://github.com/vercel/next.js/blob/canary/docs/01-app/02-guides/server-actions.mdx)
