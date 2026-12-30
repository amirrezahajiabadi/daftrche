/* ═══ Polish & Commercial Readiness Regression Tests (P0 / P1 / P2) ═══ */
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { ls } from './_env.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');

const { state } = await import('../js/state.js');
const { STORAGE_KEYS } = await import('../js/constants.js');
const { flushPending, resetPending } = await import('../js/store.js');
const { dayKey, shiftKey } = await import('../js/utils.js');
const { getCapPlugin, scheduleNativeTaskNotification, cancelNativeTaskNotification, initNativeBackHandler, syncSystemBars } = await import('../js/native.js');
const { checkDueTasksAndNotify, setTaskNotify, notificationPermission, ensureFocusReminderPermission, scheduleFocusEnd, cancelFocusEnd } = await import('../js/notifications.js');
const { clearDoneTasks, performUndo } = await import('../js/tasks.js');
const { computeInsights } = await import('../js/insights.js');
const { getDayBucket, invalidateAllBuckets, invalidateDayCache } = await import('../js/daycache.js');
const { isThemeUnlocked, isFunWorldsVisible } = await import('../js/theme.js');
const { occasionsOf } = await import('../js/calendarmodel.js');
const { notify } = await import('../js/bus.js');

beforeEach(() => {
  ls.clear();
  resetPending();
  invalidateAllBuckets();
  state.tasks = [];
  state.moods = {};
  state.history = [];
});

