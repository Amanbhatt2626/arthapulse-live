'use strict';

const { USER_AGENT, DEFAULT_FX_USD_INR } = require('./config');

async function fetchJson(url, timeoutMs = 8000, headers = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': USER_AGENT, ...headers } });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function runPool(items, concurrency, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return out;
}

class MarketDataService {
  constructor() {
    this.chartCache = new Map(); // symbol -> { ts, price, prevClose, dayPct, low52, high52, currency, exchange, bars, source, lastBarDate }
    this.indexCache = new Map();
    this.fxUsdInr = DEFAULT_FX_USD_INR;
    this.fxDate = 'ECB';
    this.fxTs = 0;
    this.lastFullRefresh = 0;
    this.refreshing = null;
  }

  async refreshFx(force = false) {
    if (!force && Date.now() - this.fxTs < 30 * 60 * 1000) return this.fxUsdInr;
    const d = await fetchJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR', 6000);
    if (d && d.rates && Number(d.rates.INR) > 0) {
      this.fxUsdInr = Number(d.rates.INR);
      this.fxDate = d.date || 'Live';
      this.fxTs = Date.now();
    }
    return this.fxUsdInr;
  }

  async fetchYahooChart(symbol, range = '3mo', interval = '1d') {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
    const d = await fetchJson(url, 8000);
    const result = d && d.chart && d.chart.result && d.chart.result[0];
    if (!result || !result.meta) return null;

    const meta = result.meta;
    const tsList = result.timestamp || [];
    const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
    const bars = [];

    for (let i = 0; i < tsList.length; i++) {
      const c = quote.close && quote.close[i];
      if (c === null || c === undefined || !Number.isFinite(c)) continue;
      const o = Number.isFinite(quote.open && quote.open[i]) ? quote.open[i] : c;
      const h = Number.isFinite(quote.high && quote.high[i]) ? quote.high[i] : Math.max(o, c);
      const l = Number.isFinite(quote.low && quote.low[i]) ? quote.low[i] : Math.min(o, c);
      const v = Number.isFinite(quote.volume && quote.volume[i]) ? quote.volume[i] : 0;
      const dt = new Date(tsList[i] * 1000);
      bars.push({
        t: dt.toISOString().slice(0, 10),
        ts: tsList[i],
        o: Number(o.toFixed(2)),
        h: Number(h.toFixed(2)),
        l: Number(l.toFixed(2)),
        c: Number(c.toFixed(2)),
        v
      });
    }

    const price = Number(meta.regularMarketPrice) || (bars.length ? bars[bars.length - 1].c : 0);
    if (!price || price <= 0) return null;

    // Accurate 1D previous close from the last 2 real daily bars (fallback to meta.chartPreviousClose)
    let prevClose = price;
    if (bars.length >= 2) {
      const lastBarClose = bars[bars.length - 1].c;
      prevClose = Math.abs(price - lastBarClose) < 0.001 ? bars[bars.length - 2].c : lastBarClose;
    } else if (meta.previousClose) {
      prevClose = Number(meta.previousClose);
    }

    const closes = bars.map(b => b.c);
    const dayPct = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;
    const rawEx = String(meta.exchangeName || '').toUpperCase();
    const exMap = { NSI: 'NSE', NMS: 'NASDAQ', NGM: 'NASDAQ', NCM: 'NASDAQ', NYQ: 'NYSE', BSE: 'BSE' };
    return {
      symbol,
      name: meta.shortName || meta.longName || symbol,
      price: Number(price.toFixed(2)),
      prevClose: Number(prevClose.toFixed(2)),
      dayPct: Number(dayPct.toFixed(2)),
      low52: Number(meta.fiftyTwoWeekLow) || (closes.length ? Math.min(...closes) : price * 0.8),
      high52: Number(meta.fiftyTwoWeekHigh) || (closes.length ? Math.max(...closes) : price * 1.2),
      currency: meta.currency || (symbol.endsWith('.NS') || symbol.endsWith('.BO') ? 'INR' : 'USD'),
      exchange: exMap[rawEx] || rawEx || (symbol.endsWith('.NS') ? 'NSE' : 'GLOBAL'),
      bars,
      lastBarDate: bars.length ? bars[bars.length - 1].t : '',
      source: 'Yahoo Live',
      ts: Date.now()
    };
  }

  async getStockLive(symbol, force = false) {
    const cached = this.chartCache.get(symbol);
    if (!force && cached && Date.now() - cached.ts < 90 * 1000) return cached;

    // Optional Finnhub live quote override for non-NSE symbols
    let data = await this.fetchYahooChart(symbol, '3mo', '1d');
    const fhKey = process.env.FINNHUB_KEY || '';
    if (fhKey && !symbol.includes('.') && data) {
      const q = await fetchJson(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(fhKey)}`, 5000);
      if (q && Number(q.c) > 0) {
        data.price = Number(q.c.toFixed(2));
        if (Number(q.pc) > 0) {
          data.prevClose = Number(q.pc.toFixed(2));
          data.dayPct = Number((((data.price - data.prevClose) / data.prevClose) * 100).toFixed(2));
        }
        data.source = 'Finnhub+Yahoo';
      }
    }

    if (data) {
      this.chartCache.set(symbol, data);
      return data;
    }
    return cached || null;
  }

  async refreshAll(stocks, indices, force = false) {
    if (!force && this.lastFullRefresh > 0 && Date.now() - this.lastFullRefresh < 90 * 1000) {
      return;
    }
    if (this.refreshing) return this.refreshing;

    this.refreshing = (async () => {
      await this.refreshFx(force);

      // Gentle concurrency pool so we load all 31 stocks + 10 indices fast (~1.5s) without 429s
      await runPool(indices, 5, async idx => {
        const res = await this.fetchYahooChart(idx.symbol, '1mo', '1d');
        if (res) {
          this.indexCache.set(idx.id, {
            id: idx.id,
            name: idx.name,
            region: idx.region,
            value: res.price,
            changePct: res.dayPct,
            source: 'Live'
          });
        }
      });

      await runPool(stocks, 6, async st => {
        await this.getStockLive(st.symbol, force);
      });

      this.lastFullRefresh = Date.now();
      this.refreshing = null;
    })();

    return this.refreshing;
  }

  getCachedQuote(symbol) {
    return this.chartCache.get(symbol) || null;
  }

  getIndices(defaultIndices) {
    return defaultIndices.map(idx => this.indexCache.get(idx.id) || { ...idx, source: 'Snapshot' });
  }

  getStats() {
    let liveCount = 0;
    for (const v of this.chartCache.values()) if (v && v.bars && v.bars.length) liveCount++;
    return {
      liveStocksLoaded: liveCount,
      liveIndicesLoaded: this.indexCache.size,
      fxUsdInr: this.fxUsdInr,
      fxDate: this.fxDate,
      lastRefreshIso: this.lastFullRefresh ? new Date(this.lastFullRefresh).toISOString() : null
    };
  }
}

module.exports = { MarketDataService };
