'use strict';

const { USER_AGENT } = require('./config');

const POS_WORDS = [
  'surge', 'surges', 'rally', 'rallies', 'climb', 'climbs', 'gain', 'gains', 'beat', 'beats', 'record',
  'raises', 'upgrade', 'upgraded', 'strong', 'bullish', 'soar', 'soars', 'jump', 'jumps', 'top', 'tops',
  'leads', 'lead', 'resilience', 'resilient', 'truce', 'buy', 'buying', 'insider', 'growth', 'profit',
  'dividend', 'partnership', 'win', 'wins', 'rebound', 'boom', 'optimism', 'outperform', 'positive',
  'high', 'highs', 'expand', 'recover', 'recovery', 'deal', 'jv', 'strength', 'support', 'returns', 'rise', 'rises'
];

const NEG_WORDS = [
  'fall', 'falls', 'drop', 'drops', 'slump', 'slumps', 'tumble', 'tumbles', 'weak', 'warning', 'cut', 'cuts',
  'downgrade', 'downgraded', 'turmoil', 'outflow', 'outflows', 'selling', 'sell', 'fear', 'fears', 'risk',
  'risks', 'curb', 'curbs', 'hike', 'cautious', 'drag', 'decline', 'declining', 'pressure', 'loss', 'losses',
  'miss', 'bearish', 'crash', 'shock', 'debt', 'lawsuit', 'down', 'negative', 'uncertain', 'uncertainty',
  'volatile', 'volatility', 'inflation', 'layoff', 'recall', 'delay', 'fine', 'slip', 'slips', 'bleed'
];

function analyzeSentiment(text) {
  const lower = String(text || '').toLowerCase();
  const tokens = lower.replace(/[^a-z0-9$\s]/g, ' ').split(/\s+/).filter(Boolean);
  let hits = 0;
  let raw = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : '';
    const negated = prev === 'not' || prev === 'no' || prev === 'never' || prev === 'despite';
    if (POS_WORDS.includes(tok)) {
      raw += negated ? -10 : 14;
      hits++;
    } else if (NEG_WORDS.includes(tok)) {
      raw += negated ? 8 : -14;
      hits++;
    }
  }
  if (/strong buy|record profit|beats estimate|massive rally|all-time high/.test(lower)) raw += 18;
  if (/rate hike|export curb|supply cut|oil surge|past \$100|margin cut|profit booking|crash|bear market/.test(lower)) raw -= 22;
  const score = Math.max(-92, Math.min(92, Math.round(raw)));
  return { score, hits, label: score >= 12 ? 'Bullish' : score <= -12 ? 'Bearish' : 'Neutral' };
}

function decodeXml(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .trim();
}

function tagSymbols(title, region, universe) {
  const lower = title.toLowerCase();
  const tags = new Set();
  for (const s of universe) {
    const short = s.symbol.replace('.NS', '').replace('.BO', '').toLowerCase();
    const kws = [short, ...(s.keywords || [])];
    if (kws.some(k => k.length >= 3 && new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower))) {
      tags.add(s.symbol);
    }
  }
  if (/nifty|sensex|nse|bse|dalal street|rbi/.test(lower)) tags.add('NIFTY');
  if (/fed|fomc|s&p 500|nasdaq|wall street|crude|oil|inflation/.test(lower)) tags.add('ALL');
  if (/it sector|software|infosys|tcs|wipro/.test(lower)) tags.add('IT');
  if (/bank|hdfc|icici|sbi/.test(lower)) tags.add('BANKING');
  if (/chip|semiconductor|ai |nvidia|amd|broadcom|tsmc|asml/.test(lower)) tags.add('SEMIS');
  if (tags.size === 0) tags.add(region === 'IN' ? 'NIFTY' : 'ALL');
  return [...tags];
}