test('P0-1: native.js and notifications.js use window.Capacitor.Plugins without bare @capacitor/* imports', async () => {
  const nativeSrc = read('js/native.js');
  const notifSrc = read('js/notifications.js');
  assert.doesNotMatch(nativeSrc, /@capacitor\//);
  assert.doesNotMatch(notifSrc, /@capacitor\//);

  const scheduled = [];
  const cancelled = [];
  const listeners = [];
  const barCalls = [];

  const origWin = globalThis.window;
  const origDoc = globalThis.document;
  const origNotif = globalThis.Notification;
  try {
    delete globalThis.Notification;
    globalThis.document = {
      activeElement: null,
      addEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
      documentElement: { dataset: {} },
    };
    globalThis.window = {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          LocalNotifications: {
            checkPermissions: async () => ({ display: 'granted' }),
            schedule: async arg => { scheduled.push(arg); },
            cancel: async arg => { cancelled.push(arg); },
          },
          App: {
            addListener: (evt, fn) => listeners.push({ evt, fn }),
            minimizeApp: () => {},
          },
          StatusBar: {
            setStyle: async arg => barCalls.push({ fn: 'setStyle', arg }),
            setOverlaysWebView: async arg => barCalls.push({ fn: 'setOverlaysWebView', arg }),
            setBackgroundColor: async arg => barCalls.push({ fn: 'setBackgroundColor', arg }),
          },
        },
      },
      dispatchEvent: () => true,
    };

    assert.ok(getCapPlugin('LocalNotifications'));
    assert.equal(getCapPlugin('NonExistent'), null);
    assert.equal(notificationPermission(), 'granted');

    const okSched = await scheduleNativeTaskNotification({ id: 't-1', title: 'تست', body: 'بدنه', date: Date.now() + 60000 });
    assert.equal(okSched, true);
    assert.equal(scheduled.length, 1);

    const okCancel = await cancelNativeTaskNotification('t-1');
    assert.equal(okCancel, true);
    assert.equal(cancelled.length, 1);

    await initNativeBackHandler(() => false);
    assert.equal(listeners.length, 1);
    assert.equal(listeners[0].evt, 'backButton');

    await syncSystemBars('dark', '#101b2b');
    assert.equal(barCalls.some(c => c.fn === 'setStyle' && c.arg.style === 'DARK'), true);

    // checkDueTasksAndNotify must fire even when window.Notification is absent on Android WebView
    const todayStr = dayKey(new Date());
    const dueTask = { id: 'due-1', text: 'کار فوری', done: false, notify: true, dueDate: todayStr, notifiedStatus: 'none' };
    checkDueTasksAndNotify([dueTask]);
    await new Promise(r => setTimeout(r, 0));
    assert.equal(dueTask.notifiedStatus, 'soon');
    assert.equal(scheduled.length, 2);

    // setTaskNotify updates through taskRepo (bumping version) without crashing
    state.tasks = [{ id: 'bell-1', text: 'زنگوله', done: false, notify: false, version: 1, rev: 1, deletedAt: null }];
    const res = await setTaskNotify(state.tasks[0], true);
    assert.equal(res, true);
    assert.equal(state.tasks[0].notify, true);
    assert.equal(state.tasks[0].version, 2);

    // Turning notify off cancels any scheduled native notifications for that task
    const cancelCountBefore = cancelled.length;
    const resOff = await setTaskNotify(state.tasks[0], false);
    assert.equal(resOff, false);
    assert.equal(state.tasks[0].notify, false);
    assert.equal(cancelled.length, cancelCountBefore + 2);

    // Focus end: already-granted permission needs no explanation, and the
    // scheduled alarm carries allowWhileIdle plus task and book in its body.
    assert.equal(await ensureFocusReminderPermission(), true);
    const focusSession = { id: 's1', taskTitle: 'مطالعه', bookTitle: 'کتاب' };
    const schedBefore = scheduled.length;
    assert.equal(await scheduleFocusEnd(focusSession, Date.now() + 60000), true);
    assert.equal(scheduled.length, schedBefore + 1);
    const focusNotif = scheduled[scheduled.length - 1].notifications[0];
    assert.equal(focusNotif.title, 'وقت تمرکز تموم شد');
    assert.equal(focusNotif.body, 'مطالعه · کتاب');
    assert.equal(focusNotif.schedule.allowWhileIdle, true);
    const cancBefore = cancelled.length;
    assert.equal(await cancelFocusEnd(focusSession), true);
    assert.equal(cancelled.length, cancBefore + 1);

    // Without permission and without an explicit ask, focus scheduling is silent.
    const ln = window.Capacitor.Plugins.LocalNotifications;
    const origCheck = ln.checkPermissions;
    let asked = false;
    ln.checkPermissions = async () => ({ display: 'denied' });
    ln.requestPermissions = async () => { asked = true; return { display: 'granted' }; };
    const schedDenied = scheduled.length;
    assert.equal(await scheduleNativeTaskNotification(
      { id: 'f-2', title: 'ت', body: 'ب', date: Date.now() + 60000 }, { requestPermission: false }), false);
    assert.equal(asked, false);
    assert.equal(scheduled.length, schedDenied);
    assert.equal(await scheduleFocusEnd({ id: 's2', taskTitle: 'کار' }, Date.now() + 60000), false);
    assert.equal(asked, false);
    ln.checkPermissions = origCheck;
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
    if (origNotif !== undefined) globalThis.Notification = origNotif;
  }
});

