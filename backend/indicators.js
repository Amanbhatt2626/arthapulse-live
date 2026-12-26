'use strict';

function calcSMA(arr, period) {
  const out = new Array(arr.length).fill(null);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
    if (i >= period) sum -= arr[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function calcEMA(arr, period) {
  if (!arr.length) return [];
  const out = new Array(arr.length).fill(null);
  const k = 2 / (period + 1);
  let ema = arr[0];
  out[0] = ema;
  for (let i = 1; i < arr.length; i++) {
    ema = arr[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcRSI(arr, period = 14) {
  const out = new Array(arr.length).fill(null);
  if (arr.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = arr[i] - arr[i - 1];
    if (d >= 0) gains += d; else losses -= d;
  }
  let avgG = gains / period;
  let avgL = losses / period;
  out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  for (let i = period + 1; i < arr.length; i++) {
    const d = arr[i] - arr[i - 1];
    avgG = (avgG * (period - 1) + (d > 0 ? d : 0)) / period;
    avgL = (avgL * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  }
  return out;
}

function calcMACD(arr) {
  if (arr.length < 2) return { macdLine: [], sigLine: [], hist: [] };
  const e12 = calcEMA(arr, 12);
  const e26 = calcEMA(arr, 26);
  const macdLine = arr.map((_, i) => e12[i] - e26[i]);
  const sigLine = calcEMA(macdLine, 9);
  const hist = macdLine.map((v, i) => v - sigLine[i]);
  return { macdLine, sigLine, hist };
}

function calcBollinger(arr, period = 20, mult = 2) {
  const sma = calcSMA(arr, period);
  const upper = new Array(arr.length).fill(null);
  const lower = new Array(arr.length).fill(null);
  for (let i = period - 1; i < arr.length; i++) {
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = arr[j] - sma[i];
      sq += diff * diff;
    }
    const sd = Math.sqrt(sq / period);
    upper[i] = sma[i] + mult * sd;
    lower[i] = sma[i] - mult * sd;
  }
  return { sma, upper, lower };
}

function computeSignal(stock, bars, headlines, config) {
  const closes = (bars || []).map(b => b.c).filter(n => Number.isFinite(n) && n > 0);
  const last = stock.price || closes[closes.length - 1] || 0;
  const prev = stock.prevClose || (closes.length > 1 ? closes[closes.length - 2] : last);
  const dayPct = prev > 0 ? ((last - prev) / prev) * 100 : 0;

  if (!closes.length) {
    return {
      last, prev, dayPct, sma20: last, sma50: last, rsi: 50, macdHist: 0,
      tech: 50, rawSent: 0, newsScore: 50, macroScore: 50, totalScore: 50,
      signal: 'HOLD', entryLow: last * 0.97, entryHigh: last * 1.01,
      targetPrice: last * 1.1, stopPrice: last * 0.94, trendLabel: 'No Data', confidence: 40,
      wTech: 0.55, wNews: 0.35, wMacro: 0.1, headlineCount: 0
    };
  }

  const sma20Arr = calcSMA(closes, Math.min(20, closes.length));
  const sma50Arr = calcSMA(closes, Math.min(50, closes.length));
  const rsiArr = calcRSI(closes, Math.min(14, Math.max(2, closes.length - 1)));
  const macd = calcMACD(closes);

  const sma20 = sma20Arr[sma20Arr.length - 1] ?? last;
  const sma50 = sma50Arr[sma50Arr.length - 1] ?? sma20;
  const rsi = rsiArr[rsiArr.length - 1] ?? 50;
  const macdHist = macd.hist[macd.hist.length - 1] ?? 0;
  const prevHist = macd.hist.length > 1 ? macd.hist[macd.hist.length - 2] : macdHist;

  // Daily volatility from real historical log-returns
  let volSum = 0;
  let volCount = 0;
  for (let i = Math.max(1, closes.length - 20); i < closes.length; i++) {
    const r = (closes[i] - closes[i - 1]) / closes[i - 1];
    volSum += r * r;
    volCount++;
  }
  const dailyVol = volCount > 0 ? Math.max(0.008, Math.min(0.06, Math.sqrt(volSum / volCount))) : 0.016;

  // Technical Score (0–100)
  let tech = 50;
  tech += last > sma20 ? 10 : -10;
  tech += sma20 > sma50 ? 9 : -9;
  tech += macdHist > 0 ? 8 : -8;
  tech += macdHist > prevHist ? 5 : -4;
  if (rsi < 32) tech += 16;
  else if (rsi < 44) tech += 6;
  else if (rsi > 74) tech -= 16;
  else if (rsi > 64) tech -= 6;
  else if (rsi >= 50 && rsi <= 62 && last > sma20) tech += 6;

  const low52 = stock.low52 || Math.min(...closes);
  const high52 = stock.high52 || Math.max(...closes);
  const pos52 = Math.max(0, Math.min(1, (last - low52) / Math.max(0.01, high52 - low52)));
  if (pos52 < 0.25 && rsi < 45) tech += 6;
  if (pos52 > 0.94 && rsi > 68) tech -= 5;
  tech = Math.max(5, Math.min(95, Math.round(tech)));

  // News Sentiment Score (from live matched headlines)
  const matched = (headlines || []).filter(h =>
    (h.symbols || []).includes(stock.symbol) ||
    (h.symbols || []).includes('ALL') ||
    (stock.region === 'IN' && (h.symbols || []).includes('NIFTY')) ||
    (h.symbols || []).includes((stock.sector || '').toUpperCase())
  );

  let rawSent = stock.customBias || 0;
  if (matched.length > 0) {
    let ws = 0;
    let tw = 0;
    for (const h of matched) {
      const w = (h.symbols || []).includes(stock.symbol) ? 3.5 : ((h.symbols || []).includes((stock.sector || '').toUpperCase()) ? 1.5 : 0.7);
      ws += (h.sentiment || 0) * w;
      tw += w;
    }
    rawSent += tw > 0 ? ws / tw : 0;
  }
  rawSent = Math.max(-100, Math.min(100, Math.round(rawSent)));
  const newsScore = Math.max(5, Math.min(95, Math.round(50 + rawSent * 0.45)));
  const macroScore = Math.max(10, Math.min(95, Math.round(50 + (stock.macro || 0) * 1.4)));

  const wNews = (config.newsWeight ?? 35) / 100;
  const wMacro = 0.10;
  const wTech = Math.max(0.25, 1 - wNews - wMacro);
  const totalScore = Math.max(1, Math.min(99, Math.round(tech * wTech + newsScore * wNews + macroScore * wMacro)));

  let signal = 'HOLD';
  if (totalScore >= config.buyThresh + 9) signal = 'STRONG BUY';
  else if (totalScore >= config.buyThresh) signal = 'BUY';
  else if (totalScore <= config.sellThresh - 9) signal = 'STRONG SELL';
  else if (totalScore <= config.sellThresh) signal = 'SELL';

  const entryLow = Number((last * (signal.includes('BUY') ? 0.985 : 0.95)).toFixed(2));
  const entryHigh = Number((last * (signal.includes('BUY') ? 1.008 : 0.975)).toFixed(2));
  const targetPrice = Number((last * (1 + Math.max((config.takeProfitPct || 12) / 100, dailyVol * 4.5))).toFixed(2));
  const stopPrice = Number((last * (1 - Math.max((config.stopLossPct || 6) / 100, dailyVol * 2.5))).toFixed(2));
  const trendLabel = last > sma20 && sma20 >= sma50 ? 'Bullish'
    : last < sma20 && sma20 <= sma50 ? 'Bearish'
    : last > sma20 ? 'Improving' : 'Sideways';
  const confidence = Math.min(94, Math.max(42, Math.round(52 + Math.abs(totalScore - 50) * 1.1)));

  // 3mo return from real chart series
  const firstClose = closes[0] || last;
  const return3mPct = firstClose > 0 ? Number((((last - firstClose) / firstClose) * 100).toFixed(2)) : 0;

  return {
    last, prev, dayPct, return3mPct, dailyVol,
    sma20: Number(sma20.toFixed(2)),
    sma50: Number(sma50.toFixed(2)),
    rsi: Number(rsi.toFixed(1)),
    macdHist: Number(macdHist.toFixed(2)),
    low52: Number(low52.toFixed(2)),
    high52: Number(high52.toFixed(2)),
    tech, rawSent, newsScore, macroScore, totalScore,
    signal, entryLow, entryHigh, targetPrice, stopPrice,
    trendLabel, confidence, wTech, wNews, wMacro,
    headlineCount: matched.length,
    matchedHeadlines: matched.slice(0, 5)
  };
}

module.exports = { calcSMA, calcEMA, calcRSI, calcMACD, calcBollinger, computeSignal };
