// Daily financial briefing synthesizer (deterministic NLP + optional LLM deep commentary)

function fmtNum(n, digits = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return '0.00%';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

function getDateKey(date = new Date()) {
  const tzOffsetMs = 8 * 60 * 60 * 1000; // Asia/Taipei UTC+8
  const local = new Date(date.getTime() + tzOffsetMs);
  return local.toISOString().slice(0, 10);
}

function formatTaipeiTime(date = new Date()) {
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function computeMarketSentiment(quotes, newsItems) {
  const equities = quotes.filter(
    (q) => (q.category === 'tw' || q.category === 'us') && typeof q.price === 'number',
  );
  const upCount = equities.filter((q) => q.changePercent > 0).length;
  const downCount = equities.filter((q) => q.changePercent < 0).length;
  const breadthRatio = equities.length > 0 ? upCount / equities.length : 0.5;

  const avgEqChange =
    equities.length > 0
      ? equities.reduce((acc, q) => acc + (q.changePercent || 0), 0) / equities.length
      : 0;

  const vix = quotes.find((q) => q.symbol === '^VIX' && typeof q.price === 'number');
  let vixScore = 55;
  if (vix) {
    // VIX 12 => ~78, VIX 20 => ~50, VIX 30 => ~20
    vixScore = Math.max(10, Math.min(90, 110 - vix.price * 3));
  }

  const bullNews = newsItems.filter((n) => n.sentiment === 'bullish').length;
  const bearNews = newsItems.filter((n) => n.sentiment === 'bearish').length;
  const newsRatio = bullNews + bearNews > 0 ? bullNews / (bullNews + bearNews) : 0.5;

  // Weighted score 0..100
  const breadthComponent = breadthRatio * 100;
  const momentumComponent = Math.max(0, Math.min(100, 50 + avgEqChange * 18));
  const newsComponent = newsRatio * 100;

  const score = Math.round(
    breadthComponent * 0.35 +
      momentumComponent * 0.25 +
      vixScore * 0.2 +
      newsComponent * 0.2,
  );

  let label = '中性觀望';
  let tone = 'neutral';
  if (score >= 70) {
    label = '偏多樂觀';
    tone = 'bullish';
  } else if (score >= 56) {
    label = '溫和偏多';
    tone = 'bullish';
  } else if (score <= 32) {
    label = '保守避險';
    tone = 'bearish';
  } else if (score <= 44) {
    label = '震盪偏弱';
    tone = 'bearish';
  }

  return {
    score,
    label,
    tone,
    breakdown: {
      upCount,
      downCount,
      flatCount: Math.max(0, equities.length - upCount - downCount),
      avgEquityChange: Number(avgEqChange.toFixed(2)),
      vixPrice: vix?.price ?? null,
      bullNews,
      bearNews,
      neutralNews: Math.max(0, newsItems.length - bullNews - bearNews),
    },
  };
}

export function generateDailyBriefing({
  quotes = [],
  news = [],
  bookmarks = [],
  notes = [],
  mode = 'live',
  customFocus = '',
}) {
  const now = new Date();
  const dateKey = getDateKey(now);
  const taipeiTime = formatTaipeiTime(now);
  const validQuotes = quotes.filter((q) => typeof q.price === 'number');
  const sentiment = computeMarketSentiment(validQuotes, news);

  const bySymbol = new Map(validQuotes.map((q) => [q.symbol, q]));
  const twQuotes = validQuotes.filter((q) => q.category === 'tw');
  const usQuotes = validQuotes.filter((q) => q.category === 'us');
  const macroQuotes = validQuotes.filter((q) => q.category === 'macro');
  const cryptoQuotes = validQuotes.filter((q) => q.category === 'crypto');

  const sortedByGain = [...validQuotes]
    .filter((q) => q.symbol !== '^VIX')
    .sort((a, b) => b.changePercent - a.changePercent);
  const topGainers = sortedByGain.slice(0, 4);
  const topLosers = [...sortedByGain].reverse().slice(0, 4);

  // Topic distribution
  const topicMap = new Map();
  for (const item of news) {
    for (const tag of item.topics || ['財經快訊']) {
      if (!topicMap.has(tag)) topicMap.set(tag, []);
      topicMap.get(tag).push(item);
    }
  }
  const rankedTopics = [...topicMap.entries()]
    .map(([topic, items]) => ({
      topic,
      count: items.length,
      bullish: items.filter((i) => i.sentiment === 'bullish').length,
      bearish: items.filter((i) => i.sentiment === 'bearish').length,
      items: items.slice(0, 4),
    }))
    .sort((a, b) => b.count - a.count);

  // Build Executive Headline
  const twii = bySymbol.get('^TWII');
  const spx = bySymbol.get('^GSPC');
  const sox = bySymbol.get('^SOX');
  const topTopic = rankedTopics[0]?.topic || '全球股市';

  let headline = `${dateKey} 每日財經匯總：市場情緒「${sentiment.label}」（${sentiment.score}/100）`;
  if (twii && spx) {
    const twDir = twii.changePercent >= 0 ? '走揚' : '拉回';
    const usDir = spx.changePercent >= 0 ? '收紅' : '承壓';
    headline = `台股${twDir} ${fmtPct(twii.changePercent)}、美股標普${usDir} ${fmtPct(spx.changePercent)}，焦點聚焦「${topTopic}」`;
  }

  // Executive Takeaways
  const takeaways = [];

  if (twQuotes.length > 0) {
    const twBest = [...twQuotes].sort((a, b) => b.changePercent - a.changePercent)[0];
    const tsmc = bySymbol.get('2330.TW');
    const parts = [];
    if (twii) parts.push(`加權指數報 ${fmtNum(twii.price)} 點（${fmtPct(twii.changePercent)}）`);
    if (tsmc) parts.push(`台積電報 ${fmtNum(tsmc.price)} 元（${fmtPct(tsmc.changePercent)}）`);
    if (twBest && twBest.symbol !== '^TWII' && twBest.symbol !== '2330.TW') {
      parts.push(`追蹤標的中以 ${twBest.name}（${fmtPct(twBest.changePercent)}）表現最突出`);
    }
    takeaways.push({
      category: '台股動向',
      text: parts.join('；') + '。',
    });
  }

  if (usQuotes.length > 0) {
    const parts = [];
    if (spx) parts.push(`S&P 500 報 ${fmtNum(spx.price)}（${fmtPct(spx.changePercent)}）`);
    const ndx = bySymbol.get('^IXIC');
    if (ndx) parts.push(`NASDAQ ${fmtPct(ndx.changePercent)}`);
    if (sox) parts.push(`費城半導體 ${fmtPct(sox.changePercent)}`);
    const usBest = [...usQuotes].sort((a, b) => b.changePercent - a.changePercent)[0];
    if (usBest) parts.push(`焦點強勢股為 ${usBest.name}（${fmtPct(usBest.changePercent)}）`);
    takeaways.push({
      category: '美股與科技',
      text: parts.join('，') + '。',
    });
  }

  if (macroQuotes.length > 0 || cryptoQuotes.length > 0) {
    const parts = [];
    const twd = bySymbol.get('TWD=X');
    const tnx = bySymbol.get('^TNX');
    const vix = bySymbol.get('^VIX');
    const gold = bySymbol.get('GC=F');
    const oil = bySymbol.get('CL=F');
    const btc = bySymbol.get('BTC-USD');
    if (twd) parts.push(`美元/台幣 ${fmtNum(twd.price)}（${fmtPct(twd.changePercent)}）`);
    if (tnx) parts.push(`美債10年殖利率 ${fmtNum(tnx.price)}%`);
    if (vix) parts.push(`VIX 恐慌指數 ${fmtNum(vix.price)}（${fmtPct(vix.changePercent)}）`);
    if (gold) parts.push(`黃金 ${fmtNum(gold.price)}`);
    if (oil) parts.push(`WTI原油 ${fmtNum(oil.price)}`);
    if (btc) parts.push(`BTC ${fmtNum(btc.price, 0)} 美元（${fmtPct(btc.changePercent)}）`);
    takeaways.push({
      category: '總經匯率與大宗',
      text: parts.join('；') + '。',
    });
  }

  if (rankedTopics.length > 0) {
    const top3 = rankedTopics
      .slice(0, 3)
      .map((t) => `${t.topic}（${t.count} 則）`)
      .join('、');
    takeaways.push({
      category: '新聞熱點分布',
      text: `今日共匯整 ${news.length} 則財經新聞，熱門主題依序為 ${top3}；語意統計偏多 ${sentiment.breakdown.bullNews} 則、偏空 ${sentiment.breakdown.bearNews} 則、中性 ${sentiment.breakdown.neutralNews} 則。`,
    });
  }

  // Bookmarked news items
  const bookmarkSet = new Set(bookmarks);
  const pinnedNews = news.filter((n) => bookmarkSet.has(n.id));

  // Optional keyword filter focus
  let focusNews = [];
  if (customFocus && customFocus.trim()) {
    const kw = customFocus.trim().toLowerCase();
    focusNews = news.filter(
      (n) =>
        n.title.toLowerCase().includes(kw) ||
        (n.summary || '').toLowerCase().includes(kw) ||
        (n.topics || []).some((t) => t.toLowerCase().includes(kw)),
    );
  }

  // Render clean Markdown report
  const mdLines = [];
  mdLines.push(`# FinPulse 每日財經匯總報告 (${dateKey})`);
  mdLines.push('');
  mdLines.push(`> **產出時間**：${taipeiTime} (UTC+8) ｜ **資料狀態**：${mode === 'live' ? '即時抓取 Live' : '離線示範快照 Demo'} ｜ **市場情緒指數**：${sentiment.score}/100（${sentiment.label}）`);
  mdLines.push('');
  mdLines.push(`## 一、今日核心摘要`);
  mdLines.push(`**${headline}**`);
  mdLines.push('');
  for (const t of takeaways) {
    mdLines.push(`- **${t.category}**：${t.text}`);
  }
  mdLines.push('');

  mdLines.push(`## 二、重點市場行情總覽`);
  mdLines.push('');
  mdLines.push(`| 標的 | 代號 | 最新報價 | 漲跌幅 | 區塊 | 更新日期 |`);
  mdLines.push(`| --- | --- | ---: | ---: | --- | --- |`);
  const catLabel = { tw: '台股', us: '美股', macro: '總經/大宗', crypto: '加密資產' };
  for (const q of validQuotes) {
    const qTime = q.marketTime ? formatTaipeiTime(new Date(q.marketTime)) : taipeiTime;
    mdLines.push(
      `| ${q.name} | \`${q.symbol}\` | ${fmtNum(q.price)} | ${fmtPct(q.changePercent)} | ${catLabel[q.category] || q.category} | ${qTime} |`,
    );
  }
  mdLines.push('');

  mdLines.push(`## 三、今日強弱勢排行`);
  mdLines.push(
    `- **漲幅領先**：${topGainers.map((q) => `${q.name} (${fmtPct(q.changePercent)})`).join('、')}`,
  );
  mdLines.push(
    `- **相對弱勢**：${topLosers.map((q) => `${q.name} (${fmtPct(q.changePercent)})`).join('、')}`,
  );
  mdLines.push('');

  if (pinnedNews.length > 0) {
    mdLines.push(`## 四、使用者標記重點新聞 (${pinnedNews.length})`);
    for (const item of pinnedNews) {
      const linkPart = item.link ? `[${item.title}](${item.link})` : item.title;
      mdLines.push(`- ${linkPart} — *${item.publisher}*`);
    }
    mdLines.push('');
  }

  mdLines.push(`## ${pinnedNews.length > 0 ? '五' : '四'}、分類新聞焦點匯總`);
  for (const group of rankedTopics.slice(0, 5)) {
    mdLines.push(`### ${group.topic} (${group.count} 則)`);
    for (const item of group.items.slice(0, 3)) {
      const badge = item.sentiment === 'bullish' ? '[利多]' : item.sentiment === 'bearish' ? '[利空]' : '[中性]';
      const titleMd = item.link ? `[${item.title}](${item.link})` : item.title;
      mdLines.push(`- ${badge} ${titleMd}（${item.publisher}）`);
    }
    mdLines.push('');
  }

  if (notes.length > 0) {
    mdLines.push(`## 個人財經觀察筆記`);
    for (const note of notes.slice(0, 10)) {
      mdLines.push(`- ${note.text}`);
    }
    mdLines.push('');
  }

  if (customFocus && customFocus.trim()) {
    mdLines.push(`## 專題關鍵字追蹤：「${customFocus.trim()}」(${focusNews.length} 則)`);
    if (focusNews.length === 0) {
      mdLines.push(`- 今日新聞中尚未匹配到與「${customFocus.trim()}」直接相關之標題。`);
    } else {
      for (const item of focusNews.slice(0, 6)) {
        mdLines.push(`- ${item.title}（${item.publisher}）`);
      }
    }
    mdLines.push('');
  }

  mdLines.push(`---`);
  mdLines.push(`*由 FinPulse 每日財經情報站自動抓取與匯總產出，資料僅供資訊整理參考，不構成投資建議。*`);

  return {
    id: `${dateKey}-${now.getTime()}`,
    dateKey,
    generatedAt: now.toISOString(),
    taipeiTime,
    mode,
    headline,
    sentiment,
    takeaways,
    topGainers: topGainers.map((q) => ({
      symbol: q.symbol,
      name: q.name,
      price: q.price,
      changePercent: q.changePercent,
      category: q.category,
    })),
    topLosers: topLosers.map((q) => ({
      symbol: q.symbol,
      name: q.name,
      price: q.price,
      changePercent: q.changePercent,
      category: q.category,
    })),
    topics: rankedTopics.slice(0, 6),
    pinnedNewsCount: pinnedNews.length,
    customFocus: customFocus.trim(),
    focusNews: focusNews.slice(0, 8),
    stats: {
      tickerCount: validQuotes.length,
      newsCount: news.length,
      topicCount: rankedTopics.length,
    },
    markdown: mdLines.join('\n'),
  };
}

// Optional AI deep commentary if user provides an OpenAI-compatible or Gemini API key
export async function generateAiEnhancement({ briefing, settings, customPrompt = '' }) {
  const provider = settings?.aiProvider || 'none';
  const apiKey =
    settings?.aiApiKey ||
    (provider === 'gemini' ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY) ||
    '';

  if (provider === 'none' || !apiKey) {
    throw new Error('尚未設定 AI API 金鑰，請先於右上角「設定」填入 OpenAI 或 Gemini API Key。');
  }

  const systemPrompt =
    '你是一位資深跨市場財經研究分析師，擅長撰寫精煉、結構清晰、繁體中文的每日財經晨報與重點解讀。僅根據提供的即時數據與新聞標題進行歸納，不得編造未提供的數字，並以投資研究客觀口吻呈現。';
  const userPrompt = [
    '請根據以下今日抓取的財經行情與新聞匯總，撰寫一段約 300-450 字的「每日深度財經點評」，包含：',
    '1. 市場主旋律與資金風向',
    '2. 台股與美股聯動觀察',
    '3. 風險因子與明日關注焦點',
    customPrompt ? `4. 額外指定分析角度：${customPrompt}` : '',
    '',
    '--- 今日資料 ---',
    briefing.markdown.slice(0, 6000),
  ]
    .filter(Boolean)
    .join('\n');

  if (provider === 'gemini') {
    const model = settings.aiModel || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.35 },
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API 錯誤 (${res.status}): ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '';
    if (!text) throw new Error('Gemini 回傳內容為空');
    return { provider: 'gemini', model, commentary: text.trim() };
  }

  // OpenAI-compatible
  const baseUrl = (settings.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = settings.aiModel || 'gpt-4o-mini';
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.35,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API 錯誤 (${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('AI 回傳內容為空');
  return { provider: 'openai', model, commentary: text.trim() };
}