test('P0-2: sw.js caches local pdf.js build in SHELL, runtime-caches cmaps, bypasses /api/, and drops external CDN', async () => {
  const swSource = read('sw.js');
  assert.doesNotMatch(swSource, /cdn\.jsdelivr\.net/);
  const versionSource = read('js/version.js');
  const base = 'https://example.test/app/';
  const handlers = new Map();
  const stored = new Map();

  class Cache {
    constructor() { this.entries = new Map(); }
    async match(req, { ignoreSearch = false } = {}) {
      let key = typeof req === 'string' ? req : req.url;
      if (ignoreSearch) key = [...this.entries.keys()].find(u => u.split('?')[0] === key.split('?')[0]);
      return this.entries.get(key)?.clone();
    }
    async put(req, res) { this.entries.set(typeof req === 'string' ? req : req.url, res.clone()); }
    async keys() { return [...this.entries.keys()].map(u => new Request(u)); }
    async addAll(reqs) {
      for (const r of reqs) {
        const u = typeof r === 'string' ? r : r.url;
        await this.put(r, new Response(u.endsWith('js/version.js') ? versionSource : 'ok'));
      }
    }
  }
  const caches = {
    async open(n) { if (!stored.has(n)) stored.set(n, new Cache()); return stored.get(n); },
    async keys() { return [...stored.keys()]; },
    async delete(n) { return stored.delete(n); },
  };
  let fetchCalls = 0;
  const fetch = async req => {
    fetchCalls++;
    return new Response('net:' + (typeof req === 'string' ? req : req.url));
  };
  const self = {
    location: base + 'sw.js',
    addEventListener: (t, fn) => handlers.get ? handlers.set(t, fn) : null,
    clients: { async claim() {} },
    async skipWaiting() {},
  };
  const ctx = vm.createContext({
    self, caches, fetch, URL, Request, Response, AbortController, setTimeout, clearTimeout,
    importScripts: () => vm.runInContext(versionSource, ctx),
  });
  vm.runInContext(swSource, ctx);

  const shell = Array.from(vm.runInContext('SHELL', ctx));
  assert.ok(shell.includes('assets/vendor/pdfjs/build/pdf.min.mjs'));
  assert.ok(shell.includes('assets/vendor/pdfjs/build/pdf.worker.min.mjs'));
  assert.equal(shell.includes('js/i18n.js'), false);

  const dispatch = async (type, data = {}) => {
    const pending = [];
    let response;
    handlers.get(type)({ ...data, waitUntil: p => pending.push(p), respondWith: p => { response = p; } });
    await Promise.all(pending);
    return response;
  };

  await dispatch('install');
  await dispatch('activate');

  // 1. /api/ must not be intercepted by SW fetch handler
  const apiRes = await dispatch('fetch', { request: new Request(base + 'api/auth/me') });
  assert.equal(apiRes, undefined);

  // 2. Local pdf.js engine with ?retry=1 hits SHELL static cache without network fetch
  const beforeEngine = fetchCalls;
  const pdfModRes = await dispatch('fetch', { request: new Request(base + 'assets/vendor/pdfjs/build/pdf.min.mjs?retry=1') });
  assert.equal(await pdfModRes.text(), 'ok');
  assert.equal(fetchCalls, beforeEngine);

  // 3. Local pdf.js cmap is runtime-cached on first request and served from cache on second
  const cmapUrl = base + 'assets/vendor/pdfjs/cmaps/test.bcmap';
  const r1 = await dispatch('fetch', { request: new Request(cmapUrl) });
  assert.equal(await r1.text(), 'net:' + cmapUrl);
  const afterFirst = fetchCalls;
  const r2 = await dispatch('fetch', { request: new Request(cmapUrl) });
  assert.equal(await r2.text(), 'net:' + cmapUrl);
  assert.equal(fetchCalls, afterFirst, 'second request for cmap must hit runtime cache');
});

test('P0-3: clearDoneTasks + performUndo persists restored tasks and preserves tombstones', () => {
  const now = Date.now();
  state.tasks = [
    { id: 'u-1', text: 'فعال', done: false, version: 1, rev: 1, deletedAt: null },
    { id: 'u-2', text: 'انجام‌شده ۱', done: true, version: 1, rev: 1, deletedAt: null },
    { id: 'u-3', text: 'انجام‌شده ۲', done: true, version: 1, rev: 1, deletedAt: null },
    { id: 'u-tomb', text: 'حذف‌شده قبلی', done: true, version: 2, rev: 2, deletedAt: now - 5000 },
  ];

  clearDoneTasks();
  // Tombstone must not be dropped; active done tasks were cleared
  assert.deepEqual(state.tasks.map(t => t.id), ['u-1', 'u-tomb']);

  // Undo must restore u-2 and u-3 AND persist them to storage
  performUndo();
  flushPending();
  const persisted = JSON.parse(ls.getItem(STORAGE_KEYS.tasks));
  const ids = persisted.map(t => t.id);
  assert.ok(ids.includes('u-2') && ids.includes('u-3'), 'undone tasks must persist to localStorage');
  assert.ok(ids.includes('u-tomb'), 'existing tombstone must remain');

  // Single done task undo must also persist
  ls.clear();
  state.tasks = [{ id: 'single-1', text: 'تکی', done: true, version: 1, rev: 1, deletedAt: null }];
  clearDoneTasks();
  assert.equal(state.tasks.length, 0);
  performUndo();
  flushPending();
  const persistedSingle = JSON.parse(ls.getItem(STORAGE_KEYS.tasks));
  assert.equal(persistedSingle.length, 1);
  assert.equal(persistedSingle[0].id, 'single-1');
});

