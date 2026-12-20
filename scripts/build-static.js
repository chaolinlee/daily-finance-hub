// Static site & daily financial report builder for GitHub Actions + GitHub Pages
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WATCHLIST, DEFAULT_NEWS_SOURCES, DEFAULT_SETTINGS } from '../src/config.js';
import { fetchAllQuotes, fetchTickerChart, generateFallbackHistory } from '../src/fetchers/markets.js';
import { fetchAllNews } from '../src/fetchers/news.js';
import { generateDailyBriefing } from '../src/summarizer.js';
import { saveBriefingArchive, listBriefingArchives } from '../src/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');
const REPORTS_DIR = path.join(ROOT, 'reports');
const DATA_BRIEFINGS_DIR = path.join(ROOT, 'data', 'briefings');

function safeSymbolFile(symbol) {
  return encodeURIComponent(symbol).replace(/[^a-zA-Z0-9._-]/g, '_');
}

function getTaipeiSessionSlot(date = new Date()) {
  const taipei = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const hh = taipei.getUTCHours();
  const mm = taipei.getUTCMinutes();
  const mins = hh * 60 + mm;
  const dateKey = taipei.toISOString().slice(0, 10);

  if (mins < 11 * 60 + 30) {
    return { dateKey, slot: 'morning', label: '早盤晨報 (08:30)' };
  }
  if (mins < 17 * 60 + 30) {
    return { dateKey, slot: 'noon', label: '台股午報 (13:30)' };
  }
  return { dateKey, slot: 'evening', label: '美股晚報 (22:00)' };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchHistories(watchlist, concurrency = 4) {
  const map = new Map();
  let cursor = 0;

  async function worker(workerIdx) {
    await sleep(workerIdx * 50);
    while (cursor < watchlist.length) {
      const idx = cursor++;
      const item = watchlist[idx];
      try {
        let chart;
        try {
          chart = await fetchTickerChart(item.symbol, '1y', '1d');
        } catch {
          await sleep(250);
          chart = await fetchTickerChart(item.symbol, '1y', '1d');
        }
        map.set(item.symbol, {
          symbol: item.symbol,
          range: '1y',
          mode: 'live',
          points: chart.points || [],
        });
      } catch {
        map.set(item.symbol, generateFallbackHistory(item.symbol, '1y'));
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, watchlist.length) }, (_, i) => worker(i)));
  return map;
}

async function main() {
  const startedAt = Date.now();
  const session = getTaipeiSessionSlot();
  console.log(`[FinPulse Build] Fetching live markets & news for ${session.dateKey} (${session.label})...`);

  const [marketRes, newsRes] = await Promise.all([
    fetchAllQuotes(DEFAULT_WATCHLIST),
    fetchAllNews(DEFAULT_NEWS_SOURCES, DEFAULT_WATCHLIST),
  ]);

  const historyMap = await fetchHistories(DEFAULT_WATCHLIST);
  const overallMode = marketRes.mode === 'live' || newsRes.mode === 'live' ? 'live' : 'demo';

  const briefing = generateDailyBriefing({
    quotes: marketRes.quotes,
    news: newsRes.items,
    bookmarks: [],
    notes: [],
    mode: overallMode,
  });

  // Assign deterministic slot-based archive ID so morning/noon/evening each keep clean snapshots
  briefing.id = `${session.dateKey}-${session.slot}`;
  briefing.dateKey = session.dateKey;
  briefing.sessionSlot = session.slot;
  briefing.sessionLabel = session.label;
  briefing.headline = `[${session.label.split(' ')[0]}] ${briefing.headline}`;
  briefing.markdown = briefing.markdown.replace(
    /# FinPulse 每日財經匯總報告 \(([^)]+)\)/,
    `# FinPulse 每日財經匯總報告 ($1 · ${session.label})`,
  );

  // 1. Save briefing JSON archive into data/briefings/
  saveBriefingArchive(briefing);

  // 2. Save readable Markdown reports into reports/
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const slotMdPath = path.join(REPORTS_DIR, `${session.dateKey}-${session.slot}.md`);
  fs.writeFileSync(slotMdPath, `${briefing.markdown}\n`, 'utf8');
  fs.writeFileSync(path.join(REPORTS_DIR, 'LATEST.md'), `${briefing.markdown}\n`, 'utf8');

  // 3. Build static site into dist/
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, 'data', 'history'), { recursive: true });
  fs.mkdirSync(path.join(DIST_DIR, 'data', 'briefings'), { recursive: true });

  // Copy static assets & inject static-mode flag into index.html
  const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  const injectedHtml = indexHtml.replace(
    '<script type="module" src="./app.js"></script>',
    `<script>window.__FINPULSE_STATIC__ = true;</script>\n    <script type="module" src="./app.js"></script>`,
  );
  fs.writeFileSync(path.join(DIST_DIR, 'index.html'), injectedHtml, 'utf8');
  fs.copyFileSync(path.join(PUBLIC_DIR, 'styles.css'), path.join(DIST_DIR, 'styles.css'));
  fs.copyFileSync(path.join(PUBLIC_DIR, 'app.js'), path.join(DIST_DIR, 'app.js'));
  fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '', 'utf8');

  // Write per-ticker 1Y history JSONs
  for (const [symbol, hist] of historyMap.entries()) {
    fs.writeFileSync(
      path.join(DIST_DIR, 'data', 'history', `${safeSymbolFile(symbol)}.json`),
      JSON.stringify(hist),
      'utf8',
    );
  }

  // Copy recent archived briefings JSONs into dist/data/briefings/
  const archives = listBriefingArchives();
  for (const meta of archives) {
    const srcFile = path.join(DATA_BRIEFINGS_DIR, `${meta.id}.json`);
    if (fs.existsSync(srcFile)) {
      fs.copyFileSync(srcFile, path.join(DIST_DIR, 'data', 'briefings', `${meta.id}.json`));
    }
  }

  // Write main dashboard.json
  const dashboardPayload = {
    updatedAt: new Date().toISOString(),
    mode: overallMode,
    session,
    markets: marketRes,
    news: newsRes,
    briefing,
    watchlist: DEFAULT_WATCHLIST,
    sources: DEFAULT_NEWS_SOURCES,
    bookmarks: [],
    notes: [],
    settings: { ...DEFAULT_SETTINGS, aiApiKey: '', hasAiKey: false },
    archives,
    scheduler: {
      autoRefreshMinutes: 0,
      nextScheduledRefresh: null,
      scheduleDescription: '每日 08:30 / 13:30 / 22:00 (UTC+8) GitHub Actions 自動更新',
      isRefreshing: false,
    },
  };
  fs.writeFileSync(
    path.join(DIST_DIR, 'data', 'dashboard.json'),
    JSON.stringify(dashboardPayload),
    'utf8',
  );

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `[FinPulse Build] Done in ${elapsedSec}s — mode=${overallMode}, liveQuotes=${marketRes.meta.liveCount}/${marketRes.meta.totalCount}, news=${newsRes.items.length}, archives=${archives.length}`,
  );
}

main().catch((err) => {
  console.error('[FinPulse Build] Fatal error:', err);
  process.exit(1);
});
