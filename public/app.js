// FinPulse Frontend Application (ES2022 zero-dependency SPA — supports Local Server & GitHub Pages Static Mode)

const IS_STATIC = Boolean(window.__FINPULSE_STATIC__);
const STATIC_BOOKMARKS_KEY = 'finpulse-static-bookmarks';
const STATIC_NOTES_KEY = 'finpulse-static-notes';
const GH_TOKEN_KEY = 'finpulse-gh-token';
const GH_REPO = 'chaolinlee/daily-finance-hub';
const GH_WORKFLOW = 'daily-update.yml';

const state = {
  dashboard: null,
  activeView: 'overview',
  marketCategory: 'all',
  newsSearch: '',
  newsTopic: 'all',
  newsSentiment: 'all',
  briefingViewMode: 'rendered',
  activeBriefing: null,
  activeTicker: null,
  activeRange: '1mo',
  theme: localStorage.getItem('finpulse-theme') || 'dark',
  colorScheme: localStorage.getItem('finpulse-color-scheme') || 'tw',
};

function safeSymbolFile(symbol) {
  return encodeURIComponent(symbol).replace(/[^a-zA-Z0-9._-]/g, '_');
}

function readLocalJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function applyStaticCustomizationsToBriefing(customFocus = '') {
  if (!state.dashboard?.briefing) return;
  const base = state.dashboard._baseBriefing || state.dashboard.briefing;
  const news = state.dashboard.news?.items || [];
  const bookmarks = new Set(state.dashboard.bookmarks || []);
  const notes = state.dashboard.notes || [];
  const focus = customFocus.trim();

  const pinnedNews = news.filter((n) => bookmarks.has(n.id));
  const focusNews = focus
    ? news.filter(
        (n) =>
          n.title.toLowerCase().includes(focus.toLowerCase()) ||
          (n.summary || '').toLowerCase().includes(focus.toLowerCase()) ||
          (n.topics || []).some((t) => t.toLowerCase().includes(focus.toLowerCase())),
      )
    : [];

  let md = base.markdown || '';
  if (pinnedNews.length > 0) {
    md += `\n\n## 本機標記重點新聞 (${pinnedNews.length})\n` +
      pinnedNews.map((n) => `- ${n.link ? `[${n.title}](${n.link})` : n.title}（${n.publisher}）`).join('\n');
  }
  if (notes.length > 0) {
    md += `\n\n## 個人財經觀察筆記\n` + notes.map((n) => `- ${n.text}`).join('\n');
  }
  if (focus) {
    md += `\n\n## 專題關鍵字追蹤：「${focus}」(${focusNews.length} 則)\n` +
      (focusNews.length === 0
        ? `- 今日新聞中尚未匹配到與「${focus}」直接相關之標題。`
        : focusNews.slice(0, 8).map((n) => `- ${n.title}（${n.publisher}）`).join('\n'));
  }

  const updated = {
    ...base,
    customFocus: focus,
    focusNews: focusNews.slice(0, 8),
    pinnedNewsCount: pinnedNews.length,
    markdown: md,
  };
  state.dashboard.briefing = updated;
  state.activeBriefing = updated;
}

const CAT_LABELS = {
  tw: '台股',
  us: '美股',
  macro: '總經/大宗',
  crypto: '加密',
};

const BENCHMARK_SYMBOLS = ['^TWII', '2330.TW', '^GSPC', '^IXIC', '^SOX', 'TWD=X', '^TNX', 'GC=F', 'BTC-USD'];

// ---------- Utilities ----------
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtPrice(val, symbol = '') {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  const digits = val >= 10000 ? 1 : val >= 100 ? 2 : val >= 10 ? 2 : 3;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return '0.00%';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

function fmtVolume(vol) {
  if (!vol || !Number.isFinite(vol)) return '—';
  if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return String(vol);
}

function fmtRelativeTime(iso) {
  if (!iso) return '';
  const diffMin = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(diffMin)) return '';
  if (diffMin < 1) return '剛剛';
  if (diffMin < 60) return `${diffMin} 分鐘前`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs} 小時前`;
  const days = Math.floor(hrs / 24);
  return `${days} 天前`;
}

function fmtClock(iso) {
  if (!iso) return '尚未更新';
  try {
    return new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function fmtMarketTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function toneClass(num) {
  if (typeof num !== 'number' || num === 0) return 'tone-flat';
  return num > 0 ? 'tone-up' : 'tone-down';
}

function badgeClass(num) {
  if (typeof num !== 'number' || num === 0) return 'badge-flat';
  return num > 0 ? 'badge-up' : 'badge-down';
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `請求失敗 (${res.status})`);
  }
  return data;
}

// ---------- Theme & Color Scheme ----------
function applyAppearance() {
  document.documentElement.setAttribute('data-theme', state.theme);
  document.documentElement.setAttribute('data-color-scheme', state.colorScheme);
  document.getElementById('themeLabel').textContent = state.theme === 'dark' ? '深色' : '淺色';
  document.getElementById('colorSchemeLabel').textContent =
    state.colorScheme === 'tw' ? '紅漲綠跌' : '綠漲紅跌';
}

// ---------- SVG Charts ----------
function renderSparklineSvg(values, isUp) {
  if (!Array.isArray(values) || values.length < 2) {
    return `<svg class="quote-spark" viewBox="0 0 120 34"><line x1="0" y1="17" x2="120" y2="17" stroke="currentColor" stroke-opacity="0.2" stroke-dasharray="3 3"/></svg>`;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 120;
  const h = 34;
  const pad = 3;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const stroke = isUp ? 'var(--up)' : 'var(--down)';
  const areaPts = `0,${h} ${pts.join(' ')} ${w},${h}`;
  return `
    <svg class="quote-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <polygon points="${areaPts}" fill="${stroke}" fill-opacity="0.12" />
      <polyline points="${pts.join(' ')}" fill="none" stroke="${stroke}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `;
}

function renderSentimentGaugeSvg(score, tone) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 50));
  const r = 74;
  const cx = 100;
  const cy = 92;
  const circ = Math.PI * r;
  const dashOffset = circ * (1 - clamped / 100);
  const color = tone === 'bullish' ? 'var(--up)' : tone === 'bearish' ? 'var(--down)' : 'var(--accent)';

  return `
    <svg width="200" height="114" viewBox="0 0 200 114" role="img" aria-label="市場情緒指數 ${clamped} 分">
      <path d="M 26 92 A 74 74 0 0 1 174 92" fill="none" stroke="var(--border-strong)" stroke-width="13" stroke-linecap="round" />
      <path
        d="M 26 92 A 74 74 0 0 1 174 92"
        fill="none"
        stroke="${color}"
        stroke-width="13"
        stroke-linecap="round"
        stroke-dasharray="${circ.toFixed(1)}"
        stroke-dashoffset="${dashOffset.toFixed(1)}"
      />
      <text x="${cx}" y="78" text-anchor="middle" fill="var(--text)" font-size="30" font-weight="800" class="num">${clamped}</text>
      <text x="${cx}" y="99" text-anchor="middle" fill="var(--text-muted)" font-size="11">/ 100 綜合情緒分</text>
    </svg>
  `;
}

