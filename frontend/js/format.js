// Shared formatting & safe HTML utilities

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtMoney(amount, currency = 'INR', compact = false) {
  const n = Number(amount) || 0;
  const sym = currency === 'USD' ? '$' : '₹';
  const locale = currency === 'USD' ? 'en-US' : 'en-IN';
  if (compact && Math.abs(n) >= 100000) {
    if (currency === 'INR') {
      return Math.abs(n) >= 1e7
        ? `${sym}${(n / 1e7).toFixed(2)} Cr`
        : `${sym}${(n / 1e5).toFixed(2)} L`;
    }
    return `${sym}${(n / 1e3).toFixed(1)}k`;
  }
  return `${sym}${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtFromInr(amtInr, displayCurrency, fx, compact = false) {
  const val = displayCurrency === 'USD' ? amtInr / (fx || 92.89) : amtInr;
  return fmtMoney(val, displayCurrency, compact);
}

export function fmtSignedFromInr(amtInr, displayCurrency, fx, compact = false) {
  const sign = amtInr >= 0 ? '+' : '';
  return `${sign}${fmtFromInr(amtInr, displayCurrency, fx, compact)}`;
}

export function sigClass(signal) {
  if (signal === 'STRONG BUY') return 'pill-sbuy';
  if (signal === 'BUY') return 'pill-buy';
  if (signal === 'STRONG SELL') return 'pill-ssell';
  if (signal === 'SELL') return 'pill-sell';
  return 'pill-hold';
}

export function marketPillClass(status) {
  if (status === 'OPEN') return 'pill-live';
  if (status === 'PRE') return 'pill-pre';
  return 'pill-closed';
}

export function fmtClockInTz(date, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(date);
}

export function fmtShortTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function downloadCsv(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
