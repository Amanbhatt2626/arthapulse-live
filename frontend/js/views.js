// Separated pure UI view renderers for ArthaPulse

import { esc, fmtMoney, fmtFromInr, fmtSignedFromInr, sigClass, marketPillClass, fmtShortTime } from './format.js';
import { drawCandlestickChart, drawEquityChart, drawPnlBarChart } from './charts.js';

export function renderIndices(snap) {
  const el = document.getElementById('indicesStrip');
  el.innerHTML = (snap.indices || []).map(idx => {
    const up = idx.changePct >= 0;
    return `
      <div class="ticker-chip tnum">
        <strong>${esc(idx.name)}</strong>
        <span class="mono">${Number(idx.value).toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>
        <span class="${up ? 'text-up' : 'text-dn'}" style="font-weight:600;">${up ? '+' : ''}${Number(idx.changePct).toFixed(2)}%</span>
      </div>`;
  }).join('');
}

export function renderHeaderAndKpis(snap, ui) {
  const { portfolio, dataHealth, botState, markets } = snap;
  const fx = snap.fxUsdInr || 92.89;

  // Live data badge
  const badge = document.getElementById('feedBadge');
  if (dataHealth && dataHealth.liveStocksLoaded > 0) {
    badge.className = 'pill pill-live';
    badge.innerHTML = `<span class="live-dot pulse" style="background:currentColor;"></span> LIVE · ${dataHealth.liveStocksLoaded} stocks`;
  } else {
    badge.className = 'pill pill-pre';
    badge.innerHTML = `<span class="live-dot pulse" style="background:currentColor;"></span> Loading live feeds…`;
  }

  // Market open/close pills
  const applyEx = (pillId, cdId, obj) => {
    const p = document.getElementById(pillId);
    p.className = `pill ${marketPillClass(obj.status)}`;
    p.textContent = obj.status === 'OPEN' ? 'OPEN' : obj.reason.toUpperCase();
    document.getElementById(cdId).textContent = obj.countdown;
  };
  applyEx('nsePill', 'nseCountdown', markets.IN);
  applyEx('usPill', 'usCountdown', markets.GLOBAL);
  document.getElementById('usIstHint').textContent = `(${markets.usHoursInIst})`;
  document.getElementById('respectHoursChk').checked = Boolean(botState.respectMarketHours);

  // Bot header button
  const botDot = document.getElementById('botDot');
  botDot.classList.toggle('pulse', Boolean(botState.running));
  document.getElementById('botBtnText').textContent = botState.running ? 'Pause Auto-Bot' : 'Start Auto-Bot';

  // KPI Cards
  document.getElementById('kpiFx').textContent = `FX ₹${fx.toFixed(2)}`;
  document.getElementById('kpiEquity').textContent = fmtFromInr(portfolio.equityInr, ui.currency, fx);
  const retEl = document.getElementById('kpiReturn');
  retEl.textContent = `${portfolio.totalRetPct >= 0 ? '+' : ''}${portfolio.totalRetPct.toFixed(2)}% vs start`;
  retEl.className = `text-xs tnum ${portfolio.totalRetPct >= 0 ? 'text-up' : 'text-dn'}`;

  const pnlEl = document.getElementById('kpiTotalPnl');
  pnlEl.textContent = fmtSignedFromInr(portfolio.totalPnlInr, ui.currency, fx, true);
  pnlEl.className = `kpi-val tnum ${portfolio.totalPnlInr >= 0 ? 'text-up' : 'text-dn'}`;
  document.getElementById('kpiWinRate').textContent = portfolio.winRate === null ? 'Win —' : `Win ${portfolio.winRate}%`;
  document.getElementById('kpiPnlSplit').textContent = `Real ${fmtSignedFromInr(portfolio.realizedPnlInr, ui.currency, fx, true)} · Open ${fmtSignedFromInr(portfolio.unrealizedPnlInr, ui.currency, fx, true)}`;

  document.getElementById('kpiCash').textContent = fmtFromInr(portfolio.cashInr, ui.currency, fx, true);
  const invPct = portfolio.equityInr > 0 ? Math.min(100, (portfolio.holdingsValueInr / portfolio.equityInr) * 100) : 0;
  document.getElementById('kpiPosCount').textContent = `${portfolio.openPositions} pos · ${invPct.toFixed(0)}% inv`;
  document.getElementById('kpiAllocFill').style.width = `${invPct}%`;

  let buys = 0, sells = 0;
  snap.stocks.forEach(s => {
    if (s.analysis.signal.includes('BUY')) buys++;
    else if (s.analysis.signal.includes('SELL')) sells++;
  });
  document.getElementById('kpiPresetName').textContent = botState.presets[botState.preset]?.name || 'Custom';
  document.getElementById('kpiSignals').textContent = `${buys} Buy · ${sells} Sell`;
  document.getElementById('kpiMeta').textContent = `${snap.trades.length} trades · ${snap.pendingOrders.length} queued`;
  document.getElementById('lastSyncText').textContent = dataHealth.lastRefreshIso ? `Updated ${fmtShortTime(dataHealth.lastRefreshIso)} · ECB FX ${dataHealth.fxDate}` : 'Syncing…';
}

