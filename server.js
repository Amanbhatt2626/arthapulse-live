'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Minimal .env loader (zero external deps)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach(line => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const eq = t.indexOf('=');
    if (eq > 0) {
      const k = t.slice(0, eq).trim();
      const v = t.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  });
}

const { DEFAULT_INDICES, STRATEGY_PRESETS } = require('./backend/config');
const { MarketDataService } = require('./backend/marketData');
const { NewsEngine, analyzeSentiment } = require('./backend/newsEngine');
const { PortfolioDb } = require('./backend/portfolioDb');
const { BotEngine } = require('./backend/botEngine');

const FRONTEND_DIR = path.join(__dirname, 'frontend');
const PORT = Number(process.env.PORT) || 3000;

const db = new PortfolioDb();
const md = new MarketDataService();
const newsEngine = new NewsEngine();
const bot = new BotEngine(db, md, newsEngine);

let botInterval = null;
function syncBotTimer() {
  if (db.data.botRunning && !botInterval) {
    botInterval = setInterval(() => {
      bot.runBotCycle(false);
    }, 30_000);
  } else if (!db.data.botRunning && botInterval) {
    clearInterval(botInterval);
    botInterval = null;
  }
}

// Warm up live data on startup & refresh quietly every 2 min (quotes) / 5 min (news)
async function warmUp(force = false) {
  const universe = bot.getUniverse();
  await Promise.allSettled([
    md.refreshAll(universe, DEFAULT_INDICES, force),
    newsEngine.refresh(universe, force)
  ]);
  bot.broadcast();
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(req, res, statusCode, payload) {
  const json = JSON.stringify(payload);
  const accept = String(req.headers['accept-encoding'] || '');
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (accept.includes('gzip') && json.length > 512) {
    res.setHeader('Content-Encoding', 'gzip');
    zlib.gzip(json, (err, buf) => {
      if (err) res.end(json);
      else res.end(buf);
    });
  } else {
    res.end(json);
  }
}

function readBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 64 * 1024) { req.destroy(); resolve({}); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.join(FRONTEND_DIR, path.normalize(rel));
  if (!full.startsWith(FRONTEND_DIR) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    const fallback = path.join(FRONTEND_DIR, 'index.html');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return fs.createReadStream(fallback).pipe(res);
  }
  const ext = path.extname(full);
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  const accept = String(req.headers['accept-encoding'] || '');
  const compressible = ext === '.html' || ext === '.css' || ext === '.js' || ext === '.svg';
  if (accept.includes('gzip') && compressible) {
    res.setHeader('Content-Encoding', 'gzip');
    return fs.createReadStream(full).pipe(zlib.createGzip()).pipe(res);
  }
  return fs.createReadStream(full).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const p = urlObj.pathname;
  const method = req.method || 'GET';

  try {
    // Health
    if (p === '/api/health' && method === 'GET') {
      return sendJson(req, res, 200, {
        ok: true,
        ...md.getStats(),
        newsCount: newsEngine.getAll().length,
        hasFinnhubKey: Boolean(process.env.FINNHUB_KEY),
        hasTwelveDataKey: Boolean(process.env.TWELVE_DATA_KEY)
      });
    }

    // SSE Live Stream
    if (p === '/api/stream' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write(`data: ${JSON.stringify(bot.getSnapshot())}\n\n`);
      bot.subscribe(res);
      const ka = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25_000);
      req.on('close', () => { clearInterval(ka); bot.unsubscribe(res); });
      return;
    }

    // Main Snapshot
    if (p === '/api/snapshot' && method === 'GET') {
      return sendJson(req, res, 200, bot.getSnapshot());
    }

    // Force Refresh Live Prices & News
    if (p === '/api/refresh' && method === 'POST') {
      await warmUp(true);
      return sendJson(req, res, 200, bot.getSnapshot());
    }

    // Stock OHLC History + Indicators
    if (p.startsWith('/api/history/') && method === 'GET') {
      const sym = decodeURIComponent(p.slice('/api/history/'.length)).toUpperCase();
      if (!md.getCachedQuote(sym)) {
        await md.getStockLive(sym, true);
      }
      const payload = bot.getHistoryPayload(sym);
      if (!payload) return sendJson(req, res, 404, { ok: false, error: `History unavailable for ${sym}` });
      return sendJson(req, res, 200, { ok: true, ...payload });
    }

    // Live News
    if (p === '/api/news' && method === 'GET') {
      const force = urlObj.searchParams.get('refresh') === '1';
      const items = await newsEngine.refresh(bot.getUniverse(), force);
      return sendJson(req, res, 200, { ok: true, news: items });
    }

    if (p === '/api/news/analyze' && method === 'POST') {
      const body = await readBody(req);
      const title = String(body.title || '').trim();
      const target = String(body.symbol || 'ALL').trim().toUpperCase();
      if (!title) return sendJson(req, res, 400, { ok: false, error: 'Headline text is required' });
      const item = newsEngine.addCustom(title, target);
      db.log('NEWS', `Added headline for ${target} (${item.sentiment >= 0 ? '+' : ''}${item.sentiment}): "${title.slice(0, 72)}"`);
      db.save();
      bot.broadcast();
      return sendJson(req, res, 200, { ok: true, item, preview: analyzeSentiment(title), snapshot: bot.getSnapshot() });
    }

    // Add ANY Real Indian (.NS/.BO) or Global Ticker on Demand
    if (p === '/api/stocks' && method === 'POST') {
      const body = await readBody(req);
      const rawSym = String(body.symbol || '').trim().toUpperCase();
      if (!rawSym || !/^[A-Z0-9.\-^=]{1,20}$/.test(rawSym)) {
        return sendJson(req, res, 400, { ok: false, error: 'Enter a valid ticker (e.g., ZOMATO.NS, ADANIENT.NS, JPM, NFLX)' });
      }
      if (bot.getStockMeta(rawSym)) {
        return sendJson(req, res, 409, { ok: false, error: `${rawSym} is already in your watchlist` });
      }
      const live = await md.getStockLive(rawSym, true);
      if (!live || live.price <= 0) {
        return sendJson(req, res, 404, { ok: false, error: `Could not find live data for "${rawSym}". For NSE India stocks, append ".NS" (e.g., TATAMOTORS.NS).` });
      }
      const isIN = rawSym.endsWith('.NS') || rawSym.endsWith('.BO') || live.currency === 'INR';
      const meta = {
        symbol: rawSym,
        name: String(body.name || live.name || rawSym).slice(0, 48),
        region: isIN ? 'IN' : 'GLOBAL',
        exchange: live.exchange || (isIN ? 'NSE' : 'GLOBAL'),
        sector: String(body.sector || 'Custom').slice(0, 24),
        currency: live.currency || (isIN ? 'INR' : 'USD'),
        macro: 0,
        keywords: [rawSym.replace(/\.(NS|BO)$/, '').toLowerCase()],
        isCustom: true
      };
      db.data.customStocks.push(meta);
      db.log('INFO', `Added real ticker ${rawSym} (${live.currency === 'USD' ? '$' : '₹'}${live.price} · ${live.bars.length} real daily bars).`);
      db.save();
      bot.broadcast();
      return sendJson(req, res, 200, { ok: true, stock: meta, snapshot: bot.getSnapshot() });
    }

    // Manual Paper Trade
    if (p === '/api/trade' && method === 'POST') {
      const body = await readBody(req);
      const sym = String(body.symbol || '').toUpperCase();
      const side = String(body.side || '').toUpperCase();
      const qty = Number(body.qty);
      const reason = String(body.reason || 'Manual paper order').slice(0, 90);
      const bypass = Boolean(body.bypassMarketHours);
      const resTrade = bot.executeTrade(sym, side, qty, reason, false, bypass);
      if (!resTrade.ok) return sendJson(req, res, 400, resTrade);
      return sendJson(req, res, 200, { ...resTrade, snapshot: bot.getSnapshot() });
    }

    // Queue management
    if (p === '/api/queue/cancel' && method === 'POST') {
      const body = await readBody(req);
      db.data.pendingOrders = db.data.pendingOrders.filter(o => o.id !== body.id);
      db.save(); bot.broadcast();
      return sendJson(req, res, 200, { ok: true, snapshot: bot.getSnapshot() });
    }
    if (p === '/api/queue/clear' && method === 'POST') {
      db.data.pendingOrders = [];
      db.save(); bot.broadcast();
      return sendJson(req, res, 200, { ok: true, snapshot: bot.getSnapshot() });
    }

    // Bot Control
    if (p === '/api/bot/config' && method === 'POST') {
      const body = await readBody(req);
      if (body.preset && STRATEGY_PRESETS[body.preset]) {
        db.data.preset = body.preset;
        db.data.config = { ...db.data.config, ...STRATEGY_PRESETS[body.preset] };
      }
      if (body.config && typeof body.config === 'object') {
        const c = body.config;
        const clamp = (v, lo, hi, fb) => Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : fb;
        db.data.config = {
          buyThresh: clamp(c.buyThresh, 50, 85, db.data.config.buyThresh),
          sellThresh: clamp(c.sellThresh, 15, 55, db.data.config.sellThresh),
          newsWeight: clamp(c.newsWeight, 10, 60, db.data.config.newsWeight),
          maxPosPct: clamp(c.maxPosPct, 5, 30, db.data.config.maxPosPct),
          stopLossPct: clamp(c.stopLossPct, 2, 15, db.data.config.stopLossPct),
          takeProfitPct: clamp(c.takeProfitPct, 5, 35, db.data.config.takeProfitPct),
          regionScope: ['ALL', 'IN', 'GLOBAL'].includes(c.regionScope) ? c.regionScope : db.data.config.regionScope
        };
        if (!body.preset) db.data.preset = 'custom';
      }
      if (typeof body.respectMarketHours === 'boolean') {
        db.data.respectMarketHours = body.respectMarketHours;
      }
      db.save(); bot.broadcast();
      return sendJson(req, res, 200, { ok: true, snapshot: bot.getSnapshot() });
    }

    if (p === '/api/bot/toggle' && method === 'POST') {
      db.data.botRunning = !db.data.botRunning;
      syncBotTimer();
      db.log('INFO', db.data.botRunning ? 'Backend Auto-Bot STARTED (checks every 30s).' : 'Backend Auto-Bot PAUSED.');
      db.save();
      if (db.data.botRunning) bot.runBotCycle(false);
      else bot.broadcast();
      return sendJson(req, res, 200, { ok: true, running: db.data.botRunning, snapshot: bot.getSnapshot() });
    }

    if (p === '/api/bot/step' && method === 'POST') {
      const body = await readBody(req);
      const out = bot.runBotCycle(Boolean(body.practice));
      return sendJson(req, res, 200, { ok: true, ...out, snapshot: bot.getSnapshot() });
    }

    // Portfolio Liquidate / Reset
    if (p === '/api/portfolio/liquidate' && method === 'POST') {
      for (const sym of Object.keys({ ...db.data.holdings })) {
        const pos = db.data.holdings[sym];
        if (pos) bot.executeTrade(sym, 'SELL', pos.qty, 'Close all positions', false, true);
      }
      return sendJson(req, res, 200, { ok: true, snapshot: bot.getSnapshot() });
    }

    if (p === '/api/portfolio/reset' && method === 'POST') {
      const body = await readBody(req);
      const startCash = Math.max(10000, Math.min(1000000000, Number(body.startingCashInr) || 1000000));
      db.data.botRunning = false;
      syncBotTimer();
      db.reset(startCash);
      bot.broadcast();
      return sendJson(req, res, 200, { ok: true, snapshot: bot.getSnapshot() });
    }

    // Static Frontend Files
    return serveStatic(req, res, p);
  } catch (err) {
    return sendJson(req, res, 500, { ok: false, error: String(err.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`ArthaPulse Full-Stack running at http://localhost:${PORT}`);
  // Initial live warm-up without blocking startup
  warmUp(true).catch(() => {});
  setInterval(() => warmUp(false).catch(() => {}), 2 * 60 * 1000);
});