function parseRss(xml, region, universe, limit = 10) {
  const items = [];
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  for (const block of blocks.slice(0, limit)) {
    const rawTitle = decodeXml((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
    const link = decodeXml((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
    const pubDate = decodeXml((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]);
    const source = decodeXml((block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]) || 'News';
    if (!rawTitle) continue;
    const title = rawTitle.replace(/\s+-\s+[^-]+$/, '').trim();
    const sent = analyzeSentiment(title);
    const ts = pubDate ? Date.parse(pubDate) : Date.now();
    items.push({
      id: `rss_${Buffer.from(title).toString('base64').slice(0, 12)}`,
      title,
      link,
      source,
      region,
      ts: Number.isFinite(ts) ? ts : Date.now(),
      date: pubDate ? new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Live',
      sentiment: sent.score,
      label: sent.label,
      symbols: tagSymbols(title, region, universe)
    });
  }
  return items;
}

async function fetchText(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 7000);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': USER_AGENT } });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

class NewsEngine {
  constructor() {
    this.cache = [];
    this.customNews = [];
    this.lastFetch = 0;
    this.fetching = null;
    this.ttlMs = 5 * 60 * 1000;
  }

  addCustom(title, targetSymbol, region) {
    const sent = analyzeSentiment(title);
    const item = {
      id: `custom_${Date.now()}`,
      title: title.trim(),
      link: '',
      source: 'Custom Input',
      region: region || (targetSymbol.endsWith('.NS') || targetSymbol === 'NIFTY' ? 'IN' : 'GLOBAL'),
      ts: Date.now(),
      date: 'Just now',
      sentiment: sent.score,
      label: sent.label,
      symbols: [targetSymbol]
    };
    this.customNews.unshift(item);
    if (this.customNews.length > 20) this.customNews.length = 20;
    return item;
  }

  getAll() {
    return [...this.customNews, ...this.cache];
  }

  async refresh(universe, force = false) {
    if (!force && this.cache.length > 0 && Date.now() - this.lastFetch < this.ttlMs) {
      return this.getAll();
    }
    if (this.fetching) return this.fetching;

    this.fetching = (async () => {
      const feeds = [
        { url: 'https://news.google.com/rss/search?q=Nifty+Sensex+NSE+India+stock+market&hl=en-IN&gl=IN&ceid=IN:en', region: 'IN', limit: 12 },
        { url: 'https://news.google.com/rss/search?q=Reliance+TCS+Infosys+HDFC+Bank+ICICI+share+price&hl=en-IN&gl=IN&ceid=IN:en', region: 'IN', limit: 10 },
        { url: 'https://news.google.com/rss/search?q=US+stock+market+S%26P+500+Nasdaq+Nvidia+Apple+AMD&hl=en-US&gl=US&ceid=US:en', region: 'GLOBAL', limit: 12 },
        { url: 'https://news.google.com/rss/search?q=Microsoft+Alphabet+Amazon+Meta+Tesla+ASML+TSMC+stock&hl=en-US&gl=US&ceid=US:en', region: 'GLOBAL', limit: 10 }
      ];

      const results = await Promise.allSettled(feeds.map(f => fetchText(f.url)));
      const merged = [];
      const seen = new Set();

      results.forEach((res, idx) => {
        if (res.status !== 'fulfilled' || !res.value) return;
        const parsed = parseRss(res.value, feeds[idx].region, universe, feeds[idx].limit);
        for (const item of parsed) {
          const key = item.title.toLowerCase().slice(0, 52);
          if (!seen.has(key)) {
            seen.add(key);
            merged.push(item);
          }
        }
      });

      // Optional Finnhub live general news when FINNHUB_KEY is configured
      const fhKey = process.env.FINNHUB_KEY || '';
      if (fhKey) {
        const txt = await fetchText(`https://finnhub.io/api/v1/news?category=general&token=${encodeURIComponent(fhKey)}`);
        if (txt) {
          try {
            const arr = JSON.parse(txt);
            for (const n of arr.slice(0, 8)) {
              const title = String(n.headline || '').trim();
              const key = title.toLowerCase().slice(0, 52);
              if (!title || seen.has(key)) continue;
              seen.add(key);
              const sent = analyzeSentiment(title);
              merged.push({
                id: `fh_${n.id}`,
                title,
                link: n.url || '',
                source: n.source || 'Finnhub',
                region: 'GLOBAL',
                ts: (n.datetime || Math.floor(Date.now() / 1000)) * 1000,
                date: new Date((n.datetime || Date.now() / 1000) * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
                sentiment: sent.score,
                label: sent.label,
                symbols: tagSymbols(title, 'GLOBAL', universe)
              });
            }
          } catch {}
        }
      }

      if (merged.length > 0) {
        merged.sort((a, b) => b.ts - a.ts);
        this.cache = merged.slice(0, 48);
        this.lastFetch = Date.now();
      }
      this.fetching = null;
      return this.getAll();
    })();

    return this.fetching;
  }
}

module.exports = { NewsEngine, analyzeSentiment };