// ---------- Rendering ----------
function renderHeaderStatus() {
  const d = state.dashboard;
  if (!d) return;
  const badge = document.getElementById('modeBadge');
  if (d.mode === 'live') {
    badge.className = 'status-pill status-live';
    badge.textContent = '即時資料 Live';
  } else {
    badge.className = 'status-pill status-demo';
    badge.textContent = '離線示範快照';
  }

  document.getElementById('lastUpdated').textContent = `最後更新：${fmtClock(d.updatedAt)}`;
  document.getElementById('navNewsCount').textContent = String(d.news?.items?.length || 0);
  document.getElementById('navArchiveCount').textContent = String(d.archives?.length || 0);

  const warnings = [d.markets?.meta?.warning, d.news?.meta?.warning].filter(Boolean);
  const banner = document.getElementById('warningBanner');
  if (warnings.length > 0) {
    document.getElementById('warningText').textContent = warnings.join(' ｜ ');
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

function renderTickerStrip() {
  const quotes = state.dashboard?.markets?.quotes || [];
  const bySym = new Map(quotes.map((q) => [q.symbol, q]));
  const items = BENCHMARK_SYMBOLS.map((s) => bySym.get(s)).filter(Boolean);
  const display = items.length > 0 ? items : quotes.slice(0, 8);

  const container = document.getElementById('tickerStripInner');
  container.innerHTML = display
    .map(
      (q) => `
      <div class="ticker-chip" data-open-ticker="${esc(q.symbol)}">
        <span class="ticker-chip-name">${esc(q.name)}</span>
        <span class="ticker-chip-price num">${fmtPrice(q.price, q.symbol)}</span>
        <span class="ticker-chip-pct num ${badgeClass(q.changePercent)}">${fmtPct(q.changePercent)}</span>
      </div>
    `,
    )
    .join('');
}

function renderOverview() {
  const d = state.dashboard;
  if (!d) return;
  const brief = d.briefing;

  // Hero Brief
  document.getElementById('heroHeadline').textContent = brief?.headline || '今日財經匯總';
  document.getElementById('heroTakeaways').innerHTML = (brief?.takeaways || [])
    .map(
      (t) => `
      <li class="takeaway-item">
        <span class="takeaway-tag">${esc(t.category)}</span>
        <span>${esc(t.text)}</span>
      </li>
    `,
    )
    .join('');

  // Movers
  const renderMoverRows = (list) =>
    (list || [])
      .map(
        (m) => `
        <div class="mover-row" data-open-ticker="${esc(m.symbol)}">
          <div>
            <span class="mover-name">${esc(m.name)}</span>
            <span class="mover-sym">${esc(m.symbol)}</span>
          </div>
          <span class="num ${toneClass(m.changePercent)}" style="font-weight:700">${fmtPct(m.changePercent)}</span>
        </div>
      `,
      )
      .join('');

  document.getElementById('topGainersList').innerHTML = renderMoverRows(brief?.topGainers);
  document.getElementById('topLosersList').innerHTML = renderMoverRows(brief?.topLosers);

  // Sentiment Gauge
  const sent = brief?.sentiment || { score: 50, label: '中性', tone: 'neutral', breakdown: {} };
  const pill = document.getElementById('sentimentPill');
  pill.textContent = sent.label;
  pill.className = `pill ${
    sent.tone === 'bullish' ? 'badge-up' : sent.tone === 'bearish' ? 'badge-down' : 'badge-flat'
  }`;
  document.getElementById('sentimentGauge').innerHTML = renderSentimentGaugeSvg(sent.score, sent.tone);

  const bd = sent.breakdown || {};
  document.getElementById('sentimentMetrics').innerHTML = `
    <div class="metric-mini">
      <div class="metric-mini-label">股指漲 / 跌</div>
      <div class="metric-mini-val num"><span class="tone-up">${bd.upCount ?? 0}</span> / <span class="tone-down">${bd.downCount ?? 0}</span></div>
    </div>
    <div class="metric-mini">
      <div class="metric-mini-label">VIX 恐慌</div>
      <div class="metric-mini-val num">${bd.vixPrice != null ? fmtPrice(bd.vixPrice) : '—'}</div>
    </div>
    <div class="metric-mini">
      <div class="metric-mini-label">新聞多 / 空</div>
      <div class="metric-mini-val num"><span class="tone-up">${bd.bullNews ?? 0}</span> / <span class="tone-down">${bd.bearNews ?? 0}</span></div>
    </div>
  `;

  // Topic Heat Bars
  const topics = brief?.topics || [];
  const maxTopic = Math.max(1, ...topics.map((t) => t.count));
  document.getElementById('topicHeatBars').innerHTML = topics
    .slice(0, 5)
    .map(
      (t) => `
      <div class="heat-row">
        <span>${esc(t.topic)}</span>
        <div class="heat-track"><div class="heat-fill" style="width:${Math.round((t.count / maxTopic) * 100)}%"></div></div>
        <span class="heat-count">${t.count}</span>
      </div>
    `,
    )
    .join('');

  renderQuotesGrid();
  renderOverviewNews();
}

function renderQuotesGrid() {
  const allQuotes = state.dashboard?.markets?.quotes || [];
  const filtered =
    state.marketCategory === 'all'
      ? allQuotes
      : allQuotes.filter((q) => q.category === state.marketCategory);

  const grid = document.getElementById('quotesGrid');
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state">此分類暫無追蹤標的</div>`;
    return;
  }

  const fetchedTimeEl = document.getElementById('marketsFetchedTime');
  if (fetchedTimeEl) {
    const fetchedAt = state.dashboard?.markets?.meta?.fetchedAt || state.dashboard?.updatedAt;
    fetchedTimeEl.textContent = fetchedAt
      ? `系統抓取時間：${fmtClock(fetchedAt)}（各卡片顯示該市場最新報價日期）`
      : '';
  }

  grid.innerHTML = filtered
    .map((q) => {
      const isUp = (q.changePercent || 0) >= 0;
      const quoteTime = fmtMarketTime(q.marketTime || state.dashboard?.updatedAt);
      return `
        <article class="quote-card" data-open-ticker="${esc(q.symbol)}">
          <div class="quote-top">
            <div>
              <div class="quote-name">${esc(q.name)}</div>
              <div class="quote-sym">${esc(q.symbol)}</div>
            </div>
            <span class="quote-cat-tag">${esc(CAT_LABELS[q.category] || q.category)}</span>
          </div>
          <div class="quote-mid">
            <div class="quote-price num">${fmtPrice(q.price, q.symbol)}</div>
            <div class="quote-change num ${badgeClass(q.changePercent)}">${fmtPct(q.changePercent)}</div>
          </div>
          ${renderSparklineSvg(q.sparkline, isUp)}
          <div class="quote-footer">
            <span>更新日期</span>
            <span class="num">${esc(quoteTime)}</span>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderNewsCardHtml(item) {
  const bookmarks = new Set(state.dashboard?.bookmarks || []);
  const isPinned = bookmarks.has(item.id);
  const sentLabel =
    item.sentiment === 'bullish' ? '偏多' : item.sentiment === 'bearish' ? '偏空' : '中性';
  const sentCls =
    item.sentiment === 'bullish'
      ? 'badge-up'
      : item.sentiment === 'bearish'
        ? 'badge-down'
        : 'badge-flat';

  const titleHtml = item.link
    ? `<a href="${esc(item.link)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>`
    : esc(item.title);

  return `
    <article class="news-card">
      <div class="news-meta">
        <div class="news-meta-left">
          <strong>${esc(item.publisher || item.sourceName)}</strong>
          <span>·</span>
          <span>${fmtRelativeTime(item.publishedAt)}</span>
          <span class="sent-badge ${sentCls}">${sentLabel}</span>
        </div>
        <button class="btn-star ${isPinned ? 'pinned' : ''}" data-toggle-bookmark="${esc(item.id)}" title="釘選至每日匯總報告">
          ${isPinned ? '★ 已釘選' : '☆ 釘選'}
        </button>
      </div>
      <h3 class="news-title">${titleHtml}</h3>
      ${item.summary ? `<p class="news-summary">${esc(item.summary)}</p>` : ''}
      <div class="news-footer">
        <div class="tag-row">
          ${(item.topics || []).map((t) => `<span class="tag-pill">${esc(t)}</span>`).join('')}
          ${(item.tickers || [])
            .map(
              (sym) =>
                `<button class="ticker-ref-pill" data-open-ticker="${esc(sym)}">${esc(sym)}</button>`,
            )
            .join('')}
        </div>
      </div>
    </article>
  `;
}

function renderOverviewNews() {
  const items = (state.dashboard?.news?.items || []).slice(0, 6);
  const el = document.getElementById('overviewNewsList');
  if (items.length === 0) {
    el.innerHTML = `<div class="empty-state">目前尚無新聞資料</div>`;
    return;
  }
  el.innerHTML = items.map(renderNewsCardHtml).join('');
}

function renderNewsView() {
  const items = state.dashboard?.news?.items || [];
  const bookmarks = new Set(state.dashboard?.bookmarks || []);

  // Topic pills
  const topicCounts = new Map();
  for (const item of items) {
    for (const t of item.topics || []) {
      topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
    }
  }
  const sortedTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]);
  const pillsHtml = [
    `<button class="topic-chip ${state.newsTopic === 'all' ? 'active' : ''}" data-news-topic="all">全部主題 (${items.length})</button>`,
    ...sortedTopics.map(
      ([topic, count]) =>
        `<button class="topic-chip ${state.newsTopic === topic ? 'active' : ''}" data-news-topic="${esc(topic)}">${esc(topic)} (${count})</button>`,
    ),
  ].join('');
  document.getElementById('newsTopicPills').innerHTML = pillsHtml;

  // Source health bar
  const sources = state.dashboard?.news?.sources || [];
  document.getElementById('newsSourceStatusBar').innerHTML =
    `<span>抓取來源狀態：</span>` +
    sources
      .map(
        (s) => `
        <span class="source-dot-chip" title="${esc(s.error || `${s.latencyMs}ms`)}">
          <span class="${s.status === 'live' ? 'dot-ok' : 'dot-err'}"></span>
          ${esc(s.name)} (${s.count} 則)
        </span>
      `,
      )
      .join('');

  // Filter items
  const kw = state.newsSearch.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (state.newsTopic !== 'all' && !(item.topics || []).includes(state.newsTopic)) return false;
    if (state.newsSentiment === 'bookmarked' && !bookmarks.has(item.id)) return false;
    if (
      ['bullish', 'bearish', 'neutral'].includes(state.newsSentiment) &&
      item.sentiment !== state.newsSentiment
    ) {
      return false;
    }
    if (kw) {
      const hay = `${item.title} ${item.summary} ${item.publisher} ${(item.tickers || []).join(' ')} ${(item.topics || []).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });

  const listEl = document.getElementById('fullNewsList');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-state">找不到符合篩選條件的財經新聞，請嘗試清除搜尋字詞或切換分類。</div>`;
    return;
  }
  listEl.innerHTML = filtered.map(renderNewsCardHtml).join('');
}

function renderBriefingStudio() {
  const d = state.dashboard;
  if (!d) return;
  const brief = state.activeBriefing || d.briefing;
  if (!brief) return;

  document.getElementById('briefingMetaLabel').textContent =
    `${brief.dateKey || ''} · ${brief.taipeiTime || ''} · ${brief.mode === 'live' ? '即時抓取' : '離線示範'}`;
  document.getElementById('briefingTitle').textContent = brief.headline || '每日財經匯總報告';

  // Rendered structured view
  const quotes = d.markets?.quotes || [];
  const validQuotes = quotes.filter((q) => typeof q.price === 'number');

  const renderedEl = document.getElementById('briefingRendered');
  const aiBlock = brief.aiCommentary
    ? `
      <div class="brief-block brief-ai-block">
        <h3>AI 深度財經點評 (${esc(brief.aiCommentary.model)})</h3>
        <div style="white-space:pre-wrap;font-size:0.88rem;line-height:1.7">${esc(brief.aiCommentary.commentary)}</div>
      </div>
    `
    : '';

  const focusBlock = brief.customFocus
    ? `
      <div class="brief-block">
        <h3>專題關鍵字追蹤：「${esc(brief.customFocus)}」（${brief.focusNews?.length || 0} 則）</h3>
        ${
          (brief.focusNews || []).length === 0
            ? `<p class="card-subtitle">今日新聞尚未匹配到與「${esc(brief.customFocus)}」直接相關之標題。</p>`
            : `<ul class="takeaway-list">${brief.focusNews
                .map(
                  (n) =>
                    `<li class="takeaway-item"><span>${esc(n.title)} <small style="color:var(--text-muted)">(${esc(n.publisher)})</small></span></li>`,
                )
                .join('')}</ul>`
        }
      </div>
    `
    : '';

  renderedEl.innerHTML = `
    ${aiBlock}
    <div class="brief-block">
      <h3>一、核心市場摘要</h3>
      <ul class="takeaway-list">
        ${(brief.takeaways || [])
          .map(
            (t) =>
              `<li class="takeaway-item"><span class="takeaway-tag">${esc(t.category)}</span><span>${esc(t.text)}</span></li>`,
          )
          .join('')}
      </ul>
    </div>

    ${focusBlock}

    <div class="brief-block">
      <h3>二、主要市場行情快照（${validQuotes.length} 項標的）</h3>
      <div class="brief-table-wrap">
        <table class="brief-table">
          <thead>
            <tr>
              <th>標的</th>
              <th>代號</th>
              <th>分類</th>
              <th class="right">最新報價</th>
              <th class="right">漲跌幅</th>
              <th class="right">更新日期</th>
            </tr>
          </thead>
          <tbody>
            ${validQuotes
              .map(
                (q) => `
                <tr>
                  <td><strong>${esc(q.name)}</strong></td>
                  <td style="font-family:var(--font-mono);color:var(--text-muted)">${esc(q.symbol)}</td>
                  <td>${esc(CAT_LABELS[q.category] || q.category)}</td>
                  <td class="right num">${fmtPrice(q.price, q.symbol)}</td>
                  <td class="right num ${toneClass(q.changePercent)}" style="font-weight:700">${fmtPct(q.changePercent)}</td>
                  <td class="right num" style="font-size:0.78rem;color:var(--text-muted)">${esc(fmtMarketTime(q.marketTime || d.updatedAt))}</td>
                </tr>
              `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="brief-block">
      <h3>三、主題分類新聞焦點歸納</h3>
      ${(brief.topics || [])
        .slice(0, 5)
        .map(
          (g) => `
          <div style="margin-bottom:14px">
            <div class="sub-label">${esc(g.topic)}（${g.count} 則 ｜ 偏多 ${g.bullish} / 偏空 ${g.bearish}）</div>
            <ul class="takeaway-list">
              ${(g.items || [])
                .slice(0, 3)
                .map((n) => {
                  const titleLink = n.link
                    ? `<a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none">${esc(n.title)}</a>`
                    : esc(n.title);
                  return `<li class="takeaway-item"><span>${titleLink} <small style="color:var(--text-muted)">— ${esc(n.publisher)}</small></span></li>`;
                })
                .join('')}
            </ul>
          </div>
        `,
        )
        .join('')}
    </div>
  `;

  document.getElementById('briefingMarkdown').textContent = brief.markdown || '';

  // Toggle rendered vs markdown
  if (state.briefingViewMode === 'markdown') {
    renderedEl.classList.add('hidden');
    document.getElementById('briefingMarkdown').classList.remove('hidden');
  } else {
    renderedEl.classList.remove('hidden');
    document.getElementById('briefingMarkdown').classList.add('hidden');
  }

  // Notes list
  const notes = d.notes || [];
  document.getElementById('notesList').innerHTML =
    notes.length === 0
      ? `<li class="card-subtitle">尚未加入觀察筆記</li>`
      : notes
          .map(
            (n) => `
            <li class="note-item">
              <span>${esc(n.text)}</span>
              <button class="btn btn-danger-ghost btn-xs" data-delete-note="${esc(n.id)}" title="刪除">✕</button>
            </li>
          `,
          )
          .join('');

  // Archives list
  const archives = d.archives || [];
  document.getElementById('archivesList').innerHTML =
    archives.length === 0
      ? `<div class="card-subtitle">尚未儲存歷史日報</div>`
      : archives
          .map(
            (a) => `
            <div class="archive-item" data-load-archive="${esc(a.id)}">
              <div style="min-width:0">
                <div class="archive-date">${esc(a.dateKey)} · ${a.sentimentScore}分</div>
                <div class="archive-title">${esc(a.headline)}</div>
              </div>
              <button class="btn btn-danger-ghost btn-xs" data-delete-archive="${esc(a.id)}" title="刪除存檔">✕</button>
            </div>
          `,
          )
          .join('');
}

function renderSourcesManager() {
  const d = state.dashboard;
  if (!d) return;

  document.getElementById('watchlistManagerList').innerHTML = (d.watchlist || [])
    .map(
      (w) => `
      <div class="manager-row">
        <div class="manager-row-info">
          <div class="manager-row-title">${esc(w.name)}</div>
          <div class="manager-row-sub">${esc(w.symbol)} · ${esc(CAT_LABELS[w.category] || w.category)}</div>
        </div>
        <div class="manager-row-actions">
          <button class="btn btn-danger-ghost btn-xs" data-remove-ticker="${esc(w.symbol)}">移除</button>
        </div>
      </div>
    `,
    )
    .join('');

  document.getElementById('sourcesManagerList').innerHTML = (d.sources || [])
    .map(
      (s) => `
      <div class="manager-row">
        <div class="manager-row-info">
          <div class="manager-row-title">${esc(s.name)} <span class="quote-cat-tag">${esc(s.lang)}</span></div>
          <div class="manager-row-sub">${esc(s.url)}</div>
        </div>
        <div class="manager-row-actions">
          <label style="display:flex;align-items:center;gap:4px;font-size:0.78rem;cursor:pointer">
            <input type="checkbox" ${s.enabled !== false ? 'checked' : ''} data-toggle-source="${esc(s.id)}" />
            啟用
          </label>
          <button class="btn btn-danger-ghost btn-xs" data-remove-source="${esc(s.id)}">刪除</button>
        </div>
      </div>
    `,
    )
    .join('');
}

function renderAll() {
  renderHeaderStatus();
  renderTickerStrip();
  renderOverview();
  renderNewsView();
  renderBriefingStudio();
  renderSourcesManager();
}

// ---------- Ticker Detail Modal & Interactive Chart ----------
async function openTickerModal(symbol) {
  const quotes = state.dashboard?.markets?.quotes || [];
  const quote = quotes.find((q) => q.symbol === symbol) || { symbol, name: symbol };
  state.activeTicker = quote;
  state.activeRange = '1mo';

  document.getElementById('modalTickerTitle').textContent = quote.name || symbol;
  document.getElementById('modalTickerSymbol').textContent = symbol;
  document.getElementById('modalTickerPriceRow').innerHTML = `
    <span class="quote-price num">${fmtPrice(quote.price, symbol)}</span>
    <span class="quote-change num ${badgeClass(quote.changePercent)}">${fmtPct(quote.changePercent)}</span>
    <span style="font-size:0.78rem;color:var(--text-muted)">${esc(quote.currency || '')} ${esc(quote.exchangeName || '')} · 更新日期：${esc(fmtMarketTime(quote.marketTime || state.dashboard?.updatedAt))}</span>
  `;

  // Stats
  document.getElementById('modalTickerStats').innerHTML = `
    <div class="stat-box"><div class="stat-label">前日收盤</div><div class="stat-value">${fmtPrice(quote.previousClose)}</div></div>
    <div class="stat-box"><div class="stat-label">今日最高</div><div class="stat-value">${fmtPrice(quote.dayHigh)}</div></div>
    <div class="stat-box"><div class="stat-label">今日最低</div><div class="stat-value">${fmtPrice(quote.dayLow)}</div></div>
    <div class="stat-box"><div class="stat-label">52週高點</div><div class="stat-value">${fmtPrice(quote.fiftyTwoWeekHigh)}</div></div>
    <div class="stat-box"><div class="stat-label">52週低點</div><div class="stat-value">${fmtPrice(quote.fiftyTwoWeekLow)}</div></div>
    <div class="stat-box"><div class="stat-label">成交量</div><div class="stat-value">${fmtVolume(quote.volume)}</div></div>
  `;

  // Related news
  const allNews = state.dashboard?.news?.items || [];
  const related = allNews.filter(
    (n) =>
      (n.tickers || []).includes(symbol) ||
      (quote.name && n.title.includes(quote.name)),
  );
  document.getElementById('modalRelatedNews').innerHTML =
    related.length === 0
      ? `<div class="card-subtitle">今日暫無直接提及此標的的新聞標題。</div>`
      : related.slice(0, 4).map(renderNewsCardHtml).join('');

  // Reset range buttons
  document.querySelectorAll('#chartRangeControls .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.range === state.activeRange);
  });

  document.getElementById('tickerModal').classList.remove('hidden');
  await loadTickerChart(symbol, state.activeRange);
}

