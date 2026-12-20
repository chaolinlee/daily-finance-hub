import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadStore,
  saveStore,
  loadCache,
  saveCache,
  saveBriefingArchive,
  listBriefingArchives,
  getBriefingArchive,
  deleteBriefingArchive,
} from './store.js';
import {
  fetchAllQuotes,
  fetchTickerChart,
  generateFallbackHistory,
} from './fetchers/markets.js';
import { fetchAllNews } from './fetchers/news.js';
import { generateDailyBriefing, generateAiEnhancement } from './summarizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

let store = loadStore();
let cache = loadCache();
let isRefreshing = false;
let refreshPromise = null;
let schedulerTimer = null;
let nextScheduledRefresh = null;

function sanitizeSettings(settings) {
  return {
    ...settings,
    aiApiKey: settings.aiApiKey ? '••••••••' : '',
    hasAiKey: Boolean(
      settings.aiApiKey ||
        (settings.aiProvider === 'gemini' ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY),
    ),
  };
}

export async function runFullRefresh({ saveArchive = false, customFocus = '' } = {}) {
  if (refreshPromise) return refreshPromise;
  isRefreshing = true;

  refreshPromise = (async () => {
    try {
      const [marketRes, newsRes] = await Promise.all([
        fetchAllQuotes(store.watchlist),
        fetchAllNews(store.sources, store.watchlist),
      ]);

      const overallMode =
        marketRes.mode === 'live' || newsRes.mode === 'live' ? 'live' : 'demo';

      const briefing = generateDailyBriefing({
        quotes: marketRes.quotes,
        news: newsRes.items,
        bookmarks: store.bookmarks,
        notes: store.notes,
        mode: overallMode,
        customFocus,
      });

      cache = {
        updatedAt: new Date().toISOString(),
        mode: overallMode,
        markets: marketRes,
        news: newsRes,
        briefing,
      };
      saveCache(cache);

      if (saveArchive) {
        saveBriefingArchive(briefing);
      }

      return cache;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

function rebuildBriefingFromCache(customFocus = '') {
  if (!cache) return null;
  const briefing = generateDailyBriefing({
    quotes: cache.markets?.quotes || [],
    news: cache.news?.items || [],
    bookmarks: store.bookmarks,
    notes: store.notes,
    mode: cache.mode || 'live',
    customFocus,
  });
  cache.briefing = briefing;
  saveCache(cache);
  return briefing;
}

function configureScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
    nextScheduledRefresh = null;
  }
  const mins = Number(store.settings.autoRefreshMinutes || 0);
  if (mins >= 5) {
    const ms = mins * 60 * 1000;
    nextScheduledRefresh = new Date(Date.now() + ms).toISOString();
    schedulerTimer = setInterval(async () => {
      nextScheduledRefresh = new Date(Date.now() + ms).toISOString();
      try {
        await runFullRefresh({ saveArchive: false });
      } catch (err) {
        console.error('[Scheduler] Auto-refresh error:', err?.message);
      }
    }, ms);
    schedulerTimer.unref?.();
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBodyJson(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1_000_000) throw new Error('Payload too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function serveStatic(req, res, pathname) {
  let relPath = pathname === '/' ? '/index.html' : pathname;
  relPath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, relPath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let target = fullPath;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(target).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(target);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
  });
  res.end(content);
}

async function handleApi(req, res, urlObj) {
  const { pathname, searchParams } = urlObj;
  const method = req.method || 'GET';

  try {
    // Health check
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        isRefreshing,
        hasCache: Boolean(cache),
        updatedAt: cache?.updatedAt || null,
        mode: cache?.mode || null,
      });
    }

    // Dashboard bootstrap
    if (method === 'GET' && pathname === '/api/dashboard') {
      if (!cache) {
        await runFullRefresh({ saveArchive: true });
      }
      return sendJson(res, 200, {
        ...cache,
        watchlist: store.watchlist,
        sources: store.sources,
        bookmarks: store.bookmarks,
        notes: store.notes,
        settings: sanitizeSettings(store.settings),
        archives: listBriefingArchives(),
        scheduler: {
          autoRefreshMinutes: store.settings.autoRefreshMinutes,
          nextScheduledRefresh,
          isRefreshing,
        },
      });
    }

    // Manual full refresh
    if (method === 'POST' && pathname === '/api/refresh') {
      const body = await readBodyJson(req);
      const result = await runFullRefresh({
        saveArchive: Boolean(body.saveArchive),
        customFocus: String(body.customFocus || ''),
      });
      return sendJson(res, 200, {
        ...result,
        archives: listBriefingArchives(),
        scheduler: {
          autoRefreshMinutes: store.settings.autoRefreshMinutes,
          nextScheduledRefresh,
          isRefreshing,
        },
      });
    }

    // Ticker historical chart
    const histMatch = pathname.match(/^\/api\/ticker\/([^/]+)\/history$/);
    if (method === 'GET' && histMatch) {
      const symbol = decodeURIComponent(histMatch[1]);
      const range = searchParams.get('range') || '1mo';
      const allowedRanges = new Set(['5d', '1mo', '3mo', '6mo', '1y']);
      const safeRange = allowedRanges.has(range) ? range : '1mo';
      const interval = safeRange === '5d' ? '1h' : '1d';

      try {
        const chart = await fetchTickerChart(symbol, safeRange, interval);
        return sendJson(res, 200, { ...chart, range: safeRange, mode: 'live' });
      } catch {
        return sendJson(res, 200, generateFallbackHistory(symbol, safeRange));
      }
    }

    // Watchlist add
    if (method === 'POST' && pathname === '/api/watchlist') {
      const body = await readBodyJson(req);
      const symbol = String(body.symbol || '').trim().toUpperCase();
      const name = String(body.name || symbol).trim();
      const category = ['tw', 'us', 'macro', 'crypto'].includes(body.category)
        ? body.category
        : symbol.endsWith('.TW') || symbol.endsWith('.TWO')
          ? 'tw'
          : 'us';
      const unit = String(body.unit || (category === 'tw' ? 'TWD' : 'USD')).trim();

      if (!symbol || symbol.length > 20 || !/^[A-Z0-9.^=-]+$/.test(symbol)) {
        return sendJson(res, 400, { error: '請輸入有效的股票或指數代號（例如 2330.TW、AAPL、^TWII）' });
      }
      if (store.watchlist.some((w) => w.symbol === symbol)) {
        return sendJson(res, 409, { error: `${symbol} 已在追蹤清單中` });
      }

      store.watchlist.push({ symbol, name, category, unit });
      saveStore(store);
      await runFullRefresh({ saveArchive: false });

      return sendJson(res, 201, {
        watchlist: store.watchlist,
        markets: cache.markets,
        briefing: cache.briefing,
      });
    }

    // Watchlist remove
    const wlMatch = pathname.match(/^\/api\/watchlist\/([^/]+)$/);
    if (method === 'DELETE' && wlMatch) {
      const symbol = decodeURIComponent(wlMatch[1]);
      const prevLen = store.watchlist.length;
      store.watchlist = store.watchlist.filter((w) => w.symbol !== symbol);
      if (store.watchlist.length === prevLen) {
        return sendJson(res, 404, { error: '找不到該追蹤標的' });
      }
      saveStore(store);
      if (cache?.markets?.quotes) {
        cache.markets.quotes = cache.markets.quotes.filter((q) => q.symbol !== symbol);
        rebuildBriefingFromCache();
      }
      return sendJson(res, 200, {
        watchlist: store.watchlist,
        markets: cache?.markets,
        briefing: cache?.briefing,
      });
    }

    // RSS sources add
    if (method === 'POST' && pathname === '/api/sources') {
      const body = await readBodyJson(req);
      const name = String(body.name || '').trim();
      const url = String(body.url || '').trim();
      const lang = body.lang === 'en' ? 'en' : 'zh-TW';
      const category = String(body.category || '自訂來源').trim();
      if (!name || !/^https?:\/\//i.test(url)) {
        return sendJson(res, 400, { error: '請提供有效的來源名稱與 http(s) RSS 網址' });
      }
      const id = `custom-${Date.now()}`;
      store.sources.push({ id, name, url, lang, category, enabled: true });
      saveStore(store);
      return sendJson(res, 201, { sources: store.sources });
    }

    // RSS source toggle / delete
    const srcMatch = pathname.match(/^\/api\/sources\/([^/]+)$/);
    if (srcMatch && (method === 'PATCH' || method === 'DELETE')) {
      const id = decodeURIComponent(srcMatch[1]);
      if (method === 'DELETE') {
        store.sources = store.sources.filter((s) => s.id !== id);
        saveStore(store);
        return sendJson(res, 200, { sources: store.sources });
      }
      const body = await readBodyJson(req);
      const src = store.sources.find((s) => s.id === id);
      if (!src) return sendJson(res, 404, { error: '找不到來源' });
      if (typeof body.enabled === 'boolean') src.enabled = body.enabled;
      saveStore(store);
      return sendJson(res, 200, { sources: store.sources });
    }

    // Bookmark toggle
    if (method === 'POST' && pathname === '/api/bookmarks/toggle') {
      const body = await readBodyJson(req);
      const id = String(body.id || '').trim();
      if (!id) return sendJson(res, 400, { error: '缺少新聞 ID' });
      if (store.bookmarks.includes(id)) {
        store.bookmarks = store.bookmarks.filter((b) => b !== id);
      } else {
        store.bookmarks.unshift(id);
      }
      saveStore(store);
      const briefing = rebuildBriefingFromCache();
      return sendJson(res, 200, { bookmarks: store.bookmarks, briefing });
    }

    // Personal notes add / delete
    if (method === 'POST' && pathname === '/api/notes') {
      const body = await readBodyJson(req);
      const text = String(body.text || '').trim();
      if (!text) return sendJson(res, 400, { error: '筆記內容不可為空' });
      const note = {
        id: `note-${Date.now()}`,
        text: text.slice(0, 400),
        createdAt: new Date().toISOString(),
      };
      store.notes.unshift(note);
      store.notes = store.notes.slice(0, 30);
      saveStore(store);
      const briefing = rebuildBriefingFromCache();
      return sendJson(res, 201, { notes: store.notes, briefing });
    }

    const noteMatch = pathname.match(/^\/api\/notes\/([^/]+)$/);
    if (method === 'DELETE' && noteMatch) {
      const id = decodeURIComponent(noteMatch[1]);
      store.notes = store.notes.filter((n) => n.id !== id);
      saveStore(store);
      const briefing = rebuildBriefingFromCache();
      return sendJson(res, 200, { notes: store.notes, briefing });
    }

    // Generate & optionally archive briefing
    if (method === 'POST' && pathname === '/api/briefing/generate') {
      const body = await readBodyJson(req);
      const customFocus = String(body.customFocus || '').trim();
      if (!cache) await runFullRefresh({ saveArchive: false });
      const briefing = rebuildBriefingFromCache(customFocus);
      let archived = null;
      if (body.saveArchive) {
        archived = saveBriefingArchive(briefing);
      }
      return sendJson(res, 200, {
        briefing: archived || briefing,
        archives: listBriefingArchives(),
      });
    }

    // Optional AI deep commentary
    if (method === 'POST' && pathname === '/api/briefing/ai') {
      const body = await readBodyJson(req);
      if (!cache) await runFullRefresh({ saveArchive: false });
      const ai = await generateAiEnhancement({
        briefing: cache.briefing,
        settings: store.settings,
        customPrompt: String(body.customPrompt || ''),
      });
      cache.briefing.aiCommentary = ai;
      cache.briefing.markdown = `${cache.briefing.markdown}\n\n## AI 深度財經點評 (${ai.model})\n\n${ai.commentary}\n`;
      saveCache(cache);
      if (body.saveArchive) {
        saveBriefingArchive(cache.briefing);
      }
      return sendJson(res, 200, {
        briefing: cache.briefing,
        archives: listBriefingArchives(),
      });
    }

    // Briefing archives list / get / delete
    if (method === 'GET' && pathname === '/api/briefings') {
      return sendJson(res, 200, { archives: listBriefingArchives() });
    }
    const archiveMatch = pathname.match(/^\/api\/briefings\/([^/]+)$/);
    if (archiveMatch && method === 'GET') {
      const record = getBriefingArchive(decodeURIComponent(archiveMatch[1]));
      if (!record) return sendJson(res, 404, { error: '找不到該份歷史日報' });
      return sendJson(res, 200, { briefing: record });
    }
    if (archiveMatch && method === 'DELETE') {
      const deleted = deleteBriefingArchive(decodeURIComponent(archiveMatch[1]));
      if (!deleted) return sendJson(res, 404, { error: '找不到該份歷史日報' });
      return sendJson(res, 200, { archives: listBriefingArchives() });
    }

    // Settings update
    if (method === 'PATCH' && pathname === '/api/settings') {
      const body = await readBodyJson(req);
      if (typeof body.autoRefreshMinutes === 'number') {
        store.settings.autoRefreshMinutes = Math.max(0, Math.min(1440, Math.round(body.autoRefreshMinutes)));
      }
      if (body.colorScheme === 'tw' || body.colorScheme === 'us') {
        store.settings.colorScheme = body.colorScheme;
      }
      if (['none', 'openai', 'gemini'].includes(body.aiProvider)) {
        store.settings.aiProvider = body.aiProvider;
      }
      if (typeof body.aiModel === 'string' && body.aiModel.trim()) {
        store.settings.aiModel = body.aiModel.trim();
      }
      if (typeof body.aiBaseUrl === 'string' && body.aiBaseUrl.trim()) {
        store.settings.aiBaseUrl = body.aiBaseUrl.trim();
      }
      if (typeof body.aiApiKey === 'string' && body.aiApiKey !== '••••••••') {
        store.settings.aiApiKey = body.aiApiKey.trim();
      }
      saveStore(store);
      configureScheduler();
      return sendJson(res, 200, {
        settings: sanitizeSettings(store.settings),
        scheduler: {
          autoRefreshMinutes: store.settings.autoRefreshMinutes,
          nextScheduledRefresh,
          isRefreshing,
        },
      });
    }

    return sendJson(res, 404, { error: 'API endpoint not found' });
  } catch (err) {
    console.error(`[API Error] ${method} ${pathname}:`, err);
    return sendJson(res, 500, { error: err?.message || 'Internal Server Error' });
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      return handleApi(req, res, urlObj);
    }
    return serveStatic(req, res, urlObj.pathname);
  });
}

// Start directly when executed as main entry
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  configureScheduler();
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`\n🚀 FinPulse 每日財經情報站已啟動：http://${HOST}:${PORT}`);
    console.log(`   自動排程更新：每 ${store.settings.autoRefreshMinutes} 分鐘`);
  });
}
