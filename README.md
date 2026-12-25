# Market Watch

A charting app for one person on one computer: Taiwan and US stocks, futures, options and crypto in a
TradingView-style interface. Tabs below the chart pick Taiwan stocks, show who buys and holds them,
list futures and options, and report on backtests. It runs locally and needs no API keys.

The plan and the research behind it are in [`docs/`](docs/plan.md) (Traditional Chinese).

## Requirements

- [Vite+](https://viteplus.dev) (`vp`), with Node.js 24.22+ or 26.12+
- PostgreSQL 18

## Setup

1. Start PostgreSQL. `run` starts it until the next restart of the computer; `start` instead of
   `run` also starts it at every login.

   ```sh
   brew services run postgresql@18
   ```

2. Create the database.

   ```sh
   createdb market_watch
   ```

3. Create `.env` with its address. Do not add a `.env.example`: Void reads it, and
   `fate generate` fails.

   ```sh
   DATABASE_URL=postgresql://<user>@127.0.0.1:5432/market_watch?sslmode=disable
   ```

4. Install, create the tables and start.

   ```sh
   vp install
   vp run db:migrate
   vp dev
   ```

The app is at <http://localhost:6001>. The first start fetches the symbol lists before the page has
any prices to show.

## Commands

| Command                | What it does                                                  |
| ---------------------- | ------------------------------------------------------------- |
| `vp dev`               | Starts the app                                                |
| `vp check`             | Checks format, lint rules and types                           |
| `vp test`              | Runs the unit tests                                           |
| `vp run db:generate`   | Writes a migration after a change to `db/schema.ts`           |
| `vp run db:migrate`    | Applies the migrations                                        |
| `vp run fate:generate` | Regenerates the fate client after a change to `src/fate/`     |
| `vp run prepare:void`  | Regenerates Void's types after a change to the routes or `db` |

`void db reset` empties the `public` schema without asking. The symbol lists and quotes in it come
back by themselves. A reset leaves `user_data` alone, with the watchlists, layouts, drawings, alerts
and saved screens, and `market_data`, with the history collected.

## Data flow

```
Quotes   Yahoo / Binance -> quote gateway (polls) -> PostgreSQL -> fate live event (SSE)
         -> quote bridge -> watchlist and the last bar of the chart
Bars     chart -> GET /api/get-bars -> cache, or Yahoo / Binance; market_data fills in the days
         Yahoo leaves out of a Taiwan stock
Search   chart -> GET /api/search-symbols -> symbol lists in PostgreSQL, and Yahoo for the US
Own data watchlists -> fate mutations; layouts, drawings and alerts -> /api/* -> user_data
Taiwan   exchanges / TDCC / FinMind / TAIFEX -> market collector -> market_data
         -> /api/* -> tabs below the chart, sub-charts and the bars of Taiwan futures
Backtest strategy on the chart -> engine in the browser -> orders on the chart, report in its tab
```

- **Quote gateway** (`durable-objects/quote-gateway.ts`): the only place that asks for quotes. A
  page leases the symbols it shows for 90 seconds and renews every 30. While a lease runs, the
  gateway polls Binance every 3 seconds and Yahoo every 15, skips closed markets, and backs off
  after a failure. Several open tabs share the same polls.
- **Market collector** (`durable-objects/market-collector.ts`): brings Taiwan's after-hours data up to
  date by itself, one request at a time per source, and fills in the days missed. The first run goes
  back two years and takes hours; the status in the corner of the tabs counts what is left.
- **Market adapters** (`src/market/`): turn each source's symbols, times and prices into one model.
  A new source for a market means a new adapter here and nothing else.
- **RPC routes** (`routes/api/`): named after what they do. Each answers `{ ok, data }` or
  `{ ok, error }`; the HTTP status only says whether the request itself went through.

| Source                                              | Used for                                                     | Called by                                                                |
| --------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Yahoo Finance through `yahoo-finance2` (unofficial) | Bars and quotes of stocks and futures                        | `src/market/yahoo.ts`                                                    |
| `data-api.binance.vision`                           | Bars, quotes and symbols of crypto                           | `src/market/binance.ts`                                                  |
| `openapi.twse.com.tw`, `www.tpex.org.tw/openapi`    | Codes, Chinese names and monthly revenue                     | `src/market/catalog.ts`, `fundamentals.ts`                               |
| `www.twse.com.tw`, `www.tpex.org.tw`                | Daily prices, institutions, margin, ratios, reference prices | `src/market/daily-reports.ts`, `fundamentals.ts`, `price-adjustments.ts` |
| `opendata.tdcc.com.tw`                              | Holders by size, newest week only                            | `src/market/fundamentals.ts`                                             |
| `api.finmindtrade.com`                              | Taiwan dividends, futures, institutions' positions           | `src/market/finmind.ts`                                                  |
| `openapi.taifex.com.tw`                             | Index options, large traders, put/call ratio                 | `src/market/derivatives.ts`                                              |

## Layout

| Path                 | Contents                                                                    |
| -------------------- | --------------------------------------------------------------------------- |
| `pages/`             | The one page, rendered in the browser only                                  |
| `src/chart/`         | The TradeCanvas widget, its data feed, market rules, own indicators         |
| `src/fate/`          | Entities and mutations that fate serves                                     |
| `src/market/`        | Market adapters, trading hours, metrics, backtest engine; no framework code |
| `src/panel/`         | The tabs below the chart                                                    |
| `durable-objects/`   | The quote gateway and the market collector                                  |
| `src/rpc/`           | The envelope and the schemas both sides share                               |
| `src/server/`        | Database access behind the routes                                           |
| `src/__tests__/unit` | Unit tests                                                                  |

## Adding a strategy

A strategy is a file with its rules alone. `showStatus` puts what they did on the chart: an arrow at
each order, the table of results, and the switches for both.

```ts
// src/chart/above-average-strategy.ts
import { ta } from '@tradecanvas/chart';
import { COMMON_INPUTS, planTrades } from './classic-strategies.ts';
import { showStatus } from './strategy-status.ts';

export const ABOVE_AVERAGE_STRATEGY = showStatus({
  id: 'above-average-strategy',
  inputs: { length: { default: 20, kind: 'int', label: '均線長度', min: 1 }, ...COMMON_INPUTS },
  name: '站上均線策略',
  plan(bars, inputs) {
    const close = bars.map((bar) => bar.close);
    const average = ta.sma(close, inputs.length);
    const long = ta.crossover(close, average);
    const short = ta.crossunder(close, average);
    return planTrades(bars, { lines: { average }, long, short }, inputs);
  },
  plots: [{ color: 0, key: 'average', title: '均線' }],
  shortName: '站上均線',
});
```

Add it to the list in `src/chart/strategies.ts`, and it is in the menu of the backtest tab.
`planTrades` takes care of the direction, take profit, stop loss and period among `COMMON_INPUTS`. A
strategy with rules it cannot express returns its own `decide`, as `x48-strategy.ts` does.

The strategy version of an indicator names it as its `indicator`, as `snr-strategy.ts` does. It has all
of the indicator's settings, alerts and drawings, and `plan` is given what the indicator made of the
bars.

## Known limits

- Yahoo's Taiwan prices are 20 minutes late. The status bar shows the delay of each symbol.
- Yahoo has no TPEx index, and no 1-hour bars of Taiwan stocks for 2026-04-20.
- Yahoo leaves some prices from before a split or a capital reduction as they were, such as those of
  0052 and 0053, and of 0050 before 2014. A backtest takes the gap for a real loss or gain.
  [The list](docs/research/data-sources.md) has the others.
- Taiwan futures have daily, weekly and monthly bars only. They follow the nearest contract, and the
  gap at each rollover is left in.
- TDCC's list of holders and TAIFEX's options and large traders cover the newest week or day only.
  Those missed while the app was not running cannot be fetched later.
- Backtests trade the prices on the chart: turn on 還原 first for dividends to count. They do not
  round quantities to whole shares or contracts.
- Intraday history ends where Yahoo's does: about 30 days of 1-minute bars, 60 days of 5 to 30
  minutes, 730 days of 1 hour. On 30-minute bars that is about 360 of a Taiwan stock, too few for
  a 233-bar EMA to settle.
- Alerts are checked in the browser, for the symbol on the chart, while the page is open. One set to
  go off once leaves the list after it did, at the next reload or change of symbol.
- Daily price limits are drawn for common stocks only. The chart labels them `CE`, `FL` and `REF`.

## Third-party code

`src/chart/snr-zones.ts`, `snr-indicator.ts` and `snr-colors.ts` are a port of the TradingView
script [Adaptive SNR & S/R Pro \[W.AIgo\]](https://tw.tradingview.com/script/CHcexwWm/) by
win1081402, under the [Mozilla Public License 2.0](https://mozilla.org/MPL/2.0/). See
[the notes on the port](docs/research/snr-indicator.md).

`src/chart/x48-strategy.ts` and `strategy-status.ts` are ports of the TradingView scripts
[X48 - Strategy and X48_LibaryStrategyStatus](https://tw.tradingview.com/script/Vg4LmYYm-X48-LibaryStrategyStatus/)
by X4815162342, under the same license. See [the notes on the port](docs/research/x48-strategy.md).