async function loadTickerChart(symbol, range) {
  const container = document.getElementById('detailChartContainer');
  container.innerHTML = `<div class="empty-state" style="border:none">載入歷史走勢圖中...</div>`;
  try {
    if (IS_STATIC) {
      const res = await fetch(`./data/history/${safeSymbolFile(symbol)}.json?t=${Date.now()}`);
      if (!res.ok) throw new Error('尚未快取此標的歷史資料');
      const full = await res.json();
      const allPts = full.points || [];
      const sliceCount = { '5d': 5, '1mo': 22, '3mo': 65, '6mo': 128, '1y': 300 }[range] || 22;
      renderInteractiveChart(container, allPts.slice(-sliceCount));
      return;
    }
    const data = await api(`/api/ticker/${encodeURIComponent(symbol)}/history?range=${encodeURIComponent(range)}`);
    renderInteractiveChart(container, data.points || []);
  } catch (err) {
    container.innerHTML = `<div class="empty-state" style="border:none">無法載入走勢資料：${esc(err.message)}</div>`;
  }
}

function renderInteractiveChart(container, points) {
  if (!points || points.length < 2) {
    container.innerHTML = `<div class="empty-state" style="border:none">此區間無足夠走勢點位</div>`;
    return;
  }

  const w = 700;
  const h = 210;
  const padL = 56;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const closes = points.map((p) => p.c);
  const minVal = Math.min(...closes);
  const maxVal = Math.max(...closes);
  const span = maxVal - minVal || 1;
  const isUp = closes[closes.length - 1] >= closes[0];
  const color = isUp ? 'var(--up)' : 'var(--down)';

  const coords = points.map((p, i) => ({
    x: padL + (i / (points.length - 1)) * plotW,
    y: padT + (1 - (p.c - minVal) / span) * plotH,
    p,
  }));

  const lineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaStr = `${padL},${padT + plotH} ${lineStr} ${padL + plotW},${padT + plotH}`;

  // Y-axis grid ticks
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const val = minVal + span * (1 - ratio);
    const y = padT + plotH * ratio;
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" />
      <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">${fmtPrice(val)}</text>
    `;
  });

  // X-axis sample labels
  const fmtDate = (ts) => {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  const xIndices = [0, Math.floor(points.length / 2), points.length - 1];
  const xTicks = xIndices.map((idx) => {
    const c = coords[idx];
    return `<text x="${c.x.toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="var(--text-muted)" font-size="10" font-family="var(--font-mono)">${fmtDate(c.p.t)}</text>`;
  });

  container.innerHTML = `
    <svg id="interactiveChartSvg" width="100%" height="100%" viewBox="0 0 ${w} ${h}" style="display:block;cursor:crosshair">
      ${yTicks.join('')}
      ${xTicks.join('')}
      <polygon points="${areaStr}" fill="${color}" fill-opacity="0.14" />
      <polyline points="${lineStr}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
      <line id="chartHoverLine" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="var(--text-muted)" stroke-dasharray="3 3" visibility="hidden" />
      <circle id="chartHoverDot" cx="0" cy="0" r="4.5" fill="${color}" stroke="var(--bg-card)" stroke-width="2" visibility="hidden" />
    </svg>
  `;

  const svg = container.querySelector('#interactiveChartSvg');
  const vLine = svg.querySelector('#chartHoverLine');
  const dot = svg.querySelector('#chartHoverDot');
  const readout = document.getElementById('chartHoverReadout');

  svg.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    const clamped = Math.max(padL, Math.min(padL + plotW, relX));
    const idx = Math.round(((clamped - padL) / plotW) * (coords.length - 1));
    const target = coords[idx];
    if (!target) return;
    vLine.setAttribute('x1', target.x.toFixed(1));
    vLine.setAttribute('x2', target.x.toFixed(1));
    vLine.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', target.x.toFixed(1));
    dot.setAttribute('cy', target.y.toFixed(1));
    dot.setAttribute('visibility', 'visible');

    const dateStr = new Date(target.p.t).toLocaleDateString('zh-TW');
    readout.textContent = `${dateStr} ｜ 收盤 ${fmtPrice(target.p.c)} ｜ 高 ${fmtPrice(target.p.h)} ｜ 低 ${fmtPrice(target.p.l)}`;
  });

  svg.addEventListener('mouseleave', () => {
    vLine.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    readout.textContent = '滑鼠移動至走勢圖檢視每日收盤價';
  });
}

