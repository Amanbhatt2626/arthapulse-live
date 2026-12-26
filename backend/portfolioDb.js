'use strict';

const fs = require('fs');
const path = require('path');
const { STRATEGY_PRESETS } = require('./config');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'portfolio.json');

function createInitialDb(startingCashInr = 1000000) {
  return {
    createdAt: new Date().toISOString(),
    startingCashInr,
    cashInr: startingCashInr,
    preset: 'balanced',
    respectMarketHours: true,
    botRunning: false,
    tick: 0,
    config: { ...STRATEGY_PRESETS.balanced, regionScope: 'ALL' },
    customStocks: [],
    holdings: {},      // symbol -> { qty, avgPriceLocal, avgInr, stopPrice, targetPrice, openedAt }
    stockPnl: {},      // symbol -> { realizedInr, boughtQty, soldQty, totalCostInr, wins, losses }
    pendingOrders: [], // { id, symbol, side, qty, reason, queuedAt }
    trades: [],        // { id, ts, side, symbol, name, qty, priceLocal, currency, valueInr, reason, pnlInr }
    equityCurve: [{ ts: new Date().toISOString(), label: 'Start', valueInr: startingCashInr }],
    botLogs: [{ ts: new Date().toISOString(), type: 'INFO', msg: 'Backend portfolio initialized with virtual paper money. All quotes and news refresh live from real feeds.' }],
    stats: { closedTrades: 0, wins: 0, realizedPnlInr: 0, peakEquityInr: startingCashInr, maxDrawdownPct: 0 }
  };
}

class PortfolioDb {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        if (parsed && typeof parsed.cashInr === 'number' && parsed.config) {
          parsed.stockPnl = parsed.stockPnl || {};
          parsed.pendingOrders = Array.isArray(parsed.pendingOrders) ? parsed.pendingOrders : [];
          parsed.customStocks = Array.isArray(parsed.customStocks) ? parsed.customStocks : [];
          return parsed;
        }
      }
    } catch {}
    return createInitialDb();
  }

  save() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, DB_FILE);
    } catch {}
  }

  reset(startingCashInr = 1000000) {
    const keepCustom = this.data.customStocks || [];
    this.data = createInitialDb(startingCashInr);
    this.data.customStocks = keepCustom;
    this.save();
    return this.data;
  }

  ensureStockPnl(sym) {
    if (!this.data.stockPnl[sym]) {
      this.data.stockPnl[sym] = { realizedInr: 0, boughtQty: 0, soldQty: 0, totalCostInr: 0, wins: 0, losses: 0 };
    }
    return this.data.stockPnl[sym];
  }

  log(type, msg) {
    this.data.botLogs.unshift({ ts: new Date().toISOString(), type, msg });
    if (this.data.botLogs.length > 50) this.data.botLogs.length = 50;
  }
}

module.exports = { PortfolioDb };
