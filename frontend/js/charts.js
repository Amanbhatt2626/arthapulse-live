// HiDPI <canvas> Charts using requestAnimationFrame for smooth zero-lag rendering

import { fmtMoney } from './format.js';

function palette() {
  const cs = getComputedStyle(document.documentElement);
  const g = (k, fb) => (cs.getPropertyValue(k) || '').trim() || fb;
  return {
    fg: g('--fg', '#eef3fb'),
    muted: g('--fg-muted', '#8ea0bb'),
    grid: g('--chart-grid', 'rgba(148,163,184,0.12)'),
    border: g('--border', '#202e47'),
    primary: g('--primary', '#22d3ee'),
    success: g('--success', '#10b981'),
    warning: g('--warning', '#f59e0b'),
    error: g('--error', '#f43f5e')
  };
}

function setupCanvas(canvas) {
  if (!canvas || canvas.offsetParent === null) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(260, Math.floor(rect.width));
  const h = Math.max(80, Math.floor(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function drawCandlestickChart(priceCanvas, oscCanvas, payload, opts) {
  if (!payload || !payload.bars || !payload.bars.length) return;
  const pSetup = setupCanvas(priceCanvas);
  if (!pSetup) return;
  const { ctx, w, h } = pSetup;
  const c = palette();
  const { bars, indicators, analysis, pnl, trades } = payload;
  const { sma20, sma50, bbUpper, bbLower, rsi } = indicators;

  let minP = Infinity;
  let maxP = -Infinity;
  bars.forEach((b, i) => {
    if (b.l < minP) minP = b.l;
    if (b.h > maxP) maxP = b.h;
    if (opts.showBB && bbLower[i] !== null) {
      minP = Math.min(minP, bbLower[i]);
      maxP = Math.max(maxP, bbUpper[i]);
    }
  });
  if (opts.showLevels) {
    minP = Math.min(minP, analysis.stopPrice);
    maxP = Math.max(maxP, analysis.targetPrice);
  }
  if (pnl && pnl.qtyHeld > 0) {
    minP = Math.min(minP, pnl.avgPriceLocal);
    maxP = Math.max(maxP, pnl.avgPriceLocal);
  }
  const padP = (maxP - minP) * 0.08 || maxP * 0.03;
  minP -= padP;
  maxP += padP;

  const padL = 8, padR = 68, padT = 14, padB = 22;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const xAt = i => padL + (i / Math.max(1, bars.length - 1)) * pw;
  const yAt = p => padT + ((maxP - p) / (maxP - minP)) * ph;

  // Grid + right price axis
  ctx.strokeStyle = c.grid;
  ctx.fillStyle = c.muted;
  ctx.font = '12px ui-monospace, monospace';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const y = padT + (g / 4) * ph;
    const pVal = maxP - (g / 4) * (maxP - minP);
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    ctx.fillText(pVal.toFixed(pVal >= 1000 ? 0 : 1), w - padR + 6, y + 4);
  }

  // Bollinger Fill
  if (opts.showBB) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < bars.length; i++) {
      if (bbUpper[i] === null) continue;
      if (!started) { ctx.moveTo(xAt(i), yAt(bbUpper[i])); started = true; }
      else ctx.lineTo(xAt(i), yAt(bbUpper[i]));
    }
    for (let i = bars.length - 1; i >= 0; i--) {
      if (bbLower[i] !== null) ctx.lineTo(xAt(i), yAt(bbLower[i]));
    }
    if (started) {
      ctx.closePath();
      ctx.fillStyle = c.primary;
      ctx.globalAlpha = 0.08;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // Horizontal levels
  const hLine = (val, color, label, dash = [5, 4]) => {
    const y = yAt(val);
    ctx.save();
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = color;
    ctx.font = '12px sans-serif';
    ctx.fillText(label, padL + 4, Math.max(12, y - 4));
  };
  if (opts.showLevels) {
    hLine(analysis.targetPrice, c.success, `Target ${analysis.targetPrice.toFixed(1)}`);
    hLine(analysis.stopPrice, c.error, `Stop ${analysis.stopPrice.toFixed(1)}`);
  }
  if (pnl && pnl.qtyHeld > 0) {
    hLine(pnl.avgPriceLocal, c.primary, `Avg Buy ${pnl.avgPriceLocal.toFixed(1)}`, [2, 2]);
  }

  // Candlesticks
  const cw = Math.max(2, Math.min(9, (pw / bars.length) * 0.62));
  bars.forEach((b, i) => {
    const x = xAt(i);
    const col = b.c >= b.o ? c.success : c.error;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, yAt(b.h)); ctx.lineTo(x, yAt(b.l)); ctx.stroke();
    const yO = yAt(b.o), yC = yAt(b.c);
    ctx.fillRect(x - cw / 2, Math.min(yO, yC), cw, Math.max(1.5, Math.abs(yC - yO)));
  });

  // SMAs
  if (opts.showSMA) {
    const drawLn = (arr, col, dash) => {
      ctx.save();
      if (dash) ctx.setLineDash([3, 3]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      let st = false;
      arr.forEach((v, i) => {
        if (v === null) return;
        if (!st) { ctx.moveTo(xAt(i), yAt(v)); st = true; }
        else ctx.lineTo(xAt(i), yAt(v));
      });
      ctx.stroke();
      ctx.restore();
    };
    drawLn(sma20, c.primary, false);
    drawLn(sma50, c.warning, true);
  }

  // Trade markers matched by YYYY-MM-DD date
  if (Array.isArray(trades)) {
    trades.forEach(tr => {
      const d = (tr.ts || '').slice(0, 10);
      const idx = bars.findIndex(b => b.t === d);
      if (idx < 0) return;
      const x = xAt(idx);
      const y = tr.side === 'BUY' ? yAt(bars[idx].l) + 12 : yAt(bars[idx].h) - 10;
      ctx.fillStyle = tr.side === 'BUY' ? c.success : c.error;
      ctx.beginPath();
      if (tr.side === 'BUY') { ctx.moveTo(x, y - 7); ctx.lineTo(x - 5, y + 2); ctx.lineTo(x + 5, y + 2); }
      else { ctx.moveTo(x, y + 7); ctx.lineTo(x - 5, y - 2); ctx.lineTo(x + 5, y - 2); }
      ctx.closePath();
      ctx.fill();
    });
  }

  // Bottom date labels
  ctx.fillStyle = c.muted;
  ctx.font = '12px sans-serif';
  ctx.fillText(bars[0].t, padL, h - 5);
  ctx.fillText(bars[bars.length - 1].t, Math.max(padL + 90, w - padR - 74), h - 5);

  priceCanvas._hoverMeta = { bars, sma20, rsi, padL, pw, curr: payload.stock.currency };

  // RSI Oscillator sub-chart
  const oSetup = setupCanvas(oscCanvas);
  if (!oSetup) return;
  const { ctx: octx, w: ow, h: oh } = oSetup;
  const opadT = 10, opadB = 12, oph = oh - opadT - opadB;
  const oyAt = v => opadT + ((100 - v) / 100) * oph;
  const oxAt = i => padL + (i / Math.max(1, rsi.length - 1)) * (ow - padL - padR);

  octx.fillStyle = c.primary;
  octx.globalAlpha = 0.06;
  octx.fillRect(padL, oyAt(70), ow - padL - padR, oyAt(30) - oyAt(70));
  octx.globalAlpha = 0.8;
  [30, 50, 70].forEach(lvl => {
    const y = oyAt(lvl);
    octx.strokeStyle = lvl === 70 ? c.error : lvl === 30 ? c.success : c.border;
    octx.beginPath(); octx.moveTo(padL, y); octx.lineTo(ow - padR, y); octx.stroke();
    octx.fillStyle = c.muted;
    octx.font = '12px ui-monospace, monospace';
    octx.fillText(String(lvl), ow - padR + 6, y + 4);
  });
  octx.globalAlpha = 1;
  octx.strokeStyle = c.primary;
  octx.lineWidth = 1.8;
  octx.beginPath();
  let os = false;
  rsi.forEach((v, i) => {
    if (v === null) return;
    if (!os) { octx.moveTo(oxAt(i), oyAt(v)); os = true; }
    else octx.lineTo(oxAt(i), oyAt(v));
  });
  octx.stroke();
}

export function drawEquityChart(canvas, curve, startingCashInr, displayCurrency, fx) {
  const s = setupCanvas(canvas);
  if (!s || !curve || !curve.length) return;
  const { ctx, w, h } = s;
  const c = palette();

  const conv = v => displayCurrency === 'USD' ? v / fx : v;
  const vals = curve.map(p => conv(p.valueInr));
  const base = conv(startingCashInr);
  let minV = Math.min(base, ...vals);
  let maxV = Math.max(base, ...vals);
  const pad = (maxV - minV) * 0.14 || base * 0.02;
  minV -= pad; maxV += pad;

  const padL = 8, padR = 76, padT = 12, padB = 18;
  const pw = w - padL - padR, ph = h - padT - padB;
  const xAt = i => padL + (i / Math.max(1, curve.length - 1)) * pw;
  const yAt = v => padT + ((maxV - v) / (maxV - minV)) * ph;

  ctx.strokeStyle = c.grid; ctx.fillStyle = c.muted; ctx.font = '12px ui-monospace, monospace';
  for (let g = 0; g <= 3; g++) {
    const y = padT + (g / 3) * ph;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    ctx.fillText(fmtMoney(maxV - (g / 3) * (maxV - minV), displayCurrency, true), w - padR + 6, y + 4);
  }
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = c.muted;
  ctx.beginPath(); ctx.moveTo(padL, yAt(base)); ctx.lineTo(w - padR, yAt(base)); ctx.stroke();
  ctx.restore();

  const lineCol = vals[vals.length - 1] >= base ? c.success : c.error;
  ctx.beginPath();
  vals.forEach((v, i) => i === 0 ? ctx.moveTo(xAt(i), yAt(v)) : ctx.lineTo(xAt(i), yAt(v)));
  ctx.lineTo(xAt(vals.length - 1), h - padB);
  ctx.lineTo(xAt(0), h - padB);
  ctx.closePath();
  ctx.fillStyle = lineCol;
  ctx.globalAlpha = 0.13;
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.beginPath();
  ctx.strokeStyle = lineCol;
  ctx.lineWidth = 2.2;
  vals.forEach((v, i) => i === 0 ? ctx.moveTo(xAt(i), yAt(v)) : ctx.lineTo(xAt(i), yAt(v)));
  ctx.stroke();
}

export function drawPnlBarChart(canvas, ledger, displayCurrency, fx) {
  const s = setupCanvas(canvas);
  if (!s) return;
  const { ctx, w, h } = s;
  const c = palette();
  const top = (ledger || []).slice(0, 12);
  if (!top.length) {
    ctx.fillStyle = c.muted;
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Trade stocks or click "Execute Bot Once" to visualize Profit & Loss per stock', w / 2, h / 2);
    return;
  }

  const vals = top.map(p => displayCurrency === 'USD' ? p.netInr / fx : p.netInr);
  const maxAbs = Math.max(...vals.map(v => Math.abs(v)), 100);
  const padL = 12, padR = 12, padT = 22, padB = 34;
  const pw = w - padL - padR, ph = h - padT - padB;
  const zeroY = padT + ph / 2;

  ctx.strokeStyle = c.border;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padL, zeroY); ctx.lineTo(w - padR, zeroY); ctx.stroke();

  const slot = pw / top.length;
  const bw = Math.max(12, Math.min(46, slot * 0.62));
  top.forEach((p, i) => {
    const v = vals[i];
    const barH = (Math.abs(v) / maxAbs) * (ph / 2 - 4);
    const cx = padL + i * slot + slot / 2;
    const y = v >= 0 ? zeroY - barH : zeroY;
    ctx.fillStyle = v >= 0 ? c.success : c.error;
    ctx.fillRect(cx - bw / 2, y, bw, Math.max(2, barH));

    ctx.fillStyle = c.fg;
    ctx.font = '12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(p.symbol.replace('.NS', '').slice(0, 7), cx, h - 10);
    ctx.fillStyle = v >= 0 ? c.success : c.error;
    const lbl = `${v >= 0 ? '+' : ''}${Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k' : v.toFixed(0)}`;
    ctx.fillText(lbl, cx, v >= 0 ? Math.max(12, y - 4) : Math.min(h - 24, y + barH + 12));
  });
}