// ---------- Data Actions ----------
async function loadDashboard() {
  try {
    let data;
    if (IS_STATIC) {
      const res = await fetch(`./data/dashboard.json?t=${Date.now()}`);
      if (!res.ok) throw new Error(`無法讀取靜態快照 (${res.status})`);
      data = await res.json();
      data._baseBriefing = structuredClone(data.briefing);
      data.bookmarks = readLocalJson(STATIC_BOOKMARKS_KEY, []);
      data.notes = readLocalJson(STATIC_NOTES_KEY, []);
    } else {
      data = await api('/api/dashboard');
    }
    state.dashboard = data;
    state.activeBriefing = data.briefing;
    if (IS_STATIC) {
      applyStaticCustomizationsToBriefing(document.getElementById('focusKeywordInput')?.value || '');
      const refreshSpan = document.querySelector('#btnRefresh span');
      if (refreshSpan) refreshSpan.textContent = '重載最新排程資料';
      const updatedEl = document.getElementById('lastUpdated');
      if (updatedEl) {
        updatedEl.title = 'GitHub Actions 每日 08:30 / 13:30 / 22:00 (UTC+8) 自動更新';
      }
    }
    if (data.settings?.colorScheme && !localStorage.getItem('finpulse-color-scheme')) {
      state.colorScheme = data.settings.colorScheme;
      applyAppearance();
    }
    renderAll();
  } catch (err) {
    showToast(`載入失敗：${err.message}`, 'error');
  }
}

