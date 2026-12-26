# ArthaPulse — Full-Stack Live Stock Analysis & Paper-Trading Bot

A properly separated **Frontend + Backend** web app with **real live market quotes**, **real 3-month daily OHLC charts**, **live India & Global news RSS sentiment**, **official IST/ET exchange open/close hours**, **Dark & Bright modes**, **GPU-accelerated smooth animations**, and a **virtual/fake-money automated trading bot**.

## Folder Structure
```
arthapulse-live/
├── server.js               # Zero-dependency Node.js HTTP + gzip + SSE server
├── backend/
│   ├── config.js           # Stock universe (31+ real tickers), indices, 2026–2027 holidays
│   ├── marketHours.js      # DST-aware IST & ET open/close clocks + countdown
│   ├── marketData.js       # Real live quotes, 3M OHLC bars, live ECB USD/INR FX
│   ├── newsEngine.js       # Live Google News RSS (India + Global) + Finnhub + NLP scorer
│   ├── indicators.js       # SMA, EMA, Wilder RSI-14, MACD, Bollinger & Buy/Sell scorer
│   ├── portfolioDb.js      # Atomic JSON store (data/portfolio.json) for fake money & P&L
│   └── botEngine.js        # Backend auto-trading bot with trailing stop-loss & queue
└── frontend/
    ├── index.html          # Semantic HTML shell
    ├── css/
    │   ├── theme.css       # Dark & Bright mode tokens
    │   └── app.css         # Responsive layout + 60fps transform/opacity animations
    └── js/
        ├── format.js       # Currency, timestamps, safe HTML escaping, CSV export
        ├── api.js          # REST client + auto-reconnecting SSE live stream
        ├── charts.js       # HiDPI canvas candlesticks, RSI, equity curve & P&L bars
        ├── views.js        # Clean tab renderers
        └── app.js          # Theme toggle, state sync, debounced search & modals
```

## Run Locally (Zero `npm install`!)
Requires **Node.js 18+**:
```bash
node server.js
```
Open `http://localhost:3000`. Real Indian (`NSE`) & global quotes, 3-month historical candles, ECB `USD/INR` FX, and India/Global news RSS load automatically with **zero API key required**!

Optional `.env` for extra real-time US quotes/news (`FINNHUB_KEY`):
```bash
cp .env.example .env
```

## Host Live for FREE (₹0)
1. Push `arthapulse-live/` to a free **GitHub** repo (`data/` and `.env` are gitignored).
2. Create a **Free Web Service** on **https://render.com** connected to that repo.
3. Leave Build Command blank, set Start Command to `node server.js`, choose **Free**.
4. *(Optional)* Add `FINNHUB_KEY` in Environment Variables.
   *Note: Render's free web service sleeps after inactivity (~30–60s cold start), and ephemeral disk resets `data/portfolio.json` on redeploys.*

## Disclaimer
Uses **100% fake/virtual paper money**. Market data and news are fetched live for educational analysis only — **NOT financial advice**.
