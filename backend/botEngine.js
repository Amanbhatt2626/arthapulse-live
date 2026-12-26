'use strict';

const { DEFAULT_STOCKS, DEFAULT_INDICES, STRATEGY_PRESETS } = require('./config');
const { computeExchangeStatus, getAllMarketStatuses } = require('./marketHours');
const { computeSignal, calcSMA, calcRSI, calcBollinger } = require('./indicators');

class BotEngine {
  constructor(db, marketData, newsEngine) {
    this.db = db;
    this.md = marketData;
    this.news = newsEngine;
    this.subscribers = new Set(); // SSE response listeners
  }

  getUniverse() {
    const custom = this.db.data.customStocks || [];
    const seen = new Set(DEFAULT_STOCKS.map(s => s.symbol));
    return [...DEFAULT_STOCKS, ...custom.filter(c => !seen.has(c.symbol))];
  }

  getStockMeta(sym) {
    return this.getUniverse().find(s => s.symbol === sym) || null;
  }

  toInr(amt, curr) {
    return curr === 'USD' ? amt * this.md.fxUsdInr : amt;
  }

  fromInr(amtInr, curr) {
    return curr === 'USD' ? amtInr / this.md.fxUsdInr : amtInr;
  }

  getAnalyzedStocks() {
    const headlines = this.news.getAll();
    const cfg = this.db.data.config;
    return this.getUniverse().map(meta => {
      const live = this.md.getCachedQuote(meta.symbol);
      const stock = {
        ...meta,
        price: live ? live.price : 0,
        prevClose: live ? live.prevClose : 0,
        dayPct: live ? live.dayPct : 0,
        low52: live ? live.low52 : 0,
        high52: live ? live.high52 : 0,
        currency: live ? live.currency : meta.currency,
        lastBarDate: live ? live.lastBarDate : '',
        source: live ? live.source : 'Pending',
        barsCount: live && live.bars ? live.bars.length : 0
      };
      const ex = computeExchangeStatus(meta.region);
      const analysis = computeSignal(stock, live ? live.bars : [], headlines, cfg);
      const pnl = this.getStockPnlSnapshot(meta.symbol, stock.price, stock.currency);
      return { ...stock, market: ex, analysis, pnl };
    });
  }

  getStockPnlSnapshot(sym, livePrice, currency) {
    const pos = this.db.data.holdings[sym];
    const rec = this.db.data.stockPnl[sym] || { realizedInr: 0, boughtQty: 0, soldQty: 0, totalCostInr: 0, wins: 0, losses: 0 };
    let qtyHeld = 0;
    let avgPriceLocal = 0;
    let unrealizedInr = 0;
    let costHeldInr = 0;
    let valueInr = 0;
    if (pos && pos.qty > 0) {
      qtyHeld = pos.qty;
      avgPriceLocal = pos.avgPriceLocal;
      costHeldInr = pos.qty * pos.avgInr;
      const p = livePrice > 0 ? livePrice : avgPriceLocal;
      valueInr = this.toInr(pos.qty * p, currency);
      unrealizedInr = valueInr - costHeldInr;
    }
    const realizedInr = rec.realizedInr || 0;
    const netInr = realizedInr + unrealizedInr;
    const denom = rec.totalCostInr > 0 ? rec.totalCostInr : costHeldInr;
    const roiPct = denom > 0 ? (netInr / denom) * 100 : 0;
    return {
      symbol: sym,
      traded: qtyHeld > 0 || rec.boughtQty > 0 || rec.soldQty > 0,
      qtyHeld,
      avgPriceLocal: Number(avgPriceLocal.toFixed(2)),
      realizedInr: Number(realizedInr.toFixed(2)),
      unrealizedInr: Number(unrealizedInr.toFixed(2)),
      netInr: Number(netInr.toFixed(2)),
      valueInr: Number(valueInr.toFixed(2)),
      roiPct: Number(roiPct.toFixed(2)),
      wins: rec.wins || 0,
      losses: rec.losses || 0,
      stopPrice: pos ? pos.stopPrice : null,
      targetPrice: pos ? pos.targetPrice : null
    };
  }

