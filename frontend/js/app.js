// ArthaPulse Frontend Controller — Theme, Currency, SSE Live Push, Interactions

import { api, connectStream } from './api.js?v=2';
import { fmtMoney, fmtFromInr, fmtClockInTz, downloadCsv } from './format.js?v=2';
import { renderIndices, renderHeaderAndKpis, renderOverview, renderChart, renderNews, renderBot, renderHost } from './views.js?v=2';

const ui = {
  theme: localStorage.getItem('ap_theme') || 'dark',
  currency: localStorage.getItem('ap_curr') || 'INR',
  tab: 'overview',
  selectedSymbol: 'ICICIBANK.NS',
  filter: 'ALL',
  sector: 'ALL',
  sort: 'score_desc',
  search: '',
  newsFilter: 'ALL'
};

let snapshot = null;
let chartPayload = null;
let healthData = null;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('show');
  void el.offsetWidth; // trigger smooth re-entry
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 3000);
}

function applyTheme(t) {
  ui.theme = t;
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('ap_theme', t);
  document.getElementById('themeDarkBtn').classList.toggle('active', t === 'dark');
  document.getElementById('themeLightBtn').classList.toggle('active', t === 'light');
  renderActiveView();
}

function applyCurrency(c) {
  ui.currency = c;
  localStorage.setItem('ap_curr', c);
  document.getElementById('currINRBtn').classList.toggle('active', c === 'INR');
  document.getElementById('currUSDBtn').classList.toggle('active', c === 'USD');
  renderAll();
}

function renderActiveView() {
  if (!snapshot) return;
  if (ui.tab === 'overview') renderOverview(snapshot, ui);
  else if (ui.tab === 'chart') renderChart(snapshot, chartPayload, ui);
  else if (ui.tab === 'news') renderNews(snapshot, ui);
  else if (ui.tab === 'bot') renderBot(snapshot, ui);
  else if (ui.tab === 'host') renderHost(healthData, snapshot);
}

function renderAll() {
  if (!snapshot) return;
  if (ui.tab === 'chart') {
    const updated = buildChartPayloadFromSnapshot(ui.selectedSymbol);
    if (updated) chartPayload = updated;
  }
  renderHeaderAndKpis(snapshot, ui);
  renderIndices(snapshot);
  renderActiveView();
  updateOrderEstimate();
}

function buildChartPayloadFromSnapshot(sym) {
  if (!snapshot || !snapshot.histories || !snapshot.histories[sym]) return null;
  const st = snapshot.stocks.find(s => s.symbol === sym);
  if (!st) return null;
  const h = snapshot.histories[sym];
  return {
    stock: st,
    bars: h.bars,
    indicators: h.indicators,
    analysis: st.analysis,
    pnl: st.pnl,
    trades: (snapshot.trades || []).filter(t => t.symbol === sym)
  };
}

async function loadChart(sym) {
  ui.selectedSymbol = sym;
  const instant = buildChartPayloadFromSnapshot(sym);
  if (instant) {
    chartPayload = instant;
    if (ui.tab === 'chart') renderChart(snapshot, chartPayload, ui);
    updateOrderEstimate();
    return;
  }
  const res = await api.history(sym);
  if (res && res.ok) {
    chartPayload = res;
    if (ui.tab === 'chart') renderChart(snapshot, chartPayload, ui);
    updateOrderEstimate();
  } else {
    toast(res?.error || `Could not load chart for ${sym}`);
  }
}

function switchTab(tab) {
  ui.tab = tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.view-panel').forEach(p => p.classList.toggle('active', p.id === `panel-${tab}`));
  if (tab === 'chart') loadChart(ui.selectedSymbol);
  if (tab === 'host') {
    healthData = snapshot ? snapshot.dataHealth : null;
    renderHost(healthData, snapshot);
  }
  renderActiveView();
}

function updateOrderEstimate() {
  if (!snapshot) return;
  const st = snapshot.stocks.find(s => s.symbol === ui.selectedSymbol);
  if (!st || st.price <= 0) return;
  const qty = Math.max(1, Math.floor(Number(document.getElementById('tradeQty').value) || 1));
  const valInr = st.currency === 'USD' ? qty * st.price * snapshot.fxUsdInr : qty * st.price;
  document.getElementById('tradeEst').textContent = `${fmtMoney(qty * st.price, st.currency)} (${fmtFromInr(valInr, ui.currency, snapshot.fxUsdInr)})`;
}

// Live 1s IST & ET clock
function tickClocks() {
  const now = new Date();
  document.getElementById('liveClocks').textContent = `IST ${fmtClockInTz(now, 'Asia/Kolkata')} · ET ${fmtClockInTz(now, 'America/New_York')}`;
}

