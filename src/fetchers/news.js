// Multi-source RSS / Atom financial news fetcher + bilingual NLP tagger & sentiment analyzer

import crypto from 'node:crypto';

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TOPIC_RULES = [
  {
    tag: '半導體與AI',
    patterns: [
      /台積電|tsmc|輝達|nvidia|半導體|晶片|晶圓|ai伺服器|人工智慧|聯發科|費半|先進製程|cowos|hbm|amd|intel|broadcom|semiconductor|chip|gpu|\bai\b/i,
    ],
  },
  {
    tag: '台股焦點',
    patterns: [
      /台股|加權|上市|上櫃|外資|投信|鴻海|廣達|聯電|金控|除息|etf|0050|台指期|櫃買|證交所|taiwan stock|taiex/i,
    ],
  },
  {
    tag: '美股市場',
    patterns: [
      /美股|道瓊|那斯達克|納斯達克|標普|華爾街|蘋果|微軟|特斯拉|亞馬遜|google|meta|wall street|s&p 500|nasdaq|dow jones|apple|microsoft|tesla/i,
    ],
  },
  {
    tag: '總經與央行',
    patterns: [
      /聯準會|fed|降息|升息|利率|通膨|cpi|pce|非農|gdp|央行|鮑爾|powell|inflation|rate cut|rate hike|recession|payroll|treasury|tariff|關稅/i,
    ],
  },
  {
    tag: '匯率與債市',
    patterns: [
      /美元|台幣|日圓|匯率|美債|殖利率|債券|公債|forex|yield|bond|dollar|yen|currency/i,
    ],
  },
  {
    tag: '大宗商品',
    patterns: [
      /黃金|金價|原油|油價|天然氣|銅價|opec|gold|oil|crude|commodity|brent|wti/i,
    ],
  },
  {
    tag: '加密資產',
    patterns: [
      /比特幣|以太幣|加密貨幣|虛擬貨幣|區塊鏈|bitcoin|btc|ethereum|eth|crypto|solana/i,
    ],
  },
  {
    tag: '企業財報',
    patterns: [
      /財報|營收|獲利|eps|法說會|毛利率|展望|財測|併購|earnings|revenue|profit|guidance|quarter|q[1-4]\b|guidance/i,
    ],
  },
];

const BULLISH_TERMS = [
  '大漲', '走高', '創高', '新高', '反彈', '利多', '買超', '上修', '優於預期', '強勁', '突破',
  '飆漲', '看漲', '樂觀', '成長', '擴張', '翻紅', '飆升', '回暖', '受惠', '亮眼', '激勵', '創新高',
  'rally', 'surge', 'soar', 'jump', 'gain', 'record high', 'beat', 'beats', 'bullish', 'upgrade',
  'strong', 'growth', 'optimism', 'rebound', 'rise', 'rises', 'climbs', 'outperform', 'boost',
];

const BEARISH_TERMS = [
  '大跌', '重挫', '走低', '新低', '崩跌', '利空', '賣超', '下修', '不如預期', '疲軟', '跌破',
  '恐慌', '衰退', '警告', '承壓', '翻黑', '暴跌', '緊縮', '裁員', '虧損', '縮水', '拉回', '震盪走弱',
  'plunge', 'slump', 'drop', 'fall', 'falls', 'tumble', 'bearish', 'downgrade', 'miss', 'misses',
  'weak', 'warning', 'recession', 'tariff', 'selloff', 'sell-off', 'decline', 'cut outlook', 'loss', 'crash',
];

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? decodeHtmlEntities(m[1]) : '';
}

function extractAtomLink(block) {
  const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
  if (hrefMatch) return decodeHtmlEntities(hrefMatch[1]);
  return extractTag(block, 'link');
}