export function renderOverview(snap, ui) {
  const fx = snap.fxUsdInr || 92.89;
  const loaded = snap.stocks.filter(s => s.price > 0);
  const topBuys = [...loaded].sort((a, b) => b.analysis.totalScore - a.analysis.totalScore).slice(0, 3);
  const topSells = [...loaded].sort((a, b) => a.analysis.totalScore - b.analysis.totalScore).slice(0, 3);

  const spotHtml = list => list.map(s => `
    <button type="button" class="spot-item" data-open-sym="${esc(s.symbol)}">
      <div style="min-width:0;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong>${esc(s.symbol)}</strong>
          <span class="pill ${marketPillClass(s.market.status)}">${s.market.isOpen ? 'OPEN' : 'CLOSED'}</span>
          <span class="pill ${sigClass(s.analysis.signal)}">${esc(s.analysis.signal)} · ${s.analysis.totalScore}</span>
        </div>
        <div class="text-xs muted" style="margin-top:2px;">Entry ${fmtMoney(s.analysis.entryLow, s.currency)}–${fmtMoney(s.analysis.entryHigh, s.currency)} · TP ${fmtMoney(s.analysis.targetPrice, s.currency)}</div>
      </div>
      <div class="right tnum" style="flex-shrink:0;">
        <div style="font-weight:700;">${fmtMoney(s.price, s.currency)}</div>
        <div class="text-xs ${s.dayPct >= 0 ? 'text-up' : 'text-dn'}">${s.dayPct >= 0 ? '+' : ''}${s.dayPct.toFixed(2)}%</div>
      </div>
    </button>`).join('') || `<div class="text-xs muted">Waiting for live prices…</div>`;

  document.getElementById('topBuysList').innerHTML = spotHtml(topBuys);
  document.getElementById('topSellsList').innerHTML = spotHtml(topSells);

  // Sector select
  const secSel = document.getElementById('sectorSelect');
  const prevSec = ui.sector;
  const sectors = [...new Set(snap.stocks.map(s => s.sector))].sort();
  secSel.innerHTML = `<option value="ALL">All Sectors</option>` + sectors.map(sec => `<option value="${esc(sec)}">${esc(sec)}</option>`).join('');
  secSel.value = sectors.includes(prevSec) ? prevSec : 'ALL';

  document.querySelectorAll('#filterBar .filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === ui.filter));

  const q = ui.search.trim().toLowerCase();
  let rows = snap.stocks.filter(s => {
    if (ui.filter === 'IN' && s.region !== 'IN') return false;
    if (ui.filter === 'GLOBAL' && s.region !== 'GLOBAL') return false;
    if (ui.filter === 'OPEN' && !s.market.isOpen) return false;
    if (ui.filter === 'BUY' && !s.analysis.signal.includes('BUY')) return false;
    if (ui.filter === 'SELL' && !s.analysis.signal.includes('SELL')) return false;
    if (ui.filter === 'HELD' && !s.pnl.traded) return false;
    if (ui.sector !== 'ALL' && s.sector !== ui.sector) return false;
    if (q && !`${s.symbol} ${s.name} ${s.sector} ${s.exchange}`.toLowerCase().includes(q)) return false;
    return true;
  });

  rows.sort((a, b) => {
    if (ui.sort === 'pnl_desc') return b.pnl.netInr - a.pnl.netInr;
    if (ui.sort === 'pnl_asc') return a.pnl.netInr - b.pnl.netInr;
    if (ui.sort === 'chg_desc') return b.dayPct - a.dayPct;
    if (ui.sort === 'chg_asc') return a.dayPct - b.dayPct;
    if (ui.sort === 'news_desc') return b.analysis.rawSent - a.analysis.rawSent;
    return b.analysis.totalScore - a.analysis.totalScore;
  });

  document.getElementById('screenerCount').textContent = `Showing ${rows.length} of ${snap.stocks.length} stocks`;
  document.getElementById('screenerBody').innerHTML = rows.length ? rows.map(s => {
    const a = s.analysis;
    const p = s.pnl;
    const moodCls = a.rawSent >= 10 ? 'text-up' : a.rawSent <= -10 ? 'text-dn' : 'text-warn';
    const pnlCell = p.traded
      ? `<div class="mono ${p.netInr >= 0 ? 'text-up' : 'text-dn'}" style="font-weight:700;">${fmtSignedFromInr(p.netInr, ui.currency, fx, true)}</div>
         <div class="text-xs muted">${p.qtyHeld > 0 ? `${p.qtyHeld} sh` : 'Closed'} · ${p.roiPct >= 0 ? '+' : ''}${p.roiPct.toFixed(1)}%</div>`
      : `<span class="muted">—</span>`;
    return `
      <tr class="clickable" data-open-sym="${esc(s.symbol)}">
        <td>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>${esc(s.symbol)}</strong>
            <span class="pill ${marketPillClass(s.market.status)}">${s.market.isOpen ? 'OPEN' : 'CLOSED'}</span>
            ${s.barsCount > 0 ? `<span class="text-xs mono text-up">●</span>` : ''}
          </div>
          <div class="text-xs muted">${esc(s.name)} · ${esc(s.exchange)} · ${esc(s.sector)}</div>
        </td>
        <td class="right mono" style="font-weight:600;">${s.price > 0 ? fmtMoney(s.price, s.currency) : '—'}</td>
        <td class="right tnum ${s.dayPct >= 0 ? 'text-up' : 'text-dn'}" style="font-weight:600;">${s.price > 0 ? `${s.dayPct >= 0 ? '+' : ''}${s.dayPct.toFixed(2)}%` : '—'}</td>
        <td class="right tnum text-xs ${a.return3mPct >= 0 ? 'text-up' : 'text-dn'}">${s.barsCount > 0 ? `${a.return3mPct >= 0 ? '+' : ''}${a.return3mPct.toFixed(1)}%` : '—'}</td>
        <td class="right tnum">${pnlCell}</td>
        <td class="center tnum text-xs"><div><strong>${a.rsi.toFixed(0)}</strong></div><div class="muted">${esc(a.trendLabel)}</div></td>
        <td class="center mono text-xs ${moodCls}" style="font-weight:700;">${a.rawSent >= 0 ? '+' : ''}${a.rawSent}</td>
        <td class="center"><span class="pill ${sigClass(a.signal)}">${esc(a.signal)} · ${a.totalScore}</span></td>
        <td class="right tnum text-xs"><div>TP ${fmtMoney(a.targetPrice, s.currency)}</div><div class="muted">SL ${fmtMoney(a.stopPrice, s.currency)}</div></td>
        <td class="right" style="white-space:nowrap;">
          <button type="button" class="btn btn-sm btn-buy" data-qbuy="${esc(s.symbol)}">${s.market.isOpen || !snap.botState.respectMarketHours ? 'Buy' : 'Queue'}</button>
          <button type="button" class="btn btn-sm" data-open-sym="${esc(s.symbol)}">Chart</button>
        </td>
      </tr>`;
  }).join('') : `<tr><td colspan="10" class="center muted" style="padding:28px;">No stocks match this filter.</td></tr>`;
}

export function renderChart(snap, historyPayload, ui) {
  const fx = snap.fxUsdInr || 92.89;
  const sel = document.getElementById('chartSymbolSelect');
  const sigKey = snap.stocks.map(s => s.symbol).join(',');
  if (sel.dataset.sig !== sigKey) {
    sel.innerHTML = snap.stocks.map(s => `<option value="${esc(s.symbol)}">${esc(s.symbol)} — ${esc(s.name)}</option>`).join('');
    sel.dataset.sig = sigKey;
  }
  sel.value = ui.selectedSymbol;

  if (!historyPayload) {
    document.getElementById('predVerdict').innerHTML = `<span class="muted text-xs">Loading real 3-month daily OHLC history for ${esc(ui.selectedSymbol)}…</span>`;
    return;
  }

  const { stock, analysis: a, pnl } = historyPayload;
  const mp = document.getElementById('chartMktPill');
  mp.className = `pill ${marketPillClass(stock.market.status)}`;
  mp.textContent = stock.market.isOpen ? `${stock.exchange} OPEN` : `${stock.exchange} CLOSED`;
  const sp = document.getElementById('chartSigPill');
  sp.className = `pill ${sigClass(a.signal)}`;
  sp.textContent = `${a.signal} · ${a.totalScore}/100`;
  document.getElementById('chartPriceText').textContent = fmtMoney(stock.price, stock.currency);
  const ch = document.getElementById('chartChgText');
  ch.textContent = `${a.dayPct >= 0 ? '+' : ''}${a.dayPct.toFixed(2)}% today · ${stock.source}`;
  ch.className = `text-xs tnum ${a.dayPct >= 0 ? 'text-up' : 'text-dn'}`;
  document.getElementById('oscReadout').textContent = `RSI ${a.rsi.toFixed(1)} · MACD ${a.macdHist >= 0 ? '+' : ''}${a.macdHist.toFixed(2)}`;

  document.getElementById('predMeta').textContent = `Conf ${a.confidence}% · Tech ${Math.round(a.wTech * 100)}% / News ${Math.round(a.wNews * 100)}% / Macro ${Math.round(a.wMacro * 100)}%`;
  const verdictText = a.signal.includes('BUY')
    ? `Accumulate <strong>${esc(stock.symbol)}</strong> between <strong>${fmtMoney(a.entryLow, stock.currency)}–${fmtMoney(a.entryHigh, stock.currency)}</strong>. Target <strong>${fmtMoney(a.targetPrice, stock.currency)}</strong> · Stop <strong>${fmtMoney(a.stopPrice, stock.currency)}</strong>.`
    : a.signal.includes('SELL')
      ? `Caution / trim <strong>${esc(stock.symbol)}</strong> near <strong>${fmtMoney(stock.price, stock.currency)}</strong> (score ${a.totalScore}/100). Re-check support around <strong>${fmtMoney(a.entryLow * 0.96, stock.currency)}</strong>.`
      : `Neutral stance on <strong>${esc(stock.symbol)}</strong> (score ${a.totalScore}/100). Watch breakout above <strong>${fmtMoney(a.sma20 * 1.015, stock.currency)}</strong> or dip near <strong>${fmtMoney(a.entryLow, stock.currency)}</strong>.`;
  document.getElementById('predVerdict').innerHTML = `<div style="display:flex;gap:8px;align-items:center;margin-bottom:5px;flex-wrap:wrap;"><span class="pill ${sigClass(a.signal)}">${esc(a.signal)}</span><span class="text-xs muted">${esc(stock.market.countdown)} · Real ${historyPayload.bars.length} daily bars</span></div><div class="text-sm">${verdictText}</div>`;

  const setBar = (valId, barId, dtId, val, txt) => {
    document.getElementById(valId).textContent = `${val}/100`;
    const b = document.getElementById(barId);
    b.style.width = `${val}%`;
    b.style.background = val >= 60 ? 'var(--success)' : val <= 42 ? 'var(--error)' : 'var(--warning)';
    document.getElementById(dtId).textContent = txt;
  };
  setBar('scTech', 'barTech', 'dtTech', a.tech, `RSI ${a.rsi} · SMA20 ${fmtMoney(a.sma20, stock.currency)}`);
  setBar('scNews', 'barNews', 'dtNews', a.newsScore, `${a.headlineCount} live news · mood ${a.rawSent >= 0 ? '+' : ''}${a.rawSent}`);
  setBar('scMacro', 'barMacro', 'dtMacro', a.macroScore, `${stock.sector} · 3M ${a.return3mPct >= 0 ? '+' : ''}${a.return3mPct}%`);

  document.getElementById('chartNewsList').innerHTML = (a.matchedHeadlines || []).map(h => `
    <div class="inset" style="display:flex;justify-content:space-between;gap:10px;font-size:12px;">
      <div style="min-width:0;">${h.link ? `<a class="news-link" href="${esc(h.link)}" target="_blank" rel="noopener noreferrer" style="font-size:12.5px;">${esc(h.title)}</a>` : `<strong>${esc(h.title)}</strong>`}<div class="muted">${esc(h.source)} · ${esc(h.date)}</div></div>
      <span class="mono ${h.sentiment >= 0 ? 'text-up' : 'text-dn'}" style="font-weight:700;flex-shrink:0;">${h.sentiment >= 0 ? '+' : ''}${h.sentiment}</span>
    </div>`).join('') || `<div class="text-xs muted">No matched live headlines yet.</div>`;

  document.getElementById('stockPnlCard').innerHTML = pnl.traded
    ? `<div style="display:flex;justify-content:space-between;"><span>Held</span><strong>${pnl.qtyHeld} ${pnl.qtyHeld > 0 ? `@ ${fmtMoney(pnl.avgPriceLocal, stock.currency)}` : '(Closed)'}</strong></div>
       <div style="display:flex;justify-content:space-between;"><span>Unrealized</span><strong class="${pnl.unrealizedInr >= 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(pnl.unrealizedInr, ui.currency, fx)}</strong></div>
       <div style="display:flex;justify-content:space-between;"><span>Realized</span><strong class="${pnl.realizedInr >= 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(pnl.realizedInr, ui.currency, fx)}</strong></div>
       <div style="display:flex;justify-content:space-between;padding-top:4px;border-top:1px solid var(--border);"><span>Net P&amp;L</span><strong class="${pnl.netInr >= 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(pnl.netInr, ui.currency, fx)} (${pnl.roiPct >= 0 ? '+' : ''}${pnl.roiPct.toFixed(1)}%)</strong></div>`
    : `<span class="muted">No trades in <strong>${esc(stock.symbol)}</strong> yet.</span>`;

  document.getElementById('tradeCash').textContent = fmtFromInr(snap.portfolio.cashInr, ui.currency, fx);
  document.getElementById('stockMetaInfo').innerHTML = `
    <span>52W Low</span><span class="right">${fmtMoney(stock.low52, stock.currency)}</span>
    <span>52W High</span><span class="right">${fmtMoney(stock.high52, stock.currency)}</span>
    <span>Last Bar</span><span class="right">${esc(stock.lastBarDate || '—')}</span>
    <span>Source</span><span class="right text-up">${esc(stock.source)}</span>`;

  requestAnimationFrame(() => {
    drawCandlestickChart(
      document.getElementById('priceCanvas'),
      document.getElementById('oscCanvas'),
      historyPayload,
      {
        showSMA: document.getElementById('chkSMA').checked,
        showBB: document.getElementById('chkBB').checked,
        showLevels: document.getElementById('chkLevels').checked
      }
    );
  });
}

export function renderNews(snap, ui) {
  const sel = document.getElementById('newsSymbolSelect');
  const cur = sel.value || 'NIFTY';
  sel.innerHTML = `<option value="ALL">Global / All Markets</option><option value="NIFTY">India Market (NIFTY)</option>` +
    snap.stocks.map(s => `<option value="${esc(s.symbol)}">${esc(s.symbol)} — ${esc(s.name)}</option>`).join('');
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;

  const avg = snap.news.length ? snap.news.reduce((a, n) => a + (n.sentiment || 0), 0) / snap.news.length : 0;
  const mt = document.getElementById('newsMoodText');
  mt.textContent = `${snap.news.length} live headlines · Overall: ${avg >= 10 ? 'Bullish' : avg <= -10 ? 'Bearish' : 'Neutral'} (${avg >= 0 ? '+' : ''}${avg.toFixed(0)})`;
  mt.className = `text-xs ${avg >= 10 ? 'text-up' : avg <= -10 ? 'text-dn' : 'text-warn'}`;

  document.querySelectorAll('.nfilter').forEach(b => b.classList.toggle('active', b.dataset.nf === ui.newsFilter));
  const list = snap.news.filter(n => {
    if (ui.newsFilter === 'IN') return n.region === 'IN';
    if (ui.newsFilter === 'GLOBAL') return n.region === 'GLOBAL';
    if (ui.newsFilter === 'BULL') return n.sentiment >= 12;
    if (ui.newsFilter === 'BEAR') return n.sentiment <= -12;
    return true;
  });

  document.getElementById('newsFeedList').innerHTML = list.map(n => `
    <article class="news-item">
      <div style="min-width:0;">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px;" class="text-xs">
          <span class="pill pill-closed">${n.region === 'IN' ? 'India' : 'Global'}</span>
          <span class="muted">${esc(n.source)} · ${esc(n.date)}</span>
          ${(n.symbols || []).slice(0, 3).map(sy => `<span class="mono" style="color:var(--primary);">${esc(sy)}</span>`).join('')}
        </div>
        ${n.link ? `<a class="news-link" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<div class="news-link">${esc(n.title)}</div>`}
      </div>
      <div class="right tnum" style="flex-shrink:0;">
        <div class="mono ${n.sentiment >= 12 ? 'text-up' : n.sentiment <= -12 ? 'text-dn' : 'text-warn'}" style="font-weight:700;">${n.sentiment >= 0 ? '+' : ''}${n.sentiment}</div>
        <div class="text-xs muted">${esc(n.label || 'Neutral')}</div>
      </div>
    </article>`).join('') || `<div class="center muted text-xs" style="padding:24px;">No headlines match this filter.</div>`;
}

export function renderBot(snap, ui) {
  const { portfolio, botState, equityCurve, pendingOrders, botLogs, trades } = snap;
  const fx = snap.fxUsdInr || 92.89;
  const ledger = portfolio.pnlLedger || [];

  const best = ledger[0];
  const worst = ledger[ledger.length - 1];
  document.getElementById('bestCard').innerHTML = best && best.netInr >= 0
    ? `<span class="text-up">${esc(best.symbol)} ${fmtSignedFromInr(best.netInr, ui.currency, fx, true)} (${best.roiPct >= 0 ? '+' : ''}${best.roiPct.toFixed(1)}%)</span>`
    : `<span class="muted">No profit yet</span>`;
  document.getElementById('worstCard').innerHTML = worst && worst.netInr < 0
    ? `<span class="text-dn">${esc(worst.symbol)} ${fmtSignedFromInr(worst.netInr, ui.currency, fx, true)} (${worst.roiPct.toFixed(1)}%)</span>`
    : `<span class="muted">No losses yet</span>`;
  document.getElementById('splitCard').innerHTML = `<span class="${portfolio.realizedPnlInr >= 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(portfolio.realizedPnlInr, ui.currency, fx, true)}</span> / <span class="${portfolio.unrealizedPnlInr >= 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(portfolio.unrealizedPnlInr, ui.currency, fx, true)}</span> / <span class="${portfolio.totalPnlInr >= 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(portfolio.totalPnlInr, ui.currency, fx, true)}</span>`;

  const bp = document.getElementById('botStatePill');
  bp.className = `pill ${botState.running ? 'pill-live' : 'pill-closed'}`;
  bp.textContent = botState.running ? 'Running' : 'Paused';

  document.querySelectorAll('.preset-btn').forEach(b => b.classList.toggle('btn-primary', b.dataset.p === botState.preset));
  const c = botState.config;
  const bind = (i, l, v, s = '') => { document.getElementById(i).value = v; document.getElementById(l).textContent = `${v}${s}`; };
  bind('cBuy', 'lBuy', c.buyThresh);
  bind('cSell', 'lSell', c.sellThresh);
  bind('cNews', 'lNews', c.newsWeight, '%');
  bind('cMax', 'lMax', c.maxPosPct, '%');
  bind('cSL', 'lSL', c.stopLossPct, '%');
  bind('cTP', 'lTP', c.takeProfitPct, '%');
  document.getElementById('cScope').value = c.regionScope;
  document.getElementById('eqStats').textContent = `Max DD: -${portfolio.maxDrawdownPct.toFixed(2)}%`;

  document.getElementById('pnlBody').innerHTML = ledger.length ? ledger.map(p => `
    <tr>
      <td><strong>${esc(p.symbol)}</strong> <span class="text-xs muted">${esc(p.exchange)}</span></td>
      <td class="center"><span class="pill ${p.qtyHeld > 0 ? 'pill-live' : 'pill-closed'}">${p.qtyHeld > 0 ? 'OPEN' : 'CLOSED'}</span></td>
      <td class="right mono">${p.qtyHeld}</td>
      <td class="right mono">${p.qtyHeld > 0 ? fmtMoney(p.avgPriceLocal, p.currency) : '—'}</td>
      <td class="right mono">${fmtMoney(p.price, p.currency)}</td>
      <td class="right mono ${p.realizedInr === 0 ? 'muted' : p.realizedInr > 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(p.realizedInr, ui.currency, fx, true)}</td>
      <td class="right mono ${p.unrealizedInr === 0 ? 'muted' : p.unrealizedInr > 0 ? 'text-up' : 'text-dn'}">${fmtSignedFromInr(p.unrealizedInr, ui.currency, fx, true)}</td>
      <td class="right mono ${p.netInr >= 0 ? 'text-up' : 'text-dn'}" style="font-weight:700;">${fmtSignedFromInr(p.netInr, ui.currency, fx, true)}</td>
      <td class="right mono ${p.roiPct >= 0 ? 'text-up' : 'text-dn'}">${p.roiPct >= 0 ? '+' : ''}${p.roiPct.toFixed(1)}%</td>
      <td class="right">${p.qtyHeld > 0 ? `<button class="btn btn-sm btn-sell" data-sell-all="${esc(p.symbol)}">Sell All</button>` : `<span class="text-xs muted">${p.wins}W/${p.losses}L</span>`}</td>
    </tr>`).join('') : `<tr><td colspan="10" class="center muted" style="padding:24px;">No stock trades yet. Click "Execute Bot Once" or buy any stock!</td></tr>`;

  document.getElementById('queueList').innerHTML = pendingOrders.length ? pendingOrders.map(o => `
    <div class="inset" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <div><span class="pill ${o.side === 'BUY' ? 'pill-buy' : 'pill-sell'}">${esc(o.side)}</span> <strong>${esc(o.symbol)}</strong> (${o.qty} sh) <span class="muted">· ${esc(o.exchangeStatus || '')}</span></div>
      <button class="btn btn-sm" data-cancel-q="${esc(o.id)}">Cancel</button>
    </div>`).join('') : `<div class="muted text-xs" style="padding:14px 0;">No pending orders.</div>`;

  document.getElementById('botLogList').innerHTML = botLogs.map(l => {
    const cls = l.type === 'BUY' || l.type === 'PROFIT' ? 'text-up' : l.type === 'SELL' ? 'text-dn' : l.type === 'QUEUE' ? 'text-warn' : 'muted';
    return `<div class="log-row"><span class="mono subtle">${fmtShortTime(l.ts)}</span><strong class="${cls}">[${esc(l.type)}]</strong><span>${esc(l.msg)}</span></div>`;
  }).join('');

  document.getElementById('tradesBody').innerHTML = trades.length ? trades.slice(0, 40).map(t => `
    <tr>
      <td class="mono text-xs muted">${fmtShortTime(t.ts)}</td>
      <td><span class="pill ${t.side === 'BUY' ? 'pill-buy' : 'pill-sell'}">${esc(t.side)}</span></td>
      <td><strong>${esc(t.symbol)}</strong></td>
      <td class="right mono">${t.qty}</td>
      <td class="right mono">${fmtMoney(t.priceLocal, t.currency)}</td>
      <td class="text-xs muted">${esc(t.reason)}</td>
      <td class="right mono ${t.pnlInr === null ? 'muted' : t.pnlInr >= 0 ? 'text-up' : 'text-dn'}">${t.pnlInr === null ? '—' : fmtSignedFromInr(t.pnlInr, ui.currency, fx, true)}</td>
    </tr>`).join('') : `<tr><td colspan="7" class="center muted" style="padding:20px;">No trades executed yet.</td></tr>`;

  requestAnimationFrame(() => {
    drawEquityChart(document.getElementById('equityCanvas'), equityCurve, portfolio.startingCashInr, ui.currency, fx);
    drawPnlBarChart(document.getElementById('pnlBarCanvas'), ledger, ui.currency, fx);
  });
}

export function renderHost(health, snap) {
  const h = (health && health.ok) ? health : (snap.dataHealth || {});
  document.getElementById('healthBox').innerHTML = `
    <span class="muted">Live Stocks Loaded</span><span class="right text-up">${h.liveStocksLoaded ?? 0} / ${snap.stocks.length}</span>
    <span class="muted">Live Indices Loaded</span><span class="right text-up">${h.liveIndicesLoaded ?? 0} / ${snap.indices.length}</span>
    <span class="muted">Live News Headlines</span><span class="right text-up">${h.newsCount ?? snap.news.length}</span>
    <span class="muted">ECB USD/INR FX</span><span class="right">₹${(h.fxUsdInr || snap.fxUsdInr || 92.89).toFixed(2)} (${esc(h.fxDate || 'Live')})</span>
    <span class="muted">Finnhub Key Set</span><span class="right">${h.hasFinnhubKey ? 'Yes' : 'Optional (off)'}</span>
    <span class="muted">TwelveData Key Set</span><span class="right">${h.hasTwelveDataKey ? 'Yes' : 'Optional (off)'}</span>`;
}
