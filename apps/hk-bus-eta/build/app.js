import { fetchEtas, fetchEtaDb } from "./vendor/hk-bus-eta.esm.js";

const $ = (sel) => document.querySelector(sel);

const T = {
  loading: { zh: "載入路線資料…", en: "Loading route data…" },
  updating: { zh: "更新中…", en: "Updating…" },
  updated: { zh: "已更新", en: "Updated" },
  offline: { zh: "離線 — 使用快取資料", en: "Offline — cached data" },
  noService: { zh: "暫無到站班次", en: "No arriving buses" },
  arriving: { zh: "即將到站", en: "Arriving" },
  noRoute: { zh: "找不到該路線", en: "Route not found" },
  noStop: { zh: "找不到該車站", en: "Stop not found" },
  nearErr: { zh: "無法取得定位", en: "Location unavailable" },
  nearNotice: { zh: "正在定位…", en: "Locating…" },
  empty: { zh: "輸入路線號碼開始查詢", en: "Start typing a route number" },
  stopEmpty: { zh: "輸入車站名稱或編號開始查詢", en: "Start typing a stop name" },
  tabRoute: { zh: "路線查詢", en: "Route" },
  tabStop: { zh: "車站查詢", en: "Stop" },
  bookRoute: { zh: "收藏路線", en: "Bookmark" },
  bookStop: { zh: "收藏車站", en: "Stops" },
  bookEmptyR: { zh: "尚未收藏任何路線", en: "No bookmarked routes" },
  bookEmptyS: { zh: "尚未收藏任何車站", en: "No bookmarked stops" },
  bookAdded: { zh: "已加入收藏", en: "Bookmarked" },
  bookRemoved: { zh: "已取消收藏", en: "Removed" },
  bookToggle: { zh: "收藏此項目", en: "Bookmark this" },
  headingTo: { zh: "往", en: "To" },
  stopsN: { zh: "個站", en: "stops" },
  services: { zh: "個方向/班次", en: "services" },
  routesN: { zh: "條路線", en: "routes" },
  moreStops: { zh: "載入更多車站", en: "Load more stops" },
  moreRoutes: { zh: "載入更多路線", en: "Load more routes" },
  noteDetail: { zh: "點擊時間查看班次詳情 · 每 30 秒自動更新", en: "Tap a time for details · auto-refresh 30s" },
  noteStop: { zh: "此站在所有路線的到站時間", en: "Arrivals of all routes at this stop" },
  km: { zh: "km", en: "km" },
  retry: { zh: "重試", en: "Retry" },
  offBanner: { zh: "網絡連線中斷，正顯示快取資料", en: "Network offline — showing cached data" },
  onlineBack: { zh: "已恢復連線", en: "Back online" },
  lastUpdate: { zh: "更新於", en: "Updated" },
  etaFmtMins: { zh: "分", en: "Mins" },
  etaFmtTime: { zh: "時間", en: "Time" },
  etaFmtBoth: { zh: "兩者", en: "Both" },
  etaFmtMinsT: { zh: "顯示剩餘分鐘", en: "Show minutes until arrival" },
  etaFmtTimeT: { zh: "顯示到站時間", en: "Show arrival time" },
  etaFmtBothT: { zh: "顯示到站時間與剩餘分鐘", en: "Show arrival time and minutes" },
  timetable: { zh: "班次表", en: "Timetable" },
  ttWd: { zh: "平日", en: "Weekday" },
  ttSat: { zh: "星期六", en: "Saturday" },
  ttSun: { zh: "星期日及公眾假期", en: "Sun & public holidays" },
  ttDaily: { zh: "每日", en: "Daily" },
  ttEvery: { zh: "每", en: "every" },
  ttMin: { zh: "分鐘", en: "min" },
  installTitle: { zh: "將「巴士預報」加到主畫面？", en: "Add Bus ETA to your home screen?" },
  installBtn: { zh: "安裝", en: "Install" },
  installDismiss: { zh: "關閉", en: "Dismiss" },
  installIos: { zh: "點一下「分享」按鈕，再選擇「加入主畫面」。", en: "Tap the Share button, then choose \"Add to Home Screen\"." },
  installManual: { zh: "開啟瀏覽器選單，選擇「安裝應用程式」或「加入主畫面」。", en: "Open your browser menu and choose \"Install app\" or \"Add to Home Screen\"." },
};

/* ---------------- state ---------------- */
const state = {
  db: null,
  dbStatus: "loading",
  dbAt: 0,
  lastEtaAt: null,
  lang: localStorage.getItem("buseta-lang") || "zh",
  routeNoIndex: new Map(),
  stopIndex: new Map(),
  uniqueStops: [],
  view: "home",
  homeTab: "route",
  detail: null,
  etaRows: new Map(),
  refreshing: false,
  _pos: null,
  etaFmt: (localStorage.getItem("buseta-eta-fmt") === "time" || localStorage.getItem("buseta-eta-fmt") === "both")
    ? localStorage.getItem("buseta-eta-fmt") : "mins",
};

const el = {
  routeInput: $("#routeInput"),
  stopInput: $("#stopInput"),
  routeResults: $("#routeResults"),
  stopResults: $("#stopResults"),
  routeBookResults: $("#routeBookResults"),
  stopBookResults: $("#stopBookResults"),
  viewHome: $("#viewHome"),
  viewDetail: $("#viewDetail"),
  detailTop: $("#detailTop"),
  detailContent: $("#detailContent"),
};

/* ---------------- i18n ---------------- */
function setLang(l) {
  state.lang = l;
  localStorage.setItem("buseta-lang", l);
  $("#langBtn").textContent = l === "zh" ? "EN" : "中";
  document.documentElement.lang = l === "zh" ? "zh-Hant" : "en";
  $(".tab[data-tab=route]").textContent = T.tabRoute[l];
  $(".tab[data-tab=stop]").textContent = T.tabStop[l];
  $(".tab[data-tab=routebook]").textContent = T.bookRoute[l];
  $(".tab[data-tab=stopbook]").textContent = T.bookStop[l];
  $("#routeInput").placeholder = l === "zh" ? "輸入路線號碼，如 1A、286X、A12" : "Enter route no., e.g. 1A, 286X, A12";
  $("#stopInput").placeholder =
    l === "zh" ? "輸入車站名稱或編號，如 怡和街、TA292" : "Enter stop name or code, e.g. Percival St, TA292";
  $("#nearBtn").textContent = l === "zh" ? "附近的站" : "Nearby";
  renderThemeBtn();
  renderFmtBtn();
  updateNetBanner();
  applyLangToCurrent();
}

/* ---------------- theme (day / night) ---------------- */
function systemTheme() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "day";
}
function applyTheme(t, persist) {
  document.documentElement.dataset.theme = t === "night" ? "night" : "day";
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = t === "night" ? "#101613" : "#0b6e4f";
  if (persist) localStorage.setItem("buseta-theme", t === "night" ? "night" : "day");
  renderThemeBtn();
}
function renderThemeBtn() {
  const zh = state.lang === "zh";
  const night = document.documentElement.dataset.theme === "night";
  const btn = $("#themeBtn");
  btn.textContent = night ? (zh ? "日" : "Day") : (zh ? "夜" : "Night");
  btn.title = zh
    ? (night ? "切換日間模式" : "切換夜間模式")
    : (night ? "Switch to day mode" : "Switch to night mode");
}