export function parseRssOrAtom(xml, source) {
  const items = [];
  if (!xml || typeof xml !== 'string') return items;

  const rssMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const atomMatches = rssMatches.length === 0 ? xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [] : [];
  const blocks = rssMatches.length > 0 ? rssMatches : atomMatches;

  for (const block of blocks.slice(0, 25)) {
    let title = extractTag(block, 'title');
    if (!title) continue;

    const link = rssMatches.length > 0 ? extractTag(block, 'link') : extractAtomLink(block);
    const description =
      extractTag(block, 'description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'content');
    const pubDateRaw =
      extractTag(block, 'pubDate') ||
      extractTag(block, 'published') ||
      extractTag(block, 'updated') ||
      extractTag(block, 'dc:date');
    const sourceTag = extractTag(block, 'source');

    // Clean Google News trailing " - Publisher"
    let publisher = sourceTag || source.name;
    if (source.id.startsWith('google-') && title.includes(' - ')) {
      const parts = title.split(' - ');
      if (parts.length >= 2) {
        publisher = parts.pop().trim() || publisher;
        title = parts.join(' - ').trim();
      }
    }

    const parsedDate = pubDateRaw ? new Date(pubDateRaw) : new Date();
    const publishedAt = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    // Trim overly long or duplicated descriptions
    let summary = description;
    if (summary === title || summary.startsWith(title) && summary.length < title.length + 20) {
      summary = '';
    }
    if (summary.length > 260) {
      summary = `${summary.slice(0, 257)}...`;
    }

    items.push({
      id: crypto.createHash('sha1').update(`${link || title}`).digest('hex').slice(0, 12),
      title,
      summary,
      link: link || '',
      sourceId: source.id,
      sourceName: source.name,
      publisher,
      lang: source.lang || 'zh-TW',
      publishedAt,
    });
  }

  return items;
}

export function classifyNewsItem(item, watchlist = []) {
  const haystack = `${item.title} ${item.summary}`;
  const lower = haystack.toLowerCase();

  // Topic tags
  const topics = [];
  for (const rule of TOPIC_RULES) {
    if (rule.patterns.some((re) => re.test(haystack))) {
      topics.push(rule.tag);
    }
  }
  if (topics.length === 0) {
    topics.push(item.lang === 'zh-TW' ? '財經快訊' : '全球市場');
  }

  // Sentiment scoring
  let pos = 0;
  let neg = 0;
  for (const term of BULLISH_TERMS) {
    if (lower.includes(term.toLowerCase())) pos++;
  }
  for (const term of BEARISH_TERMS) {
    if (lower.includes(term.toLowerCase())) neg++;
  }
  const rawScore = pos - neg;
  let sentiment = 'neutral';
  if (rawScore > 0) sentiment = 'bullish';
  else if (rawScore < 0) sentiment = 'bearish';

  // Match mentioned tickers from watchlist
  const tickers = [];
  for (const w of watchlist) {
    const cleanSym = w.symbol.replace(/\.(TW|TWO)$/, '').replace(/^\^/, '');
    if (
      (w.name && w.name.length >= 2 && haystack.includes(w.name)) ||
      (cleanSym.length >= 3 && new RegExp(`\\b${cleanSym}\\b`, 'i').test(haystack))
    ) {
      tickers.push(w.symbol);
    }
  }

  return {
    ...item,
    topics: topics.slice(0, 3),
    sentiment,
    sentimentScore: Math.max(-1, Math.min(1, rawScore * 0.4)),
    tickers: [...new Set(tickers)].slice(0, 4),
  };
}

async function fetchRssWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAllNews(sources, watchlist = []) {
  const startedAt = Date.now();
  const activeSources = sources.filter((s) => s.enabled !== false);
  const sourceStatus = [];
  const rawItems = [];

  await Promise.all(
    activeSources.map(async (source) => {
      const sStart = Date.now();
      try {
        const xml = await fetchRssWithTimeout(source.url, 8500);
        const parsed = parseRssOrAtom(xml, source);
        rawItems.push(...parsed);
        sourceStatus.push({
          id: source.id,
          name: source.name,
          status: 'live',
          count: parsed.length,
          latencyMs: Date.now() - sStart,
        });
      } catch (err) {
        sourceStatus.push({
          id: source.id,
          name: source.name,
          status: 'error',
          count: 0,
          error: err?.message || 'Fetch error',
          latencyMs: Date.now() - sStart,
        });
      }
    }),
  );

  // Deduplicate by normalized title
  const seen = new Set();
  const deduped = [];
  for (const item of rawItems) {
    const norm = item.title.toLowerCase().replace(/[\s\p{P}]+/gu, '').slice(0, 42);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    deduped.push(classifyNewsItem(item, watchlist));
  }

  deduped.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  const liveSources = sourceStatus.filter((s) => s.status === 'live').length;
  const elapsedMs = Date.now() - startedAt;

  if (deduped.length === 0) {
    const fallback = generateFallbackNews(watchlist);
    return {
      mode: 'demo',
      items: fallback,
      sources: sourceStatus,
      meta: {
        fetchedAt: new Date().toISOString(),
        elapsedMs,
        liveSources: 0,
        totalSources: activeSources.length,
        warning: '目前無法連線至外部新聞 RSS 來源，已載入離線示範新聞。請於連網環境點擊「立即更新」。',
      },
    };
  }

  return {
    mode: 'live',
    items: deduped.slice(0, 80),
    sources: sourceStatus,
    meta: {
      fetchedAt: new Date().toISOString(),
      elapsedMs,
      liveSources,
      totalSources: activeSources.length,
      warning:
        liveSources < activeSources.length
          ? `部分新聞來源 (${activeSources.length - liveSources}/${activeSources.length}) 抓取失敗，已由其他來源補齊。`
          : null,
    },
  };
}

function generateFallbackNews(watchlist) {
  const now = Date.now();
  const samples = [
    {
      title: '台積電先進封裝產能持續滿載，AI 伺服器訂單帶動台股半導體族群走高',
      summary: '法人指出受惠於雲端巨頭擴大資本支出，CoWoS 與 2 奈米製程需求強勁，激勵台積電與供應鏈表現亮眼。',
      sourceId: 'yahoo-tw-stock',
      sourceName: 'Yahoo 奇摩台股 (示範)',
      publisher: '經濟日報',
      lang: 'zh-TW',
      offsetMin: 18,
    },
    {
      title: '費城半導體指數強勁反彈逾 2%，NVIDIA 新一代 AI 晶片出貨進度優於預期',
      summary: '美股科技股領漲，市場對資料中心算力需求保持樂觀，帶動 NASDAQ 與費半同步上揚。',
      sourceId: 'yahoo-tw-intl',
      sourceName: 'Yahoo 奇摩國際財經 (示範)',
      publisher: '鉅亨網',
      lang: 'zh-TW',
      offsetMin: 42,
    },
    {
      title: '聯準會最新會議紀要釋出審慎訊號，美債 10 年期殖利率小幅攀升至 4.38%',
      summary: '官員強調將視核心通膨與就業數據決定後續降息步調，美元指數維持高檔震盪整理。',
      sourceId: 'google-tw-biz',
      sourceName: 'Google 台灣財經 (示範)',
      publisher: '工商時報',
      lang: 'zh-TW',
      offsetMin: 75,
    },
    {
      title: '外資單日買超台股逾百億元，權值股台積電、聯發科與鴻海獲資金青睞',
      summary: '台股加權指數站穩短期均線，電子權值股與高股息 ETF 交投熱絡，市場成交量溫和放大。',
      sourceId: 'yahoo-tw-stock',
      sourceName: 'Yahoo 奇摩台股 (示範)',
      publisher: '中央社',
      lang: 'zh-TW',
      offsetMin: 110,
    },
    {
      title: 'Wall Street edges higher as AI chipmakers rally and VIX eases below 14',
      summary: 'S&P 500 and Nasdaq posted solid gains led by semiconductor and mega-cap tech earnings momentum while bond yields stabilized.',
      sourceId: 'cnbc-markets',
      sourceName: 'CNBC Markets (Demo)',
      publisher: 'CNBC',
      lang: 'en',
      offsetMin: 145,
    },
    {
      title: '國際原油承壓回落逾 0.8%，市場關注全球需求前景與產油國配額動向',
      summary: 'WTI 原油價格測試 70 美元關卡，同時避險與央行購金買盤支撐國際金價溫和走高。',
      sourceId: 'google-tw-biz',
      sourceName: 'Google 台灣財經 (示範)',
      publisher: 'MoneyDJ',
      lang: 'zh-TW',
      offsetMin: 195,
    },
    {
      title: 'Bitcoin holds above $100,000 threshold amid steady institutional ETF inflows',
      summary: 'Spot crypto funds recorded net positive daily inflows as broader risk appetite improved across equities and digital assets.',
      sourceId: 'yahoo-finance-en',
      sourceName: 'Yahoo Finance (Demo)',
      publisher: 'Yahoo Finance',
      lang: 'en',
      offsetMin: 240,
    },
    {
      title: '聯發科旗艦晶片市占擴大，法說會前夕多家外資上修年度營收與毛利率展望',
      summary: '受惠於邊緣 AI 手機換機潮與車用晶片布局發酵，法人看好本季獲利動能優於預期。',
      sourceId: 'yahoo-tw-stock',
      sourceName: 'Yahoo 奇摩台股 (示範)',
      publisher: '工商時報',
      lang: 'zh-TW',
      offsetMin: 290,
    },
  ];

  return samples.map((s, idx) =>
    classifyNewsItem(
      {
        id: `demo-news-${idx + 1}`,
        title: s.title,
        summary: s.summary,
        link: '',
        sourceId: s.sourceId,
        sourceName: s.sourceName,
        publisher: s.publisher,
        lang: s.lang,
        publishedAt: new Date(now - s.offsetMin * 60 * 1000).toISOString(),
        isDemo: true,
      },
      watchlist,
    ),
  );
}
