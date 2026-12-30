/* ═══ DOM module browser regression ═══
   Drives the real app in headless Chrome through the DevTools protocol, with no
   third-party dependency: Node's built-in WebSocket and a locally installed
   Chrome/Chromium (set CHROME_PATH to choose one). It serves the project itself.

     npm run test:browser:dom

   Checks the paths that Node tests cannot see (layout, lazy markup, events):
     1. the profile page paints its merged badges section, with a single summary
        strip, a badge list, and the «achv» door landing on the profile;
     2. the today note is typed inline and saved to the journal record of the day;
     3. the study page injects its markup lazily: the course form has a closed
        optional-details block that opens on a tap, and study-export.js has not
        loaded until an export is asked for;
     4. editing a task from the calendar opens with its optional-details block
        closed, and the block opens on a tap. */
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
const base = `http://127.0.0.1:${server.address().port}`;
const chromePath = findChrome();
if (!chromePath) {
  console.error('Chrome/Chromium not found. Set CHROME_PATH and run again.');
  server.close();
  process.exit(1);
}
const profile = await mkdtemp(join(tmpdir(), 'daftarche-dom-'));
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
  const go = async page => {
    await ev(`window.dispatchEvent(new CustomEvent('navigate', { detail: ${JSON.stringify(page)} }))`);
    return waitFor(`document.querySelector('#page-${page}')?.classList.contains('active')`);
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
      const d = new Date();
      const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      localStorage.setItem('daftarche-v1', JSON.stringify([{
        id: 'seed-1', text: 'کار آزمایشی', done: false, p: 'high', cat: 'work',
        created: Date.now(), dueDate: k, repeat: null, subtasks: [],
        version: 1, rev: 1, deletedAt: null,
      }]));
    } catch {}
  `});
  await send('Page.navigate', { url: `${base}/#today` });
  const booted = await waitFor(`typeof window.__daftarcheCloseTopDialog === 'function' && !!document.querySelector('#page-today.active')`, 15000);
  check('app boots on the today page', booted);

  /* 1. Profile + merged badges */
  await ev(`window.dispatchEvent(new CustomEvent('navigate', { detail: 'profile' }))`);
  const profileOn = await waitFor(`document.querySelector('#page-profile')?.classList.contains('active') && document.querySelectorAll('#achvList .achv-item, #achvList > *').length > 0`, 12000);
  check('profile page paints its badges section', profileOn);
  check('badges section sits inside the profile card', await ev(`!!document.querySelector('#profileAchv') && !document.querySelector('#profileAchv').hidden`));
  check('summary is one strip, not a second rank card', await ev(`(() => {
    const s = document.querySelector('#achvSummary');
    return !!s && !!s.querySelector('.achv-sum-head') && !s.querySelector('.rank-card, .achv-rank');
  })()`));
  await ev(`window.dispatchEvent(new CustomEvent('navigate', { detail: 'achv' }))`);
  check('the «achv» door opens the profile', await waitFor(`document.querySelector('#page-profile')?.classList.contains('active')`));

  /* 2. Today note inline save */
  const backToday = await go('today');
  check('back on today', backToday);
  await ev(`(() => {
    const el = document.querySelector('#todayNoteInput');
    el.focus();
    el.value = 'یادداشت آزمایشی امروز';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const savedNote = await waitFor(`(() => {
    try {
      const d = new Date();
      const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const j = JSON.parse(localStorage.getItem('daftarche-journal') || '{}');
      return (j[k]?.text || '') === 'یادداشت آزمایشی امروز';
    } catch { return false; }
  })()`, 6000);
  check('today note is saved to the journal record', savedNote);
  check('today note status shows saved state', await waitFor(`!!(document.querySelector('#todayNoteStatus')?.textContent || '').trim()`, 4000));

  /* 3. Study lazy markup + shortened course form */
  const studyOn = await go('study');
  check('study page opens', studyOn);
  check('study markup is injected into #studyHost', await waitFor(`!!document.querySelector('#studyHost #scfMore')`, 8000));
  check('study-export.js is not loaded until export is asked for', await ev(`!performance.getEntriesByType('resource').some(r => /study-export\\.js/.test(r.name))`));
  await ev(`document.querySelector('#studyAddCourseBtn')?.click()`);
  const formOpen = await waitFor(`document.querySelector('#studyCourseFormOverlay') && !document.querySelector('#studyCourseFormOverlay').hidden && !!document.querySelector('#scfMore')`, 5000);
  check('course form opens', formOpen);
  check('course optional details start closed', await ev(`document.querySelector('#scfMore')?.open === false`));
  await ev(`document.querySelector('#scfMore > summary')?.click()`);
  check('tapping the summary opens the optional details', await waitFor(`document.querySelector('#scfMore')?.open === true`, 3000));
  await ev(`document.querySelector('#scfCloseBtn')?.click()`);
  check('course form closes', await waitFor(`document.querySelector('#studyCourseFormOverlay')?.hidden === true`, 3000));

  /* 4. Calendar task edit + shortened edit form */
  const calOn = await go('calendar');
  check('calendar page opens', calOn);
  const seededChip = await waitFor(`!!document.querySelector('.wk-edit')`, 10000);
  check('seeded task shows an edit button on the week', seededChip);
  await ev(`document.querySelector('.wk-edit')?.click()`);
  const editOpen = await waitFor(`document.querySelector('#taskEditOverlay') && !document.querySelector('#taskEditOverlay').hidden && document.querySelector('#teTitle')?.value === 'کار آزمایشی'`, 8000);
  check('edit form opens with the task title', editOpen);
  check('edit optional details start closed', await ev(`document.querySelector('#teMore')?.open === false`));
  await ev(`document.querySelector('#teMore > summary')?.click()`);
  check('tapping the summary opens the edit details', await waitFor(`document.querySelector('#teMore')?.open === true`, 3000));
  await ev(`document.querySelector('#teCancel')?.click()`);
  check('edit form closes on cancel', await waitFor(`document.querySelector('#taskEditOverlay')?.hidden === true`, 3000));

  check('no console or page errors', errors.length === 0, errors.join(' | '));

  await closeAll();
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} DOM module checks passed`);
  process.exit(failed.length ? 1 : 0);
} catch (err) {
  console.error('DOM module browser test failed to run:', err.message);
  await closeAll();
  process.exit(1);
}