/* ---------------- ETA display format (exact time / minutes / both) ---------------- */
const ETA_FMT_ORDER = ["mins", "time", "both"];
function renderFmtBtn() {
  const btn = $("#etaFmtBtn");
  const l = state.lang;
  btn.textContent = state.etaFmt === "time" ? T.etaFmtTime[l] : state.etaFmt === "both" ? T.etaFmtBoth[l] : T.etaFmtMins[l];
  btn.title = state.etaFmt === "time" ? T.etaFmtTimeT[l] : state.etaFmt === "both" ? T.etaFmtBothT[l] : T.etaFmtMinsT[l];
}
function cycleEtaFormat() {
  const i = ETA_FMT_ORDER.indexOf(state.etaFmt);
  state.etaFmt = ETA_FMT_ORDER[(i + 1) % ETA_FMT_ORDER.length];
  localStorage.setItem("buseta-eta-fmt", state.etaFmt);
  renderFmtBtn();
  // Re-render every visible ETA chips from cache (no refetch).
  el.detailContent.querySelectorAll("[data-rowkey]").forEach((rowEl) => {
    const info = state.etaRows.get(rowEl.dataset.rowkey);
    if (!info || info.etas === null) return;
    const chips = rowEl.querySelector(".eta-chips");
    if (chips) chips.innerHTML = chipsHTML(info.etas);
  });
}

/* ---------------- IndexedDB cache ---------------- */
let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open("bus-eta-lite", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}
async function idbGet(key) {
  try {
    const db = await openDB();
    return await new Promise((res) => {
      const r = db.transaction("kv").objectStore("kv").get(key);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => res(null);
    });
  } catch { return null; }
}
async function idbSet(key, val) {
  try {
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(val, key);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  } catch { /* ignore */ }
}

/* ---------------- upstream data supplements ----------------
   data.hkbus.app/routeFareList.min.json is occasionally incomplete for a
   route. On 2026-11-06 the S56 entry had only the 17 outbound stops and a
   single 05:30 freq entry, while the official Citybus feed lists 21 stops
   (the loop back via Regal Airport Hotel / SKYCITY / the fuel farm) and six
   headway windows. These supplements fill only the missing parts and leave a
   route untouched once upstream catches up.
   Sources: rt.data.gov.hk Citybus route-stop feed + citybus.com.hk routeinfo. */
const ROUTE_SUPPLEMENTS = {
  S56: {
    co: "ctb",
    // 21 official stops, dir O (the last stop is 東涌站 again on the loop)
    stops: ["001860", "001875", "003814", "003945", "003950", "003943", "003454", "001883", "002710", "001879", "001877", "001846", "002657", "001832", "001833", "003395", "001834", "001836", "003816", "001847", "001860"],
    // daily 05:50-09:34 every 14, 09:34-15:25 every 13, 15:25-15:40 every 15,
    // 15:40-20:40 every 20, 20:40-23:00 every 14, 23:00-24:00 every 15
    freq: {
      "511": {
        "0550": ["0934", "840"],
        "0934": ["1525", "780"],
        "1525": ["1540", "900"],
        "1540": ["2040", "1200"],
        "2040": ["2300", "840"],
        "2300": ["2400", "900"],
      },
    },
  },
};
function applySupplements(db) {
  if (!db || !db.routeList) return db;
  Object.keys(ROUTE_SUPPLEMENTS).forEach((routeNo) => {
    const sup = ROUTE_SUPPLEMENTS[routeNo];
    const entry = Object.values(db.routeList).find((e) =>
      e && String(e.route).toUpperCase() === routeNo &&
      (Array.isArray(e.co) ? e.co.includes(sup.co) : e.co === sup.co)
    );
    if (!entry || !entry.stops) return;
    const arr = entry.stops[sup.co];
    if (Array.isArray(arr) && arr.length < sup.stops.length) entry.stops[sup.co] = sup.stops.slice();
    const days = Object.keys((entry.freq && entry.freq["511"]) || {});
    if (days.length <= 1) entry.freq = Object.assign({}, entry.freq, { "511": Object.assign({}, sup.freq["511"]) });
  });
  return db;
}

/* ---------------- DB load ---------------- */
const DB_MAX_AGE = 6 * 3600 * 1000;
let dbRefreshPromise = null;
function refreshDb() {
  if (dbRefreshPromise) return dbRefreshPromise;
  dbRefreshPromise = (async () => {
    const db = await fetchEtaDb();
    if (!db || !db.routeList) throw new Error("bad db");
    applyDb(db);
    state.dbAt = Date.now();
    await idbSet("db", db);
    await idbSet("ts", state.dbAt);
  })().finally(() => { dbRefreshPromise = null; });
  return dbRefreshPromise;
}
async function refreshDbIfStale() {
  if (!state.db) return;
  if (Date.now() - (state.dbAt || 0) <= DB_MAX_AGE) return;
  if (!navigator.onLine) { statusNow(T.offline[state.lang]); return; }
  statusNow(T.updating[state.lang]);
  try {
    await refreshDb();
    statusNow(T.updated[state.lang]);
  } catch {
    statusNow(T.offline[state.lang]);
  }
}
async function loadDb() {
  const [cachedDb, cachedTs] = await Promise.all([idbGet("db"), idbGet("ts")]);
  if (cachedDb && cachedDb.routeList && cachedDb.stopList) {
    state.dbStatus = "ready";
    state.dbAt = cachedTs || 0;
    applyDb(cachedDb);
    refreshDbIfStale();
    return;
  }
  try {
    const db = await fetchEtaDb();
    if (!db || !db.routeList) throw new Error("bad db");
    state.dbStatus = "ready";
    state.dbAt = Date.now();
    applyDb(db);
    await idbSet("db", db);
    await idbSet("ts", state.dbAt);
  } catch {
    state.dbStatus = "failed";
    statusNow(T.offline[state.lang]);
    renderCurrentList();
  }
}
function applyDb(db) {
  if (!db || !db.routeList || !db.stopList) return;
  applySupplements(db);
  state.db = db;
  buildIndexes();
  if (state.view === "detail" && state.detail) {
    if (state.detail.kind === "route") {
      openRoute(state.detail.routeNo, true, state.detail.from, null, state.detail.ops, state.detail.sel);
    } else {
      openStop(state.detail.stopId, true);
    }
  } else {
    renderCurrentList();
  }
}

/* ---------------- indexes ---------------- */
function buildIndexes() {
  const db = state.db;
  state.routeNoIndex.clear();
  state.stopIndex.clear();
  if (!db || !db.routeList || !db.stopList) { state.uniqueStops = []; return; }
  for (const entry of Object.values(db.routeList)) {
    if (!entry || !entry.stops) continue;
    const no = String(entry.route).trim().toUpperCase();
    if (!no) continue;
    let arr = state.routeNoIndex.get(no);
    if (!arr) { arr = []; state.routeNoIndex.set(no, arr); }
    arr.push(entry);
    for (const co of Object.keys(entry.stops)) {
      const list = entry.stops[co];
      if (!Array.isArray(list)) continue;
      list.forEach((ref, seq) => {
        let cell = state.stopIndex.get(ref);
        if (!cell) { cell = []; state.stopIndex.set(ref, cell); }
        cell.push({ entry, co, seq });
      });
    }
  }
  const seen = new Map();
  const items = [];
  for (const [ref, e] of Object.entries(db.stopList)) {
    if (!e || !e.name) continue;
    const norm = normalizeName(e.name);
    if (!norm) continue;
    let o = seen.get(norm);
    if (o) { o.ids.push(ref); continue; }
    o = { norm, normEn: normalizeName({ zh: e.name.en || "" }), ids: [ref], name: e.name, loc: e.location || null, code: extractCode(e.name) };
    seen.set(norm, o);
    items.push(o);
  }
  items.sort((a, b) => (a.name.en || "").localeCompare(b.name.en || ""));
  state.uniqueStops = items;
}
function normalizeName(name) {
  return String(name.zh || name.en || "").replace(/\s*\(.*\)$/, "").trim().toLowerCase().replace(/\s+/g, " ");
}
function extractCode(name) {
  for (const s of [name.zh, name.en]) {
    const m = String(s || "").match(/\(([^()]+)\)\s*$/);
    if (m) return m[1].trim().toUpperCase();
  }
  return null;
}