  getPortfolioSummary(analyzedStocks) {
    let holdingsValueInr = 0;
    let unrealizedPnlInr = 0;
    const pnlLedger = [];
    for (const st of analyzedStocks) {
      if (st.pnl.traded) {
        holdingsValueInr += st.pnl.valueInr;
        unrealizedPnlInr += st.pnl.unrealizedInr;
        pnlLedger.push({
          symbol: st.symbol,
          name: st.name,
          exchange: st.exchange,
          currency: st.currency,
          price: st.price,
          ...st.pnl
        });
      }
    }
    pnlLedger.sort((a, b) => b.netInr - a.netInr);
    const equityInr = this.db.data.cashInr + holdingsValueInr;
    const totalPnlInr = equityInr - this.db.data.startingCashInr;
    const totalRetPct = this.db.data.startingCashInr > 0 ? (totalPnlInr / this.db.data.startingCashInr) * 100 : 0;
    const s = this.db.data.stats;
    if (equityInr > s.peakEquityInr) s.peakEquityInr = equityInr;
    const dd = s.peakEquityInr > 0 ? ((s.peakEquityInr - equityInr) / s.peakEquityInr) * 100 : 0;
    if (dd > s.maxDrawdownPct) s.maxDrawdownPct = dd;

    return {
      startingCashInr: this.db.data.startingCashInr,
      cashInr: Number(this.db.data.cashInr.toFixed(2)),
      holdingsValueInr: Number(holdingsValueInr.toFixed(2)),
      equityInr: Number(equityInr.toFixed(2)),
      unrealizedPnlInr: Number(unrealizedPnlInr.toFixed(2)),
      realizedPnlInr: Number(s.realizedPnlInr.toFixed(2)),
      totalPnlInr: Number(totalPnlInr.toFixed(2)),
      totalRetPct: Number(totalRetPct.toFixed(2)),
      winRate: s.closedTrades > 0 ? Number(((s.wins / s.closedTrades) * 100).toFixed(1)) : null,
      closedTrades: s.closedTrades,
      wins: s.wins,
      maxDrawdownPct: Number(s.maxDrawdownPct.toFixed(2)),
      pnlLedger,
      openPositions: Object.keys(this.db.data.holdings).length
    };
  }