// Event Wiring
document.getElementById('themeDarkBtn').addEventListener('click', () => applyTheme('dark'));
document.getElementById('themeLightBtn').addEventListener('click', () => applyTheme('light'));
document.getElementById('currINRBtn').addEventListener('click', () => applyCurrency('INR'));
document.getElementById('currUSDBtn').addEventListener('click', () => applyCurrency('USD'));

document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

document.getElementById('refreshAllBtn').addEventListener('click', async e => {
  e.target.disabled = true;
  e.target.textContent = 'Syncing…';
  const res = await api.refresh();
  e.target.disabled = false;
  e.target.textContent = 'Refresh Live';
  if (res && res.ok) {
    snapshot = res;
    renderAll();
    if (ui.tab === 'chart') loadChart(ui.selectedSymbol);
    toast(`Synced ${res.dataHealth.liveStocksLoaded} live stocks & ${res.news.length} news!`);
  }
});

document.getElementById('toggleBotBtn').addEventListener('click', async () => {
  const res = await api.botToggle();
  if (res && res.snapshot) {
    snapshot = res.snapshot;
    renderAll();
    toast(res.running ? 'Backend Auto-Bot started (checks every 30s)' : 'Backend Auto-Bot paused');
  }
});

document.getElementById('stepBotBtn').addEventListener('click', async () => {
  const res = await api.botStep(false);
  if (res && res.snapshot) { snapshot = res.snapshot; renderAll(); toast(`Scan complete (${res.actions} trade action(s))`); }
});

document.getElementById('practiceCycleBtn').addEventListener('click', async () => {
  const res = await api.botStep(true);
  if (res && res.snapshot) {
    snapshot = res.snapshot;
    renderAll();
    toast(`Executed bot using live prices (${res.actions} trade(s))!`);
  }
});

document.getElementById('respectHoursChk').addEventListener('change', async e => {
  const res = await api.botConfig({ respectMarketHours: e.target.checked });
  if (res && res.snapshot) { snapshot = res.snapshot; renderAll(); toast(e.target.checked ? 'Locked to real NSE/US market hours' : 'After-hours practice fills ON'); }
});

// Screener filters (debounced search for zero lag)
document.getElementById('filterBar').addEventListener('click', e => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  ui.filter = btn.dataset.filter;
  renderOverview(snapshot, ui);
});
let searchTimer = null;
document.getElementById('searchInput').addEventListener('input', e => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { ui.search = e.target.value; renderOverview(snapshot, ui); }, 100);
});
document.getElementById('sectorSelect').addEventListener('change', e => { ui.sector = e.target.value; renderOverview(snapshot, ui); });
document.getElementById('sortSelect').addEventListener('change', e => { ui.sort = e.target.value; renderOverview(snapshot, ui); });

document.getElementById('panel-overview').addEventListener('click', async e => {
  const qbuy = e.target.closest('[data-qbuy]');
  if (qbuy) {
    const sym = qbuy.dataset.qbuy;
    const st = snapshot.stocks.find(s => s.symbol === sym);
    if (!st || st.price <= 0) return;
    const unitInr = st.currency === 'USD' ? st.price * snapshot.fxUsdInr : st.price;
    const qty = Math.max(1, Math.floor(Math.min(snapshot.portfolio.cashInr, snapshot.portfolio.startingCashInr * 0.08) / unitInr));
    const res = await api.trade({ symbol: sym, side: 'BUY', qty, reason: 'Quick screener buy' });
    if (res.snapshot) { snapshot = res.snapshot; renderAll(); }
    toast(res.queued ? `${st.exchange} closed — queued BUY ${sym}` : res.ok ? `Bought ${qty} ${sym}` : res.error);
    return;
  }
  const open = e.target.closest('[data-open-sym]');
  if (open) {
    ui.selectedSymbol = open.dataset.openSym;
    switchTab('chart');
  }
});

// Chart interactions
document.getElementById('chartSymbolSelect').addEventListener('change', e => loadChart(e.target.value));
['chkSMA', 'chkBB', 'chkLevels'].forEach(id => document.getElementById(id).addEventListener('change', () => renderChart(snapshot, chartPayload, ui)));
document.getElementById('tradeQty').addEventListener('input', updateOrderEstimate);
document.querySelectorAll('.q-btn').forEach(b => b.addEventListener('click', () => { document.getElementById('tradeQty').value = b.dataset.qty; updateOrderEstimate(); }));
document.getElementById('qtyMaxBtn').addEventListener('click', () => {
  const st = snapshot.stocks.find(s => s.symbol === ui.selectedSymbol);
  if (!st || st.price <= 0) return;
  const unitInr = st.currency === 'USD' ? st.price * snapshot.fxUsdInr : st.price;
  document.getElementById('tradeQty').value = Math.max(1, Math.floor(snapshot.portfolio.cashInr / unitInr));
  updateOrderEstimate();
});

