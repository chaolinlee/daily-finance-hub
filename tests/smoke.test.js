import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRssOrAtom, classifyNewsItem } from '../src/fetchers/news.js';
import { generateDailyBriefing, computeMarketSentiment } from '../src/summarizer.js';
import { generateFallbackQuotes } from '../src/fetchers/markets.js';
import { DEFAULT_WATCHLIST } from '../src/config.js';
import { createServer } from '../src/server.js';

test('parseRssOrAtom parses RSS 2.0 XML and cleans Google News publisher suffix', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <item>
      <title><![CDATA[台積電營收創新高，AI需求強勁 - 經濟日報]]></title>
      <link>https://example.com/news/1</link>
      <description><![CDATA[<p>先進製程動能優於預期 &amp; 毛利率攀升。</p>]]></description>
      <pubDate>Fri, 19 Dec 2026 08:30:00 GMT</pubDate>
    </item>
  </channel></rss>`;

  const items = parseRssOrAtom(sampleXml, {
    id: 'google-tw-biz',
    name: 'Google 台灣財經',
    lang: 'zh-TW',
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '台積電營收創新高，AI需求強勁');
  assert.equal(items[0].publisher, '經濟日報');
  assert.equal(items[0].summary, '先進製程動能優於預期 & 毛利率攀升。');

  const classified = classifyNewsItem(items[0], DEFAULT_WATCHLIST);
  assert.equal(classified.sentiment, 'bullish');
  assert.ok(classified.topics.includes('半導體與AI'));
  assert.ok(classified.tickers.includes('2330.TW'));
});

test('generateDailyBriefing synthesizes structured report and Markdown', () => {
  const quotes = generateFallbackQuotes(DEFAULT_WATCHLIST);
  const news = [
    classifyNewsItem(
      {
        id: 'n1',
        title: '台積電法說展望亮眼，費半大漲逾 2%',
        summary: 'AI 需求推升先進製程訂單',
        link: 'https://example.com/1',
        publisher: '工商時報',
        lang: 'zh-TW',
        publishedAt: new Date().toISOString(),
      },
      DEFAULT_WATCHLIST,
    ),
  ];

  const sentiment = computeMarketSentiment(quotes, news);
  assert.ok(sentiment.score >= 0 && sentiment.score <= 100);

  const brief = generateDailyBriefing({
    quotes,
    news,
    bookmarks: ['n1'],
    notes: [{ id: 'note1', text: '持續觀察美債殖利率變化' }],
    mode: 'live',
    customFocus: '台積電',
  });

  assert.ok(brief.headline.length > 10);
  assert.ok(brief.takeaways.length >= 3);
  assert.ok(brief.markdown.includes('# FinPulse 每日財經匯總報告'));
  assert.ok(brief.markdown.includes('持續觀察美債殖利率變化'));
  assert.ok(brief.markdown.includes('專題關鍵字追蹤：「台積電」'));
});

test('HTTP server serves static index.html and health endpoint', async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('FinPulse'));

    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
  } finally {
    server.close();
  }
});
