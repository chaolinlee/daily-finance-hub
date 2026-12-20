// Live financial market data fetcher via Yahoo Finance v8 Chart API (no API key needed)

const USER_AGENT = 'Mozilla/5.0';

const YAHOO_HOSTS = [
  'https://query1.finance.yahoo.com',
  'https://query2.finance.yahoo.com',
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTickerChart(symbol, range = '5d', interval = '1d') {
  const encoded = encodeURIComponent(symbol);
  let lastError = null;

  for (const host of YAHOO_HOSTS) {
    const url = `${host}/v8/finance/chart/${encoded}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=false`;
    try {
      const json = await fetchJsonWithTimeout(url, 8000);
      const result = json?.chart?.result?.[0];
      if (!result || !result.meta) {
        throw new Error(json?.chart?.error?.description || 'Empty chart result');
      }
      const meta = result.meta;
      const quote = result.indicators?.quote?.[0] || {};
      const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
      const closes = Array.isArray(quote.close) ? quote.close : [];
      const highs = Array.isArray(quote.high) ? quote.high : [];
      const lows = Array.isArray(quote.low) ? quote.low : [];
      const opens = Array.isArray(quote.open) ? quote.open : [];
      const volumes = Array.isArray(quote.volume) ? quote.volume : [];

      const points = [];
      for (let i = 0; i < timestamps.length; i++) {
        const c = closes[i];
        if (typeof c === 'number' && Number.isFinite(c)) {
          points.push({
            t: timestamps[i] * 1000,
            o: typeof opens[i] === 'number' && Number.isFinite(opens[i]) ? opens[i] : c,
            h: typeof highs[i] === 'number' && Number.isFinite(highs[i]) ? highs[i] : c,
            l: typeof lows[i] === 'number' && Number.isFinite(lows[i]) ? lows[i] : c,
            c,
            v: typeof volumes[i] === 'number' && Number.isFinite(volumes[i]) ? volumes[i] : 0,
          });
        }
      }

      const lastClose = points.length > 0 ? points[points.length - 1].c : null;
      const price = typeof meta.regularMarketPrice === 'number' ? meta.regularMarketPrice : lastClose;
      const prevClose =
        typeof meta.chartPreviousClose === 'number'
          ? meta.chartPreviousClose
          : typeof meta.previousClose === 'number'
            ? meta.previousClose
            : points.length > 1
              ? points[points.length - 2].c
              : price;

      const latestPoint = points.length > 0 ? points[points.length - 1] : null;
      const change = typeof price === 'number' && typeof prevClose === 'number' ? price - prevClose : 0;
      const changePercent =
        typeof prevClose === 'number' && prevClose !== 0 ? (change / prevClose) * 100 : 0;

      return {
        symbol: meta.symbol || symbol,
        price: Number.isFinite(price) ? price : null,
        previousClose: Number.isFinite(prevClose) ? prevClose : null,
        change: Number.isFinite(change) ? change : 0,
        changePercent: Number.isFinite(changePercent) ? changePercent : 0,
        dayHigh: meta.regularMarketDayHigh ?? latestPoint?.h ?? price,
        dayLow: meta.regularMarketDayLow ?? latestPoint?.l ?? price,
        volume: meta.regularMarketVolume ?? latestPoint?.v ?? 0,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
        currency: meta.currency || 'USD',
        exchangeName: meta.fullExchangeName || meta.exchangeName || '',
        marketTime: meta.regularMarketTime ? meta.regularMarketTime * 1000 : Date.now(),
        points,
        sparkline: points.map((p) => p.c),
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error(`Failed to fetch ${symbol}`);
}

export async function fetchAllQuotes(watchlist, concurrency = 4) {
  const startedAt = Date.now();
  const results = new Array(watchlist.length);
  let cursor = 0;

  async function worker(workerIdx) {
    await sleep(workerIdx * 45);
    while (cursor < watchlist.length) {
      const idx = cursor++;
      const item = watchlist[idx];
      const itemStart = Date.now();
      try {
        // Fetch 1mo daily for rich sparklines & accurate prevClose
        let data;
        try {
          data = await fetchTickerChart(item.symbol, '1mo', '1d');
        } catch {
          await sleep(250);
          data = await fetchTickerChart(item.symbol, '1mo', '1d');
        }
        // Accurate 1-day change vs second-to-last trading close if available
        let prevClose = data.previousClose;
        if (data.points.length >= 2) {
          const last = data.points[data.points.length - 1];
          const prev = data.points[data.points.length - 2];
          // Use second-to-last point close when latest point matches regularMarketPrice closely
          if (Math.abs(last.c - data.price) / (data.price || 1) < 0.005) {
            prevClose = prev.c;
          } else {
            prevClose = last.c;
          }
        }
        const change = data.price - prevClose;
        const changePercent = prevClose ? (change / prevClose) * 100 : 0;

        results[idx] = {
          ...item,
          ...data,
          previousClose: prevClose,
          change,
          changePercent,
          sparkline: data.sparkline.slice(-14),
          status: 'live',
          latencyMs: Date.now() - itemStart,
        };
      } catch (err) {
        results[idx] = {
          ...item,
          price: null,
          previousClose: null,
          change: 0,
          changePercent: 0,
          sparkline: [],
          points: [],
          status: 'error',
          error: err?.message || 'Fetch failed',
          latencyMs: Date.now() - itemStart,
        };
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, watchlist.length) }, (_, i) => worker(i));
  await Promise.all(workers);

  const liveCount = results.filter((r) => r.status === 'live').length;
  const elapsedMs = Date.now() - startedAt;

  if (liveCount === 0) {
    return {
      mode: 'demo',
      quotes: generateFallbackQuotes(watchlist),
      meta: {
        fetchedAt: new Date().toISOString(),
        elapsedMs,
        liveCount: 0,
        totalCount: watchlist.length,
        warning: '目前無法連線至外部行情伺服器，已切換為離線示範快照。請確認網路連線後點擊「立即更新」。',
      },
    };
  }

  return {
    mode: 'live',
    quotes: results,
    meta: {
      fetchedAt: new Date().toISOString(),
      elapsedMs,
      liveCount,
      totalCount: watchlist.length,
      warning:
        liveCount < watchlist.length
          ? `部分標的 (${watchlist.length - liveCount}/${watchlist.length}) 暫時無法取得最新報價。`
          : null,
    },
  };
}

// Deterministic realistic fallback snapshot ONLY used when offline / network blocked
const FALLBACK_SEEDS = {
  '^TWII': { price: 23186.42, pct: 0.84, high52: 24416, low52: 17151, currency: 'TWD' },
  '2330.TW': { price: 1075.0, pct: 1.42, high52: 1100, low52: 578, currency: 'TWD' },
  '2317.TW': { price: 189.5, pct: 0.53, high52: 234.5, low52: 98.5, currency: 'TWD' },
  '2454.TW': { price: 1410.0, pct: 1.81, high52: 1500, low52: 880, currency: 'TWD' },
  '2382.TW': { price: 294.5, pct: -0.68, high52: 345, low52: 215, currency: 'TWD' },
  '0050.TW': { price: 196.35, pct: 0.95, high52: 204.2, low52: 132.4, currency: 'TWD' },
  '^GSPC': { price: 6051.09, pct: 0.42, high52: 6099.97, low52: 4682.11, currency: 'USD' },
  '^IXIC': { price: 19902.84, pct: 0.91, high52: 20173.89, low52: 14477.57, currency: 'USD' },
  '^DJI': { price: 43828.06, pct: -0.21, high52: 45073.63, low52: 37122.95, currency: 'USD' },
  '^SOX': { price: 5149.78, pct: 2.15, high52: 5931.83, low52: 3915.2, currency: 'USD' },
  NVDA: { price: 136.4, pct: 2.63, high52: 152.89, low52: 47.32, currency: 'USD' },
  AAPL: { price: 248.13, pct: 0.35, high52: 250.8, low52: 164.08, currency: 'USD' },
  MSFT: { price: 447.27, pct: 0.62, high52: 468.35, low52: 366.5, currency: 'USD' },
  TSM: { price: 201.85, pct: 1.94, high52: 212.6, low52: 99.1, currency: 'USD' },
  'TWD=X': { price: 32.48, pct: -0.14, high52: 32.95, low52: 30.65, currency: 'TWD' },
  'DX-Y.NYB': { price: 106.84, pct: 0.18, high52: 108.07, low52: 100.16, currency: 'USD' },
  '^TNX': { price: 4.38, pct: 0.69, high52: 4.74, low52: 3.62, currency: 'USD' },
  '^VIX': { price: 13.85, pct: -3.28, high52: 65.73, low52: 10.62, currency: 'USD' },
  'GC=F': { price: 2658.4, pct: 0.56, high52: 2801.8, low52: 1996.4, currency: 'USD' },
  'CL=F': { price: 70.65, pct: -0.82, high52: 87.67, low52: 65.27, currency: 'USD' },
  'BTC-USD': { price: 101240.0, pct: 1.74, high52: 106500, low52: 38500, currency: 'USD' },
  'ETH-USD': { price: 3895.5, pct: 1.25, high52: 4093, low52: 2110, currency: 'USD' },
};

function seededWave(symbol, endPrice, pct, count = 14) {
  let hash = 0;
  for (const ch of symbol) hash = (hash * 31 + ch.charCodeAt(0)) % 10000;
  const pts = [];
  const startPrice = endPrice / (1 + (pct / 100) * 1.8);
  const now = Date.now();
  for (let i = 0; i < count; i++) {
    const progress = i / (count - 1);
    const wave = Math.sin(hash + i * 0.9) * 0.008 * endPrice * (1 - progress * 0.6);
    const val = Number((startPrice + (endPrice - startPrice) * progress + wave).toFixed(2));
    pts.push({
      t: now - (count - 1 - i) * 86400 * 1000,
      o: val * 0.996,
      h: val * 1.007,
      l: val * 0.992,
      c: val,
      v: Math.round(1_500_000 + (hash % 900) * 5000),
    });
  }
  pts[pts.length - 1].c = endPrice;
  return pts;
}

export function generateFallbackQuotes(watchlist) {
  return watchlist.map((item) => {
    const seed = FALLBACK_SEEDS[item.symbol] || {
      price: 120 + (item.symbol.length * 17.5),
      pct: 0.45,
      high52: 180,
      low52: 85,
      currency: item.unit || 'USD',
    };
    const prevClose = Number((seed.price / (1 + seed.pct / 100)).toFixed(2));
    const change = Number((seed.price - prevClose).toFixed(2));
    const points = seededWave(item.symbol, seed.price, seed.pct, 14);
    return {
      ...item,
      price: seed.price,
      previousClose: prevClose,
      change,
      changePercent: seed.pct,
      dayHigh: Number((seed.price * 1.008).toFixed(2)),
      dayLow: Number((seed.price * 0.991).toFixed(2)),
      volume: points[points.length - 1].v,
      fiftyTwoWeekHigh: seed.high52,
      fiftyTwoWeekLow: seed.low52,
      currency: seed.currency,
      exchangeName: item.category === 'tw' ? 'TWSE (離線示範)' : 'Global (離線示範)',
      marketTime: Date.now(),
      points,
      sparkline: points.map((p) => p.c),
      status: 'demo',
      latencyMs: 0,
    };
  });
}

export function generateFallbackHistory(symbol, range = '1mo') {
  const countMap = { '5d': 5, '1mo': 22, '3mo': 65, '6mo': 125, '1y': 250 };
  const count = countMap[range] || 22;
  const seed = FALLBACK_SEEDS[symbol] || { price: 150, pct: 0.5, high52: 190, low52: 95, currency: 'USD' };
  const points = seededWave(symbol, seed.price, seed.pct * (count / 14), count);
  return {
    symbol,
    range,
    mode: 'demo',
    price: seed.price,
    previousClose: points[0]?.c || seed.price,
    fiftyTwoWeekHigh: seed.high52,
    fiftyTwoWeekLow: seed.low52,
    currency: seed.currency,
    points,
  };
}
