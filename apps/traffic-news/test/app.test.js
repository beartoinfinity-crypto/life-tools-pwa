import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { JSDOM } from 'jsdom';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(__dirname, '..', 'app.js'), 'utf8');
const indexHtml = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');

const SNAP_KEY = 'traffic-news:snapshot';
const FAVS_KEY = 'traffic-news:favs';

let seq = 0;
function item(over = {}) {
  return {
    id: 'i' + ++seq,
    posted_at: new Date(Date.now() - 60 * 1000).toISOString(),
    category: '道路事故-交通意外',
    status: '最新情況',
    location: '西九龍公路',
    detail: '交通意外，車路通行延誤',
    source: 'routejam',
    lat: null,
    lng: null,
    ...over,
  };
}

function defaultItems() {
  return [
    item({
      id: 'urgent1',
      category: '惡劣天氣-服務',
      location: '港島線',
      detail: '因八號風球，港鐵服務暫停',
      source: '香港電台',
    }),
    item({
      id: 'warn1',
      category: '擠塞信號-車多',
      location: '屯門公路',
      detail: '屯門公路嚴重擠塞',
      source: '881903',
    }),
    item({ id: 'info1', category: '道路工程-改道', location: '彌敦道', detail: '臨時改道安排' }),
    item({ id: 'done1', status: '完結', detail: '全線封閉已解除，服務暫停已恢復' }),
    item({ id: 'plain1', category: '公共設施-檢查', location: '亞皆老街', detail: '路面清理完成' }),
  ];
}

function createHarness({
  url = 'https://example.test/traffic-news/',
  items = defaultItems(),
  fail = false,
  onLine = true,
  seedSnapshot = null,
  seedFavs = null,
  userAgent = null,
  standalone = null,
  autoDismissMs = null,
} = {}) {
  const dom = new JSDOM(indexHtml, {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const state = { fail, items, onLine };

  if (seedSnapshot) window.localStorage.setItem(SNAP_KEY, JSON.stringify(seedSnapshot));
  if (seedFavs) window.localStorage.setItem(FAVS_KEY, JSON.stringify(seedFavs));
  if (userAgent) {
    Object.defineProperty(window.navigator, 'userAgent', { get: () => userAgent, configurable: true });
  }
  if (standalone !== null) {
    Object.defineProperty(window.navigator, 'standalone', { get: () => standalone, configurable: true });
  }
  if (autoDismissMs != null) window.__BANNER_AUTO_DISMISS_MS = autoDismissMs;

  window.fetch = vi.fn(async () => {
    if (state.fail) throw new TypeError('Network down');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: state.items.map((x) => ({ ...x })),
        lastRefresh: new Date().toISOString(),
      }),
    };
  });
  Object.defineProperty(window.navigator, 'onLine', { get: () => state.onLine, configurable: true });

  window.eval(appJs);

  return { dom, window, state };
}

async function flush() {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}

function cards(window) {
  return [...window.document.querySelectorAll('.news-item')];
}

function ids(window) {
  return cards(window).map((c) => c.getAttribute('data-id'));
}

