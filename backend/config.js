'use strict';

// Official Dec 2026 & 2027 Exchange Holidays (YYYY-MM-DD in exchange local timezone)
const NSE_HOLIDAYS = new Set([
  '2026-12-25',
  '2027-01-26', '2027-03-10', '2027-03-22', '2027-03-26',
  '2027-04-14', '2027-04-15', '2027-04-19', '2027-05-17',
  '2027-06-16', '2027-10-29'
]);

const US_HOLIDAYS = new Set([
  '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26',
  '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06',
  '2027-11-25', '2027-12-24'
]);

const US_EARLY_CLOSE = new Set(['2027-11-26']); // 1:00 PM ET

const DEFAULT_INDICES = [
  { id: 'NIFTY50', symbol: '^NSEI', name: 'NIFTY 50', region: 'IN', value: 25280.40, changePct: -0.96 },
  { id: 'SENSEX', symbol: '^BSESN', name: 'SENSEX', region: 'IN', value: 82141.19, changePct: -0.95 },
  { id: 'BANKNIFTY', symbol: '^NSEBANK', name: 'BANK NIFTY', region: 'IN', value: 62977.10, changePct: -0.02 },
  { id: 'SPX', symbol: '^GSPC', name: 'S&P 500', region: 'GLOBAL', value: 7430.93, changePct: 0.71 },
  { id: 'NASDAQ', symbol: '^IXIC', name: 'NASDAQ', region: 'GLOBAL', value: 25028.96, changePct: 1.20 },
  { id: 'DOW', symbol: '^DJI', name: 'DOW 30', region: 'GLOBAL', value: 50539.15, changePct: 0.86 },
  { id: 'NIKKEI', symbol: '^N225', name: 'NIKKEI 225', region: 'GLOBAL', value: 60615.39, changePct: 0.70 },
  { id: 'HSI', symbol: '^HSI', name: 'HANG SENG', region: 'GLOBAL', value: 22697.41, changePct: 0.46 },
  { id: 'GOLD', symbol: 'GC=F', name: 'GOLD $/oz', region: 'GLOBAL', value: 3643.28, changePct: 0.62 },
  { id: 'BRENT', symbol: 'BZ=F', name: 'BRENT $/bbl', region: 'GLOBAL', value: 91.45, changePct: 0.40 }
];

