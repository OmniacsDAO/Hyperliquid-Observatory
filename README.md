# Hyperliquid Observatory

<img src="public/omniacsdao_logo.png" width="60" alt="Omniacs DAO">

A live, self-hosted dashboard for exploring Hyperliquid markets and public wallets. Follow prices, funding and liquidity, then look up where an account is exposed. Built as a public good by [Omniacs DAO](https://omniacsdao.xyz/).

![Hyperliquid Observatory showing market metrics, a Bitcoin price chart, and the market directory](docs/market-overview.png)

## What it does

- **Find a market.** Browse native perpetuals, HIP-3 venues and spot pairs. Sort by 24-hour volume or change, funding, or estimated open-interest notional. Star markets to keep them in a browser-local watchlist.
- **Preview price and liquidity.** Open a market for a quick chart, then explore candles, volume, funding history, order-book depth and recent trades.
- **Report on a wallet.** Paste a public address to see all-time P&L and trading volume, current account value and open positions. Switch periods or view perps-only performance, then copy the report. Spot balances, orders, fills and funding payments are available below.
- **Review closed perpetuals.** See closed positions, hold times, realized P&L, fees and win rate from loaded fills. Load older history on demand and see which dates the report covers.
- **Simulate an isolated trade.** Start from a perpetual market or an open wallet position to estimate margin, the liquidation mark and price P&L at an optional exit.
- **Check price direction.** The market chart shows 1-hour and daily trends relative to a 20-candle moving average.
- **See freshness at a glance.** The app marks live, snapshot and delayed states. A market-data connection is shared across viewers.

The dashboard is read-only and uses Hyperliquid's public mainnet feeds. It runs without an API key, wallet connection or database.

## Quick start with Docker

With Docker Engine running, clone the repository and start the dashboard.

```sh
git clone https://github.com/OmniacsDAO/Hyperliquid-Observatory.git
cd Hyperliquid-Observatory
docker build -t hyperliquid-dashboard .
docker run -d --name hyperliquid-dashboard --restart unless-stopped \
  -p 127.0.0.1:9807:8000 hyperliquid-dashboard
curl -fsS http://127.0.0.1:9807/healthz
```

Open [localhost port 9807](http://127.0.0.1:9807). Change the host-side bind address if you want other devices on your network to connect. The service listens on port `8000` inside the container.

| Setting | Default | Purpose |
| --- | --- | --- |
| Host port | `9807` in the example | The port a browser connects to. |
| `BIND_HOST` | `0.0.0.0` in Docker, `127.0.0.1` in local Node | Address the app listens on inside its runtime. |
| `PORT` | `8000` | Internal HTTP port. Keep `8000` when using the bundled Docker health check. |
| `LOG_LEVEL` | `info` | Fastify log level. Routine request URLs are excluded from logs. |

The app only needs outbound HTTPS and WSS access to `api.hyperliquid.xyz`. `/healthz` checks the local HTTP process. The feed indicator reports upstream freshness separately. Keep site-specific settings and deployment notes in a local `steps.txt`. Git and Docker both ignore it.

## Develop

Local development requires Node.js 26 and npm. The React UI lives in `src/`, the Fastify API and Hyperliquid feed in `server/`, and shared types and calculations in `shared/`.

```sh
npm ci
npm run dev
```

Vite prints the development URL and proxies the API to port `8000`. Run the checks in another terminal.

```sh
npm run check
npm test
npm run build
```

For a production preview, run `PORT=9807 npm start` after building.

## Data and units

- Prices, account figures and market metadata come from the [Hyperliquid Info API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint). Live markets use Hyperliquid's [WebSocket API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions).
- Funding is shown per hour. Open interest is displayed as an estimate of one-sided USD notional, using Hyperliquid base-unit OI divided by two and multiplied by the mark. The book shows up to 20 levels per side. [OI convention](https://0xarchive.io/resources/market-data-guides/hyperliquid-open-interest)
- For spot pairs without a USD or stablecoin quote, prices and volume are shown in their quote token. Rankings by 24-hour volume use comparable quotes. The wallet chart shows Hyperliquid's sampled portfolio and perps-only P&L as separate series. Recent activity views show up to 100 rows. [Portfolio methodology](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/portfolio-graphs)
- Closed-position reports use complete flat-to-flat cycles within downloaded perpetual fills. Hyperliquid provides up to 10,000 recent fills per wallet. Incomplete cycles are marked and excluded from summary totals. The simulator assumes initial isolated margin with entry equal to the opening mark and excludes fees, funding and added collateral. [Fill limits](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint#retrieve-a-users-fills-by-time) · [Liquidation rules](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)
- Charts use TradingView Lightweight Charts™. Copyright © 2025 TradingView, Inc. [TradingView](https://www.tradingview.com/) · [Library documentation](https://tradingview.github.io/lightweight-charts/).

## Troubleshooting

| If you see | What to check |
| --- | --- |
| Delayed feed | Check that the host can reach `api.hyperliquid.xyz` over HTTPS and WebSocket. Check `docker logs hyperliquid-dashboard` for server errors. |
| Rate-limited history | Wait for the retry countdown. The request budget is shared by viewers on the same instance. |
| Partial closed position | Load older history to look for the opening fill. The public API's recent-fill window limits how far back the report can go. |

## Contributing and license

Pull requests are welcome. Report incorrect data or share ideas in [GitHub Issues](https://github.com/OmniacsDAO/Hyperliquid-Observatory/issues). Please include the market or wallet view, the UTC time and the expected result.

The source is available under the [MIT License](LICENSE). See [third-party notices](public/third-party-notices.txt) for bundled libraries and fonts.

## About Omniacs DAO

Omniacs DAO builds open-source public goods people can inspect, adapt and run themselves. See the [Omniacs DAO website](https://omniacsdao.xyz/), [open-source projects](https://github.com/orgs/OmniacsDAO/repositories), and [x402 experiments](https://0000402.xyz/).

**Support Omniacs DAO public goods with $IACS on Base.** The public token contract is [`0x46e69Fa9059C3D5F8933CA5E993158568DC80EBf`](https://basescan.org/token/0x46e69Fa9059C3D5F8933CA5E993158568DC80EBf).
