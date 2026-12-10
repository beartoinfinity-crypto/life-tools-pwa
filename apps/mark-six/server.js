const express = require('express');
const https = require('https');
const http = require('http');
const path = require('path');

const { createDB } = require('./supabase-db');
const { parseLotteryExtreme, parseLotteryHk, parseGitHubData, toISODate, upcomingDrawDates } = require('./parsers');
const { scrapeHKJCFixtures } = require('./scrapers');

const app = express();

app.use(express.json());
app.use(express.static(path.join(__dirname)));

let db = createDB();

function fetchUrl(url, options = {}, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const req = mod.request(url, {
      method: options.method || 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        ...options.headers
      }
    }, (res) => {
      if ((res.statusCode === 301 || res.statusCode === 302) && res.headers.location && maxRedirects > 0) {
        let redirectUrl = res.headers.location;
        if (redirectUrl.startsWith('/')) {
          const parsed = new URL(url);
          redirectUrl = parsed.origin + redirectUrl;
        }
        res.resume();
        return fetchUrl(redirectUrl, options, maxRedirects - 1).then(resolve).catch(reject);
      }
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, data }));
    });
    req.on('error', reject);
    const timeout = options.timeout || 30000;
    req.setTimeout(timeout, () => { req.destroy(); reject(new Error('Timeout')); });
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function scrapeLotteryExtreme() {
  try {
    const { status, data: html } = await fetchUrl('https://www.lotteryextreme.com/marksix/results');
    if (status === 200) {
      const draws = parseLotteryExtreme(html);
      if (draws.length > 0) return draws;
    }
  } catch (e) {
    console.log('lotteryextreme.com failed:', e.message);
  }
  return [];
}

async function scrapeLotteryHk(years) {
  const results = [];
  for (const year of years) {
    try {
      const { status, data: html } = await fetchUrl(`https://lottery.hk/en/mark-six/results/${year}`, { timeout: 5000 });
      if (status === 200) {
        const draws = parseLotteryHk(html);
        if (draws.length > 0) {
          results.push(...draws);
          console.log(`  lottery.hk/${year}: ${draws.length} draws`);
        }
      }
    } catch (e) {
      console.log(`  lottery.hk/${year} failed:`, e.message);
    }
  }
  return results;
}

async function fetchGitHubData() {
  try {
    const { status, data } = await fetchUrl(
      'https://raw.githubusercontent.com/icelam/mark-six-data-visualization/master/data/all.json'
    );
    if (status === 200) return parseGitHubData(JSON.parse(data));
  } catch (e) {
    console.log('GitHub failed:', e.message);
  }
  return [];
}

async function doRefreshData() {
  const before = await db.count();
  console.log(`Refresh start: ${before} draws in DB`);

  // 1. lotteryextreme.com: latest 20
  try {
    const latest = await scrapeLotteryExtreme();
    if (latest.length > 0) {
      await db.upsertBatch(latest.map(d => toISODraw(d)));
      console.log(`lotteryextreme.com: upserted ${latest.length} draws`);
    }
  } catch (e) {
    console.log('lotteryextreme.com failed:', e.message);
  }

  // 2. lottery.hk: fill missing years (bounded to recent years only)
  //    Historical years (1993-2025) are immutable and already populated via the
  //    GitHub backfill, so only the current (and previous) year can be missing.
  const currentYear = new Date().getFullYear();
  const yearsToTry = [currentYear, currentYear - 1];
  const hkDraws = await scrapeLotteryHk(yearsToTry);
  if (hkDraws.length > 0) {
    await db.upsertBatch(hkDraws.map(d => toISODraw(d)));
    console.log(`lottery.hk: upserted ${hkDraws.length} draws for ${yearsToTry.join(', ')}`);
  } else {
    console.log('lottery.hk: no new historical draws');
  }

  // 3. GitHub bulk if DB is small
  if (await db.count() < 100) {
    try {
      const ghDraws = await fetchGitHubData();
      if (ghDraws.length > 0) {
        const normalized = ghDraws.map(d => ({ ...d, date: toISODate(d.date) }));
        await db.upsertBatch(normalized);
        console.log(`GitHub: upserted ${ghDraws.length} draws`);
      }
    } catch (e) {
      console.log('GitHub failed:', e.message);
    }
  }

  const after = await db.count();
  await db.metaSet('lastRefresh', new Date().toISOString());

  // HKJC's published draw calendar — the only source of *future* draw dates.
  try {
    const fixtures = await scrapeHKJCFixtures();
    if (fixtures.length > 0) await db.metaSet('drawSchedule', JSON.stringify(fixtures));
  } catch (e) {
    console.log('HKJC fixtures failed:', e.message);
  }

  console.log(`Refresh done: ${before} -> ${after} draws (+${after - before} new)`);
  return after;
}

let refreshInFlight = null;
/** Scrape all sources and upsert. Concurrent callers share one run. */
function refreshData() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = doRefreshData().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

function toISODraw(d) {
  return { ...d, date: toISODate(d.date) };
}