/* ---------------- helpers ---------------- */
function stopEntry(ref) {
  const db = state.db;
  let e = db.stopList && db.stopList[ref];
  if (e && e.name) return e;
  const m = db.stopMap && db.stopMap[ref];
  if (m) {
    for (const [co, id] of m) {
      const x = db.stopList[id];
      if (x && x.name) return x;
    }
  }
  return e || { name: { zh: "", en: "" }, location: null };
}
function stopName(ref) {
  const n = stopEntry(ref).name;
  return n[state.lang] || n.zh || n.en || "";
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function numCompare(a) {
  const m = String(a).match(/^(\d+)/);
  return m ? Number(m[1]) : 1e9;
}
const CO_LABEL = {
  kmb: "九巴", ctb: "城巴", nlb: "嶼巴", gmb: "綠Van", lrtfeeder: "接駁",
  lightRail: "輕鐵", mtr: "港鐵", sunferry: "富洋船", fortuneferry: "富裕船", hkkf: "港九船",
};
function coTag(co) {
  return state.lang === "en" ? (CO_LABEL[co] || co).toUpperCase() : CO_LABEL[co] || co.toUpperCase();
}

/* ---------------- ETA ---------------- */
function etaFor(entry, co, seq) {
  return fetchEtas({
    route: String(entry.route),
    stops: entry.stops,
    bound: entry.bound,
    dest: entry.dest,
    freq: entry.freq,
    seq,
    serviceType: entry.serviceType,
    co: [co],
    nlbId: entry.nlbId,
    gtfsId: entry.gtfsId,
    stopList: state.db.stopList,
    language: state.lang,
    holidays: state.db.holidays,
    serviceDayMap: state.db.serviceDayMap,
  }).then((list) => {
    if (!Array.isArray(list)) return [];
    return list
      .map((x) => ({
        eta: x.eta,
        dest: (x.dest && (x.dest[state.lang] || x.dest.zh || x.dest.en)) || "",
        rmk: (x.remark && (x.remark[state.lang] || x.remark.zh || x.remark.en)) || "",
        co: x.co || co,
      }))
      .filter((x) => x.eta);
  }).catch(() => []);
}
function fmtEta(iso) {
  const t = new Date(iso);
  if (isNaN(t)) return { main: "—", sub: "", soon: false };
  const sub = String(t.getHours()).padStart(2, "0") + ":" + String(t.getMinutes()).padStart(2, "0");
  const mins = Math.floor((t.getTime() - Date.now()) / 60000);
  if (mins <= 1) return { main: T.arriving[state.lang], sub, soon: true };
  if (mins < 60) return { main: state.lang === "zh" ? mins + " 分" : mins + " min", sub, soon: false };
  const h = Math.floor(mins / 60), rem = mins % 60;
  const main = state.lang === "zh"
    ? h + " 小時" + (rem ? " " + rem + " 分" : "")
    : h + " hr" + (rem ? " " + rem + " min" : "");
  return { main, sub, soon: false };
}
function chipsSig(etas) {
  return etas.slice(0, 3).map((e) => {
    const f = fmtEta(e.eta);
    return [f.main, f.sub, e.co].join("@");
  }).join("|");
}
function chipBody(f) {
  if (state.etaFmt === "both") {
    return (f.sub ? `<span class="t">${esc(f.sub)}</span>` : "") + f.main;
  }
  if (state.etaFmt === "time") return f.sub || f.main;
  return f.main;
}
function chipsHTML(etas) {
  const list = etas.slice(0, 3);
  if (!list.length) return '<span class="eta-chip none">—</span>';
  const multiCo = new Set(list.map((e) => e.co)).size > 1;
  return list.map((e, i) => {
    const f = fmtEta(e.eta);
    const coHtml = multiCo ? `<span class="co-sm ${coBadgeClass(e.co)}">${esc(coTag(e.co))}</span>` : "";
    const cls = f.soon ? "soon" : i === 0 ? "first" : "";
    return `<span class="eta-chip${cls ? " " + cls : ""}${state.etaFmt === "both" ? " both" : ""}" title="${esc(e.rmk || e.dest)}">${chipBody(f)}${coHtml}</span>`;
  }).join("");
}
async function pool(items, worker, size = 6) {
  let i = 0;
  const out = new Array(items.length);
  const run = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await worker(items[k], k);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
  return out;
}

/* ---------------- route grouping ---------------- */
const ROAD_OPS = new Set(["kmb", "ctb"]);
function entryOps(e) {
  return Object.keys(e.stops || {});
}
function opsBucket(ops) {
  return ops.length && ops.every((o) => ROAD_OPS.has(o)) ? "kmb-ctb" : [...ops].sort().join("+");
}
function routeCardsOf(no) {
  const map = new Map();
  for (const e of state.routeNoIndex.get(no) || []) {
    const b = opsBucket(entryOps(e));
    if (!map.has(b)) map.set(b, []);
    map.get(b).push(e);
  }
  return [...map.entries()].map(([ops, entries]) => ({ ops, entries }));
}
function scopedEntries(no, ops) {
  const all = state.routeNoIndex.get(no) || [];
  if (!ops) return all;
  return all.filter((e) => opsBucket(entryOps(e)) === ops);
}
function pickEntry(group) {
  return group.entries.find((e) => e.serviceType === "1") || group.entries[0];
}
function entryStopsCo(entry) {
  return Object.keys(entry.stops).find((c) => Array.isArray(entry.stops[c]) && entry.stops[c].length);
}
function groupByDirection(entries) {
  const map = new Map();
  for (const e of entries) {
    const orig = (e.orig && (e.orig.en || e.orig.zh)) || "";
    const dest = (e.dest && (e.dest.en || e.dest.zh)) || "";
    const key = orig + "\u0001" + dest;
    if (!map.has(key)) map.set(key, { key, orig: e.orig, dest: e.dest, entries: [] });
    map.get(key).entries.push(e);
  }
  return [...map.values()].map((g, gi) => ({ ...g, gi }));
}

/* ---------------- bookmarks ---------------- */
function bookRoutes() {
  let a;
  try { a = JSON.parse(localStorage.getItem("buseta-book-routes") || "[]"); } catch { a = []; }
  return a.map((b) => (typeof b === "string" ? { no: b, dir: null } : b)).filter((b) => b && b.no);
}
function bookStops() {
  try { return JSON.parse(localStorage.getItem("buseta-book-stops") || "[]"); } catch { return []; }
}
function isRouteBooked(no) {
  return bookRoutes().some((b) => String(b.no).toUpperCase() === String(no).toUpperCase());
}
function isStopBooked(id) {
  return bookStops().some((b) => b.id === id);
}
function setRouteBookDir(no, dir) {
  no = String(no).toUpperCase();
  const a = bookRoutes();
  const b = a.find((x) => String(x.no).toUpperCase() === no);
  if (!b || b.dir === dir) return;
  b.dir = dir || null;
  localStorage.setItem("buseta-book-routes", JSON.stringify(a));
}
function toggleRouteBook(no, dir) {
  no = String(no).toUpperCase();
  const a = bookRoutes();
  const i = a.findIndex((b) => String(b.no).toUpperCase() === no);
  if (i >= 0) a.splice(i, 1);
  else a.push({ no, dir: dir || null });
  localStorage.setItem("buseta-book-routes", JSON.stringify(a));
  return i < 0;
}
function toggleStopBook(id, name) {
  const a = bookStops();
  const i = a.findIndex((b) => b.id === id);
  if (i >= 0) a.splice(i, 1); else a.push({ id, name: name || null });
  localStorage.setItem("buseta-book-stops", JSON.stringify(a));
  return i < 0;
}
function stopNameObj(ref) {
  const s = state.db && state.db.stopList[ref];
  return s && s.name ? s.name : null;
}

/* ---------------- route search ---------------- */
function skeletonRows(n) {
  return Array.from({ length: n }, () =>
    '<div class="sk-card"><span class="sk-badge"></span><span class="sk-lines">' +
    '<span class="sk-line"></span><span class="sk-line sk-short"></span></span></div>').join("");
}
function dbGuard(box) {
  if (state.db) return true;
  if (state.dbStatus === "failed") {
    box.innerHTML = `<div class="msg">${esc(T.offline[state.lang])}<div style="margin-top:10px">` +
      `<button class="btn-more" style="margin:0" id="dbRetry">${esc(T.retry[state.lang])}</button></div></div>`;
    box.querySelector("#dbRetry").addEventListener("click", () => {
      state.dbStatus = "loading";
      renderCurrentList();
      loadDb();
    });
    return false;
  }
  box.innerHTML = skeletonRows(5);
  return false;
}
function renderRouteResults(q) {
  const box = el.routeResults;
  if (!dbGuard(box)) return;
  box.innerHTML = "";
  const text = String(q || "").trim().toUpperCase();
  if (!text) { box.innerHTML = `<div class="msg">${T.empty[state.lang]}</div>`; return; }
  let keys = [...state.routeNoIndex.keys()].filter((k) => k.startsWith(text) || k.includes(text));
  keys.sort((a, b) => {
    const am = a.startsWith(text) ? 0 : 1, bm = b.startsWith(text) ? 0 : 1;
    return (am - bm) || (numCompare(a) - numCompare(b)) || a.localeCompare(b);
  });
  keys = keys.slice(0, 25);
  if (!keys.length) { box.innerHTML = `<div class="msg">${T.noRoute[state.lang]}</div>`; return; }
  keys.forEach((no) => routeCardsOf(no).forEach((scoped) => appendRouteRow(box, no, undefined, scoped)));
}
function coBadgeClass(co) {
  return "co-" + String(co || "").toLowerCase();
}
function routeBadgeClass(ops) {
  return ops.length === 1 ? coBadgeClass(ops[0]) : "co-mixed";
}
function groupOpsClass(g) {
  const ops = [...new Set(g.entries.flatMap((en) => Object.keys(en.stops || {})))];
  return ops.length === 1 ? coBadgeClass(ops[0]) : ops.length > 1 ? "co-mixed" : "";
}
function appendRouteRow(box, no, dir, scoped) {
  const entries = scoped.entries;
  const group = groupByDirection(entries);
  if (!group.length) return;
  const dirs = group.slice(0, 3).map((g) => pickEntry(g).dest[state.lang]).filter(Boolean);
  const cos = [...new Set(entries.flatMap(entryOps))];
  const card = document.createElement("div");
  card.className = "card tappable route-row";
  card.innerHTML = `
    <div class="route-no ${routeBadgeClass(cos)}">${esc(no)}</div>
    <div class="route-dir">
      <div class="rd">${esc(dirs.join(" · "))}</div>
      <div class="rmeta">${esc(group.length + " " + T.services[state.lang])}
        ${cos.map((c) => `<span class="tag ${coBadgeClass(c)}">${esc(coTag(c))}</span>`).join("")}</div>
    </div>`;
  card.addEventListener("click", () => openRoute(no, false, null, dir, scoped.ops));
  box.appendChild(card);
}

/* ---------------- route detail ---------------- */
function openRoute(no, silent, from, dir, ops, sel) {
  state.view = "detail";
  state.lastEtaAt = null;
  const groups = groupByDirection(scopedEntries(no, ops));
  if (!groups.length) { state.detail = null; goHome(); return; }
  let idx = 0;
  if (dir) {
    const i = groups.findIndex((g) => g.key === dir);
    if (i >= 0) idx = i;
  }
  if (typeof sel === "number" && sel >= 0 && sel < groups.length) idx = sel;
  state.detail = { kind: "route", routeNo: no, groups, sel: idx, from: from || null, ops: ops || null };
  renderDetail();
  if (!silent) renderCurrentList();
}

/* ---------------- timetable (from route freq + serviceDayMap) ---------------- */
function ttToMin(s) {
  const t = String(s || "");
  if (t.length < 4) return null;
  const h = parseInt(t.slice(0, 2), 10), m = parseInt(t.slice(2, 4), 10);
  return isFinite(h) && isFinite(m) ? h * 60 + m : null;
}
function ttFmt(min) {
  return String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
}
/* serviceDayMap is [Sun, Mon, Tue, Wed, Thu, Fri, Sat]. */
function ttDayClass(sdm) {
  if (!Array.isArray(sdm) || sdm.length < 7) return null;
  if (sdm.every((c) => c === "1")) return { k: "all", label: T.ttDaily[state.lang] };
  if (sdm[0] === "1") return { k: "sun", label: T.ttSun[state.lang] };
  if (sdm[6] === "1") return { k: "sat", label: T.ttSat[state.lang] };
  return { k: "wd", label: T.ttWd[state.lang] };
}
function timetableHTML() {
  if (!state.detail || state.detail.kind !== "route") return "";
  const group = state.detail.groups[state.detail.sel];
  const sdmMap = (state.db && state.db.serviceDayMap) || {};
  const buckets = { all: [], wd: [], sat: [], sun: [] };
  group.entries.forEach((entry) => {
    const freq = entry && entry.freq;
    if (!freq || !Object.keys(freq).length) return;
    Object.keys(freq).forEach((sid) => {
      const cls = ttDayClass(sdmMap[sid]);
      if (!cls) return;
      const bucket = buckets[cls.k];
      const groupObj = freq[sid] || {};
      Object.keys(groupObj).forEach((start) => {
        const val = groupObj[start];
        const st = ttToMin(start);
        if (st == null) return;
        if (Array.isArray(val)) {
          const en = ttToMin(val[0]), hwSec = Number(val[1]);
          if (en == null || en < st || !(hwSec > 0)) return;
          bucket.push({ start: st, end: en, hwMin: Math.max(1, Math.round(hwSec / 60)) });
        } else {
          // fixed single departure (e.g. early-morning trips with a null freq value)
          bucket.push({ start: st, end: st, hwMin: null });
        }
      });
    });
  });
  const days = [
    { k: "all", label: T.ttDaily[state.lang] },
    { k: "wd", label: T.ttWd[state.lang] },
    { k: "sat", label: T.ttSat[state.lang] },
    { k: "sun", label: T.ttSun[state.lang] },
  ].filter((d) => buckets[d.k].length);
  if (!days.length) return "";
  const rows = days.map((d) => {
    const wins = buckets[d.k].slice().sort((a, b) => a.start - b.start);
    const fixed = wins.filter((w) => w.hwMin == null);
    const ranged = wins.filter((w) => w.hwMin != null);
    const first = wins[0].start;
    const last = wins.reduce((m, w) => Math.max(m, w.end), wins[0].end);
    const hwMin = ranged.reduce((m, w) => Math.min(m, w.hwMin), ranged[0] ? ranged[0].hwMin : null);
    const hwMax = ranged.reduce((m, w) => Math.max(m, w.hwMin), ranged[0] ? ranged[0].hwMin : null);
    const hwLabel = hwMin == null ? "" : (hwMax !== hwMin ? hwMin + "–" + hwMax : String(hwMin));
    const seen = new Set();
    ranged.forEach((w) => {
      for (let t = w.start; t <= w.end; t += w.hwMin) seen.add(t);
    });
    fixed.forEach((w) => seen.add(w.start));
    const times = [...seen].sort((a, b) => a - b);
    return `
      <div class="tt-row">
        <button class="tt-expand" type="button" aria-expanded="false">
          <span class="tt-day">${esc(d.label)}</span>
          <span class="tt-range">${ttFmt(first)} – ${ttFmt(last)}</span>
          <span class="tt-hw">${hwMin == null ? "" : esc(T.ttEvery[state.lang] + " " + hwLabel + " " + T.ttMin[state.lang])}</span>
          <span class="tt-caret">▾</span>
        </button>
        <div class="tt-times" hidden>${times.map((t) => `<span class="tt-t">${ttFmt(t)}</span>`).join("")}</div>
      </div>`;
  }).join("");
  return `
    <div class="tt-wrap">
      <button class="tt-toggle" id="ttToggle" type="button" aria-expanded="false">
        <span class="tt-title">${esc(T.timetable[state.lang])}</span><span class="tt-caret">▾</span>
      </button>
      <div class="tt-panel" id="ttPanel" hidden>${rows}</div>
    </div>`;
}
function renderDetail() {
  if (!state.detail || state.detail.kind !== "route" || !state.detail.groups || !state.detail.groups.length) {
    goHome();
    return;
  }
  state.detail.sel = Math.min(Math.max(0, state.detail.sel | 0), state.detail.groups.length - 1);
  const { sel, groups } = state.detail;
  const g = groups[sel];
  const e = pickEntry(g);
  const ops = [...new Set(groups.flatMap((g) => g.entries.flatMap(entryOps)))];
  const opTags = ops.map((c) => `<span class="tag ${coBadgeClass(c)}">${esc(coTag(c))}</span>`).join("");
  el.viewHome.classList.add("hidden");
  el.viewDetail.classList.remove("hidden");
  el.detailTop.innerHTML = `
    <div class="back-bar">
      <button class="btn-back" id="backBtn" title="${esc(T.updated[state.lang])}">‹</button>
      <div>
        <div class="detail-title">${esc(state.detail.routeNo)} ${opTags}
        <span class="detail-sub">${esc(T.headingTo[state.lang] + " " + (e.dest[state.lang] || e.dest.en))}</span></div>
      </div>
      <button class="btn-star${isRouteBooked(state.detail.routeNo) ? " on" : ""}" id="starBtn"
        title="${esc(T.bookToggle[state.lang])}">${isRouteBooked(state.detail.routeNo) ? "★" : "☆"}</button>
    </div>
    <div class="pills">
      ${groups.map((x, i) => `<button class="pill${i === sel ? " active" : ""}${groupOpsClass(x) ? " " + groupOpsClass(x) : ""}" data-pi="${i}">
        ${esc(pickEntry(x).dest[state.lang] || "")}<small>${esc(pickEntry(x).orig[state.lang] || "")}</small>
      </button>`).join("")}
    </div>
    <div class="note">${state.lang === "zh" ? "點擊車站查看經此站的所有路線 · 每 30 秒自動更新" : "Tap a stop to see all routes via it · auto-refresh 30s"}<span id="etaStamp" class="eta-stamp"></span></div>${timetableHTML()}`;
  el.detailTop.querySelector("#backBtn").addEventListener("click", () => {
    const f = state.detail.from;
    if (f && f.kind === "stop") {
      openStop(f.stopId, true, f.from || null);
    } else if (f && f.kind === "route") {
      openRoute(f.routeNo, true, f.from || null, null, f.ops || null, typeof f.sel === "number" ? f.sel : 0);
    } else {
      goHome();
    }
  });
  el.detailTop.querySelector("#starBtn").addEventListener("click", () => {
    const on = toggleRouteBook(state.detail.routeNo, state.detail.groups[sel] && state.detail.groups[sel].key);
    const star = el.detailTop.querySelector("#starBtn");
    star.textContent = on ? "★" : "☆";
    star.classList.toggle("on", on);
    statusNow(on ? T.bookAdded[state.lang] : T.bookRemoved[state.lang]);
  });
  el.detailTop.querySelectorAll(".pill").forEach((p) =>
    p.addEventListener("click", () => {
      state.detail.sel = Number(p.dataset.pi);
      if (isRouteBooked(state.detail.routeNo)) setRouteBookDir(state.detail.routeNo, state.detail.groups[state.detail.sel].key);
      renderDetail();
    })
  );
  const ttToggle = el.detailTop.querySelector("#ttToggle");
  if (ttToggle) {
    const ttPanel = el.detailTop.querySelector("#ttPanel");
    ttToggle.addEventListener("click", () => {
      const open = ttPanel.hidden;
      ttPanel.hidden = !open;
      ttToggle.setAttribute("aria-expanded", open ? "true" : "false");
      ttToggle.classList.toggle("open", open);
    });
    el.detailTop.querySelectorAll(".tt-expand").forEach((b) =>
      b.addEventListener("click", () => {
        const times = b.parentElement.querySelector(".tt-times");
        if (!times) return;
        times.hidden = !times.hidden;
        b.setAttribute("aria-expanded", times.hidden ? "false" : "true");
        b.classList.toggle("open", !times.hidden);
      })
    );
  }
  el.detailContent.innerHTML = '<div class="stop-list"></div>';
  renderRouteStops(g);
  renderEtaStamp();
}
function renderRouteStops(group) {
  const listEl = $("#detailContent .stop-list");
  listEl.innerHTML = "";
  const e = pickEntry(group);
  const allCos = Object.keys(e.stops || {}).filter((c) => Array.isArray(e.stops[c]) && e.stops[c].length);
  if (!allCos.length) return;
  const coMain = allCos[0];
  const stops = e.stops[coMain];
  const cosStr = allCos.join(",");
  const STOP_BATCH = 14;
  // short routes (e.g. city shuttles / circular routes) fit on one screen,
  // so render them in full instead of hiding the tail behind "load more"
  const AUTO_EXPAND_MAX = 24;
  const cards = [];
  stops.forEach((ref, seq) => {
    const name = stopName(ref);
    if (!name) return;
    const card = document.createElement("div");
    card.className = "stop-card";
    card.dataset.rowkey = group.gi + "\u0002" + cosStr + "\u0002" + seq;
    card.innerHTML = `
      <div class="stop-idx${seq === stops.length - 1 ? " last" : ""}">${seq + 1}</div>
      <div class="stop-name">
        <div class="zh">${esc(name)}</div>
      </div>
      <div class="eta-chips"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>
      <div class="stop-more">›</div>`;
    card.addEventListener("click", () =>
      openStop(ref, false, { kind: "route", routeNo: state.detail.routeNo, sel: state.detail.sel, ops: state.detail.ops })
    );
    cards.push(card);
  });
  let offset = 0;
  const more = document.createElement("button");
  more.className = "btn-more";
  const appendBatch = (auto) => {
    const size = auto ? cards.length - offset : STOP_BATCH;
    const batch = cards.slice(offset, offset + size);
    offset += size;
    batch.forEach((c) => listEl.appendChild(c));
    fetchRowEtas(batch);
    if (cards.length > offset) {
      more.textContent = T.moreStops[state.lang] + " (" + (cards.length - offset) + ")";
      listEl.appendChild(more);
    } else more.remove();
  };
  more.addEventListener("click", () => appendBatch(false));
  appendBatch(cards.length <= AUTO_EXPAND_MAX);
}
async function fetchRowEtas(cards) {
  const rows = cards.map((c) => {
    const parts = c.dataset.rowkey.split("\u0002");
    const group = state.detail.groups[Number(parts[0])];
    const cos = parts[1].split(",");
    return { el: c, rowkey: c.dataset.rowkey, cos, seq: Number(parts[2]), entry: pickEntry(group) };
  });
  state.refreshing = true;
  try {
    await pool(rows, (r) => Promise.all(r.cos.map((co) => etaFor(r.entry, co, r.seq))).then((results) => {
      const merged = results.flat().sort((a, b) => {
        const ta = a.eta ? new Date(a.eta).getTime() : Infinity;
        const tb = b.eta ? new Date(b.eta).getTime() : Infinity;
        return ta - tb;
      });
      state.etaRows.set(r.rowkey, { etas: merged, entry: r.entry, co: r.cos[0], cos: r.cos, seq: r.seq });
      const sig = chipsSig(merged);
      if (sig !== r.el.dataset.chipSig) {
        const chips = r.el.querySelector(".eta-chips");
        if (chips) chips.innerHTML = chipsHTML(merged);
        r.el.dataset.chipSig = sig;
      }
    }), 6);
  } finally {
    state.refreshing = false;
  }
  markEtaRefresh();
  if (state.rescheduleEta) state.rescheduleEta();
}

/* ---------------- bookmark lists ---------------- */
function renderRouteBook() {
  const box = el.routeBookResults;
  if (!dbGuard(box)) return;
  box.innerHTML = "";
  const list = bookRoutes();
  if (!list.length) { box.innerHTML = `<div class="msg">${T.bookEmptyR[state.lang]}</div>`; return; }
  list.forEach((b) => {
    const no = String(b.no).toUpperCase();
    routeCardsOf(no).forEach((scoped) => appendRouteRow(box, no, b.dir, scoped));
  });
}
function renderStopBook() {
  const box = el.stopBookResults;
  if (!dbGuard(box)) return;
  box.innerHTML = "";
  const list = bookStops();
  if (!list.length) { box.innerHTML = `<div class="msg">${T.bookEmptyS[state.lang]}</div>`; return; }
  list.forEach((b) => {
    const zh = (b.name && b.name.zh) || stopName(b.id) || b.id;
    const en = (b.name && b.name.en) || "";
    const card = document.createElement("div");
    card.className = "card tappable";
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <div><div style="font-weight:700;font-size:15px">${esc(zh)}</div>
        <div style="font-size:12px;color:var(--ink-2)">${esc(en)}</div></div>
        <div class="tag">${esc(stopRouteCount(b.id) + " " + T.routesN[state.lang])}</div>
      </div>`;
    card.addEventListener("click", () => openStop(b.id));
    box.appendChild(card);
  });
}

/* ---------------- stop search ---------------- */
function pickRef(o) {
  return o.ids.find((id) => (state.stopIndex.get(id) || []).length) || o.ids[0];
}
function stopRouteCount(ref) {
  const rows = state.stopIndex.get(ref) || [];
  return new Set(rows.map((r) => [String(r.entry.route), r.entry.orig.en, r.entry.dest.en].join("|"))).size;
}
function renderStopResults(q) {
  const box = el.stopResults;
  if (!dbGuard(box)) return;
  box.innerHTML = "";
  const text = String(q || "").trim().toLowerCase();
  if (!text) { box.innerHTML = `<div class="msg">${T.stopEmpty[state.lang]}</div>`; return; }
  const hits = state.uniqueStops
    .filter((o) => o.norm.includes(text) || (o.normEn && o.normEn.includes(text)) ||
      (o.code && o.code.toLowerCase().includes(text)))
    .slice(0, 25);
  if (!hits.length) { box.innerHTML = `<div class="msg">${T.noStop[state.lang]}</div>`; return; }
  hits.forEach((o) => {
    const ref = pickRef(o);
    const card = document.createElement("div");
    card.className = "card tappable";
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <div><div style="font-weight:700;font-size:15px">${esc(o.name.zh || "")}</div>
        <div style="font-size:12px;color:var(--ink-2)">${esc(o.name.en || "")}</div></div>
        <div class="tag">${esc(stopRouteCount(ref) + " " + T.routesN[state.lang])}</div>
      </div>`;
    card.addEventListener("click", () => openStop(ref));
    box.appendChild(card);
  });
}
function nearby() {
  if (!state.db) { statusNow(T.loading[state.lang]); return; }
  if (!state._pos) { statusNow(T.nearErr[state.lang]); return; }
  const { lat, lng } = state._pos;
  const scored = state.uniqueStops.filter((o) => o.loc)
    .map((o) => ({ o, d: hav(o.loc.lat, o.loc.lng, lat, lng) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 20);
  const box = el.stopResults;
  box.innerHTML = "";
  scored.forEach(({ o, d }) => {
    const ref = pickRef(o);
    const card = document.createElement("div");
    card.className = "card tappable";
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <div><div style="font-weight:700;font-size:15px">${esc(o.name.zh || "")}</div>
        <div style="font-size:12px;color:var(--ink-2)">${esc(o.name.en || "")}</div></div>
        <div style="text-align:right">
          <div class="tag">${d < 1 ? Math.round(d * 1000) + " m" : d.toFixed(1) + " " + T.km[state.lang]}</div>
          <div class="tag" style="margin-top:4px">${esc(stopRouteCount(ref) + " " + T.routesN[state.lang])}</div>
        </div>
      </div>`;
    card.addEventListener("click", () => openStop(ref));
    box.appendChild(card);
  });
}
function hav(aLat, aLng, bLat, bLng) {
  const R = 6371;
  const dLat = (bLat - aLat) * Math.PI / 180;
  const dLng = (bLng - aLng) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/* ---------------- stop detail ---------------- */
function openStop(ref, silent, from) {
  state.view = "detail";
  state.lastEtaAt = null;
  state.detail = { kind: "stop", stopId: ref, from: from || null };
  const rows = stopRows(ref);
  el.viewHome.classList.add("hidden");
  el.viewDetail.classList.remove("hidden");
  el.detailTop.innerHTML = `
    <div class="back-bar">
      <button class="btn-back" id="backBtn">‹</button>
      <div class="stop-title-row">
        <div class="detail-title">${esc(stopName(ref))}</div>
        <div class="stop-count">${rows.length} ${T.routesN[state.lang]}</div>
      </div>
      <button class="btn-star${isStopBooked(ref) ? " on" : ""}" id="starBtn"
        title="${esc(T.bookToggle[state.lang])}">${isStopBooked(ref) ? "★" : "☆"}</button>
    </div>
    <div class="note">${T.noteStop[state.lang]}<span id="etaStamp" class="eta-stamp"></span></div>`;
  el.detailTop.querySelector("#starBtn").addEventListener("click", () => {
    const on = toggleStopBook(ref, stopNameObj(ref));
    const star = el.detailTop.querySelector("#starBtn");
    star.textContent = on ? "★" : "☆";
    star.classList.toggle("on", on);
    statusNow(on ? T.bookAdded[state.lang] : T.bookRemoved[state.lang]);
  });
  el.detailTop.querySelector("#backBtn").addEventListener("click", () => {
    const f = state.detail.from;
    if (f && f.kind === "route") {
      openRoute(f.routeNo, true, f.from || null, null, f.ops || null, typeof f.sel === "number" ? f.sel : 0);
    } else {
      goHome();
    }
  });
  el.detailContent.innerHTML = '<div class="stop-list"></div>';
  renderStopRows(rows);
  renderEtaStamp();
  if (!silent) renderCurrentList();
}
function stopRows(ref) {
  const ids = [ref];
  const m = state.db && state.db.stopMap[ref];
  if (m) {
    for (const [co, id] of m) if (!ids.includes(id)) ids.push(id);
  }
  const rows = ids.flatMap((id) => state.stopIndex.get(id) || []);
  const map = new Map();
  for (const r of rows) {
    const key = [String(r.entry.route), r.entry.orig.en, r.entry.dest.en].join("|");
    if (!map.has(key)) map.set(key, r);
  }
  return [...map.values()].sort((a, b) =>
    naturalRouteCompare(String(a.entry.route), String(b.entry.route))
  );
}
function naturalRouteCompare(a, b) {
  const na = leadingNum(a), nb = leadingNum(b);
  const ta = na === null ? 1 : 0, tb = nb === null ? 1 : 0;
  if (ta !== tb) return ta - tb;
  if (na !== nb) return na - nb;
  return String(a).localeCompare(String(b));
}
function leadingNum(s) {
  const m = String(s).match(/^\d+/);
  return m ? Number(m[0]) : null;
}
function renderStopRows(rows) {
  const listEl = $("#detailContent .stop-list");
  listEl.innerHTML = "";
  const LIMIT = 20;
  // ETAs are fetched with the shared <=6 concurrency cap; before, every row
  // (and every row behind "load more") fired its request at once.
  const load = (batch) => {
    const tasks = batch.map((r) => appendStopRow(listEl, r)).filter(Boolean);
    return pool(tasks, (task) => task(), 6);
  };
  load(rows.slice(0, LIMIT));
  if (rows.length > LIMIT) {
    const more = document.createElement("button");
    more.className = "btn-more";
    more.textContent = T.moreRoutes[state.lang];
    more.addEventListener("click", () => {
      more.remove();
      load(rows.slice(LIMIT));
    });
    listEl.appendChild(more);
  }
}
function appendStopRow(listEl, r) {
  const e = r.entry;
  const line = document.createElement("div");
  line.className = "route-line";
  const rowkey = "s" + Math.random().toString(36).slice(2, 9);
  line.dataset.rowkey = rowkey;
  line.innerHTML = `
    <div class="route-no ${coBadgeClass(Object.keys(e.stops || {})[0])}" style="min-width:58px">${esc(String(e.route))}</div>
    <div class="rl-main">
      <div style="font-size:14px;font-weight:650">${esc(e.orig[state.lang] || e.orig.en || "")}
        <small style="color:var(--ink-2)"> → ${esc(e.dest[state.lang] || e.dest.en || "")}</small></div>
      <div style="font-size:11px;color:var(--ink-2)">${esc(coTag(r.co))}</div>
    </div>
    <div class="eta-chips"></div>`;
  line.addEventListener("click", () => {
    const stopFrom = state.detail.from;
    openRoute(String(e.route), true, { kind: "stop", stopId: state.detail.stopId, from: stopFrom || null },
      null, opsBucket(entryOps(e)));
  });
  listEl.appendChild(line);
  state.etaRows.set(rowkey, { etas: null });
  return () => etaFor(e, r.co, r.seq).then((etas) => {
    state.etaRows.set(rowkey, { etas, entry: e, co: r.co, seq: r.seq });
    const sig = chipsSig(etas);
    if (sig !== line.dataset.chipSig) {
      const chips = line.querySelector(".eta-chips");
      if (chips) chips.innerHTML = chipsHTML(etas);
      line.dataset.chipSig = sig;
    }
    markEtaRefresh();
  });
}

/* ---------------- auto refresh / status ---------------- */
function collectVisibleRows() {
  const rows = [];
  el.detailContent.querySelectorAll("[data-rowkey]").forEach((rowEl) => {
    const info = state.etaRows.get(rowEl.dataset.rowkey);
    if (!info || info.etas === null) return;
    if (info.entry) rows.push({ rowEl, ...info });
    else {
      const parts = rowEl.dataset.rowkey.split("\u0002");
      if (parts.length === 3) {
        const g = state.detail.groups[Number(parts[0])];
        if (g) rows.push({ rowEl, entry: pickEntry(g), cos: parts[1].split(","), seq: Number(parts[2]) });
      }
    }
  });
  return rows;
}
async function refreshVisibleEtas(silent) {
  if (state.view !== "detail" || state.refreshing) return;
  if (!navigator.onLine) {
    updateNetBanner();
    if (!silent) statusNow(T.offline[state.lang]);
    return;
  }
  const rows = collectVisibleRows();
  if (!rows.length) return;
  state.refreshing = true;
  try {
    await pool(rows, async (r) => {
      const results = await Promise.all((r.cos || [r.co]).map((co) => etaFor(r.entry, co, r.seq)));
      const merged = results.flat().sort((a, b) => {
        const ta = a.eta ? new Date(a.eta).getTime() : Infinity;
        const tb = b.eta ? new Date(b.eta).getTime() : Infinity;
        return ta - tb;
      });
      const key = r.rowEl.dataset.rowkey;
      state.etaRows.set(key, { etas: merged, entry: r.entry, co: (r.cos || [r.co])[0], cos: r.cos || [r.co], seq: r.seq });
      const sig = chipsSig(merged);
      if (sig !== r.rowEl.dataset.chipSig) {
        const chips = r.rowEl.querySelector(".eta-chips");
        if (chips) chips.innerHTML = chipsHTML(merged);
        r.rowEl.dataset.chipSig = sig;
      }
    }, 6);
    markEtaRefresh();
    if (!silent) statusNow(T.updated[state.lang]);
  } finally {
    state.refreshing = false;
    if (state.rescheduleEta) state.rescheduleEta();
  }
}
function startAutoRefresh() {
  // Adaptive cadence: poll every 30s, but tighten to 10s while any visible
  // arrival is within 3 minutes so the "next bus" stays accurate as it lands.
  let timer = null;
  const tick = () => {
    if (document.hidden || !navigator.onLine) return;
    refreshVisibleEtas(true);
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    const soon = nearestVisibleEtaMs() <= 3 * 60 * 1000;
    timer = setTimeout(() => {
      tick();
      schedule();
    }, soon ? 10 * 1000 : 30 * 1000);
  };
  state.rescheduleEta = schedule;
  schedule();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (state.view === "detail") refreshVisibleEtas(true);
    refreshDbIfStale();
  });
}
function nearestVisibleEtaMs() {
  let min = Infinity;
  el.detailContent.querySelectorAll("[data-rowkey]").forEach((rowEl) => {
    const info = state.etaRows.get(rowEl.dataset.rowkey);
    if (!info || !info.etas) return;
    for (const e of info.etas) {
      const t = e.eta ? new Date(e.eta).getTime() - Date.now() : Infinity;
      if (t < min) min = t;
    }
  });
  return min;
}
function statusNow(msg) {
  const bar = $("#statusbar");
  bar.textContent = msg;
  bar.classList.add("show");
  clearTimeout(bar._t);
  bar._t = setTimeout(() => bar.classList.remove("show"), 2200);
}
function updateNetBanner() {
  const b = $("#offbanner");
  if (!b) return;
  if (navigator.onLine) b.classList.add("hidden");
  else { b.textContent = T.offBanner[state.lang]; b.classList.remove("hidden"); }
}
function markEtaRefresh() {
  state.lastEtaAt = Date.now();
  renderEtaStamp();
}
function renderEtaStamp() {
  const s = document.getElementById("etaStamp");
  if (!s) return;
  if (!state.lastEtaAt) { s.textContent = ""; return; }
  const d = new Date(state.lastEtaAt);
  const p = (n) => String(n).padStart(2, "0");
  s.textContent = " · " + T.lastUpdate[state.lang] + " " +
    p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}
function goHome() {
  state.view = "home";
  el.viewDetail.classList.add("hidden");
  el.viewHome.classList.remove("hidden");
  renderCurrentList();
}
function renderCurrentList() {
  if (state.homeTab === "route") renderRouteResults(el.routeInput.value);
  else if (state.homeTab === "stop") renderStopResults(el.stopInput.value);
  else if (state.homeTab === "routebook") renderRouteBook();
  else renderStopBook();
}
function applyLangToCurrent() {
  if (state.view === "detail") {
    if (state.detail.kind === "route") {
      openRoute(state.detail.routeNo, true, state.detail.from, null, state.detail.ops, state.detail.sel);
    } else {
      openStop(state.detail.stopId, true, state.detail.from);
    }
  } else {
    renderCurrentList();
  }
}
async function manualRefresh() {
  $("#refreshBtn").classList.add("spin");
  statusNow(T.updating[state.lang]);
  try {
    await refreshDb();
    statusNow(T.updated[state.lang]);
  } catch {
    statusNow(T.offline[state.lang]);
  } finally {
    $("#refreshBtn").classList.remove("spin");
  }
}

/* ---------------- init ---------------- */
let inited = false;
function init() {
  if (inited) return;
  inited = true;
  const savedTheme = localStorage.getItem("buseta-theme");
  applyTheme(savedTheme || systemTheme(), false);
  if (window.matchMedia && !savedTheme) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) =>
      applyTheme(e.matches ? "night" : "day", false));
  }
  setLang(state.lang);
  $("#themeBtn").addEventListener("click", () =>
    applyTheme(document.documentElement.dataset.theme === "night" ? "day" : "night", true));
  $("#langBtn").addEventListener("click", () => setLang(state.lang === "zh" ? "en" : "zh"));
  $("#etaFmtBtn").addEventListener("click", cycleEtaFormat);
  $("#refreshBtn").addEventListener("click", manualRefresh);
  $("#stopInput").placeholder =
    state.lang === "zh" ? "輸入車站名稱或編號，如 怡和街、TA292" : "Enter stop name or code, e.g. Percival St, TA292";
  document.querySelectorAll(".tab").forEach((t) =>
    t.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
      t.classList.add("active");
      state.homeTab = t.dataset.tab;
      if (state.view !== "home") {
        state.view = "home";
        el.viewDetail.classList.add("hidden");
        el.viewHome.classList.remove("hidden");
      }
      $("#panelRoute").classList.toggle("hidden", state.homeTab !== "route");
      $("#panelStop").classList.toggle("hidden", state.homeTab !== "stop");
      $("#panelRouteBook").classList.toggle("hidden", state.homeTab !== "routebook");
      $("#panelStopBook").classList.toggle("hidden", state.homeTab !== "stopbook");
      renderCurrentList();
    })
  );
  ["routeInput", "stopInput"].forEach((id) => {
    const input = el[id];
    let t;
    input.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (id === "routeInput") renderRouteResults(input.value);
        else renderStopResults(input.value);
      }, 120);
    });
  });
  $("#nearBtn").addEventListener("click", () => {
    if (!navigator.geolocation) { statusNow(T.nearErr[state.lang]); return; }
    statusNow(T.nearNotice[state.lang]);
    navigator.geolocation.getCurrentPosition(
      (pos) => { state._pos = { lat: pos.coords.latitude, lng: pos.coords.longitude }; nearby(); },
      () => statusNow(T.nearErr[state.lang]),
      { timeout: 8000 }
    );
  });
  window.addEventListener("offline", () => { updateNetBanner(); statusNow(T.offline[state.lang]); });
  window.addEventListener("online", () => {
    updateNetBanner();
    statusNow(T.onlineBack[state.lang]);
    if (state.view === "detail") refreshVisibleEtas(true);
  });
  updateNetBanner();
  // ---- PWA install banner (shares the hub's dismiss key) ----
  const INSTALL_DISMISS_KEY = "life-tool-install-dismissed";
  let deferredPrompt = null;
  const installBanner = document.createElement("div");
  installBanner.className = "install-banner";
  installBanner.style.display = "none";
  installBanner.setAttribute("role", "region");
  installBanner.setAttribute("aria-label", "Install app");
  installBanner.innerHTML =
    '<p class="install-title"></p>' +
    '<button class="install-btn" type="button"></button>' +
    '<button class="dismiss-btn" type="button">&times;</button>';
  document.body.insertBefore(installBanner, document.body.firstChild);

  const bannerDismissed = () => {
    try { return sessionStorage.getItem(INSTALL_DISMISS_KEY) === "1"; } catch (e) { return false; }
  };
  const markBannerDismissed = () => {
    try { sessionStorage.setItem(INSTALL_DISMISS_KEY, "1"); } catch (e) {}
  };
  let bannerMode = "install";
  const isIOS = () => {
    const ua = navigator.userAgent || "";
    if (/iP(hone|ad|od)\b/.test(ua)) return true;
    return navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
  };
  const isInstalledMode = () => {
    if (navigator.standalone === true) return true; // iOS Safari, launched from the home screen
    const dm = window.matchMedia && window.matchMedia("(display-mode: standalone)");
    return !!(dm && dm.matches);
  };
  const BANNER_AUTO_DISMISS_MS = (() => {
    const v = Number(window.__BANNER_AUTO_DISMISS_MS);
    return isFinite(v) && v > 0 ? v : 10000;
  })();
  let bannerAutoDismissTimer = null;
  const armBannerAutoDismiss = () => {
    if (bannerAutoDismissTimer) window.clearTimeout(bannerAutoDismissTimer);
    bannerAutoDismissTimer = window.setTimeout(() => {
      bannerAutoDismissTimer = null;
      markBannerDismissed();
      closeInstallBanner();
    }, BANNER_AUTO_DISMISS_MS);
  };
  const cancelBannerAutoDismiss = () => {
    if (bannerAutoDismissTimer) {
      window.clearTimeout(bannerAutoDismissTimer);
      bannerAutoDismissTimer = null;
    }
  };
  const setBannerMode = (mode) => {
    if (mode === "install" || mode === "ios" || mode === "manual") bannerMode = mode;
  };
  const openInstallBanner = () => {
    const titleEl = installBanner.querySelector(".install-title");
    const btnEl = installBanner.querySelector(".install-btn");
    if (bannerMode === "ios") {
      titleEl.textContent = T.installIos[state.lang];
      btnEl.style.display = "none";
    } else if (bannerMode === "manual") {
      titleEl.textContent = T.installManual[state.lang];
      btnEl.style.display = "none";
    } else {
      titleEl.textContent = T.installTitle[state.lang];
      btnEl.textContent = T.installBtn[state.lang];
      btnEl.style.display = "";
    }
    installBanner.querySelector(".dismiss-btn").setAttribute("aria-label", T.installDismiss[state.lang]);
    installBanner.style.display = "flex";
    armBannerAutoDismiss();
  };
  const closeInstallBanner = () => {
    cancelBannerAutoDismiss();
    installBanner.style.display = "none";
  };

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    if (isInstalledMode()) return;
    deferredPrompt = e;
    setBannerMode("install");
    if (!bannerDismissed()) openInstallBanner();
  });
  window.addEventListener("appinstalled", () => { deferredPrompt = null; closeInstallBanner(); });
  if (isIOS() && !isInstalledMode() && !bannerDismissed()) {
    setBannerMode("ios");
    openInstallBanner();
  }
  installBanner.querySelector(".install-btn").addEventListener("click", () => {
    const pe = deferredPrompt;
    deferredPrompt = null;
    if (pe && typeof pe.prompt === "function") {
      try { pe.prompt(); } catch (e) {}
      if (pe.userChoice && typeof pe.userChoice.then === "function") {
        pe.userChoice.then(() => { markBannerDismissed(); closeInstallBanner(); },
                           () => { closeInstallBanner(); });
      } else { closeInstallBanner(); }
    } else {
      setBannerMode("manual");
      openInstallBanner();
    }
  });
  installBanner.querySelector(".dismiss-btn").addEventListener("click", () => {
    markBannerDismissed();
    closeInstallBanner();
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/bus-eta-lite/sw.js").catch(() => {});
  }
  loadDb();
  startAutoRefresh();
}
document.addEventListener("DOMContentLoaded", init);