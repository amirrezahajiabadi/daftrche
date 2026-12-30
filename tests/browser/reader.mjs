/* ═══ Reader browser regression ═══
   Drives the real app in headless Chrome through the DevTools protocol, with no
   third-party dependency: Node's built-in WebSocket and a locally installed
   Chrome/Chromium (set CHROME_PATH to choose one). It serves the project itself.

     npm run test:browser:reader

   Checks the paths that Node tests cannot see (pdf.js needs a browser):
     1. a real two-page PDF opens in the internal reader with a painted canvas
        and a text layer;
     2. moving to the next page updates the page label and saved lastPage;
     3. selecting text in the text layer shows the highlight bar, and a colour
        tap saves a highlight on the book;
     4. closing the reader returns to the shelf, and reopening restores the last
        page and the saved highlight;
     5. the reading timer toggles on and off. */
import { createServer } from 'node:http';
import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname } from 'node:path';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.bcmap': 'application/octet-stream', '.ttf': 'font/ttf', '.pdf': 'application/pdf',
};

function serve() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const path = join(ROOT, rel === '' ? 'index.html' : normalize(rel));
      const body = await readFile(path);
      res.writeHead(200, { 'content-type': MIME[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find(p => existsSync(p)) || null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? '✔' : '✖'} ${name}${!ok && detail ? ' — ' + detail : ''}`);
};

const server = await serve();
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const chromePath = findChrome();
if (!chromePath) {
  console.error('Chrome/Chromium not found. Set CHROME_PATH and run again.');
  server.close();
  process.exit(1);
}
const profile = await mkdtemp(join(tmpdir(), 'daftarche-reader-'));
const debugPort = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });

let ws;
let serverClosed = false;
const closeAll = async () => {
  try { ws?.close(); } catch {}
  try { chrome.kill(); } catch {}
  await sleep(250);
  if (!serverClosed) { serverClosed = true; server.close(); }
  try { await rm(profile, { recursive: true, force: true }); } catch {}
};
try {
  let wsUrl = '';
  for (let i = 0; i < 60 && !wsUrl; i++) {
    await sleep(250);
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      wsUrl = list.find(x => x.type === 'page')?.webSocketDebuggerUrl || '';
    } catch {}
  }
  if (!wsUrl) throw new Error('Chrome DevTools endpoint did not start');
  ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 180));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('LOG ' + m.params.entry.text);
  });
  const send = (method, params = {}) => new Promise(res => {
    const id = ++seq;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text || 'eval failed');
    return r.result?.result?.value;
  };
  const waitFor = async (expr, timeout = 12000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try { if (await ev(expr)) return true; } catch {}
      await sleep(150);
    }
    return false;
  };

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    try {
      localStorage.setItem('daftarche-tour-complete','yes');
      localStorage.setItem('daftarche-onboarding-complete','1');
      localStorage.setItem('daftarche-name','سیاوش');
      localStorage.setItem('daftarche-books-meta', JSON.stringify([{
        id: 'b1', title: 'کتاب آزمایشی', numPages: 2, addedAt: Date.now(), lastPage: 1,
        completedPages: [], highlights: [], notes: [], stats: {}, viewer: 'internal'
      }]));
    } catch {}
  `});
  await send('Page.navigate', { url: `${base}/#library` });
  const booted = await waitFor(`!!document.querySelector('#page-library.active') && !!document.querySelector('#readerHost')`, 15000);
  check('app boots on the library page', booted);

  // Put the fixture PDF into IndexedDB, the same store the library reads from.
  const seeded = await ev(`(async () => {
    const buf = await (await fetch('/tests/fixtures/reader-sample.pdf')).arrayBuffer();
    const blob = new Blob([buf], { type: 'application/pdf' });
    await new Promise((res, rej) => {
      const r = indexedDB.open('daftarche-books', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('books')) r.result.createObjectStore('books', { keyPath: 'id' }); };
      r.onsuccess = () => {
        const tx = r.result.transaction('books', 'readwrite');
        tx.objectStore('books').put({ id: 'b1', blob });
        tx.oncomplete = () => res(true);
        tx.onerror = () => rej(tx.error);
      };
      r.onerror = () => rej(r.error);
    });
    return true;
  })()`);
  check('fixture PDF stored in IndexedDB', seeded === true);

  // 1. Open the book through the app's own event; wait for the canvas + text layer.
  await ev(`window.dispatchEvent(new CustomEvent('open-book', { detail: 'b1' }))`);
  const opened = await waitFor(`(() => {
    const v = document.querySelector('#readerView');
    return v && !v.hidden && document.querySelector('#readerLoading')?.hidden && document.querySelectorAll('#textLayer span').length > 0;
  })()`, 20000);
  check('PDF opens in the internal reader', opened);
  check('canvas painted', await ev(`(() => { const c = document.querySelector('#pdfCanvas'); return !!c && c.width > 0 && c.height > 0; })()`));
  check('first page label', (await ev(`document.querySelector('#pageLabel')?.textContent || ''`)).includes('۱'));
  check('internal engine selected (not browser fallback)', await ev(`document.querySelector('#pdfFallback')?.hidden === true`));

  // 2. Next page.
  await ev(`document.querySelector('#edgeNextPage')?.click()`);
  const onPage2 = await waitFor(`(document.querySelector('#pageLabel')?.textContent || '').includes('۲ / ۲')`, 12000);
  check('next page updates the page label', onPage2);
  const savedPage = await waitFor(`(() => {
    try { const list = JSON.parse(localStorage.getItem('daftarche-books-meta') || '[]'); return list.find(b => b.id === 'b1')?.lastPage === 2; } catch { return false; }
  })()`, 5000);
  check('lastPage is saved for the book', savedPage);

  // 3. Select text and highlight it.
  const hadText = await waitFor(`document.querySelectorAll('#textLayer span').length > 0`, 8000);
  if (hadText) {
    await ev(`(() => {
      const span = document.querySelector('#textLayer span');
      const range = document.createRange();
      range.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    })()`);
  }
  const barShown = await waitFor(`document.querySelector('#hlBar') && !document.querySelector('#hlBar').hidden`, 4000);
  check('selecting text shows the highlight bar', barShown);
  await ev(`document.querySelector('#hlBar .hl-dot[data-color="yellow"]')?.click()`);
  const highlighted = await waitFor(`(() => {
    try {
      const list = JSON.parse(localStorage.getItem('daftarche-books-meta') || '[]');
      const b = list.find(x => x.id === 'b1');
      return Array.isArray(b?.highlights) && b.highlights.length > 0;
    } catch { return false; }
  })()`, 5000);
  check('highlight is saved on the book', highlighted);

  // 4. Reading timer toggles.
  await ev(`document.querySelector('#readTimerBtn')?.click()`);
  const timerOn = await waitFor(`document.querySelector('#readTimerBtn')?.classList.contains('on')`, 2000);
  check('reading timer starts', timerOn);
  await ev(`document.querySelector('#readTimerBtn')?.click()`);
  const timerOff = await waitFor(`!document.querySelector('#readTimerBtn')?.classList.contains('on')`, 2000);
  check('reading timer stops', timerOff);

  // 5. Close, then reopen: the last page and the highlight come back.
  await ev(`document.querySelector('#readerBack')?.click()`);
  const closed = await waitFor(`document.querySelector('#readerView')?.hidden && document.querySelector('#shelfView')?.hidden === false`, 5000);
  check('closing returns to the shelf', closed);
  await ev(`window.dispatchEvent(new CustomEvent('open-book', { detail: 'b1' }))`);
  const reopened = await waitFor(`(() => {
    const v = document.querySelector('#readerView');
    return v && !v.hidden && document.querySelector('#readerLoading')?.hidden && (document.querySelector('#pageLabel')?.textContent || '').includes('۲ / ۲');
  })()`, 20000);
  check('reopening restores the last page', reopened);
  check('notes badge shows the highlight', await waitFor(`document.querySelector('#readerNotesBadge') && !document.querySelector('#readerNotesBadge').hidden`, 5000));
  check('no console or page errors', errors.length === 0, errors.join(' | '));

  await closeAll();
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} reader checks passed`);
  process.exit(failed.length ? 1 : 0);
} catch (err) {
  console.error('Reader browser test failed to run:', err.message);
  await closeAll();
  process.exit(1);
}