test('P0-4: insights.js ignores soft-deleted tasks (deletedAt)', () => {
  const now = Date.now();
  state.tasks = [
    { id: 'del-1', text: 'حذف شده', done: true, created: now - 1000, doneAt: now - 500, deletedAt: now },
  ];
  const res = computeInsights(now);
  assert.equal(res.summary.createdCount, 0);
  assert.equal(res.summary.doneCount, 0);
});

test('P0-5: daycache.js keeps historical buckets intact on today-only updates and notify()', async () => {
  const today = new Date();
  const todayStr = dayKey(today);
  const yestStr = shiftKey(todayStr, -1);
  const tsYest = new Date(yestStr + 'T12:00:00').getTime();
  const tsToday = new Date(todayStr + 'T10:00:00').getTime();

  state.tasks = [
    { id: 'h-1', text: 'دیروز', done: true, created: tsYest, doneAt: tsYest, deletedAt: null },
    { id: 't-1', text: 'امروز', done: false, created: tsToday, deletedAt: null },
  ];

  const yestBucketBefore = getDayBucket(yestStr, today);
  assert.equal(yestBucketBefore.done, 1);

  // Simulate normal today task completion + bus notify()
  state.tasks[1].done = true;
  state.tasks[1].doneAt = tsToday + 1000;
  notify();
  invalidateDayCache(todayStr);

  const todayBucketAfter = getDayBucket(todayStr, today);
  assert.equal(todayBucketAfter.done, 1);

  const yestBucketAfter = getDayBucket(yestStr, today);
  assert.equal(yestBucketAfter, yestBucketBefore, 'historical bucket object reference must not be rebuilt on today-only notify');

  // Adding a book highlight/note today must also leave historical buckets intact
  const booksKey = 'daftarche-books-meta';
  ls.setItem(booksKey, JSON.stringify([{
    id: 'b-1', title: 'کتاب', stats: { [yestStr]: { minutes: 10, pages: 5 } },
    highlights: [{ id: 'hl-1', createdAt: tsYest }], notes: [], completedPages: [],
  }]));
  const { reloadBooks, updateBook } = await import('../js/library.js');
  reloadBooks();
  const yestWithBook = getDayBucket(yestStr, today);
  assert.equal(yestWithBook.marks, 1);

  updateBook('b-1', {
    highlights: [{ id: 'hl-1', createdAt: tsYest }, { id: 'hl-2', createdAt: tsToday }],
  });
  const yestAfterTodayMark = getDayBucket(yestStr, today);
  assert.equal(yestAfterTodayMark, yestWithBook, 'adding a highlight today must not rebuild historical buckets');
  assert.equal(getDayBucket(todayStr, today).marks, 1);
});

test('P0-6: diagnostics.js routes all storage through store.js', () => {
  const diagSrc = read('js/diagnostics.js');
  assert.doesNotMatch(diagSrc, /\blocalStorage\.(getItem|setItem|removeItem)\b/);
});

