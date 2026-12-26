// Fast REST API client & SSE live stream subscriber

async function request(path, options = {}) {
  const headers = options.body ? { 'Content-Type': 'application/json', ...(options.headers || {}) } : { ...(options.headers || {}) };
  const r = await fetch(path, { ...options, headers });
  const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!r.ok && !data.error) data.error = `HTTP ${r.status}`;
  return data;
}

export const api = {
  snapshot: () => request('/api/snapshot'),
  refresh: () => request('/api/refresh', { method: 'POST' }),
  history: symbol => request(`/api/history/${encodeURIComponent(symbol)}`),
  news: (force = false) => request(`/api/news${force ? '?refresh=1' : ''}`),
  analyzeNews: (title, symbol) => request('/api/news/analyze', { method: 'POST', body: JSON.stringify({ title, symbol }) }),
  addStock: (symbol, sector) => request('/api/stocks', { method: 'POST', body: JSON.stringify({ symbol, sector }) }),
  trade: payload => request('/api/trade', { method: 'POST', body: JSON.stringify(payload) }),
  cancelQueue: id => request('/api/queue/cancel', { method: 'POST', body: JSON.stringify({ id }) }),
  clearQueue: () => request('/api/queue/clear', { method: 'POST' }),
  botConfig: payload => request('/api/bot/config', { method: 'POST', body: JSON.stringify(payload) }),
  botToggle: () => request('/api/bot/toggle', { method: 'POST' }),
  botStep: (practice = false) => request('/api/bot/step', { method: 'POST', body: JSON.stringify({ practice }) }),
  liquidate: () => request('/api/portfolio/liquidate', { method: 'POST' }),
  reset: startingCashInr => request('/api/portfolio/reset', { method: 'POST', body: JSON.stringify({ startingCashInr }) }),
  health: () => request('/api/health')
};

export function connectStream(onMessage, onError) {
  let es = null;
  let retryTimer = null;
  function open() {
    if (es) es.close();
    es = new EventSource('/api/stream');
    es.onmessage = ev => {
      try {
        const data = JSON.parse(ev.data);
        onMessage(data);
      } catch {}
    };
    es.onerror = () => {
      if (onError) onError();
      es.close();
      clearTimeout(retryTimer);
      retryTimer = setTimeout(open, 4000);
    };
  }
  open();
  return () => {
    clearTimeout(retryTimer);
    if (es) es.close();
  };
}