async function triggerRefresh() {
  const btn = document.getElementById('btnRefresh');
  btn.disabled = true;
  btn.classList.add('is-spinning');
  try {
    if (IS_STATIC) {
      await loadDashboard();
      showToast('已重新載入最新發布快照（每日 08:30 / 13:30 / 22:00 自動抓取更新）', 'success');
      return;
    }
    const data = await api('/api/refresh', {
      method: 'POST',
      body: JSON.stringify({
        customFocus: document.getElementById('focusKeywordInput').value || '',
      }),
    });
    state.dashboard = { ...state.dashboard, ...data };
    state.activeBriefing = data.briefing;
    renderAll();
    showToast(
      data.mode === 'live'
        ? `已完成即時抓取（${data.markets?.meta?.liveCount || 0} 標的、${data.news?.items?.length || 0} 則新聞）`
        : '目前處於離線模式，已更新示範快照',
      data.mode === 'live' ? 'success' : 'info',
    );
  } catch (err) {
    showToast(`更新失敗：${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-spinning');
  }
}

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.view === viewName);
  });
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

async function copyCurrentMarkdown() {
  const md = (state.activeBriefing || state.dashboard?.briefing)?.markdown || '';
  if (!md) return;
  try {
    await navigator.clipboard.writeText(md);
    showToast('已複製 Markdown 每日財經匯總至剪貼簿', 'success');
  } catch {
    showToast('瀏覽器禁止自動複製，請切換至「Markdown 原始碼」手動複製', 'error');
  }
}

function openSettingsModal() {
  const s = state.dashboard?.settings || {};
  document.getElementById('settingAutoRefresh').value = s.autoRefreshMinutes ?? 30;
  document.getElementById('settingColorScheme').value = state.colorScheme;
  document.getElementById('settingAiProvider').value = s.aiProvider || 'none';
  document.getElementById('settingAiModel').value = s.aiModel || 'gemini-2.5-flash';
  document.getElementById('settingAiBaseUrl').value = s.aiBaseUrl || 'https://api.openai.com/v1';
  document.getElementById('settingAiApiKey').value = s.aiApiKey || '';

  const next = state.dashboard?.scheduler?.nextScheduledRefresh;
  document.getElementById('nextScheduleHint').textContent = next
    ? `下次自動抓取排程：${fmtClock(next)}`
    : IS_STATIC
      ? 'GitHub Actions 每日 08:30 / 13:30 / 22:00 (UTC+8) 自動抓取'
      : '目前未啟用背景自動抓取';

  document.getElementById('settingsModal').classList.remove('hidden');
}

// ---------- Manual Data Source Sync (Local & GitHub Actions) ----------
async function fetchWorkflowRuns() {
  const listEl = document.getElementById('syncRunsList');
  if (!listEl) return [];
  listEl.innerHTML = `<div class="card-subtitle">正在讀取 GitHub Actions 最新執行紀錄...</div>`;
  try {
    const token = localStorage.getItem(GH_TOKEN_KEY) || '';
    const headers = { Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(
      `https://api.github.com/repos/${GH_REPO}/actions/workflows/${GH_WORKFLOW}/runs?per_page=3&t=${Date.now()}`,
      { headers },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const runs = data.workflow_runs || [];
    if (runs.length === 0) {
      listEl.innerHTML = `<div class="card-subtitle">尚無執行紀錄</div>`;
      return [];
    }
    const eventLabel = {
      schedule: '定時排程',
      workflow_dispatch: '手動觸發',
      push: '程式碼更新',
    };
    const statusBadge = (run) => {
      if (run.status !== 'completed') {
        return `<span class="sent-badge badge-flat">執行中 (${esc(run.status)})</span>`;
      }
      if (run.conclusion === 'success') {
        return `<span class="sent-badge" style="color:#10b981;background:rgba(16,185,129,0.14)">更新成功</span>`;
      }
      return `<span class="sent-badge badge-down">${esc(run.conclusion || '失敗')}</span>`;
    };
    listEl.innerHTML = runs
      .map(
        (r) => `
        <div class="sync-run-row">
          <div>
            <a href="${esc(r.html_url)}" target="_blank" rel="noopener noreferrer">
              ${esc(eventLabel[r.event] || r.event)} · ${esc(fmtClock(r.created_at))}
            </a>
          </div>
          ${statusBadge(r)}
        </div>
      `,
      )
      .join('');
    return runs;
  } catch (err) {
    listEl.innerHTML = `<div class="card-subtitle">無法讀取遠端紀錄：${esc(err.message)}</div>`;
    return [];
  }
}

function openManualSyncModal() {
  if (!IS_STATIC) {
    triggerRefresh();
    return;
  }
  const savedToken = localStorage.getItem(GH_TOKEN_KEY) || '';
  document.getElementById('ghTokenInput').value = savedToken;
  const progressBox = document.getElementById('syncProgressBox');
  progressBox.classList.add('hidden');
  progressBox.textContent = '';
  document.getElementById('manualSyncModal').classList.remove('hidden');
  fetchWorkflowRuns();
}

async function dispatchRemoteWorkflow() {
  const tokenInput = document.getElementById('ghTokenInput').value.trim();
  const token = tokenInput || localStorage.getItem(GH_TOKEN_KEY) || '';
  if (!token) {
    showToast('請先貼上具備 Actions 權限的 GitHub Token，或使用下方「方式二」直接於 GitHub 觸發', 'error');
    document.getElementById('ghTokenInput').focus();
    return;
  }

  const btn = document.getElementById('btnDispatchWorkflow');
  const progressBox = document.getElementById('syncProgressBox');
  btn.disabled = true;
  btn.textContent = '正在送出遠端抓取指令...';
  progressBox.classList.remove('hidden');
  progressBox.textContent = '正在呼叫 GitHub Actions 啟動最新行情與 RSS 新聞抓取...';

  const triggerStartedAt = Date.now();
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GH_REPO}/actions/workflows/${GH_WORKFLOW}/dispatches`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref: 'main' }),
      },
    );

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'Token 權限不足或無效，請確認已勾選 Actions: Read and write'
          : errBody.message || `GitHub API 錯誤 (${res.status})`,
      );
    }

    localStorage.setItem(GH_TOKEN_KEY, token);
    showToast('已成功觸發遠端資料來源抓取！約需 20–30 秒完成部署', 'success');
    btn.textContent = '遠端抓取與部署中...';
    progressBox.textContent = '已觸發更新任務，正在等待 GitHub Actions 抓取最新股價與新聞並發布網站...';

    // Poll workflow run status up to ~90 seconds
    for (let attempt = 0; attempt < 22; attempt++) {
      await new Promise((r) => setTimeout(r, 4000));
      const runs = await fetchWorkflowRuns();
      const latest = runs[0];
      if (!latest) continue;
      const createdMs = new Date(latest.created_at).getTime();
      if (createdMs >= triggerStartedAt - 15000) {
        if (latest.status !== 'completed') {
          progressBox.textContent = `任務執行中（狀態：${latest.status === 'queued' ? '排隊中' : '抓取資料並部署中'}），請稍候...`;
        } else if (latest.conclusion === 'success') {
          progressBox.textContent = '遠端資料抓取與網站部署完成！正在自動載入最新財經資料...';
          await new Promise((r) => setTimeout(r, 2500));
          await loadDashboard();
          progressBox.textContent = `已完成更新！（最新資料時間：${fmtClock(state.dashboard?.updatedAt)}）`;
          showToast('已自動載入最新抓取的財經行情與新聞！', 'success');
          return;
        } else {
          throw new Error(`遠端更新任務結束狀態：${latest.conclusion}`);
        }
      }
    }
    progressBox.textContent = '任務仍在背景部署中，稍候點擊「重新載入目前最新發布快照」即可取得更新。';
  } catch (err) {
    progressBox.textContent = `觸發失敗：${err.message}`;
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '立即抓取所有資料來源並更新網站';
  }
}

// ---------- Event Listeners ----------
function bindEvents() {
  // Navigation tabs
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });

  // Topbar actions
  document.getElementById('btnRefresh').addEventListener('click', triggerRefresh);
  document.getElementById('btnRetryLive').addEventListener('click', triggerRefresh);
  document.getElementById('btnManualSync').addEventListener('click', openManualSyncModal);
  document.getElementById('btnSourcesManualSync').addEventListener('click', openManualSyncModal);
  document.getElementById('btnCheckSyncRuns').addEventListener('click', fetchWorkflowRuns);
  document.getElementById('btnDispatchWorkflow').addEventListener('click', dispatchRemoteWorkflow);
  document.getElementById('btnSaveGhToken').addEventListener('click', () => {
    const val = document.getElementById('ghTokenInput').value.trim();
    if (!val) {
      showToast('請先貼上 GitHub Token', 'error');
      return;
    }
    localStorage.setItem(GH_TOKEN_KEY, val);
    showToast('已將 Token 儲存於此瀏覽器本機', 'success');
  });
  document.getElementById('btnClearGhToken').addEventListener('click', () => {
    localStorage.removeItem(GH_TOKEN_KEY);
    document.getElementById('ghTokenInput').value = '';
    showToast('已清除本機儲存的 GitHub Token', 'info');
  });
  document.getElementById('btnReloadSnapshotNow').addEventListener('click', async () => {
    await triggerRefresh();
    document.getElementById('manualSyncModal').classList.add('hidden');
  });

  document.getElementById('btnTheme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('finpulse-theme', state.theme);
    applyAppearance();
  });

  document.getElementById('btnColorScheme').addEventListener('click', async () => {
    state.colorScheme = state.colorScheme === 'tw' ? 'us' : 'tw';
    localStorage.setItem('finpulse-color-scheme', state.colorScheme);
    applyAppearance();
    try {
      await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ colorScheme: state.colorScheme }),
      });
    } catch {
      // ignore offline preference sync failure
    }
  });

  document.getElementById('btnSettings').addEventListener('click', openSettingsModal);
  document.getElementById('btnQuickCopyMd').addEventListener('click', copyCurrentMarkdown);
  document.getElementById('btnCopyMarkdown').addEventListener('click', copyCurrentMarkdown);
  document.getElementById('btnGoBriefing').addEventListener('click', () => switchView('briefing'));
  document.getElementById('btnViewAllNews').addEventListener('click', () => switchView('news'));
  document.getElementById('btnOpenAddTicker').addEventListener('click', () => {
    switchView('sources');
    document.getElementById('tickerSymbolInput').focus();
  });

  // Market category filter
  document.getElementById('marketCategoryFilter').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    state.marketCategory = btn.dataset.cat;
    document.querySelectorAll('#marketCategoryFilter .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    renderQuotesGrid();
  });

  // News search & filters
  document.getElementById('newsSearchInput').addEventListener('input', (e) => {
    state.newsSearch = e.target.value;
    renderNewsView();
  });
  document.getElementById('newsSentimentFilter').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sent]');
    if (!btn) return;
    state.newsSentiment = btn.dataset.sent;
    document.querySelectorAll('#newsSentimentFilter .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    renderNewsView();
  });
  document.getElementById('newsTopicPills').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-news-topic]');
    if (!chip) return;
    state.newsTopic = chip.dataset.newsTopic;
    renderNewsView();
  });

  // Briefing studio controls
  document.getElementById('briefingViewMode').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    state.briefingViewMode = btn.dataset.mode;
    document.querySelectorAll('#briefingViewMode .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    renderBriefingStudio();
  });

  document.getElementById('btnRegenerateBrief').addEventListener('click', async () => {
    const customFocus = document.getElementById('focusKeywordInput').value.trim();
    if (IS_STATIC) {
      applyStaticCustomizationsToBriefing(customFocus);
      renderAll();
      showToast('已套用專題關鍵字並更新匯總內容', 'success');
      return;
    }
    try {
      const res = await api('/api/briefing/generate', {
        method: 'POST',
        body: JSON.stringify({ customFocus, saveArchive: false }),
      });
      state.dashboard.briefing = res.briefing;
      state.activeBriefing = res.briefing;
      renderAll();
      showToast('已重新匯總今日財經報告', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btnSaveArchive').addEventListener('click', async () => {
    const customFocus = document.getElementById('focusKeywordInput').value.trim();
    if (IS_STATIC) {
      showToast('GitHub Pages 模式已由排程自動存檔日報，也可點擊下方「下載 .md」另存本機', 'info');
      return;
    }
    try {
      const res = await api('/api/briefing/generate', {
        method: 'POST',
        body: JSON.stringify({ customFocus, saveArchive: true }),
      });
      state.dashboard.briefing = res.briefing;
      state.activeBriefing = res.briefing;
      state.dashboard.archives = res.archives;
      renderAll();
      showToast('已儲存至歷史日報存檔庫', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btnAiEnhance').addEventListener('click', async () => {
    if (IS_STATIC) {
      showToast('AI 深度點評需在安全本機伺服器模式 (npm start) 執行以保護你的 API 金鑰', 'info');
      return;
    }
    const btn = document.getElementById('btnAiEnhance');
    btn.disabled = true;
    btn.textContent = 'AI 撰寫分析中...';
    try {
      const res = await api('/api/briefing/ai', {
        method: 'POST',
        body: JSON.stringify({
          customPrompt: document.getElementById('focusKeywordInput').value.trim(),
          saveArchive: true,
        }),
      });
      state.dashboard.briefing = res.briefing;
      state.activeBriefing = res.briefing;
      state.dashboard.archives = res.archives;
      renderAll();
      showToast('AI 深度財經點評已生成並併入報告', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'AI 深度財經點評';
    }
  });

  document.getElementById('btnDownloadMd').addEventListener('click', () => {
    const brief = state.activeBriefing || state.dashboard?.briefing;
    if (!brief) return;
    downloadFile(`finpulse-brief-${brief.dateKey}.md`, brief.markdown || '', 'text/markdown;charset=utf-8');
  });

  document.getElementById('btnDownloadJson').addEventListener('click', () => {
    const brief = state.activeBriefing || state.dashboard?.briefing;
    if (!brief) return;
    downloadFile(
      `finpulse-brief-${brief.dateKey}.json`,
      JSON.stringify(brief, null, 2),
      'application/json;charset=utf-8',
    );
  });

  // Personal notes
  document.getElementById('noteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('noteInput');
    const text = input.value.trim();
    if (!text) return;
    if (IS_STATIC) {
      const notes = state.dashboard.notes || [];
      notes.unshift({ id: `note-${Date.now()}`, text: text.slice(0, 400), createdAt: new Date().toISOString() });
      state.dashboard.notes = notes.slice(0, 30);
      localStorage.setItem(STATIC_NOTES_KEY, JSON.stringify(state.dashboard.notes));
      applyStaticCustomizationsToBriefing(document.getElementById('focusKeywordInput').value || '');
      input.value = '';
      renderAll();
      showToast('已儲存筆記至瀏覽器並更新匯總', 'success');
      return;
    }
    try {
      const res = await api('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      state.dashboard.notes = res.notes;
      state.dashboard.briefing = res.briefing;
      state.activeBriefing = res.briefing;
      input.value = '';
      renderAll();
      showToast('已新增觀察筆記並更新匯總', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Watchlist add
  document.getElementById('addTickerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (IS_STATIC) {
      showToast('線上版請直接編輯 GitHub 儲存庫的 src/config.js 來新增永久追蹤標的', 'info');
      return;
    }
    const symbol = document.getElementById('tickerSymbolInput').value.trim();
    const name = document.getElementById('tickerNameInput').value.trim();
    const category = document.getElementById('tickerCatSelect').value;
    try {
      const res = await api('/api/watchlist', {
        method: 'POST',
        body: JSON.stringify({ symbol, name, category }),
      });
      state.dashboard.watchlist = res.watchlist;
      state.dashboard.markets = res.markets;
      state.dashboard.briefing = res.briefing;
      state.activeBriefing = res.briefing;
      e.target.reset();
      renderAll();
      showToast(`已新增追蹤標的 ${symbol.toUpperCase()}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Source add
  document.getElementById('addSourceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (IS_STATIC) {
      showToast('線上版請直接編輯 GitHub 儲存庫的 src/config.js 來新增 RSS 來源', 'info');
      return;
    }
    const name = document.getElementById('sourceNameInput').value.trim();
    const url = document.getElementById('sourceUrlInput').value.trim();
    const lang = document.getElementById('sourceLangSelect').value;
    try {
      const res = await api('/api/sources', {
        method: 'POST',
        body: JSON.stringify({ name, url, lang }),
      });
      state.dashboard.sources = res.sources;
      e.target.reset();
      renderSourcesManager();
      showToast(`已新增 RSS 來源「${name}」，點擊「立即抓取更新」即可載入`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Settings form save
  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      autoRefreshMinutes: Number(document.getElementById('settingAutoRefresh').value || 0),
      colorScheme: document.getElementById('settingColorScheme').value,
      aiProvider: document.getElementById('settingAiProvider').value,
      aiModel: document.getElementById('settingAiModel').value.trim(),
      aiBaseUrl: document.getElementById('settingAiBaseUrl').value.trim(),
      aiApiKey: document.getElementById('settingAiApiKey').value.trim(),
    };
    if (IS_STATIC) {
      state.colorScheme = payload.colorScheme;
      localStorage.setItem('finpulse-color-scheme', state.colorScheme);
      applyAppearance();
      document.getElementById('settingsModal').classList.add('hidden');
      showToast('已儲存配色慣例（排程時間由 GitHub Actions 控管：08:30 / 13:30 / 22:00）', 'success');
      return;
    }
    try {
      const res = await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      state.dashboard.settings = res.settings;
      state.dashboard.scheduler = res.scheduler;
      state.colorScheme = payload.colorScheme;
      localStorage.setItem('finpulse-color-scheme', state.colorScheme);
      applyAppearance();
      document.getElementById('settingsModal').classList.add('hidden');
      showToast('設定已儲存', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Chart range switcher
  document.getElementById('chartRangeControls').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-range]');
    if (!btn || !state.activeTicker) return;
    state.activeRange = btn.dataset.range;
    document.querySelectorAll('#chartRangeControls .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    loadTickerChart(state.activeTicker.symbol, state.activeRange);
  });

  // Global delegated click handlers
  document.addEventListener('click', async (e) => {
    // Close modal
    const closeTarget = e.target.closest('[data-close-modal]');
    if (closeTarget) {
      document.getElementById(closeTarget.dataset.closeModal).classList.add('hidden');
      return;
    }

    // Toggle bookmark
    const bmBtn = e.target.closest('[data-toggle-bookmark]');
    if (bmBtn) {
      e.stopPropagation();
      const id = bmBtn.dataset.toggleBookmark;
      if (IS_STATIC) {
        const list = state.dashboard.bookmarks || [];
        state.dashboard.bookmarks = list.includes(id) ? list.filter((b) => b !== id) : [id, ...list];
        localStorage.setItem(STATIC_BOOKMARKS_KEY, JSON.stringify(state.dashboard.bookmarks));
        applyStaticCustomizationsToBriefing(document.getElementById('focusKeywordInput').value || '');
        renderAll();
        return;
      }
      try {
        const res = await api('/api/bookmarks/toggle', {
          method: 'POST',
          body: JSON.stringify({ id }),
        });
        state.dashboard.bookmarks = res.bookmarks;
        state.dashboard.briefing = res.briefing;
        state.activeBriefing = res.briefing;
        renderAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    // Delete note
    const delNote = e.target.closest('[data-delete-note]');
    if (delNote) {
      const id = delNote.dataset.deleteNote;
      if (IS_STATIC) {
        state.dashboard.notes = (state.dashboard.notes || []).filter((n) => n.id !== id);
        localStorage.setItem(STATIC_NOTES_KEY, JSON.stringify(state.dashboard.notes));
        applyStaticCustomizationsToBriefing(document.getElementById('focusKeywordInput').value || '');
        renderAll();
        return;
      }
      try {
        const res = await api(`/api/notes/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        state.dashboard.notes = res.notes;
        state.dashboard.briefing = res.briefing;
        state.activeBriefing = res.briefing;
        renderAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    // Delete archive
    const delArchive = e.target.closest('[data-delete-archive]');
    if (delArchive) {
      e.stopPropagation();
      if (IS_STATIC) {
        showToast('歷史存檔由 GitHub 儲存庫維護，無法從線上預覽頁直接刪除', 'info');
        return;
      }
      try {
        const res = await api(`/api/briefings/${encodeURIComponent(delArchive.dataset.deleteArchive)}`, {
          method: 'DELETE',
        });
        state.dashboard.archives = res.archives;
        renderAll();
        showToast('已刪除歷史日報', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    // Load archive
    const loadArchive = e.target.closest('[data-load-archive]');
    if (loadArchive) {
      const archiveId = loadArchive.dataset.loadArchive;
      try {
        if (IS_STATIC) {
          const res = await fetch(`./data/briefings/${encodeURIComponent(archiveId)}.json?t=${Date.now()}`);
          if (!res.ok) throw new Error('讀取歷史日報失敗');
          const brief = await res.json();
          state.activeBriefing = brief;
          renderBriefingStudio();
          showToast(`已載入 ${brief.dateKey} 歷史日報`, 'info');
          return;
        }
        const res = await api(`/api/briefings/${encodeURIComponent(archiveId)}`);
        state.activeBriefing = res.briefing;
        renderBriefingStudio();
        showToast(`已載入 ${res.briefing.dateKey} 歷史日報`, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    // Remove ticker
    const rmTicker = e.target.closest('[data-remove-ticker]');
    if (rmTicker) {
      if (IS_STATIC) {
        showToast('線上版請直接編輯 GitHub 儲存庫的 src/config.js 來移除追蹤標的', 'info');
        return;
      }
      try {
        const res = await api(`/api/watchlist/${encodeURIComponent(rmTicker.dataset.removeTicker)}`, {
          method: 'DELETE',
        });
        state.dashboard.watchlist = res.watchlist;
        if (res.markets) state.dashboard.markets = res.markets;
        if (res.briefing) {
          state.dashboard.briefing = res.briefing;
          state.activeBriefing = res.briefing;
        }
        renderAll();
        showToast('已移除追蹤標的', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    // Remove RSS source
    const rmSource = e.target.closest('[data-remove-source]');
    if (rmSource) {
      if (IS_STATIC) {
        showToast('線上版請直接編輯 GitHub 儲存庫的 src/config.js 來管理 RSS 來源', 'info');
        return;
      }
      try {
        const res = await api(`/api/sources/${encodeURIComponent(rmSource.dataset.removeSource)}`, {
          method: 'DELETE',
        });
        state.dashboard.sources = res.sources;
        renderSourcesManager();
        showToast('已刪除新聞來源', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    // Open ticker detail modal
    const tickerEl = e.target.closest('[data-open-ticker]');
    if (tickerEl) {
      openTickerModal(tickerEl.dataset.openTicker);
    }
  });

  // Toggle RSS source checkbox
  document.addEventListener('change', async (e) => {
    const toggle = e.target.closest('[data-toggle-source]');
    if (!toggle) return;
    if (IS_STATIC) {
      toggle.checked = !toggle.checked;
      showToast('線上版請直接編輯 GitHub 儲存庫的 src/config.js 來開關 RSS 來源', 'info');
      return;
    }
    try {
      const res = await api(`/api/sources/${encodeURIComponent(toggle.dataset.toggleSource)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: toggle.checked }),
      });
      state.dashboard.sources = res.sources;
      showToast('已更新來源啟用狀態', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // ESC closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.getElementById('tickerModal').classList.add('hidden');
      document.getElementById('settingsModal').classList.add('hidden');
      document.getElementById('manualSyncModal').classList.add('hidden');
    }
  });
}

// ---------- Boot ----------
applyAppearance();
bindEvents();
loadDashboard();