test('P0-7 & Q1/Q2/Q3 decisions: withdrawn worlds and cloud sync stay out of the app and resolve safely', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /id="cloudSyncCard"|cloudApi|daftarche_cloud_api|enqueueTaskChange/, 'cloud-sync UI and wiring must stay out of offline v4');

  // The two withdrawn game worlds are gone from the picker and from the theme table
  const origWin = globalThis.window;
  try {
    globalThis.window = { Capacitor: { isNativePlatform: () => true } };
    assert.equal(isFunWorldsVisible(), false);
    assert.equal(isThemeUnlocked('re7-baker'), false);
    assert.equal(isThemeUnlocked('gtasa-grove'), false);
  } finally {
    globalThis.window = origWin;
  }

  // Inline boot script sends both removed worlds to the dark default before paint
  const inlineScript = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const runBootWithCap = (cap, themeKey = 'gtasa-grove') => {
    const store = new Map([['theme', themeKey]]);
    const doc = { documentElement: { dataset: {}, classList: { add() {} }, style: { setProperty() {} } } };
    const origWindow = globalThis.window;
    try {
      globalThis.window = { Capacitor: cap };
      const fn = new Function('localStorage', 'document', 'matchMedia', inlineScript);
      fn(
        { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
        doc,
        () => ({ matches: false })
      );
      return doc.documentElement.dataset.theme;
    } finally {
      globalThis.window = origWindow;
    }
  };
  assert.equal(runBootWithCap({}, 'gtasa-grove'), 'lajvard');
  assert.equal(runBootWithCap({ isNativePlatform: () => true }, 'gtasa-grove'), 'lajvard');
  assert.equal(runBootWithCap({ isNativePlatform: () => true }, 're7-baker'), 'lajvard');
  assert.equal(runBootWithCap({ isNativePlatform: () => false }, 're7-baker'), 'lajvard');
});

test('P0-8: today.js buildTodaySig detects non-today task empty-state shift and task metadata edits', async () => {
  const { renderToday } = await import('../js/today.js');
  const todayEmptyEl = {
    children: [],
    querySelector(sel) {
      if (sel === '.t-empty') return this.children.find(c => c.className === 't-empty') || null;
      return null;
    },
    appendChild(child) { this.children.push(child); },
    replaceChildren(...kids) { this.children = kids; },
  };
  const makeEl = () => ({
    textContent: '',
    innerHTML: '',
    hidden: false,
    dataset: {},
    style: {},
    children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {},
    removeAttribute() {},
    querySelector(sel) {
      if (sel === '.t-empty') return null;
      return makeEl();
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    replaceChildren(...kids) { this.children = kids; },
    appendChild(c) { this.children.push(c); },
    remove() {},
  });
  const elements = new Map([['#todayList', todayEmptyEl]]);
  const origDoc = globalThis.document;
  try {
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector: sel => {
        if (!elements.has(sel)) elements.set(sel, makeEl());
        return elements.get(sel);
      },
      querySelectorAll: () => [],
      createElement: () => makeEl(),
    };
    state.tasks = [];
    renderToday(true);
    assert.equal(todayEmptyEl.children.length, 1);
    assert.match(todayEmptyEl.children[0].textContent, /هنوز کاری نساختی/);

    // Adding a future non-today task must update the Today empty message without force=true
    const futureStr = shiftKey(dayKey(new Date()), 5);
    state.tasks = [{ id: 'fut-1', text: 'کار آینده', done: false, p: 'low', dueDate: futureStr, deletedAt: null }];
    renderToday(false);
    assert.match(todayEmptyEl.children[0].textContent, /چیزی برای امروز برنامه‌ریزی نشده/);
  } finally {
    globalThis.document = origDoc;
  }
});

