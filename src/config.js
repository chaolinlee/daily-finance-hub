// Default watchlist tickers & RSS news sources for FinPulse

export const DEFAULT_WATCHLIST = [
  // Taiwan Market
  { symbol: '^TWII', name: '台灣加權指數', category: 'tw', unit: '點' },
  { symbol: '2330.TW', name: '台積電', category: 'tw', unit: 'TWD' },
  { symbol: '2317.TW', name: '鴻海', category: 'tw', unit: 'TWD' },
  { symbol: '2454.TW', name: '聯發科', category: 'tw', unit: 'TWD' },
  { symbol: '2382.TW', name: '廣達', category: 'tw', unit: 'TWD' },
  { symbol: '0050.TW', name: '元大台灣50', category: 'tw', unit: 'TWD' },

  // US & Global Equities
  { symbol: '^GSPC', name: 'S&P 500', category: 'us', unit: 'USD' },
  { symbol: '^IXIC', name: 'NASDAQ', category: 'us', unit: 'USD' },
  { symbol: '^DJI', name: '道瓊工業', category: 'us', unit: 'USD' },
  { symbol: '^SOX', name: '費城半導體', category: 'us', unit: 'USD' },
  { symbol: 'NVDA', name: 'NVIDIA', category: 'us', unit: 'USD' },
  { symbol: 'AAPL', name: 'Apple', category: 'us', unit: 'USD' },
  { symbol: 'MSFT', name: 'Microsoft', category: 'us', unit: 'USD' },
  { symbol: 'TSM', name: '台積電 ADR', category: 'us', unit: 'USD' },

  // Macro, FX, Commodities & Crypto
  { symbol: 'TWD=X', name: '美元 / 台幣', category: 'macro', unit: 'TWD' },
  { symbol: 'DX-Y.NYB', name: '美元指數 DXY', category: 'macro', unit: 'pt' },
  { symbol: '^TNX', name: '美債10年殖利率', category: 'macro', unit: '%' },
  { symbol: '^VIX', name: 'VIX 恐慌指數', category: 'macro', unit: 'pt' },
  { symbol: 'GC=F', name: '黃金期貨', category: 'macro', unit: 'USD' },
  { symbol: 'CL=F', name: 'WTI 原油', category: 'macro', unit: 'USD' },
  { symbol: 'BTC-USD', name: 'Bitcoin', category: 'crypto', unit: 'USD' },
  { symbol: 'ETH-USD', name: 'Ethereum', category: 'crypto', unit: 'USD' },
];

export const DEFAULT_NEWS_SOURCES = [
  {
    id: 'google-tw-biz',
    name: 'Google 台灣財經',
    lang: 'zh-TW',
    category: '台股與總經',
    url: 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=zh-TW&gl=TW&ceid=TW:zh-Hant',
    enabled: true,
  },
  {
    id: 'yahoo-tw-stock',
    name: 'Yahoo 奇摩台股',
    lang: 'zh-TW',
    category: '台股市場',
    url: 'https://tw.stock.yahoo.com/rss?category=tw-market',
    enabled: true,
  },
  {
    id: 'yahoo-tw-intl',
    name: 'Yahoo 奇摩國際財經',
    lang: 'zh-TW',
    category: '國際美股',
    url: 'https://tw.stock.yahoo.com/rss?category=intl-markets',
    enabled: true,
  },
  {
    id: 'cnbc-markets',
    name: 'CNBC Markets',
    lang: 'en',
    category: 'Global Markets',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664',
    enabled: true,
  },
  {
    id: 'google-us-biz',
    name: 'Google US Business',
    lang: 'en',
    category: 'US Equities',
    url: 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en',
    enabled: true,
  },
  {
    id: 'marketwatch-top',
    name: 'MarketWatch',
    lang: 'en',
    category: 'Global Markets',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    enabled: true,
  },
];

export const DEFAULT_SETTINGS = {
  autoRefreshMinutes: 30,
  colorScheme: 'tw', // 'tw' = 紅漲綠跌, 'us' = 綠漲紅跌
  aiProvider: 'none', // 'none' | 'openai' | 'gemini'
  aiModel: 'gpt-4o-mini',
  aiBaseUrl: 'https://api.openai.com/v1',
  aiApiKey: '',
};
