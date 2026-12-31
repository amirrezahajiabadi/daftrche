/* ═══ Service Worker — offline shell ═══
   Strategy, per asset class:
     · the app document and the same-origin files it asks for → served from the
       release cache this worker owns, so a page load can never pair a new
       index.html with the previous build's styles or modules; the network is
       consulted only for something this release did not cache (the very first
       controlled load, or a cache the browser evicted)
     · a navigation that is not the app document → the network answers, with the
       cached document as the offline fallback
     · the local vendored pdf.js assets (cmaps, standard_fonts, engine) →
       cache-first, so the Reader works completely offline with zero CDN calls
   Book binaries and reading data never pass through here. Everything the Reader
   persists (pdf files, highlights, notes, focus history) lives in IndexedDB and
   is read directly by the app, so no user content is duplicated into a cache.

   A release is the unit of change. `install` writes a whole cache for the next
   build and `activate` drops every earlier one, so a release is never applied
   in pieces: the cache is only filled as a set, and swapping a running client
   over happens after the user accepts the update. That is why js/version.js
   has to move for any change to a shell file — it is what makes the new worker
   install at all.

   Updates are never forced. A new worker installs quietly and only takes over
   when the page asks it to (see the message handler), so a running session is
   never swapped out mid-task. */

/* Release identity, from the one file the page reads as well. The path is
   relative to this worker's own script URL, so it lands inside whatever
   subpath the project is served from. Note: /js/version.js must be served
   with no-cache/no-store in _headers so update checks always see new builds. */
importScripts('./js/version.js');

const BUILD = self.DAFTARCHE_BUILD;
if (!BUILD) throw new Error('Missing build identity');

const STATIC_CACHE = `daftarche-static-${BUILD}`;
const RUNTIME_CACHE = `daftarche-runtime-${BUILD}`;
const KEEP = [STATIC_CACHE, RUNTIME_CACHE];

/* Resolving against the script URL keeps every path correct both at a domain
   root and under a project subpath. */
const BASE = new URL('./', self.location);
const shellURL = path => new URL(path, BASE).href;
/* Notifications point back into the project, so their deep-links and artwork
   resolve against the worker's own base and land correctly both at a domain
   root and under a project subpath. A deployment may hand over an absolute
   URL instead; that one passes through untouched. */
const projectURL = p => new URL(String(p || '').replace(/^\/+/, ''), BASE).href;