test('P1: Design tokens (zero raw hex in core component CSS), no letter-spacing on Persian DOW, Hijri occasions present', () => {
  const calCss = read('css/calendar.css');
  assert.doesNotMatch(calCss, /\.pcal-dow span\{[^}]*letter-spacing/);

  for (const file of ['css/components.css', 'css/components2.css', 'css/worlds.css', 'css/glass.css', 'css/identity.css']) {
    const clean = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(clean, /#[0-9a-fA-F]{3,8}\b/, `${file} must not contain raw hex colors`);
  }

  // Hijri occasions exist across covered years (e.g. Eid al-Fitr / Ashura)
  for (const jy of [1405, 1407, 1408]) {
    let foundHijri = false;
    for (let m = 1; m <= 12 && !foundHijri; m++) {
      for (let d = 1; d <= 31; d++) {
        if (occasionsOf(jy, m, d).some(o => o.holiday && /فطر|قربان|عاشورا|غدیر/.test(o.title))) {
          foundHijri = true;
          break;
        }
      }
    }
    assert.equal(foundHijri, true, `Hijri official holidays missing in ${jy}`);
  }
});

test('P2: Android R8 shrink enabled with AndroidBridge keep rule, heavy non-runtime assets archived', () => {
  const gradle = read('android/app/build.gradle');
  assert.match(gradle, /minifyEnabled\s+true/);
  assert.match(gradle, /shrinkResources\s+true/);

  const proguard = read('android/app/proguard-rules.pro');
  assert.match(proguard, /MainActivity\$AndroidBridge/);
  assert.match(proguard, /JavascriptInterface/);

  const archived = [
    'archive/assets/icons/daftarche-electron.png',
    'archive/assets/icons/master-logo.jpg',
    'archive/assets/characters/qorqori/qorqori-expressions.png',
    'archive/assets/characters/qorqori/qorqori-turnaround.png',
    'archive/assets/characters/qorqori/qorqori-master.png',
  ];
  for (const p of archived) {
    assert.ok(existsSync(join(ROOT, p)), `Missing archived asset: ${p}`);
  }
  const removedFromAssets = [
    'assets/icons/daftarche-electron.png',
    'assets/icons/master-logo.jpg',
    'assets/characters/qorqori/qorqori-expressions.png',
    'assets/characters/qorqori/qorqori-turnaround.png',
    'assets/characters/qorqori/qorqori-master.png',
  ];
  for (const p of removedFromAssets) {
    assert.equal(existsSync(join(ROOT, p)), false, `Heavy non-runtime asset still in assets/: ${p}`);
  }
});

test('profile page polish: logical RTL edit badge without clipping, uniform char-thumb SVG sizing, and no faux Persian italic', () => {
  const profileCss = read('css/profile.css');
  const qorqoriCss = read('css/qorqori.css');
  const componentsCss = read('css/components.css');
  const glassCss = read('css/glass.css');

  assert.doesNotMatch(profileCss, /\.avatar-big\.has-photo::after\{[^}]*right:/);
  assert.match(profileCss, /\.avatar-big\.has-photo::after\{[^}]*inset-inline-end:0/);
  assert.match(profileCss, /\.avatar-big\{[^}]*overflow:visible/);
  assert.match(profileCss, /\.photo-remove::after\{/);
  assert.doesNotMatch(qorqoriCss, /font-style:\s*italic/);
  assert.match(qorqoriCss, /\.char-thumb svg/);
  assert.doesNotMatch(componentsCss, /\.entry-card\{box-shadow:none\}/);
  assert.ok(glassCss.includes('.profile-card'), 'glass.css includes .profile-card');
});

test('achievements page polish: #achvNear precedes #achvTabs, narrow grid preserves 3rd card, reward pill, RTL tab keyboard nav & glass support', () => {
  const html = read('index.html');
  const achvCss = read('css/achievements.css');
  const achvJs = read('js/achievementsview.js');
  const glassCss = read('css/glass.css');

  const nearIdx = html.indexOf('id="achvNear"');
  const tabsIdx = html.indexOf('id="achvTabs"');
  const listIdx = html.indexOf('id="achvList"');
  assert.ok(nearIdx > 0 && tabsIdx > nearIdx && listIdx > tabsIdx, '#achvNear must precede #achvTabs and #achvTabs must precede #achvList');

  assert.doesNotMatch(achvCss, /\.achv-near-card:nth-child\(3\)\{[^}]*display:\s*none/);
  assert.match(achvCss, /\.achv-near-card:nth-child\(3\)\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(achvCss, /\.achv-reward-pill\{/);
  assert.match(achvCss, /tabular-nums/);
  assert.match(achvCss, /:focus-visible/);
  assert.match(achvCss, /\.achv-how-score summary\{[^}]*var\(--color-accent-text\)/);
  assert.match(achvCss, /\.achv-detail-done\{[^}]*var\(--color-accent-text\)/);

  assert.match(achvJs, /ArrowLeft/);
  assert.match(achvJs, /ArrowRight/);
  assert.match(achvJs, /aria-controls="achvList"/);
  assert.match(achvJs, /tabindex="\$\{on \? '0' : '-1'\}"/);

  for (const sel of ['.achv-rank', '.achv-tabs', '.achv-near-card', '.achv-item', '.stat-section']) {
    assert.ok(glassCss.includes(sel), `glass.css includes ${sel}`);
  }
});

test('stats page polish: insights render on entry, #statsBody rhythm, .stat-head odd span, mood zero-state/faces, tabular-nums & glass/world styling', () => {
  const appJs = read('js/app.js');
  const statsJs = read('js/stats.js');
  const statsCss = read('css/stats.css');
  const profileCss = read('css/profile.css');
  const componentsCss = read('css/components.css');
  const glassCss = read('css/glass.css');

  assert.match(appJs, /pageRenderers\.stats = \(\) => \{ st\.renderStats\(\); ins\.renderInsights\(\); \};/);
  assert.match(statsJs, /actualMin \?\? s\.actualDurationMin \?\? 0/);
  assert.match(statsJs, /stat-mood-face/);
  assert.match(statsJs, /window\.addEventListener\('resize', refit/);

  assert.match(statsCss, /#statsBody\{display:flex;flex-direction:column;gap:16px\}/);
  assert.match(statsCss, /#statsBody\[hidden\]\{display:none\}/);
  assert.match(statsCss, /\.stat-head>\*:last-child:nth-child\(odd\)\{grid-column:1 \/ -1\}/);
  assert.match(statsCss, /\.stat-barrow\{display:grid;grid-template-columns:60px minmax\(0,1fr\)/);
  assert.match(statsCss, /\.stat-mood-bar i\.zero\{/);
  assert.match(statsCss, /\.stat-chip b\{[^}]*var\(--color-accent-text\)/);
  assert.match(statsCss, /#statsDelta\{[^}]*var\(--color-accent-text\)/);
  assert.match(statsCss, /\.stat-more\{[^}]*var\(--color-accent-text\)/);
  assert.match(profileCss, /\.insights-list:empty\{display:none;margin-top:0\}/);
  assert.doesNotMatch(componentsCss, /\.ring-wrap\.complete \.ring-inner::after\{[^}]*right:/);
  assert.match(componentsCss, /\.ring-wrap\.complete \.ring-inner::after\{[^}]*inset-inline-end:-2px/);

  for (const sel of ['.stat-range', '.stats-share', '.stat-chip', '.insight-card']) {
    assert.ok(glassCss.includes(sel), `glass.css includes ${sel}`);
  }
});

test('render memoization & navigation fixes: library sort/progress, stats live updates, settings focus nav & SW redundant state, calendar/tasks sigs', () => {
  const libraryJs = read('js/library.js');
  assert.match(libraryJs, /shelfFilter,\s*shelfSort,\s*shelfSearchQuery/);
  assert.doesNotMatch(libraryJs, /b\.currentPage|b\.pageCount/);
  assert.match(libraryJs, /b\.lastPage/);
  assert.match(libraryJs, /b\.numPages/);

  const statsJs = read('js/stats.js');
  assert.doesNotMatch(statsJs, /lastStatsDataSig/);

  const settingsJs = read('js/settings.js');
  assert.doesNotMatch(settingsJs, /window\.location\.hash\s*=\s*'#focus'/);
  assert.match(settingsJs, /#profPomoGoBtn[\s\S]*?CustomEvent\('navigate',\s*\{\s*detail:\s*'focus'\s*\}\)/);
  assert.match(settingsJs, /worker\.state === 'redundant'/);

  const calendarJs = read('js/calendar.js');
  assert.match(calendarJs, /getDayCacheVersion\(\)/);
  assert.match(calendarJs, /t\.timeFrom/);

  const tasksJs = read('js/tasks.js');
  assert.match(tasksJs, /t\.durationMin/);
  assert.match(tasksJs, /t\.courseId/);
  assert.match(tasksJs, /t\.notify/);

  const appJs = read('js/app.js');
  assert.match(appJs, /const resolved = PAGE_ALIASES\[h\] \|\| h/);
});