function click(window, el) {
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

function type(window, value) {
  const input = window.document.getElementById('searchInput');
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

describe('traffic-news app (v1.1)', () => {
  let harness;

  afterEach(() => {
    if (harness) {
      try { harness.dom.window.close(); } catch { /* ignore */ }
      harness = null;
    }
    vi.restoreAllMocks();
  });

  async function boot(opts = {}) {
    harness = createHarness(opts);
    await flush();
    return harness;
  }

  // ---- rendering + severity ----

  it('renders items with severity badges on active incidents only', async () => {
    const { window } = await boot();
    const byId = Object.fromEntries(cards(window).map((c) => [c.getAttribute('data-id'), c]));

    expect(byId.urgent1.classList.contains('sev-l3')).toBe(true);
    expect(byId.urgent1.querySelector('.ni-sev').textContent).toBe('緊急');
    expect(byId.warn1.classList.contains('sev-l2')).toBe(true);
    expect(byId.warn1.querySelector('.ni-sev').textContent).toBe('警告');
    expect(byId.info1.classList.contains('sev-l1')).toBe(true);
    expect(byId.info1.querySelector('.ni-sev').textContent).toBe('提示');
    // completed items never get a severity badge even with severe text
    expect(byId.done1.className).not.toContain('sev-');
    expect(byId.plain1.className).not.toContain('sev-');
    expect(byId.plain1.className).not.toContain('sev-');
  });

  it('shows source attribution badges (parsed 資料來源, feed, 881903)', async () => {
    const { window } = await boot();
    const byId = Object.fromEntries(cards(window).map((c) => [c.getAttribute('data-id'), c]));

    expect(byId.urgent1.querySelector('.ni-src').textContent).toBe('香港電台');
    expect(byId.urgent1.querySelector('.ni-src').className).toContain('src-other');
    expect(byId.warn1.querySelector('.ni-src').textContent).toBe('881903');
    expect(byId.plain1.querySelector('.ni-src').textContent).toBe('Routejam');
  });

  it('renders semantic markup: time[datetime], role=button, aria-expanded, status role', async () => {
    const { window } = await boot();
    const head = window.document.querySelector('.news-head');
    expect(head.getAttribute('role')).toBe('button');
    expect(head.getAttribute('aria-expanded')).toBe('false');
    const time = window.document.querySelector('time');
    expect(time.getAttribute('datetime')).toBeTruthy();
    expect(window.document.getElementById('lastUpdate').getAttribute('role')).toBe('status');
    expect(window.document.getElementById('lastUpdate').textContent).toContain('updated');
    // live region lives on the status line (role=status), NOT the whole list
    expect(window.document.getElementById('newsList').getAttribute('aria-live')).toBeNull();
  });

  it('renders HK wall-clock time from an ISO timestamp (fixed UTC+8)', async () => {
    const { window } = await boot({
      items: [item({ id: 't1', posted_at: '2026-09-11T06:58:00.000Z' })],
    });
    const time = window.document.querySelector('.news-item[data-id="t1"] time');
    expect(time.textContent).toBe('09-11 下午 02:58');
  });

  // ---- expand / keyboard ----

  it('expands a card on click and collapses it again', async () => {
    const { window } = await boot();
    const head = window.document.querySelector('.news-head');
    const item = head.closest('.news-item');

    click(window, head);
    expect(item.classList.contains('open')).toBe(true);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    click(window, head);
    expect(item.classList.contains('open')).toBe(false);
    expect(head.getAttribute('aria-expanded')).toBe('false');
  });

  it('toggles expansion with the Enter key', async () => {
    const { window } = await boot();
    const head = window.document.querySelector('.news-head');
    head.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(head.getAttribute('aria-expanded')).toBe('true');
    head.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(head.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps an expanded card open across a refresh', async () => {
    const { window, state } = await boot();
    const head = window.document.querySelector('.news-item[data-id="urgent1"] .news-head');
    expect(head).toBeTruthy();
    click(window, head);
    expect(head.getAttribute('aria-expanded')).toBe('true');

    // new payload arrives (one more item) -> rebuild must re-apply expansion
    state.items = [...state.items, item({ id: 'extra1', location: '獅子山隧道' })];
    click(window, window.document.getElementById('refreshBtn'));
    await flush();

    expect(ids(window)).toContain('extra1');
    const keptHead = window.document.querySelector('.news-item[data-id="urgent1"] .news-head');
    expect(keptHead.getAttribute('aria-expanded')).toBe('true');
    expect(keptHead.closest('.news-item').classList.contains('open')).toBe(true);
  });

  // ---- filter chips + URL params ----

  it('renders data-driven chips and filters by category with URL sync', async () => {
    const { window } = await boot();
    const labels = [...window.document.querySelectorAll('.chip')].map((c) => c.textContent);
    expect(labels).toContain('全部');
    expect(labels).toContain('惡劣天氣');
    expect(labels).toContain('擠塞信號');
    expect(labels).toContain('道路工程');
    expect(labels).toContain('道路事故');
    expect(labels).toContain('收藏');

    const evil = [...window.document.querySelectorAll('.chip')].find((c) => c.textContent === '惡劣天氣');
    click(window, evil);
    expect(ids(window)).toEqual(['urgent1']);
    expect(window.location.search).toContain('cat=');
    // chips rebuild on state change -> re-query instead of holding the detached node
    const evilActive = [...window.document.querySelectorAll('.chip')].find((c) => c.textContent === '惡劣天氣');
    expect(evilActive.classList.contains('active')).toBe(true);

    click(window, [...window.document.querySelectorAll('.chip')].find((c) => c.textContent === '全部'));
    expect(ids(window).length).toBe(5);
    expect(window.location.search).not.toContain('cat=');
  });

  it('filters by search text and syncs ?q=', async () => {
    const { window } = await boot();
    type(window, '屯門公路');
    await new Promise((r) => setTimeout(r, 180)); // debounced render
    expect(ids(window)).toEqual(['warn1']);
    expect(window.location.search).toContain('q=');
    type(window, 'zzz-no-match');
    await new Promise((r) => setTimeout(r, 180));
    expect(cards(window).length).toBe(0);
    expect(window.document.querySelector('.news-empty').textContent).toBe('No matches.');
    type(window, '');
    await new Promise((r) => setTimeout(r, 180));
    expect(ids(window).length).toBe(5);
  });

  it('honours deep-link params on boot (?q= and ?cat=)', async () => {
    const { window } = await boot({ url: 'https://example.test/traffic-news/?q=' + encodeURIComponent('屯門') });
    expect(window.document.getElementById('searchInput').value).toBe('屯門');
    expect(ids(window)).toEqual(['warn1']);
  });

  // ---- favourites ----

  it('stars a card: pins it, persists, and shows it under the Saved chip', async () => {
    const { window } = await boot();
    const star = () => window.document.querySelector('.news-item[data-id="plain1"] .ni-fav');

    click(window, star());
    expect(star().getAttribute('aria-pressed')).toBe('true');
    expect(ids(window)[0]).toBe('plain1'); // pinned to top
    expect(JSON.parse(window.localStorage.getItem(FAVS_KEY))).toContain('plain1');

    const savedChip = [...window.document.querySelectorAll('.chip')].find((c) => c.textContent.startsWith('收藏'));
    expect(savedChip.textContent).toBe('收藏 1');
    click(window, savedChip);
    expect(ids(window)).toEqual(['plain1']);
  });

  it('restores saved favourites from localStorage on boot', async () => {
    const { window } = await boot({ seedFavs: ['warn1'] });
    expect(ids(window)[0]).toBe('warn1');
    const star = window.document.querySelector('.news-item[data-id="warn1"] .ni-fav');
    expect(star.getAttribute('aria-pressed')).toBe('true');
  });

  // ---- offline / never blank ----

  it('serves the cached snapshot with a banner when offline', async () => {
    const snap = {
      t: Date.now() - 5 * 60 * 1000,
      payload: {
        data: [item({ id: 'cached1', detail: 'cached only' })],
        lastRefresh: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      },
    };
    const { window } = await boot({ fail: true, onLine: false, seedSnapshot: snap });
    expect(ids(window)).toEqual(['cached1']);
    const banner = window.document.getElementById('offlineBanner');
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain('Offline');
    expect(banner.textContent).toContain('ago');
    expect(window.fetch).not.toHaveBeenCalled();
  });

  it('keeps the current list and shows a banner when a refresh fails', async () => {
    const { window, state } = await boot();
    expect(ids(window).length).toBe(5);
    expect(window.document.getElementById('offlineBanner').hidden).toBe(true);

    state.fail = true;
    click(window, window.document.getElementById('refreshBtn'));
    await flush();

    expect(ids(window).length).toBe(5); // never wiped
    const banner = window.document.getElementById('offlineBanner');
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain('Refresh failed');
    expect(window.document.querySelector('.news-empty')).toBeNull();
  });

  it('shows the failure banner when the server answers with an error', async () => {
    const { window } = await boot();
    window.fetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: 'boom' }),
    }));
    click(window, window.document.getElementById('refreshBtn'));
    await flush();

    expect(ids(window).length).toBe(5); // list is never wiped
    const banner = window.document.getElementById('offlineBanner');
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain('Refresh failed');
  });

  it('keeps existing news when a refresh returns an empty payload', async () => {
    const { window, state } = await boot();
    state.items = [];
    click(window, window.document.getElementById('refreshBtn'));
    await flush();
    expect(ids(window).length).toBe(5);
  });

  it('saves a snapshot after a successful fetch for later offline use', async () => {
    const { window } = await boot();
    const snap = JSON.parse(window.localStorage.getItem(SNAP_KEY));
    expect(snap.payload.data.length).toBe(5);
    expect(typeof snap.t).toBe('number');
  });

  // ---- fast first paint (v1.1 perf) ----

  it('boots from the cached read, not the blocking scrape', async () => {
    const { window } = await boot();
    expect(window.fetch).toHaveBeenCalledTimes(1);
    const url = String(window.fetch.mock.calls[0][0]);
    expect(url).toContain('/traffic-news/api/news');
    expect(url).not.toContain('refresh');
    expect(ids(window).length).toBe(5); // still renders the full list
  });

  it('the refresh button still triggers the live scrape', async () => {
    const { window } = await boot();
    click(window, window.document.getElementById('refreshBtn'));
    await flush();
    const urls = window.fetch.mock.calls.map((c) => String(c[0]));
    expect(urls[urls.length - 1]).toContain('/news/refresh');
  });

  it('falls through to the live scrape when the cache is cold', async () => {
    const { window } = await boot({ items: [] });
    const urls = window.fetch.mock.calls.map((c) => String(c[0]));
    expect(urls.length).toBe(2);
    expect(urls[0]).not.toContain('refresh');
    expect(urls[1]).toContain('/news/refresh');
    expect(window.document.querySelector('.news-empty')).not.toBeNull();
  });

  // ---- district chips (broad regions) ----

  function regionChips(window) {
    return [...window.document.getElementById('regionRow').querySelectorAll('.chip')];
  }

  it('renders data-driven region chips inferred from locations', async () => {
    const { window } = await boot();
    const labels = regionChips(window).map((c) => c.textContent);
    expect(labels).toEqual(['全部地區', '香港島', '九龍', '新界']); // 大嶼山/其他 absent from fixtures
    expect(window.document.querySelector('.news-item[data-id="urgent1"]').getAttribute('data-region')).toBe('hk-island');
    expect(window.document.querySelector('.news-item[data-id="warn1"]').getAttribute('data-region')).toBe('new-terr');
    expect(window.document.querySelector('.news-item[data-id="info1"]').getAttribute('data-region')).toBe('kowloon');
  });

  it('filters by district chip and syncs ?r=', async () => {
    const { window } = await boot();
    click(window, regionChips(window).find((c) => c.getAttribute('data-r') === 'kowloon'));
    await flush();
    expect(ids(window).sort()).toEqual(['done1', 'info1', 'plain1']);
    expect(window.location.search).toContain('r=kowloon');
    const active = regionChips(window).find((c) => c.getAttribute('data-r') === 'kowloon');
    expect(active.getAttribute('aria-pressed')).toBe('true');
    expect(active.classList.contains('active')).toBe(true);
  });

  it('honours deep-link ?r= on boot', async () => {
    const { window } = await boot({ url: 'https://example.test/traffic-news/?r=new-terr' });
    expect(ids(window)).toEqual(['warn1']);
    expect(regionChips(window).find((c) => c.getAttribute('data-r') === 'new-terr').getAttribute('aria-pressed')).toBe('true');
    expect(window.document.getElementById('searchInput').value).toBe('');
  });

  it('puts unmapped locations under 其他', async () => {
    const { window } = await boot({
      items: [item({ id: 'x1', location: '無名小路', detail: '路面清理', category: '公共設施-檢查' })],
    });
    expect(window.document.querySelector('.news-item[data-id="x1"]').getAttribute('data-region')).toBe('other');
    const other = regionChips(window).find((c) => c.textContent === '其他');
    expect(other).toBeTruthy();
    click(window, other);
    await flush();
    expect(ids(window)).toEqual(['x1']);
    expect(window.location.search).toContain('r=other');
  });

  // ---- PWA install banner ----

  function fireInstall(window, prompt = vi.fn()) {
    const evt = new window.Event('beforeinstallprompt', { cancelable: true });
    evt.prompt = prompt;
    evt.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(evt);
    return evt;
  }

  it('shows the install banner until dismissed, and remembers the dismissal', async () => {
    const { window } = await boot();
    const banner = window.document.querySelector('.install-banner');
    expect(banner).toBeTruthy();
    expect(banner.style.display).toBe('none');

    fireInstall(window);
    expect(banner.style.display).toBe('flex');

    click(window, banner.querySelector('.dismiss-btn'));
    expect(banner.style.display).toBe('none');
    expect(window.sessionStorage.getItem('life-tool-install-dismissed')).toBe('1');

    // dismissed for the rest of the session (shared key with the hub)
    fireInstall(window);
    expect(banner.style.display).toBe('none');
  });

  it('calls the deferred prompt and hides the banner once a choice lands', async () => {
    const { window } = await boot();
    const banner = window.document.querySelector('.install-banner');
    const prompt = vi.fn();
    fireInstall(window, prompt);
    expect(banner.style.display).toBe('flex');

    click(window, banner.querySelector('.install-btn'));
    expect(prompt).toHaveBeenCalledTimes(1);
    await flush();
    expect(banner.style.display).toBe('none');
    expect(window.sessionStorage.getItem('life-tool-install-dismissed')).toBe('1');
  });

  it('shows manual instructions when Install is clicked with no deferred prompt', async () => {
    const { window } = await boot();
    const banner = window.document.querySelector('.install-banner');
    click(window, banner.querySelector('.install-btn'));
    expect(banner.style.display).toBe('flex');
    expect(banner.querySelector('p').textContent).toContain('browser menu');
    expect(banner.querySelector('.install-btn').style.display).toBe('none');
    expect(window.sessionStorage.getItem('life-tool-install-dismissed')).toBeNull();
  });

  it('auto-shows iOS instructions on iPhone Safari (no beforeinstallprompt there)', async () => {
    const { window } = await boot({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    });
    const banner = window.document.querySelector('.install-banner');
    expect(banner.style.display).toBe('flex');
    expect(banner.querySelector('p').textContent).toContain('Add to Home Screen');
    expect(banner.querySelector('.install-btn').style.display).toBe('none');
    expect(window.sessionStorage.getItem('life-tool-install-dismissed')).toBeNull();
  });

  it('stays hidden when launched from the installed home-screen app', async () => {
    const { window } = await boot({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      standalone: true,
    });
    const banner = window.document.querySelector('.install-banner');
    expect(banner.style.display).toBe('none');
    expect(window.sessionStorage.getItem('life-tool-install-dismissed')).toBeNull();
  });

  it('auto-hides the banner after the timeout and remembers the dismissal', async () => {
    const { window } = await boot({ autoDismissMs: 25 });
    const banner = window.document.querySelector('.install-banner');
    fireInstall(window);
    expect(banner.style.display).toBe('flex');
    await new Promise((r) => setTimeout(r, 150));
    expect(banner.style.display).toBe('none');
    expect(window.sessionStorage.getItem('life-tool-install-dismissed')).toBe('1');
  });

  it('returns to the install mode when a real prompt later arrives', async () => {
    const { window } = await boot();
    const banner = window.document.querySelector('.install-banner');
    click(window, banner.querySelector('.install-btn'));
    expect(banner.querySelector('p').textContent).toContain('browser menu');

    fireInstall(window);
    expect(banner.querySelector('p').textContent).toBe('Add Traffic News to your home screen?');
    expect(banner.querySelector('.install-btn').style.display).toBe('');
    expect(banner.style.display).toBe('flex');
  });
});

