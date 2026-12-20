import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WATCHLIST, DEFAULT_NEWS_SOURCES, DEFAULT_SETTINGS } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '../data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const CACHE_PATH = path.join(DATA_DIR, 'cache.json');
const BRIEFINGS_DIR = path.join(DATA_DIR, 'briefings');

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(BRIEFINGS_DIR, { recursive: true });
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDirs();
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function loadStore() {
  ensureDirs();
  const existing = readJsonSafe(STORE_PATH, null);
  const store = {
    watchlist: Array.isArray(existing?.watchlist) && existing.watchlist.length > 0
      ? existing.watchlist
      : structuredClone(DEFAULT_WATCHLIST),
    sources: Array.isArray(existing?.sources) && existing.sources.length > 0
      ? existing.sources
      : structuredClone(DEFAULT_NEWS_SOURCES),
    settings: { ...DEFAULT_SETTINGS, ...(existing?.settings || {}) },
    bookmarks: Array.isArray(existing?.bookmarks) ? existing.bookmarks : [],
    notes: Array.isArray(existing?.notes) ? existing.notes : [],
  };
  if (!existing) {
    writeJsonAtomic(STORE_PATH, store);
  }
  return store;
}

export function saveStore(store) {
  writeJsonAtomic(STORE_PATH, store);
  return store;
}

export function loadCache() {
  ensureDirs();
  return readJsonSafe(CACHE_PATH, null);
}

export function saveCache(cache) {
  writeJsonAtomic(CACHE_PATH, cache);
  return cache;
}

export function saveBriefingArchive(briefing) {
  ensureDirs();
  const dateKey = briefing.dateKey || new Date().toISOString().slice(0, 10);
  const safeId = briefing.id || `${dateKey}-${Date.now()}`;
  const filePath = path.join(BRIEFINGS_DIR, `${safeId}.json`);
  const record = { ...briefing, id: safeId, dateKey };
  writeJsonAtomic(filePath, record);
  return record;
}

export function listBriefingArchives() {
  ensureDirs();
  const files = fs.readdirSync(BRIEFINGS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();

  return files.slice(0, 30).map((file) => {
    const data = readJsonSafe(path.join(BRIEFINGS_DIR, file), null);
    if (!data) return null;
    return {
      id: data.id,
      dateKey: data.dateKey,
      generatedAt: data.generatedAt,
      headline: data.headline,
      sentimentScore: data.sentiment?.score ?? 50,
      sentimentLabel: data.sentiment?.label ?? '中性',
      mode: data.mode || 'live',
      newsCount: data.stats?.newsCount ?? 0,
      tickerCount: data.stats?.tickerCount ?? 0,
    };
  }).filter(Boolean);
}

export function getBriefingArchive(id) {
  ensureDirs();
  const cleanId = path.basename(String(id || '')).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return null;
  const filePath = path.join(BRIEFINGS_DIR, `${cleanId}.json`);
  return readJsonSafe(filePath, null);
}

export function deleteBriefingArchive(id) {
  ensureDirs();
  const cleanId = path.basename(String(id || '')).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return false;
  const filePath = path.join(BRIEFINGS_DIR, `${cleanId}.json`);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    return true;
  }
  return false;
}