/* Everything the app needs to boot and run with no network at all. */
const SHELL = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'css/achievements.css',
  'css/base.css',
  'css/calendar.css',
  'css/components.css',
  'css/components2.css',
  'css/focus.css',
  'css/library.css',
  'css/onboarding.css',
  'css/overlays.css',
  'css/pages.css',
  'css/planner.css',
  'css/profile.css',
  'css/projects.css',
  'css/qorqori.css',
  'css/settings.css',
  'css/states.css',
  'css/glass.css',
  'css/identity.css',
  'css/notebook.css',
  'css/search.css',
  'css/today-v4.css',
  'css/forms-v4.css',
  'css/goal-sheet.css',
  'css/shell-v4.css',
  'css/worlds.css',
  'css/stats.css',
  'css/tasks.css',
  'css/taskviews.css',
  'css/today.css',
  'css/journal.css',
  'css/study.css',
  'css/tour.css',
  'js/achievements.js',
  'js/achievementsview.js',
  'js/app.js',
  'js/audio.js',
  'js/backup.js',
  'js/birthday.js',
  'js/bus.js',
  'js/calm.js',
  'js/calendar-data.js',
  'js/calendar.js',
  'js/calendarmodel.js',
  'js/changelog.js',
  'js/chipgroup.js',
  'js/confetti.js',
  'js/constants.js',
  'js/daycache.js',
  'js/decision.js',
  'js/decisioncontext.js',
  'js/diagnostics.js',
  'js/dialog.js',
  'js/duepicker.js',
  'js/ecosystem.js',
  'js/pickmenu.js',
  'js/taskedit.js',
  'js/taskrepo.js',
  'js/pdfpack.js',
  'js/fullbackup.js',
  'js/focus.js',
  'js/formui.js',
  'js/font.js',
  'js/globalsearch.js',
  'js/goal-sheet.js',
  'js/focushistory.js',
  'js/insights.js',
  'js/jalali.js',
  'js/journal.js',
  'js/journal-logic.js',
  'js/journal-media.js',
  'js/lazyload.js',
  'js/motion.js',
  'js/textsize.js',
  'js/worlds.js',
  'js/worlds-data.js',
  'js/backup-nudge.js',
  'js/onboarding.js',
  'js/onboarding-copy.js',
  'js/pages-data.js',
  'js/pages-repo.js',
  'js/pages-ui.js',
  'js/jalalical.js',
  'js/ledger.js',
  'js/library.js',
  'js/list-window.js',
  'js/modal.js',
  'js/native.js',
  'js/notifications.js',
  'js/planner.js',
  'js/pwa.js',
  'js/profile.js',
  'js/progress.js',
  'js/projects-data.js',
  'js/projects-repo.js',
  'js/projects-ui.js',
  'js/qorqori.js',
  'js/quickadd.js',
  'js/reader.js',
  'js/reader-markup.js',
  'js/reader-pdfjs.js',
  'js/reader-goal.js',
  'js/reader-timer.js',
  'js/reader-view.js',
  'js/reader-autoread.js',
  'js/reader-annotations.js',
  'js/reader-canvas.js',
  'js/reader-sidebar.js',
  'js/reader-state.js',
  'js/reader-toolbar.js',
  'js/roll.js',
  'js/settings.js',
  'js/shortcuts.js',
  'js/storagewarn.js',
  'js/sharecard.js',
  'js/sharecard-markup.js',
  'js/sharecard-config.js',
  'js/sharecard-paint.js',
  'js/sharecard-canvas.js',
  'js/state.js',
  'js/stats.js',
  'js/store.js',
  'js/study.js',
  'js/study-markup.js',
  'js/study-export.js',
  'js/study-logic.js',
  'js/subtask-tree.js',
  'js/task-chips.js',
  'js/task-recurrence.js',
  'js/tasks.js',
  'js/taskviews-data.js',
  'js/taskviews-ui.js',
  'js/theme.js',
  'js/today.js',
  'js/tour.js',
  'js/utils.js',
  'js/version.js',
  'js/week.js',
  'assets/fonts/Estedad-Mad.woff2',
  'assets/fonts/Estedad[wght].woff2',
  'assets/fonts/Sheed-Black.woff2',
  'assets/fonts/Sheed-Bold.woff2',
  'assets/fonts/Sheed-SemiBold.woff2',
  'assets/icons/apple-touch-icon.png',
  'assets/icons/daftarche.ico',
  'assets/icons/favicon.svg',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-192.png',
  'assets/icons/icon-maskable-512.png',
  'assets/characters/qorqori/qorqori.png',
  'assets/vendor/pdfjs/build/pdf.min.mjs',
  'assets/vendor/pdfjs/build/pdf.worker.min.mjs',
];

const ICON_PATHS = new Set(
  SHELL.filter(path => path.startsWith('assets/icons/')).map(path => new URL(shellURL(path)).pathname)
);

/* The page warms these files after activation if they are not already in SHELL.
   Other reader files (cmaps, standard_fonts) are runtime-cached when requested
   and preserved across updates. */
const LOCAL_PDFJS_PREFIX = shellURL('assets/vendor/pdfjs/');
const PDFJS_ENTRIES = [
  `${LOCAL_PDFJS_PREFIX}build/pdf.min.mjs`,
  `${LOCAL_PDFJS_PREFIX}build/pdf.worker.min.mjs`,
];

const inScope = href => href.startsWith(BASE.href);
const isLocalPdfJs = href => href.startsWith(LOCAL_PDFJS_PREFIX);
const isPdfJs = href => isLocalPdfJs(href);

/* ── Install: fill the shell cache ── */
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    // A missing shell file must leave the current worker active.
    await cache.addAll(SHELL.map(path => new Request(shellURL(path), { cache: 'reload' })));
    const version = await cache.match(shellURL('js/version.js'));
    const source = await version.text();
    const cachedBuild = source.match(/self\.DAFTARCHE_BUILD\s*=\s*['"]([^'"]+)['"]/);
    if (cachedBuild?.[1] !== BUILD) throw new Error('Build changed during install');
  })());
});

/* ── Activate: drop superseded caches, then take over open pages ── */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    // Keep cached PDF files without making activation depend on the network.
    const runtime = await caches.open(RUNTIME_CACHE);
    await Promise.allSettled(names.filter(n => n.startsWith('daftarche-runtime-') && n !== RUNTIME_CACHE).map(async name => {
      const previous = await caches.open(name);
      for (const request of await previous.keys()) {
        if (!isPdfJs(request.url) || await runtime.match(request)) continue;
        const response = await previous.match(request);
        if (response) await runtime.put(request, response);
      }
    }));
    await Promise.all(
      names.filter(n => n.startsWith('daftarche-') && !KEEP.includes(n)).map(n => caches.delete(n))
    );
    await self.clients.claim();
  })());
});