const DEFAULT_STOCKS = [
  // India NSE Large-Caps
  { symbol: 'RELIANCE.NS', name: 'Reliance Industries', region: 'IN', exchange: 'NSE', sector: 'Energy', currency: 'INR', macro: -2, keywords: ['reliance', 'ril', 'jio'] },
  { symbol: 'TCS.NS', name: 'Tata Consultancy Svcs', region: 'IN', exchange: 'NSE', sector: 'IT', currency: 'INR', macro: -10, keywords: ['tcs', 'tata consultancy'] },
  { symbol: 'INFY.NS', name: 'Infosys Ltd', region: 'IN', exchange: 'NSE', sector: 'IT', currency: 'INR', macro: -8, keywords: ['infosys', 'infy'] },
  { symbol: 'HDFCBANK.NS', name: 'HDFC Bank', region: 'IN', exchange: 'NSE', sector: 'Banking', currency: 'INR', macro: 8, keywords: ['hdfc bank', 'hdfcbank'] },
  { symbol: 'ICICIBANK.NS', name: 'ICICI Bank', region: 'IN', exchange: 'NSE', sector: 'Banking', currency: 'INR', macro: 16, keywords: ['icici bank', 'icicibank'] },
  { symbol: 'SBIN.NS', name: 'State Bank of India', region: 'IN', exchange: 'NSE', sector: 'Banking', currency: 'INR', macro: 12, keywords: ['sbi', 'state bank of india'] },
  { symbol: 'KOTAKBANK.NS', name: 'Kotak Mahindra Bank', region: 'IN', exchange: 'NSE', sector: 'Banking', currency: 'INR', macro: 8, keywords: ['kotak'] },
  { symbol: 'BHARTIARTL.NS', name: 'Bharti Airtel', region: 'IN', exchange: 'NSE', sector: 'Telecom', currency: 'INR', macro: 15, keywords: ['airtel', 'bharti'] },
  { symbol: 'LT.NS', name: 'Larsen & Toubro', region: 'IN', exchange: 'NSE', sector: 'Infra', currency: 'INR', macro: 14, keywords: ['l&t', 'larsen'] },
  { symbol: 'ITC.NS', name: 'ITC Ltd', region: 'IN', exchange: 'NSE', sector: 'FMCG', currency: 'INR', macro: -8, keywords: ['itc'] },
  { symbol: 'SUNPHARMA.NS', name: 'Sun Pharma', region: 'IN', exchange: 'NSE', sector: 'Pharma', currency: 'INR', macro: 14, keywords: ['sun pharma', 'sunpharma'] },
  { symbol: 'MARUTI.NS', name: 'Maruti Suzuki', region: 'IN', exchange: 'NSE', sector: 'Auto', currency: 'INR', macro: 4, keywords: ['maruti'] },
  { symbol: 'HCLTECH.NS', name: 'HCL Technologies', region: 'IN', exchange: 'NSE', sector: 'IT', currency: 'INR', macro: -9, keywords: ['hcltech', 'hcl tech'] },
  { symbol: 'WIPRO.NS', name: 'Wipro Ltd', region: 'IN', exchange: 'NSE', sector: 'IT', currency: 'INR', macro: -12, keywords: ['wipro'] },
  { symbol: 'BAJFINANCE.NS', name: 'Bajaj Finance', region: 'IN', exchange: 'NSE', sector: 'Finance', currency: 'INR', macro: 7, keywords: ['bajaj finance'] },
  { symbol: 'TATASTEEL.NS', name: 'Tata Steel', region: 'IN', exchange: 'NSE', sector: 'Metals', currency: 'INR', macro: 2, keywords: ['tata steel'] },
  { symbol: 'M&M.NS', name: 'Mahindra & Mahindra', region: 'IN', exchange: 'NSE', sector: 'Auto', currency: 'INR', macro: 12, keywords: ['mahindra', 'm&m'] },
  { symbol: 'HINDUNILVR.NS', name: 'Hindustan Unilever', region: 'IN', exchange: 'NSE', sector: 'FMCG', currency: 'INR', macro: -6, keywords: ['hul', 'unilever'] },
  { symbol: 'ULTRACEMCO.NS', name: 'UltraTech Cement', region: 'IN', exchange: 'NSE', sector: 'Materials', currency: 'INR', macro: 8, keywords: ['ultratech'] },
  { symbol: 'NTPC.NS', name: 'NTPC Ltd', region: 'IN', exchange: 'NSE', sector: 'Power', currency: 'INR', macro: 10, keywords: ['ntpc'] },

  // Global / US / Europe / Taiwan Equities
  { symbol: 'AAPL', name: 'Apple Inc.', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Tech', currency: 'USD', macro: 16, keywords: ['apple', 'aapl', 'iphone'] },
  { symbol: 'MSFT', name: 'Microsoft Corp.', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Tech', currency: 'USD', macro: 8, keywords: ['microsoft', 'msft', 'azure'] },
  { symbol: 'NVDA', name: 'Nvidia Corp.', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Semis', currency: 'USD', macro: 6, keywords: ['nvidia', 'nvda'] },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Tech', currency: 'USD', macro: 7, keywords: ['alphabet', 'google', 'googl'] },
  { symbol: 'AMZN', name: 'Amazon.com', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Cloud/Retail', currency: 'USD', macro: 16, keywords: ['amazon', 'amzn', 'aws'] },
  { symbol: 'META', name: 'Meta Platforms', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Tech', currency: 'USD', macro: 14, keywords: ['meta', 'facebook', 'instagram'] },
  { symbol: 'TSLA', name: 'Tesla Inc.', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Auto/EV', currency: 'USD', macro: -6, keywords: ['tesla', 'tsla', 'cybercab'] },
  { symbol: 'AVGO', name: 'Broadcom Inc.', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Semis', currency: 'USD', macro: 18, keywords: ['broadcom', 'avgo'] },
  { symbol: 'AMD', name: 'AMD Inc.', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Semis', currency: 'USD', macro: 20, keywords: ['amd', 'advanced micro'] },
  { symbol: 'TSM', name: 'TSMC (ADR)', region: 'GLOBAL', exchange: 'NYSE', sector: 'Semis', currency: 'USD', macro: 14, keywords: ['tsmc', 'tsm', 'taiwan semiconductor'] },
  { symbol: 'ASML', name: 'ASML Holding (EU)', region: 'GLOBAL', exchange: 'NASDAQ', sector: 'Semis', currency: 'USD', macro: 10, keywords: ['asml'] }
];

const STRATEGY_PRESETS = {
  conservative: { name: 'Safe', buyThresh: 70, sellThresh: 44, newsWeight: 30, maxPosPct: 10, stopLossPct: 4, takeProfitPct: 9 },
  balanced:     { name: 'Balanced', buyThresh: 62, sellThresh: 40, newsWeight: 35, maxPosPct: 15, stopLossPct: 6, takeProfitPct: 12 },
  aggressive:   { name: 'Aggressive', buyThresh: 56, sellThresh: 35, newsWeight: 45, maxPosPct: 22, stopLossPct: 9, takeProfitPct: 18 }
};

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

module.exports = {
  NSE_HOLIDAYS,
  US_HOLIDAYS,
  US_EARLY_CLOSE,
  DEFAULT_INDICES,
  DEFAULT_STOCKS,
  STRATEGY_PRESETS,
  USER_AGENT,
  DEFAULT_FX_USD_INR: 92.89
};
