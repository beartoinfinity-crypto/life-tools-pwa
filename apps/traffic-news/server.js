const express = require('express');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const { parseRoutejamNews, parse881903TrafficNews, NEWS_URL, TRAFFIC_881903_URL } = require('./parser');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_KEY in environment variables');
}
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const MAX_HTML_BYTES = 5 * 1024 * 1024;

/**
 * Fetch a news page as text. Uses the platform fetch so redirects and
 * content-encoding (gzip/br) are handled; aborts on a hard timeout and
 * refuses runaway responses instead of buffering them forever.
 */
async function fetchUrl(url, timeout = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  if (timer.unref) timer.unref();
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml'
      },
      redirect: 'follow',
      signal: controller.signal
    });
    const len = Number(res.headers.get('content-length'));
    if (len && len > MAX_HTML_BYTES) throw new Error(`response too large (${len} bytes)`);
    const data = await res.text();
    if (data.length > MAX_HTML_BYTES) throw new Error(`response too large (${data.length} chars)`);
    return { status: res.status, data };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('Timeout');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function cleanText(v) {
  return v == null ? null : String(v).replace(/\u0000/g, '').trim();
}

/** Valid DB row for a scraped item, or null when it would break the upsert. */
function toRow(i) {
  if (!i || !i.id) return null;
  const posted = new Date(i.postedAt);
  if (!i.postedAt || isNaN(posted.getTime())) return null;
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  return {
    id: String(i.id),
    posted_at: posted.toISOString(),
    category: cleanText(i.category),
    status: cleanText(i.status),
    location: cleanText(i.location),
    detail: cleanText(i.detail),
    source: cleanText(i.source),
    lat: num(i.lat),
    lng: num(i.lng)
  };
}

async function doRefreshTrafficNews() {
  // Scrape both sources in parallel
  const [routejamRes, traffic881903Res] = await Promise.allSettled([
    fetchUrl(NEWS_URL).then(({ status, data }) => {
      if (status !== 200) throw new Error(`news.routejam.com returned ${status}`);
      return parseRoutejamNews(data);
    }),
    fetchUrl(TRAFFIC_881903_URL).then(({ status, data }) => {
      if (status !== 200) throw new Error(`881903.com returned ${status}`);
      return parse881903TrafficNews(data);
    })
  ]);

  const routejamItems = routejamRes.status === 'fulfilled' ? routejamRes.value : [];
  const traffic881903Items = traffic881903Res.status === 'fulfilled' ? traffic881903Res.value : [];

  if (routejamRes.status === 'rejected') console.log('routejam scrape failed:', routejamRes.reason.message);
  if (traffic881903Res.status === 'rejected') console.log('881903 scrape failed:', traffic881903Res.reason.message);

  const allItems = [...routejamItems, ...traffic881903Items];
  if (!allItems.length) throw new Error('no news items parsed from any source');

  // One malformed item (e.g. an unparseable timestamp) must not fail the whole
  // upsert, and a repeated id would make ON CONFLICT fail: keep the newest row.
  const byId = new Map();
  let skipped = 0;
  for (const i of allItems) {
    const row = toRow(i);
    if (!row) { skipped++; continue; }
    const prev = byId.get(row.id);
    if (!prev || new Date(row.posted_at).getTime() > new Date(prev.posted_at).getTime()) byId.set(row.id, row);
  }
  const rows = [...byId.values()];
  if (!rows.length) throw new Error('no usable news items parsed from any source');
  if (skipped) console.log(`traffic news: skipped ${skipped} item(s) with missing id/time`);

  const { error } = await supabase.from('traffic_news').upsert(rows, { onConflict: 'id' });
  if (error) throw error;

  await supabase.from('meta').upsert(
    { key: 'trafficNewsLastRefresh', value: new Date().toISOString(), updated_at: new Date().toISOString() },
    { onConflict: 'key' }
  );
  return { fetched: rows.length };
}

let refreshInFlight = null;
/** Scrape routejam + 881903 news and upsert into Supabase. Concurrent callers share one scrape. */
function refreshTrafficNews() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = doRefreshTrafficNews().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

/** Latest news straight from Supabase (no scraping). Only the last 12 hours by default. */
async function readTrafficNews({ limit = 30, status, hours = 12 } = {}) {
  const h = Number(hours);
  const windowHours = Number.isFinite(h) && h > 0 ? Math.min(h, 24 * 7) : 12;
  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000).toISOString();
  const n = parseInt(limit, 10);
  const max = Number.isFinite(n) && n > 0 ? Math.min(n, 100) : 30;

  let query = supabase
    .from('traffic_news')
    .select('id, posted_at, category, status, location, detail, source')
    .gte('posted_at', since)
    .order('posted_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(max);
  if (status) query = query.eq('status', String(status).slice(0, 100));

  // Two independent round-trips -> one wait.
  const [news, meta] = await Promise.all([
    query,
    supabase.from('meta').select('value').eq('key', 'trafficNewsLastRefresh').maybeSingle()
  ]);
  if (news.error) throw news.error;
  return {
    data: news.data || [],
    lastRefresh: meta.data ? meta.data.value : null
  };
}

const app = express();
app.use(express.json());

// Read the latest cached news (fast path, no scrape)
app.post('/api/news', async (req, res) => {
  try {
    const { limit, status, hours } = req.body || {};
    res.json(await readTrafficNews({ limit, status, hours }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Scrape + upsert, then return the latest
app.post('/api/news/refresh', async (req, res) => {
  try {
    const r = await refreshTrafficNews();
    const { limit, status, hours } = req.body || {};
    const out = await readTrafficNews({ limit, status, hours });
    res.json({ ...out, fetched: r.fetched });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PWA shell + SPA fallback. Only the files the app actually needs are public:
// parser.js/server.js/test fixtures must not be readable over HTTP.
const PWA_FILES = new Set([
  '/index.html', '/app.js', '/styles.css', '/manifest.json', '/sw.js',
  '/icons/icon-192.png', '/icons/icon-512.png'
]);
const INDEX_FILE = path.join(__dirname, 'index.html');

app.get('*', (req, res) => {
  const p = req.path;
  if (PWA_FILES.has(p)) return res.sendFile(path.join(__dirname, p.slice(1)));
  if (p === '/' || !path.extname(p)) return res.sendFile(INDEX_FILE);
  res.status(404).type('text/plain').send('Not found');
});

let ensurePromise = null;
/** Scrape at the first call (idempotent, reuses in-flight promise). */
function ensureTrafficNews() {
  if (!ensurePromise) {
    ensurePromise = refreshTrafficNews().catch((e) => {
      console.log('traffic news initial refresh failed:', e.message);
      ensurePromise = null; // retry on the next call
    });
  }
  return ensurePromise;
}

/** Periodic re-scrape; refreshTrafficNews() coalesces overlapping runs. */
function scheduleTrafficNewsRefresh() {
  refreshTrafficNews().catch(function (e) {
    console.log('traffic news periodic refresh failed:', e.message);
  });
}

scheduleTrafficNewsRefresh();
var si = setInterval(scheduleTrafficNewsRefresh, 60 * 1000);
if (si.unref) si.unref();
module.exports = { app, refreshTrafficNews, readTrafficNews, ensureTrafficNews };