function toResponse(draws) {
  return draws.map(d => ({
    id: d.draw,
    year: d.date ? d.date.split('-')[0] : '',
    no: d.draw ? parseInt(d.draw.split('/')[1]) || 0 : 0,
    drawDate: d.date ? d.date + '+08:00' : '',
    status: 'Result',
    drawResult: {
      drawnNo: typeof d.numbers === 'string' ? JSON.parse(d.numbers) : d.numbers,
      xDrawnNo: d.special,
    }
  }));
}

async function sendDraws(res, body) {
  const { lastNDraw = 10 } = body;
  const total = await db.count();
  const schedule = await db.metaGet('drawSchedule');
  const drawSchedule = schedule ? upcomingDrawDates(JSON.parse(schedule), Date.now()) : [];

  if (total > 0) {
    const draws = await db.getDraws(lastNDraw);
    console.log(`Serving ${draws.length} draws from DB (${total} total)`);
    return res.json({
      data: { lotteryDraws: toResponse(draws) },
      source: 'database',
      totalCached: total,
      drawSchedule,
      lastRefresh: await db.metaGet('lastRefresh')
    });
  }

  res.json({
    data: { lotteryDraws: [] },
    source: 'empty',
    totalCached: 0,
    drawSchedule,
    message: 'No data yet. Call POST /api/marksix/refresh first.'
  });
}

app.post('/api/marksix', async (req, res) => {
  try {
    await sendDraws(res, req.body);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/marksix/refresh', async (req, res) => {
  try {
    await refreshData();
    const total = await db.count();
    const draws = await db.getDraws(req.body.lastNDraw || 10);
    const schedule = await db.metaGet('drawSchedule');
    return res.json({
      data: { lotteryDraws: toResponse(draws) },
      source: 'refreshed',
      totalCached: total,
      drawSchedule: schedule ? upcomingDrawDates(JSON.parse(schedule), Date.now()) : [],
      lastRefresh: await db.metaGet('lastRefresh')
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/marksix/history', async (req, res) => {
  try {
    const { year, from, to, limit } = req.body;
    let draws;

    if (year) {
      draws = await db.getDrawsByYear(year);
    } else if (from || to) {
      draws = await db.getDrawsRange(from, to);
    } else {
      draws = await db.getDraws(limit || 50);
    }

    return res.json({
      data: { lotteryDraws: toResponse(draws) },
      source: 'database',
      totalCached: await db.count(),
      returned: draws.length
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const DB_MAX_AGE = 6 * 3600 * 1000;

async function ensureInitialData() {
  try {
    const count = await db.count();
    const lastRefresh = await db.metaGet('lastRefresh');
    console.log(`Mark Six DB has ${count} draws (last refresh: ${lastRefresh || 'never'})`);

    // An existing DB used to be left alone forever, so a deployment could serve
    // months-old draws indefinitely. Refresh in the background when stale
    // (single-flight; a long-running host keeps the work alive).
    const stale = !lastRefresh || Date.now() - new Date(lastRefresh).getTime() > DB_MAX_AGE;
    if (count > 0 && stale) {
      refreshData().catch((e) => console.log('Mark Six background refresh failed:', e.message));
    }

    // The draw calendar is independent of the results table, and the stored list
    // runs out eventually: once it has no future dates the countdown (and its
    // draw-time auto-refresh) goes dead, so re-fetch it when exhausted, not just
    // when missing.
    const scheduleRaw = await db.metaGet('drawSchedule');
    let upcoming = [];
    try { upcoming = scheduleRaw ? upcomingDrawDates(JSON.parse(scheduleRaw), Date.now(), 1) : []; } catch { upcoming = []; }
    if (!upcoming.length) {
      const fixtures = await scrapeHKJCFixtures();
      if (fixtures.length > 0) {
        await db.metaSet('drawSchedule', JSON.stringify(fixtures));
        console.log(`Draw schedule refreshed: ${fixtures.length} dates`);
      }
    }

    if (count === 0) {
      console.log('Mark Six DB empty, building initial history from GitHub...');
      try {
        const ghDraws = await fetchGitHubData();
        if (ghDraws.length > 0) {
          await db.upsertBatch(ghDraws.map(d => ({ ...d, date: toISODate(d.date) })));
          await db.metaSet('lastRefresh', new Date().toISOString());
          console.log(`Initial build: ${ghDraws.length} draws loaded`);
        }
      } catch (e) {
        console.log('Initial build failed:', e.message);
      }
      // The GitHub archive ends in the past: top the fresh DB up from the live
      // sources immediately so a new deployment is current from day one.
      await refreshData().catch((e) => console.log('Mark Six initial refresh failed:', e.message));
    }
  } catch (e) {
    console.log('Mark Six database check failed:', e.message);
  }
}

// Keep results warm on long-running hosts; on serverless the boot check and
// the app's background refresh cover it.
const refreshTimer = setInterval(() => {
  refreshData().catch((e) => console.log('Mark Six periodic refresh failed:', e.message));
}, DB_MAX_AGE);
if (refreshTimer.unref) refreshTimer.unref();

module.exports = { app, ensureInitialData, refreshData };