  executeTrade(symbol, side, qty, reason, isBot = false, bypassMarketHours = false) {
    const meta = this.getStockMeta(symbol);
    const live = this.md.getCachedQuote(symbol);
    if (!meta || !live || live.price <= 0) {
      return { ok: false, error: `Live quote unavailable for ${symbol}` };
    }
    qty = Math.floor(Number(qty));
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, error: 'Quantity must be at least 1 share' };
    }

    const ex = computeExchangeStatus(meta.region);
    if (!bypassMarketHours && this.db.data.respectMarketHours && !ex.isOpen) {
      if (!isBot) {
        const order = {
          id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          symbol, side, qty, reason,
          queuedAt: new Date().toISOString(),
          exchangeStatus: ex.countdown
        };
        this.db.data.pendingOrders.unshift(order);
        this.db.log('QUEUE', `Queued ${side} ${symbol} (${qty} sh) — ${meta.exchange} closed (${ex.countdown}).`);
        this.db.save();
        this.broadcast();
        return { ok: true, queued: true, order };
      }
      return { ok: false, skipped: true, reason: 'Exchange closed' };
    }

    const priceLocal = live.price;
    const priceInr = this.toInr(priceLocal, live.currency);
    const rec = this.db.ensureStockPnl(symbol);

    if (side === 'BUY') {
      let costInr = priceInr * qty;
      if (costInr > this.db.data.cashInr) {
        const affordable = Math.floor(this.db.data.cashInr / priceInr);
        if (affordable <= 0) return { ok: false, error: `Insufficient virtual cash for ${symbol}` };
        qty = affordable;
        costInr = qty * priceInr;
      }
      this.db.data.cashInr -= costInr;
      rec.boughtQty += qty;
      rec.totalCostInr += costInr;

      const slPct = this.db.data.config.stopLossPct / 100;
      const tpPct = this.db.data.config.takeProfitPct / 100;
      const existing = this.db.data.holdings[symbol];
      if (existing) {
        const totalQ = existing.qty + qty;
        existing.avgInr = (existing.avgInr * existing.qty + costInr) / totalQ;
        existing.avgPriceLocal = Number(this.fromInr(existing.avgInr, live.currency).toFixed(2));
        existing.qty = totalQ;
        existing.stopPrice = Number(Math.max(existing.stopPrice, priceLocal * (1 - slPct)).toFixed(2));
        existing.targetPrice = Number(Math.max(existing.targetPrice, priceLocal * (1 + tpPct)).toFixed(2));
      } else {
        this.db.data.holdings[symbol] = {
          qty,
          avgPriceLocal: priceLocal,
          avgInr: priceInr,
          stopPrice: Number((priceLocal * (1 - slPct)).toFixed(2)),
          targetPrice: Number((priceLocal * (1 + tpPct)).toFixed(2)),
          openedAt: new Date().toISOString()
        };
      }
      const tr = {
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        ts: new Date().toISOString(),
        side: 'BUY', symbol, name: meta.name, qty, priceLocal, currency: live.currency,
        valueInr: Number(costInr.toFixed(2)), reason, pnlInr: null
      };
      this.db.data.trades.unshift(tr);
      if (this.db.data.trades.length > 200) this.db.data.trades.length = 200;
      this.db.log(isBot ? 'BUY' : 'MANUAL', `${isBot ? 'AUTO BUY' : 'BUY'} ${symbol} (${qty} sh @ ${live.currency === 'USD' ? '$' : '₹'}${priceLocal}) — ${reason}`);
      this.recordEquityPoint();
      this.db.save();
      this.broadcast();
      return { ok: true, trade: tr };
    }

    if (side === 'SELL') {
      const pos = this.db.data.holdings[symbol];
      if (!pos || pos.qty <= 0) return { ok: false, error: `No active position in ${symbol}` };
      const sellQty = Math.min(qty, pos.qty);
      const proceedsInr = sellQty * priceInr;
      const pnlInr = proceedsInr - sellQty * pos.avgInr;

      this.db.data.cashInr += proceedsInr;
      pos.qty -= sellQty;
      if (pos.qty <= 0) delete this.db.data.holdings[symbol];

      rec.soldQty += sellQty;
      rec.realizedInr += pnlInr;
      if (pnlInr > 0) rec.wins += 1; else rec.losses += 1;
      this.db.data.stats.closedTrades += 1;
      if (pnlInr > 0) this.db.data.stats.wins += 1;
      this.db.data.stats.realizedPnlInr += pnlInr;

      const tr = {
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        ts: new Date().toISOString(),
        side: 'SELL', symbol, name: meta.name, qty: sellQty, priceLocal, currency: live.currency,
        valueInr: Number(proceedsInr.toFixed(2)), reason, pnlInr: Number(pnlInr.toFixed(2))
      };
      this.db.data.trades.unshift(tr);
      if (this.db.data.trades.length > 200) this.db.data.trades.length = 200;
      this.db.log(pnlInr >= 0 ? 'PROFIT' : 'SELL', `${isBot ? 'AUTO SELL' : 'SELL'} ${symbol} (${sellQty} sh) P&L ${pnlInr >= 0 ? '+' : ''}₹${pnlInr.toFixed(0)} — ${reason}`);
      this.recordEquityPoint();
      this.db.save();
      this.broadcast();
      return { ok: true, trade: tr };
    }
    return { ok: false, error: 'Invalid side' };
  }

  recordEquityPoint() {
    const analyzed = this.getAnalyzedStocks();
    const sum = this.getPortfolioSummary(analyzed);
    this.db.data.equityCurve.push({
      ts: new Date().toISOString(),
      label: `T+${this.db.data.tick}`,
      valueInr: Math.round(sum.equityInr)
    });
    if (this.db.data.equityCurve.length > 150) this.db.data.equityCurve.shift();
  }

  runBotCycle(forcePractice = false) {
    this.db.data.tick += 1;
    // Flush queued orders first if exchange just opened
    if (this.db.data.pendingOrders.length > 0) {
      const stillPending = [];
      for (const ord of this.db.data.pendingOrders) {
        const meta = this.getStockMeta(ord.symbol);
        if (meta && computeExchangeStatus(meta.region).isOpen) {
          this.executeTrade(ord.symbol, ord.side, ord.qty, `Open bell fill (${ord.reason})`, false, true);
        } else {
          stillPending.push(ord);
        }
      }
      this.db.data.pendingOrders = stillPending;
    }

    const cfg = this.db.data.config;
    const analyzed = this.getAnalyzedStocks().filter(s => s.price > 0);
    const summary = this.getPortfolioSummary(analyzed);
    let actions = 0;

    // 1) Exit triggers
    for (const st of analyzed) {
      const pos = this.db.data.holdings[st.symbol];
      if (!pos) continue;
      if (!forcePractice && this.db.data.respectMarketHours && !st.market.isOpen) continue;

      if (st.price > pos.avgPriceLocal * 1.05) {
        const trailed = Number((st.price * (1 - cfg.stopLossPct / 100)).toFixed(2));
        if (trailed > pos.stopPrice) pos.stopPrice = trailed;
      }
      if (st.price <= pos.stopPrice) {
        if (this.executeTrade(st.symbol, 'SELL', pos.qty, `Stop-Loss hit (${pos.stopPrice})`, true, forcePractice).ok) actions++;
      } else if (st.price >= pos.targetPrice) {
        if (this.executeTrade(st.symbol, 'SELL', pos.qty, `Take-Profit hit (${pos.targetPrice})`, true, forcePractice).ok) actions++;
      } else if (st.analysis.totalScore <= cfg.sellThresh) {
        if (this.executeTrade(st.symbol, 'SELL', pos.qty, `Signal SELL (Score ${st.analysis.totalScore})`, true, forcePractice).ok) actions++;
      }
    }

    // 2) Entry triggers
    const candidates = analyzed
      .filter(s => cfg.regionScope === 'ALL' || s.region === cfg.regionScope)
      .filter(s => forcePractice || !this.db.data.respectMarketHours || s.market.isOpen)
      .filter(s => !this.db.data.holdings[s.symbol])
      .filter(s => s.analysis.totalScore >= cfg.buyThresh)
      .sort((a, b) => b.analysis.totalScore - a.analysis.totalScore);

    const maxPosInr = summary.equityInr * (cfg.maxPosPct / 100);
    let buys = 0;
    for (const st of candidates) {
      if (buys >= 3) break;
      if (this.db.data.cashInr < summary.equityInr * 0.04) break;
      const allocInr = Math.min(this.db.data.cashInr * 0.92, maxPosInr * (st.analysis.totalScore >= cfg.buyThresh + 8 ? 1 : 0.72));
      const qty = Math.floor(allocInr / this.toInr(st.price, st.currency));
      if (qty >= 1) {
        const res = this.executeTrade(st.symbol, 'BUY', qty, `Score ${st.analysis.totalScore} (Tech ${st.analysis.tech}, News ${st.analysis.rawSent >= 0 ? '+' : ''}${st.analysis.rawSent})`, true, forcePractice);
        if (res.ok) { buys++; actions++; }
      }
    }

    if (actions === 0) {
      const note = !forcePractice && this.db.data.respectMarketHours && !computeExchangeStatus('IN').isOpen && !computeExchangeStatus('GLOBAL').isOpen
        ? 'Both NSE & US markets closed right now — waiting for open bell (or turn off "Real Hours Only" to practice on real closes).'
        : `Scanned ${analyzed.length} live stocks — holding ${Object.keys(this.db.data.holdings).length} position(s).`;
      this.db.log('HOLD', note);
    }

    this.recordEquityPoint();
    this.db.save();
    this.broadcast();
    return { actions, tick: this.db.data.tick };
  }

  getHistoryPayload(symbol) {
    const meta = this.getStockMeta(symbol);
    const live = this.md.getCachedQuote(symbol);
    if (!meta || !live || !live.bars.length) return null;
    const closes = live.bars.map(b => b.c);
    const sma20 = calcSMA(closes, 20);
    const sma50 = calcSMA(closes, Math.min(50, closes.length));
    const bb = calcBollinger(closes, 20, 2);
    const rsi = calcRSI(closes, 14);
    const analysis = computeSignal({ ...meta, ...live }, live.bars, this.news.getAll(), this.db.data.config);
    const pnl = this.getStockPnlSnapshot(symbol, live.price, live.currency);
    const trades = this.db.data.trades.filter(t => t.symbol === symbol).slice(0, 30);
    return {
      stock: { ...meta, ...live, market: computeExchangeStatus(meta.region) },
      bars: live.bars,
      indicators: { sma20, sma50, bbUpper: bb.upper, bbLower: bb.lower, rsi },
      analysis,
      pnl,
      trades
    };
  }

  getSnapshot(includeHistories = true) {
    const stocks = this.getAnalyzedStocks();
    const portfolio = this.getPortfolioSummary(stocks);
    const histories = {};
    if (includeHistories) {
      for (const st of stocks) {
        const live = this.md.getCachedQuote(st.symbol);
        if (live && live.bars && live.bars.length) {
          const closes = live.bars.map(b => b.c);
          const bb = calcBollinger(closes, 20, 2);
          histories[st.symbol] = {
            bars: live.bars,
            indicators: {
              sma20: calcSMA(closes, 20),
              sma50: calcSMA(closes, Math.min(50, closes.length)),
              bbUpper: bb.upper,
              bbLower: bb.lower,
              rsi: calcRSI(closes, 14)
            }
          };
        }
      }
    }
    const baseHealth = this.md.getStats();
    return {
      ok: true,
      markets: getAllMarketStatuses(),
      dataHealth: {
        ...baseHealth,
        newsCount: this.news.getAll().length,
        hasFinnhubKey: Boolean(process.env.FINNHUB_KEY),
        hasTwelveDataKey: Boolean(process.env.TWELVE_DATA_KEY)
      },
      fxUsdInr: this.md.fxUsdInr,
      indices: this.md.getIndices(DEFAULT_INDICES),
      stocks,
      histories,
      news: this.news.getAll(),
      portfolio,
      equityCurve: this.db.data.equityCurve,
      pendingOrders: this.db.data.pendingOrders,
      trades: this.db.data.trades.slice(0, 80),
      botLogs: this.db.data.botLogs.slice(0, 40),
      botState: {
        running: this.db.data.botRunning,
        tick: this.db.data.tick,
        preset: this.db.data.preset,
        respectMarketHours: this.db.data.respectMarketHours,
        config: this.db.data.config,
        presets: STRATEGY_PRESETS
      }
    };
  }

  subscribe(res) {
    this.subscribers.add(res);
  }

  unsubscribe(res) {
    this.subscribers.delete(res);
  }

  broadcast() {
    if (this.subscribers.size === 0) return;
    const payload = `data: ${JSON.stringify(this.getSnapshot())}\n\n`;
    for (const res of this.subscribers) {
      try { res.write(payload); } catch { this.subscribers.delete(res); }
    }
  }
}

module.exports = { BotEngine };