async function placeManual(side) {
  const qty = Math.max(1, Math.floor(Number(document.getElementById('tradeQty').value) || 1));
  const bypassMarketHours = document.getElementById('practiceBypassChk').checked;
  const res = await api.trade({ symbol: ui.selectedSymbol, side, qty, reason: `Manual ${side}`, bypassMarketHours });
  if (res.snapshot) { snapshot = res.snapshot; renderAll(); loadChart(ui.selectedSymbol); }
  toast(res.queued ? `Market closed — queued ${side} ${ui.selectedSymbol}` : res.ok ? `${side} ${qty} ${ui.selectedSymbol} executed!` : res.error);
}
document.getElementById('buyBtn').addEventListener('click', () => placeManual('BUY'));
document.getElementById('sellBtn').addEventListener('click', () => placeManual('SELL'));

// Chart hover tooltip
const priceCanvas = document.getElementById('priceCanvas');
const tt = document.getElementById('chartTooltip');
priceCanvas.addEventListener('mousemove', e => {
  const meta = priceCanvas._hoverMeta;
  if (!meta || !meta.bars.length) return;
  const rect = priceCanvas.getBoundingClientRect();
  const idx = Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left - meta.padL) / meta.pw)) * (meta.bars.length - 1));
  const b = meta.bars[idx];
  const r = meta.rsi[idx];
  tt.innerHTML = `<strong>${b.t}</strong><br/>O ${b.o} · H ${b.h} · L ${b.l} · C <strong>${b.c}</strong><br/>SMA20 ${meta.sma20[idx] ? meta.sma20[idx].toFixed(1) : '—'} · RSI ${r ? r.toFixed(1) : '—'}`;
  tt.classList.add('show');
});
priceCanvas.addEventListener('mouseleave', () => tt.classList.remove('show'));

// News tab
document.querySelectorAll('.nfilter').forEach(b => b.addEventListener('click', () => { ui.newsFilter = b.dataset.nf; renderNews(snapshot, ui); }));
document.getElementById('refreshNewsBtn').addEventListener('click', async () => {
  toast('Fetching latest live headlines…');
  await api.news(true);
  snapshot = await api.snapshot();
  renderAll();
  toast('News updated!');
});
document.querySelectorAll('.sample-btn').forEach(b => b.addEventListener('click', () => {
  document.getElementById('newsInput').value = b.dataset.t;
  document.getElementById('newsSymbolSelect').value = b.dataset.s;
}));
document.getElementById('injectNewsBtn').addEventListener('click', async () => {
  const title = document.getElementById('newsInput').value.trim();
  const symbol = document.getElementById('newsSymbolSelect').value;
  if (!title) { toast('Type a headline first'); return; }
  const res = await api.analyzeNews(title, symbol);
  if (res.ok) {
    document.getElementById('newsInput').value = '';
    snapshot = res.snapshot;
    renderAll();
    toast(`Scored ${res.item.sentiment >= 0 ? '+' : ''}${res.item.sentiment} (${res.item.label}) — signals updated!`);
  }
});

// Bot controls
document.querySelectorAll('.preset-btn').forEach(b => b.addEventListener('click', async () => {
  const res = await api.botConfig({ preset: b.dataset.p });
  if (res.snapshot) { snapshot = res.snapshot; renderAll(); toast(`Preset: ${b.textContent}`); }
}));
const sliderIds = [['cBuy', 'buyThresh'], ['cSell', 'sellThresh'], ['cNews', 'newsWeight'], ['cMax', 'maxPosPct'], ['cSL', 'stopLossPct'], ['cTP', 'takeProfitPct']];
let cfgTimer = null;
sliderIds.forEach(([id, key]) => {
  document.getElementById(id).addEventListener('input', e => {
    const labelMap = { cBuy: 'lBuy', cSell: 'lSell', cNews: 'lNews', cMax: 'lMax', cSL: 'lSL', cTP: 'lTP' };
    document.getElementById(labelMap[id]).textContent = `${e.target.value}${['cNews', 'cMax', 'cSL', 'cTP'].includes(id) ? '%' : ''}`;
    clearTimeout(cfgTimer);
    cfgTimer = setTimeout(async () => {
      const cfg = { ...snapshot.botState.config, [key]: Number(e.target.value) };
      const res = await api.botConfig({ config: cfg });
      if (res.snapshot) { snapshot = res.snapshot; renderAll(); }
    }, 150);
  });
});
document.getElementById('cScope').addEventListener('change', async e => {
  const cfg = { ...snapshot.botState.config, regionScope: e.target.value };
  const res = await api.botConfig({ config: cfg });
  if (res.snapshot) { snapshot = res.snapshot; renderAll(); }
});