describe('traffic-news v1.7: incident grouping, summary band, debounce, live region', () => {
  let harness;

  afterEach(() => {
    if (harness) {
      try { harness.dom.window.close(); } catch { /* ignore */ }
      harness = null;
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function boot(opts = {}) {
    harness = createHarness(opts);
    await flush();
    return harness;
  }

  function mergeItems(now = Date.now()) {
    return [
      item({
        id: 'r1', category: '道路事故-交通意外', status: '最新情況',
        location: '西九龍公路,奧運港鐵站 [往西隧]', detail: '交通意外，車路通行延誤',
        source: 'routejam', posted_at: new Date(now - 60 * 1000).toISOString(),
      }),
      item({
        id: 'r2', category: '道路事故-交通意外', status: '最新情況',
        location: '西九龍公路', detail: '車輛排隊，請預留時間',
        source: '881903', posted_at: new Date(now - 5 * 60 * 1000).toISOString(),
      }),
    ];
  }

  it('merges the same incident from two sources into one card with both badges', async () => {
    const { window } = await boot({ items: mergeItems() });
    expect(ids(window)).toEqual(['r1']);
    const card = cards(window)[0];
    const srcs = [...card.querySelectorAll('.ni-src')].map((s) => s.textContent);
    expect(srcs).toContain('Routejam');
    expect(srcs).toContain('881903');
  });

  it('uses the newest member for status (resolved wins over stale active)', async () => {
    const now = Date.now();
    const { window } = await boot({
      items: [
        item({ id: 'c1', category: '道路事故-交通意外', status: '已清理',
          location: '西九龍公路', detail: '現場已清理', source: '881903',
          posted_at: new Date(now - 60 * 1000).toISOString() }),
        item({ id: 'c2', category: '道路事故-交通意外', status: '最新情況',
          location: '西九龍公路', detail: '交通意外', source: 'routejam',
          posted_at: new Date(now - 10 * 60 * 1000).toISOString() }),
      ],
    });
    expect(ids(window)).toEqual(['c1']);
    expect(cards(window)[0].querySelector('.ni-status').textContent).toBe('已清理');
  });

  it('does not merge same-location incidents hours apart', async () => {
    const now = Date.now();
    const { window } = await boot({
      items: [
        item({ id: 'e1', location: '西九龍公路', posted_at: new Date(now - 60 * 1000).toISOString() }),
        item({ id: 'e2', location: '西九龍公路', posted_at: new Date(now - 2 * 60 * 60 * 1000).toISOString() }),
      ],
    });
    expect(ids(window).sort()).toEqual(['e1', 'e2']);
  });

  it('does not merge same-location items of different categories', async () => {
    const now = Date.now();
    const { window } = await boot({
      items: [
        item({ id: 'd1', category: '道路事故-交通意外', location: '西九龍公路', posted_at: new Date(now - 60 * 1000).toISOString() }),
        item({ id: 'd2', category: '道路工程-改道', location: '西九龍公路', posted_at: new Date(now - 5 * 60 * 1000).toISOString() }),
      ],
    });
    expect(ids(window).sort()).toEqual(['d1', 'd2']);
  });

  it('keeps a merged member\'s detail searchable', async () => {
    const { window } = await boot({ items: mergeItems() });
    type(window, '預留時間');
    await new Promise((r) => setTimeout(r, 180));
    expect(ids(window)).toEqual(['r1']);
    expect(cards(window).length).toBe(1);
  });

  it('refreshes relative timestamps live via the 15s ticker (no rebuild, no poll)', async () => {
    vi.useFakeTimers();
    const dom = createHarness({
      items: [item({ id: 'tick1', location: '西九龍公路', posted_at: new Date(Date.now() - 50 * 1000).toISOString() })],
    });
    const { window } = dom;
    // The app's ticker re-renders with Date.now() at fire time; give the window a
    // controllable clock so advancing fake timers also advances "now".
    const RealDate = window.Date;
    let nowMs = RealDate.now();
    class FakeDate extends RealDate {
      constructor(...a) { super(...(a.length ? a : [nowMs])); }
      static now() { return nowMs; }
    }
    Object.defineProperty(window, 'Date', { value: FakeDate, configurable: true });
    await vi.advanceTimersByTimeAsync(5); // flush the initial fetch/render microtasks
    const rel = window.document.querySelector('.news-item[data-id="tick1"] .ni-rel');
    expect(rel.textContent).toBe('50s');
    // one 15s ticker pass: bump the clock AND advance the fake timer together
    nowMs = RealDate.now() + 15000;
    await vi.advanceTimersByTimeAsync(15000);
    expect(rel.textContent).toBe('1m');
    expect(window.document.querySelectorAll('.news-item').length).toBe(1);
    vi.useRealTimers();
    dom.window.close();
  });

  it('shows an active-incident summary band and hides it when all cleared', async () => {
    const { window } = await boot();
    const band = window.document.getElementById('summaryBand');
    expect(band.hidden).toBe(false);
    expect(band.textContent).toContain('宗緊急');
    const w2 = (await boot({ items: [item({ id: 'cl', status: '完結', location: '西九龍公路' })] })).window;
    const b2 = w2.document.getElementById('summaryBand');
    expect(b2.hidden).toBe(true);
    await w2.close();
  });

  it('skips the 30s poll while the tab is hidden and catches up when visible', async () => {
    vi.useFakeTimers();
    const dom = createHarness();
    const { window } = dom;
    await vi.advanceTimersByTimeAsync(5); // flush the initial fetch/render
    const calls = window.fetch.mock.calls.length;

    Object.defineProperty(window.document, 'hidden', { get: () => true, configurable: true });
    await vi.advanceTimersByTimeAsync(30000);
    expect(window.fetch).toHaveBeenCalledTimes(calls); // no poll, no ticker re-render

    Object.defineProperty(window.document, 'hidden', { get: () => false, configurable: true });
    window.document.dispatchEvent(new window.Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(5);
    expect(window.fetch.mock.calls.length).toBeGreaterThan(calls);

    vi.useRealTimers();
    dom.window.close();
  });

  it('debounces the search input before re-rendering', async () => {
    const { window } = await boot();
    expect(ids(window).length).toBe(5);
    type(window, '屯門公路');
    expect(ids(window).length).toBe(5); // not yet applied
    await new Promise((r) => setTimeout(r, 180));
    expect(ids(window)).toEqual(['warn1']);
  });
});

describe('traffic-news v1.8: distinct cards for the last 1 hour (最近1小時)', () => {
  let harness;

  afterEach(() => {
    if (harness) {
      try { harness.dom.window.close(); } catch { /* ignore */ }
      harness = null;
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function boot(opts = {}) {
    harness = createHarness(opts);
    await flush();
    return harness;
  }

  function recentPair(now = Date.now()) {
    return [
      item({
        id: 'h1', category: '道路事故-交通意外', status: '最新情況',
        location: '西九龍公路,奧運港鐵站 [往西隧]', detail: '交通意外，車路通行延誤',
        source: 'routejam', posted_at: new Date(now - 60 * 1000).toISOString(),
      }),
      item({
        id: 'h2', category: '道路事故-交通意外', status: '最新情況',
        location: '西九龍公路', detail: '車輛排隊，請預留時間',
        source: '881903', posted_at: new Date(now - 5 * 60 * 1000).toISOString(),
      }),
    ];
  }

  it('default (merged) view is unchanged — same incident still one card', async () => {
    const { window } = await boot({ items: recentPair() });
    expect(ids(window)).toEqual(['h1']);
  });

  it('最近1小時 chip renders each recent item as its own distinct card with unique ids', async () => {
    const { window } = await boot({ items: recentPair() });
    const chip1h = window.document.querySelector('.chip[data-h="1h"]');
    expect(chip1h).toBeTruthy();
    expect(chip1h.textContent).toContain('最近1小時');
    click(window, chip1h);
    const idList = ids(window);
    expect(idList.length).toBe(2);
    expect(new Set(idList).size).toBe(2); // each source item keeps its own card/id
    const byId = Object.fromEntries(cards(window).map((c) => [c.getAttribute('data-id'), c]));
    expect(byId.h1.querySelector('.ni-src').textContent).toContain('Routejam');
    expect(byId.h2.querySelector('.ni-src').textContent).toContain('881903');
    expect(byId.h1.querySelector('.ni-merged')).toBeNull();
  });

  it('items older than 1h still merge by similarity inside the 1h view', async () => {
    const now = Date.now();
    const { window } = await boot({
      items: [
        item({
          id: 'rnew', category: '道路事故-交通意外', status: '最新情況',
          location: '西九龍公路', detail: '最新事故', source: 'routejam',
          posted_at: new Date(now - 5 * 60 * 1000).toISOString(),
        }),
        item({
          id: 'old1', category: '道路事故-交通意外', status: '最新情況',
          location: '觀塘道', detail: '慢車', source: 'routejam',
          posted_at: new Date(now - 65 * 60 * 1000).toISOString(),
        }),
        item({
          id: 'old2', category: '道路事故-交通意外', status: '最新情況',
          location: '觀塘道', detail: '車多', source: '881903',
          posted_at: new Date(now - 70 * 60 * 1000).toISOString(),
        }),
      ],
    });
    click(window, window.document.querySelector('.chip[data-h="1h"]'));
    const idList = ids(window);
    expect(idList).toContain('rnew');
    // the two older 觀塘道 items still collapse into one card carrying both sources
    const older = cards(window).filter((c) => c.getAttribute('data-id') !== 'rnew');
    expect(older.length).toBe(1);
    const srcs = [...older[0].querySelectorAll('.ni-src')].map((s) => s.textContent);
    expect(srcs).toContain('Routejam');
    expect(srcs).toContain('881903');
  });

  it('does not corrupt raw items when a merged group adopts a favourite id', async () => {
    const { window } = await boot({ items: recentPair(), seedFavs: ['h2'] });
    expect(ids(window)).toEqual(['h2']); // merged card keeps the favourite's identity
    click(window, window.document.querySelector('.chip[data-h="1h"]'));
    const idList = ids(window);
    expect(idList.length).toBe(2); // both raw items survive the regrouping
    expect(new Set(idList).size).toBe(2);
  });

  it('toggling the 最近1小時 chip again restores the merged default view', async () => {
    const { window } = await boot({ items: recentPair() });
    const chip1h = window.document.querySelector('.chip[data-h="1h"]');
    click(window, chip1h);
    expect(ids(window).length).toBe(2);
    click(window, chip1h);
    expect(ids(window)).toEqual(['h1']);
  });
});