/* ── The page decides when an installed update may take over ── */
self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (event.data === 'WARM_PDF_CACHE') event.waitUntil(warmPdfCache());
});

let warmingPdf = null;
function warmPdfCache() {
  if (warmingPdf) return warmingPdf;
  warmingPdf = (async () => {
    const staticCache = await caches.open(STATIC_CACHE);
    const cache = await caches.open(RUNTIME_CACHE);
    await Promise.allSettled(PDFJS_ENTRIES.map(async href => {
      if (await staticCache.match(href, { ignoreSearch: true }) || await cache.match(href)) return;
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), 10000);
      try {
        const response = await fetch(href, { signal: abort.signal });
        if (response.ok) await cache.put(href, response);
      } finally { clearTimeout(timer); }
    }));
  })().finally(() => { warmingPdf = null; });
  return warmingPdf;
}

/* ── Notifications: tapping an alert opens (or focuses) the app ──
   Deep-links to the task list; when the payload carries a specific task the
   URL keeps that context so the list can highlight it. */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const extra = event.notification.data && event.notification.data.taskId
    ? `?task=${encodeURIComponent(event.notification.data.taskId)}`
    : '';
  const target = projectURL(`index.html${extra}`);
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Focus an existing window if one is open, otherwise open a fresh one
    for (const client of all) {
      try {
        await client.focus();
        if (client.navigate) await client.navigate(target);
        return;
      } catch { /* try the next window */ }
    }
    await self.clients.openWindow(target);
  })());
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
  return res;
}

/* The app document, in every form a deployment asks for it: the directory the
   project is served from, and index.html inside it — either can carry the
   deep-link query a notification click adds. */
const APP_DOCS = new Set([
  new URL(shellURL('.')).pathname,
  new URL(shellURL('index.html')).pathname,
]);

async function cachedShell(request) {
  const cache = await caches.open(STATIC_CACHE);
  return (await cache.match(request)) || (await cache.match(shellURL('index.html')));
}

/* The app document, served from this release's own cache so the markup and the
   styles/modules loaded underneath it always belong to the same build. Nothing
   of this release cached yet (first controlled load, or a cache the browser
   evicted) is the one case that goes to the network; what comes back is kept,
   so the app still opens offline from then on. */
async function releaseDocument(request) {
  const cached = await cachedShell(request);
  if (cached) return cached;
  const res = await fetch(request).catch(() => null);
  if (res && res.ok) {
    const cache = await caches.open(STATIC_CACHE);
    cache.put(shellURL('index.html'), res.clone());
  }
  return res || Response.error();
}

/* Everything else the document asks for, from that same release cache. A file
   this release does not hold is served live and deliberately not written into
   the cache: a release is only ever filled as a whole, by install. */
async function releaseAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, {
    ignoreSearch: ICON_PATHS.has(new URL(request.url).pathname),
  });
  if (cached) return cached;
  return fetch(request);
}

/* A navigation that is not the app document (an unexpected path): the network
   answers, and the cached document keeps the app reachable offline. */
async function networkThenShell(request) {
  const res = await fetch(request).catch(() => null);
  if (res) return res;
  return (await cachedShell(request)) || Response.error();
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let target;
  try { target = new URL(request.url); } catch { return; }

  /* Range requests must reach the server untouched. */
  if (request.headers.has('range')) return;

  if (isLocalPdfJs(target.href)) {
    event.respondWith((async () => {
      const staticCache = await caches.open(STATIC_CACHE);
      const fromShell = await staticCache.match(request, { ignoreSearch: true });
      if (fromShell) return fromShell;
      return cacheFirst(request, RUNTIME_CACHE);
    })());
    return;
  }

  /* Any other cross-origin resource is left to the network. */
  if (!inScope(target.href)) return;

  /* API calls must never be served from the offline shell cache. */
  if (target.pathname.startsWith(new URL(shellURL('api/')).pathname)) return;

  /* The worker itself is always fetched live, so an update is never blocked by
     a cached copy of the previous worker. */
  if (target.pathname === new URL(shellURL('sw.js')).pathname) return;

  if (request.mode === 'navigate') {
    event.respondWith(APP_DOCS.has(target.pathname) ? releaseDocument(request) : networkThenShell(request));
    return;
  }

  event.respondWith(releaseAsset(request));
});