document.getElementById('panel-bot').addEventListener('click', async e => {
  const sell = e.target.closest('[data-sell-all]');
  if (sell) {
    const sym = sell.dataset.sellAll;
    const p = snapshot.portfolio.pnlLedger.find(x => x.symbol === sym);
    if (p) {
      const res = await api.trade({ symbol: sym, side: 'SELL', qty: p.qtyHeld, reason: 'Manual close all', bypassMarketHours: true });
      if (res.snapshot) { snapshot = res.snapshot; renderAll(); toast(`Closed ${sym}`); }
    }
    return;
  }
  const cq = e.target.closest('[data-cancel-q]');
  if (cq) {
    const res = await api.cancelQueue(cq.dataset.cancelQ);
    if (res.snapshot) { snapshot = res.snapshot; renderAll(); toast('Order removed from queue'); }
  }
});
document.getElementById('clearQueueBtn').addEventListener('click', async () => {
  const res = await api.clearQueue();
  if (res.snapshot) { snapshot = res.snapshot; renderAll(); toast('Pending queue cleared'); }
});
document.getElementById('liquidateBtn').addEventListener('click', async () => {
  const res = await api.liquidate();
  if (res.snapshot) { snapshot = res.snapshot; renderAll(); toast('Closed all open positions'); }
});
document.getElementById('resetBtn').addEventListener('click', async () => {
  const amt = Number(document.getElementById('resetCashSel').value) || 1000000;
  const res = await api.reset(amt);
  if (res.snapshot) { snapshot = res.snapshot; renderAll(); toast('Virtual portfolio reset'); }
});

document.getElementById('exportPnlBtn').addEventListener('click', () => {
  const rows = (snapshot?.portfolio?.pnlLedger || []).map(p => `${p.symbol},${p.qtyHeld > 0 ? 'OPEN' : 'CLOSED'},${p.qtyHeld},${p.realizedInr},${p.unrealizedInr},${p.netInr},${p.roiPct}`);
  if (!rows.length) { toast('No P&L data yet'); return; }
  downloadCsv('arthapulse_pnl_by_stock.csv', 'Symbol,Status,Qty,RealizedINR,UnrealizedINR,NetINR,ROI_Pct\n' + rows.join('\n'));
});
document.getElementById('exportTradesBtn').addEventListener('click', () => {
  const rows = (snapshot?.trades || []).map(t => `${t.ts},${t.side},${t.symbol},${t.qty},${t.priceLocal},${t.currency},"${String(t.reason).replace(/"/g, '""')}",${t.pnlInr ?? ''}`);
  if (!rows.length) { toast('No trades yet'); return; }
  downloadCsv('arthapulse_trades.csv', 'Timestamp,Side,Symbol,Qty,Price,Currency,Reason,RealizedPnL_INR\n' + rows.join('\n'));
});

// Add Any Real Stock Modal
const addModal = document.getElementById('addModal');
document.getElementById('openAddModalBtn').addEventListener('click', () => addModal.classList.add('open'));
['closeAddBtn', 'cancelAddBtn'].forEach(id => document.getElementById(id).addEventListener('click', () => addModal.classList.remove('open')));
addModal.addEventListener('click', e => { if (e.target === addModal) addModal.classList.remove('open'); });
document.getElementById('confirmAddBtn').addEventListener('click', async () => {
  const symbol = document.getElementById('addSymInput').value.trim().toUpperCase();
  const sector = document.getElementById('addSecInput').value.trim();
  if (!symbol) { toast('Enter a valid ticker symbol'); return; }
  const btn = document.getElementById('confirmAddBtn');
  btn.disabled = true; btn.textContent = 'Fetching…';
  const res = await api.addStock(symbol, sector);
  btn.disabled = false; btn.textContent = 'Fetch & Add Stock';
  if (res.ok) {
    snapshot = res.snapshot;
    ui.selectedSymbol = res.stock.symbol;
    addModal.classList.remove('open');
    document.getElementById('addSymInput').value = '';
    document.getElementById('addSecInput').value = '';
    renderAll();
    toast(`Added real ticker ${res.stock.symbol}!`);
  } else {
    toast(res.error || 'Could not fetch stock');
  }
});

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => renderActiveView(), 120);
});

// Boot
applyTheme(ui.theme);
applyCurrency(ui.currency);
tickClocks();
setInterval(tickClocks, 1000);

api.snapshot().then(s => {
  snapshot = s;
  renderAll();
  if (s.dataHealth && s.dataHealth.liveStocksLoaded === 0) {
    setTimeout(() => api.snapshot().then(s2 => { snapshot = s2; renderAll(); }), 3500);
  }
});

connectStream(data => {
  snapshot = data;
  renderAll();
});
