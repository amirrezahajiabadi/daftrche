/* ═══ PDF Reader — Coordinator & Shell Facade ═══
   Decomposed and modularized:
     · reader-state.js: Pure state logic, page bounds, zoom & goal math
     · reader-canvas.js: Canvas lifecycle, virtualization, pruning & safe DPR scale
     · reader-annotations.js: Highlights, drawing, pen/marker, eraser & notes
*/

import { $, faNum, faDigits, dayKey, esc } from './utils.js';
import { LIB_ICONS } from './constants.js';
import { getBook, updateBook, getBookBlob, renderShelf, bookDone, bookComplete, syncGoalPageCap, promptReattachBook } from './library.js';
import { loadReaderFit, saveReaderFit, loadReaderHintSeen, saveReaderHintSeen } from './store.js';
import { recordDay } from './week.js';
import { showNotice, dismissNotice } from './dialog.js';
import { isNative } from './native.js';

import {
  clampZoom,
  calcFitScale,
  PAGE_WINDOW_RADIUS,
} from './reader-state.js';
import {
  loadPdfJs,
  withTimeout,
  ENGINE_BUDGET_MS,
  CANVAS_BUDGET,
  CANVAS_BUDGET_LAST,
  TEXT_BUDGET,
  TEXT_BUDGET_LAST,
  OPEN_BACKSTOP,
  DOC_BUDGET_MS,
  NO_ENGINE_TEXT,
  FALLBACK_REASONS,
  PDF_ASSETS,
} from './reader-pdfjs.js';
import { updateGoalBar, celebrateCompletion, withTodayPages } from './reader-goal.js';
import { createReaderTimer } from './reader-timer.js';
import { createAutoRead } from './reader-autoread.js';

import {
  pageBufferMap,
  prunePageBuffers,
  settleRenderTask,
  safeCleanup,
  releaseCanvas,
  setupPageCanvas,
  snapshotCanvasToBuffer,
} from './reader-canvas.js';

import { createReaderSidebar } from './reader-sidebar.js';
import { createReaderToolbar } from './reader-toolbar.js';
import { createReaderView, READER_MODES } from './reader-view.js';

import {
  initAnnotations,
  teardownAnnotations,
  prepareDrawCanvas,
  paintHighlights,
  togglePen,
  toggleHighlight,
  toggleEraser,
  undoLastStroke,
  isPenActive,
  isEraseActive,
  isPenPopHidden,
  openPenPop,
  syncDrawExtras,
  openNoteForCurrentPage,
  buildNotes,
  exportNotes,
} from './reader-annotations.js';

let curBook = null;
let curPage = 1;
let zoom = 1;
let fitMode = 'page';
let pageScale = 1;
let pdfDoc = null;
let renderTask = null;
let textLayerTask = null;
let pdfObjectUrl = null;
let mode = 0;
let bright = 1;
let resizeTimer = null;
let textLayerBroken = false;
let retryOnVisible = false;
let engine = 'internal';
let openSeq = 0;
let renderSeq = 0;
let hintTimer = null;
let hintShown = false;
let rangeTimer = null;
let prewarmTimer = null;
let prewarmTask = null;
let readerZen = false;
const sessionFallback = new Set();

const { timer, toggleTimer, stopTimerSession } = createReaderTimer({ getBook: () => curBook });

const readerView = createReaderView({
  getBook: () => curBook,
  getPage: () => curPage,
  getZoom: () => zoom,
  setZoom: z => { zoom = z; },
  getMode: () => mode,
  setMode: m => { mode = m; },
  getBright: () => bright,
  setBright: b => { bright = b; },
  getFitMode: () => fitMode,
  setFitMode: f => { fitMode = f; },
  getEngine: () => engine,
  getPdfDoc: () => pdfDoc,
  getPdfObjectUrl: () => pdfObjectUrl,
  getReaderZen: () => readerZen,
  setReaderZen: v => { readerZen = v; },
  gotoPage: n => gotoPage(n),
  renderPageSafe: (...args) => renderPageSafe(...args),
  hideTooltip: () => toolbar.hideTooltip(),
});
const {
  resetScroll, applyMode, syncModeBtn, applyOptics, setBrightness, applyZoom, toggleSettings,
  syncSettingsUI, jumpToInputPage, toggleDockPop, setZen, onStageScroll, onStageTap,
  onStageTouchStart, onStageTouchEnd, syncFitUI, toggleFitMode, toggleReaderZen,
} = readerView;

const { cancelAutoRead, pauseAutoRead, startAutoRead } = createAutoRead({
  getBook: () => curBook,
  getPage: () => curPage,
  getEngine: () => engine,
  togglePageRead: auto => togglePageRead(auto),
});

const sidebar = createReaderSidebar({
  getPdfDoc: () => pdfDoc,
  getBook: () => curBook,
  getCurPage: () => curPage,
  getDoneSet: bookDone,
  onGotoPage: n => gotoPage(n),
  onBuildNotes: (el, keepOpen) => buildNotes(el, keepOpen),
  onExportNotes: () => exportNotes(),
  onHidePopovers: () => toggleDockPop(null),
  onToggleLayout: () => {
    if (fitMode === 'width' && pdfDoc && engine === 'internal' && !$('#readerView')?.hidden) {
      requestAnimationFrame(() => renderPageSafe(true));
    }
  },
});

const toolbar = createReaderToolbar({
  isReaderOpen: () => !$('#readerView')?.hidden,
  actions: {
    prevPage: () => gotoPage(curPage - 1),
    nextPage: () => gotoPage(curPage + 1),
    togglePagePop: () => toggleDockPop('#pagePop'),
    markRead: () => togglePageRead(),
    highlight: () => toggleHighlight(),
    pen: () => togglePen(),
    eraser: () => toggleEraser(),
    undoStroke: () => undoLastStroke(),
    addNote: () => { toggleDockPop(null); togglePen(false); openNoteForCurrentPage(); },
    zoomIn: () => applyZoom(zoom * 1.2),
    zoomOut: () => applyZoom(zoom / 1.2),
    zoomReset: () => applyZoom(1),
    fitToggle: () => toggleFitMode(),
    timerToggle: () => toggleTimer(),
    sidebarToggle: () => sidebar.toggle(),
    zenToggle: () => toggleReaderZen(),
    escape: () => {
      if (readerZen) toggleReaderZen(false);
      else if (sidebar.isOpen()) sidebar.toggle(false);
      $('#notesSheet').hidden = true;
      $('#hlBar').hidden = true;
      $('#eraseToast').hidden = true;
      $('#noteOverlay').hidden = true;
      toggleSettings(false);
      toggleDockPop(null);
    },
  },
});

/* js/app.js is the only listener for «open-book»: it loads the markup and this
   module on the first book, then calls openReader itself. */
export function initReader() {
  window.addEventListener('close-reader', closeReader);
  $('#readerBack').onclick = closeReader;
  $('#readerLoadingCancel')?.addEventListener('click', closeReader);
  $('#edgePrevPage')?.addEventListener('click', () => gotoPage(curPage - 1));
  $('#edgeNextPage')?.addEventListener('click', () => gotoPage(curPage + 1));
  toolbar.bindEvents();
  sidebar.bindEvents();
  $('#zenBtn')?.addEventListener('click', () => { toggleReaderZen(); toggleSettings(false); });
  $('#zenExitBtn')?.addEventListener('click', () => toggleReaderZen(false));
  $('#firstPageBtn')?.addEventListener('click', () => { gotoPage(1); toggleDockPop(null); });
  $('#midPageBtn')?.addEventListener('click', () => {
    const mid = Math.max(1, Math.round((curBook?.numPages || 1) / 2));
    gotoPage(mid);
    toggleDockPop(null);
  });
  $('#lastPageBtn')?.addEventListener('click', () => { if (curBook?.numPages) { gotoPage(curBook.numPages); toggleDockPop(null); } });
  const rangeEl = $('#pageRange');
  rangeEl?.addEventListener('input', e => {
    const p = parseInt(e.target.value, 10);
    if (!Number.isFinite(p)) return;
    const inp = $('#pageJumpInput');
    if (inp) inp.value = p;
    const total = curBook?.numPages || 1;
    const lbl = $('#pageLabel');
    if (lbl) lbl.textContent = curBook?.numPages ? `${faNum(p)} / ${faNum(total)}` : faNum(p);
    const pctEl = $('#pagePopPct');
    if (pctEl) pctEl.textContent = `${faNum(Math.round((p / total) * 100))}٪`;
    clearTimeout(rangeTimer);
    rangeTimer = setTimeout(() => gotoPage(p), 85);
  });
  rangeEl?.addEventListener('change', e => {
    clearTimeout(rangeTimer);
    const p = parseInt(e.target.value, 10);
    if (Number.isFinite(p)) gotoPage(p);
  });
  $('#readerEngine').onclick = () => switchEngine();

  /* Scene lighting mode cycle */
  $('#dockMode').onclick = () => { mode = (mode + 1) % READER_MODES.length; applyMode(); };

  /* Page jump popover */
  $('#pageJumpGo')?.addEventListener('click', jumpToInputPage);
  $('#pageJumpInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); jumpToInputPage(); }
  });
  $('#goalChip')?.addEventListener('click', () => {
    if (curBook) window.dispatchEvent(new CustomEvent('open-goal', { detail: curBook.id }));
  });

  /* Settings sheet */
  $('#dockSettings').onclick = () => toggleSettings(true);
  $('#settingsClose').onclick = () => toggleSettings(false);
  $('#modeChips').addEventListener('click', e => {
    const chip = e.target.closest('.set-chip[data-mode]');
    if (!chip) return;
    mode = Number(chip.dataset.mode) % READER_MODES.length;
    applyMode();
  });
  $('#readerBright').addEventListener('input', e => setBrightness(Number(e.target.value)));

  /* Outside click handler: bubble phase, safely ignores clicks inside ribbon & popovers */
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#readerRibbon, .reader-top, .reader-subribbon, .reader-page-pop, .dock-pop, #penPop, #pagePop')) {
      toggleDockPop(null);
    }
  }, false);

  /* Zen mode & touch */
  $('#readerStage').addEventListener('scroll', onStageScroll, { passive: true });
  $('#readerStage').addEventListener('click', onStageTap);
  $('#readerStage').addEventListener('touchstart', onStageTouchStart, { passive: true });
  $('#readerStage').addEventListener('touchend', onStageTouchEnd, { passive: false });
  $('#readerStage').addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey) || $('#readerView').hidden) return;
    e.preventDefault();
    applyZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  $('#fallbackRetry').onclick = () => switchEngine('internal');
  $('#readerHint').onclick = () => { $('#readerHint').hidden = true; saveReaderHintSeen(); };
  window.addEventListener('goal-changed', () => {
    if (curBook && !$('#readerView').hidden) updateGoalBar(curBook);
  });

  /* Initialize Annotations Engine */
  initAnnotations({
    getCurBook: () => curBook,
    getCurPage: () => curPage,
    getPageScale: () => pageScale,
    getEngine: () => engine,
    onUpdateBook: (id, patch) => updateBook(id, patch),
    onUpdatePageUI: () => updatePageUI(),
    onGotoPage: (n) => gotoPage(n),
    isPenPopHidden,
    openPenPop,
    toggleDockPop,
  });

  $('#settingsSheet')?.addEventListener('click', e => {
    if (e.target === $('#settingsSheet')) toggleSettings(false);
  });

  document.addEventListener('mousedown', e => {
    if (!$('#hlBar').hidden && !e.target.closest('#hlBar')) $('#hlBar').hidden = true;
  });

  window.addEventListener('resize', () => {
    if ($('#readerView').hidden || !pdfDoc || engine === 'browser') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderPageSafe(true), 250);
  });

  if (window.visualViewport) {
    visualViewport.addEventListener('resize', () => {
      if ($('#readerView').hidden || !pdfDoc || engine === 'browser') return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => renderPageSafe(true), 250);
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !retryOnVisible) return;
    if ($('#readerView').hidden || !pdfDoc || engine === 'browser') return;
    retryOnVisible = false;
    renderPageSafe();
    updatePageUI();
  });

  document.addEventListener('click', e => {
    const tab = e.target.closest('.nav-tab, .more-item');
    if (tab && tab.dataset.page && tab.dataset.page !== 'library' && !$('#readerView').hidden) closeReader();
  });

  /* Timer */
  $('#readTimerBtn').onclick = toggleTimer;
}

function cancelPrewarm() {
  clearTimeout(prewarmTimer);
  prewarmTimer = null;
  if (prewarmTask) {
    try { prewarmTask.cancel(); } catch {}
    prewarmTask = null;
  }
}

function teardownEngine() {
  cancelPrewarm();
  clearTimeout(rangeTimer);
  if (renderTask) { try { renderTask.cancel(); } catch (e) {} renderTask = null; }
  if (textLayerTask) { try { textLayerTask.cancel(); } catch (e) {} textLayerTask = null; }
  if (pdfDoc) { try { pdfDoc.destroy(); } catch (e) {} pdfDoc = null; }
  if (pdfObjectUrl) { URL.revokeObjectURL(pdfObjectUrl); pdfObjectUrl = null; }
  $('#pdfFrame').removeAttribute('src');
  $('#pdfCanvas').hidden = false;
  $('#textLayer').hidden = false;
  $('#highlightLayer').hidden = false;
  $('#pdfFallback').hidden = true;
  $('#pageWrap')?.classList.remove('is-fallback');
  retryOnVisible = false;
  $('#textLayer').innerHTML = '';
  $('#highlightLayer').innerHTML = '';
  $('#hlBar').hidden = true;

  teardownAnnotations();
  releaseCanvas($('#pdfCanvas'));
  releaseCanvas($('#drawLayer'));
  prunePageBuffers(-999);
}

function switchEngine(to) {
  if (!curBook) return;
  const target = to || (engine === 'browser' ? 'internal' : 'browser');
  updateBook(curBook.id, { viewer: target, fallback: false });
  curBook.viewer = target;
  if (target === 'internal') sessionFallback.delete(curBook.id);
  openReader(curBook.id, { forceInternal: target === 'internal' });
}

function maybeShowHighlightHint() {
  if (hintShown || engine !== 'internal' || loadReaderHintSeen()) return;
  if (!$('#textLayer').querySelector('span')) return;
  hintShown = true;
  const hint = $('#readerHint');
  if (!hint) return;
  ($('#readerHintText') || hint).textContent = 'برای هایلایت، قلم رو بردار و روی صفحه بکش';
  hint.hidden = false;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => { hint.hidden = true; saveReaderHintSeen(); }, 6500);
}

export async function openReader(id, opts = {}) {
  const seq = ++openSeq;
  const book = getBook(id);
  if (!book) return;
  if (timer.running) stopTimerSession();
  cancelAutoRead();
  curBook = book;
  curPage = Math.max(1, book.lastPage || 1);
  fitMode = resolveDefaultFit();
  zoom = 1;
  timer.interval = null;
  const timerEl = $('#timerText');
  if (timerEl) timerEl.textContent = faDigits('0:00');
  sidebar.resetBook();
  toggleReaderZen(false);
  teardownEngine();
  textLayerBroken = false;
  setZen(false);
  resetScroll();
  toggleDockPop(null);
  toggleSettings(false);
  $('#shelfView').hidden = true;
  $('#readerView').hidden = false;
  document.body.classList.add('reader-immersive');
  dismissNotice();
  $('#readerHint').hidden = true;
  $('#readerTitle').textContent = book.title;
  const loadingTitle = $('#readerLoadingTitle');
  if (loadingTitle) loadingTitle.textContent = book.title || 'کتاب';
  updatePageUI();
  updateGoalBar(curBook);
  const thumb = $('#readerThumb');
  if (book.cover) { thumb.src = book.cover; thumb.hidden = false; } else thumb.hidden = true;
  $('#readerLoading').hidden = false;

  const blob = await getBookBlob(id);
  if (seq !== openSeq) return;
  if (!blob) {
    closeReader();
    promptReattachBook(id);
    return;
  }
  pdfObjectUrl = URL.createObjectURL(blob);

  const browserViewer = !isNative() && (book.viewer === 'browser' || (sessionFallback.has(id) && !opts.forceInternal));

  let ok = false;
  let drawn = false;
  let engineMissing = false;
  if (!browserViewer) {
    try {
      const lib = await loadPdfJs();
      if (seq !== openSeq) return;
      const data = new Uint8Array(await blob.arrayBuffer());
      if (seq !== openSeq) return;
      const doc = await withTimeout(lib.getDocument({ data, ...PDF_ASSETS }).promise, DOC_BUDGET_MS);
      if (seq !== openSeq) { doc.destroy(); return; }
      pdfDoc = doc;
      curPage = Math.min(Math.max(1, curPage), doc.numPages || 1);
      ok = true;
    } catch (err) {
      engineMissing = !pdfjsLib;
      console.warn(engineMissing
        ? 'موتور نمایش PDF در دسترس نبود؛ نمایشگر مرورگر استفاده می‌شود:'
        : 'رندر اختصاصی ممکن نشد؛ نمایشگر مرورگر استفاده می‌شود:', err);
    }
  }
  if (ok) {
    let status = null;
    try {
      status = await withTimeout(renderPage(), OPEN_BACKSTOP);
      drawn = true;
    } catch (err) {
      console.warn('رندر صفحه کامل نشد:', err);
      if (document.visibilityState === 'hidden') retryOnVisible = true;
      else ok = false;
    }
    if (seq !== openSeq) return;
    if (status && status.canvasOk === false) {
      if (document.visibilityState === 'hidden') retryOnVisible = true;
      else ok = false;
    }
  }
  if (!ok) {
    engine = 'browser';
    if (!engineMissing) sessionFallback.add(id);
    if (pdfDoc) { try { pdfDoc.destroy(); } catch (e) {} pdfDoc = null; }
    if (!book.numPages) {
      try {
        const lib = await loadPdfJs();
        const data = await blob.arrayBuffer();
        const doc = await withTimeout(lib.getDocument({ data, ...PDF_ASSETS }).promise, DOC_BUDGET_MS);
        if (seq !== openSeq) { doc.destroy(); return; }
        updateBook(id, { numPages: doc.numPages });
        book.numPages = doc.numPages;
        doc.destroy();
      } catch (e) { console.warn('گرفتن تعداد صفحه‌ها ممکن نشد:', e); }
    }
    syncGoalPageCap(id, book.numPages);
    engageFallbackUI(book.viewer === 'browser' ? 'manual' : engineMissing ? 'engine' : 'auto');
  } else {
    engine = 'internal';
    sessionFallback.delete(id);
    if (!book.numPages || book.numPages !== pdfDoc.numPages) updateBook(id, { numPages: pdfDoc.numPages });
    book.numPages = pdfDoc.numPages;
    if (book.fallback || (book.viewer && book.viewer !== 'internal')) {
      updateBook(id, { viewer: 'internal', fallback: false });
    }
  }

  $('#pageRange').max = book.numPages || 999999;
  syncGoalPageCap(id, book.numPages);
  curPage = Math.min(Math.max(1, curPage), book.numPages || curPage);
  zoom = 1;
  applyMode();
  prepareDrawCanvas();
  if (engine === 'browser') {
    $('#pdfFrame').src = `${pdfObjectUrl}#page=${curPage}&zoom=100`;
  } else {
    if (!drawn && document.visibilityState === 'visible') await renderPage();
    if (seq !== openSeq) return;
    maybeShowHighlightHint();
    if (pdfDoc && curBook && !curBook.cover && curPage !== 1) {
      pdfDoc.getPage(1).then(p => maybeGenerateCover(p)).catch(() => {});
    }
  }
  if (seq !== openSeq) return;
  updatePageUI();
  updateGoalBar(curBook);
  $('#readerLoading').hidden = true;
  startAutoRead();
}

function engageFallbackUI(reason) {
  if (isPenActive()) togglePen(false);
  if (isEraseActive()) toggleEraser(false);
  teardownAnnotations();
  $('#pdfCanvas').hidden = true;
  $('#textLayer').hidden = true;
  $('#highlightLayer').hidden = true;
  $('#pdfFallback').hidden = false;
  $('#pageWrap')?.classList.add('is-fallback');
  $('#fallbackText').textContent = reason === 'engine' ? NO_ENGINE_TEXT : FALLBACK_REASONS[reason] || FALLBACK_REASONS.auto;
}

export function closeReader() {
  openSeq++;
  teardownEngine();
  cancelAutoRead();
  if (timer.running) stopTimerSession();
  curBook = null;
  coverCleanup = null;
  $('#readerView').hidden = true;
  document.body.classList.remove('reader-immersive');
  $('#shelfView').hidden = false;
  $('#notesSheet').hidden = true;
  $('#donePop').hidden = true;
  $('#readerHint').hidden = true;
  $('#readerLoading').hidden = true;
  toolbar.hideTooltip();
  sidebar.resetBook();
  toggleReaderZen(false);
  setZen(false);
  toggleDockPop(null);
  toggleSettings(false);
  renderShelf();
}

async function stageBox() {
  const stage = $('#readerStage');
  if (document.visibilityState === 'visible') {
    for (let i = 0; i < 8 && stage.clientWidth < 40; i++) await new Promise(r => setTimeout(r, 40));
  }
  return {
    w: stage.clientWidth || window.innerWidth || 360,
    h: stage.clientHeight || window.innerHeight || 640,
  };
}

let coverPending = false;
let coverCleanup = null;
function cleanupWhenIdle(page) {
  if (coverPending) { coverCleanup = page; return; }
  safeCleanup(page);
}

async function maybeGenerateCover(page) {
  coverPending = true;
  if (!curBook || curBook.cover) { coverPending = false; return; }
  try {
    const baseVp = page.getViewport({ scale: 1 });
    const targetW = 240;
    const scale = targetW / (baseVp.width || 1);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    const ctx = c.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const dataUrl = c.toDataURL('image/jpeg', 0.75);
    if (dataUrl && dataUrl.length > 100 && curBook && !curBook.cover) {
      curBook.cover = dataUrl;
      updateBook(curBook.id, { cover: dataUrl });
      const thumb = $('#readerThumb');
      if (thumb) {
        thumb.src = dataUrl;
        thumb.hidden = false;
      }
    }
  } catch (err) {
    console.warn('تولید خودکار جلد انجام نشد:', err);
  } finally {
    coverPending = false;
    if (coverCleanup) { const p = coverCleanup; coverCleanup = null; safeCleanup(p); }
  }
}

async function renderPage(keepScroll) {
  if (!pdfDoc || !curBook) return { canvasOk: true, cancelled: true };
  cancelPrewarm();
  const doc = pdfDoc, seq = openSeq;
  const myRender = ++renderSeq, atPage = curPage;
  const stale = () => myRender !== renderSeq || doc !== pdfDoc || seq !== openSeq || atPage !== curPage;
  if (renderTask) { try { renderTask.cancel(); } catch (e) {} }
  if (textLayerTask) { try { textLayerTask.cancel(); } catch (e) {} }
  const page = await doc.getPage(atPage);
  if (stale()) { safeCleanup(page); return { canvasOk: true, cancelled: true }; }
  const wrap = $('#pageWrap');
  const stage = $('#readerStage');
  const box = await stageBox();
  if (stale()) { safeCleanup(page); return { canvasOk: true, cancelled: true }; }
  const availW = box.w - (box.w >= 760 ? 40 : 28);
  const availH = box.h - 28;
  const base = page.getViewport({ scale: 1 });
  const scale = calcFitScale({
    availW,
    availH,
    baseWidth: base.width,
    baseHeight: base.height,
    fitMode,
    zoom,
  });
  const viewport = page.getViewport({ scale });

  pageScale = scale;
  const canvas = $('#pdfCanvas');
  const rawDpr = window.devicePixelRatio || 1;
  const { safeDpr } = setupPageCanvas(canvas, viewport, zoom, rawDpr);
  wrap.style.width = viewport.width + 'px';
  wrap.style.height = viewport.height + 'px';

  const ctx = canvas.getContext('2d');
  let canvasOk = false;
  let wasCancelled = false;
  const cached = pageBufferMap.get(atPage);
  const cacheHit = !!(
    cached && cached.complete && cached.canvas &&
    Math.abs((cached.scale || 0) - scale) < 1e-4 &&
    cached.width === canvas.width && cached.height === canvas.height
  );
  if (cacheHit) {
    ctx.drawImage(cached.canvas, 0, 0);
    canvasOk = true;
  } else {
    const budgets = [CANVAS_BUDGET, CANVAS_BUDGET_LAST];
    for (let attempt = 0; attempt < budgets.length && !canvasOk; attempt++) {
      await settleRenderTask(renderTask);
      try {
        if (stale()) { safeCleanup(page); return { canvasOk: true, cancelled: true }; }
        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          transform: safeDpr !== 1 ? [safeDpr, 0, 0, safeDpr, 0, 0] : null,
        });
        await withTimeout(renderTask.promise, budgets[attempt]);
        canvasOk = true;
      } catch (e) {
        if (e?.name === 'RenderingCancelledException') { wasCancelled = true; canvasOk = true; break; }
        console.warn(e);
      }
    }
    await settleRenderTask(renderTask);
    renderTask = null;
    if (!stale() && canvasOk && !wasCancelled) {
      const snap = snapshotCanvasToBuffer(canvas, scale);
      if (snap) pageBufferMap.set(atPage, snap);
    }
  }
  if (stale()) { safeCleanup(page); return { canvasOk: true, cancelled: true }; }
  if (!canvasOk) {
    $('#textLayer').innerHTML = '';
    paintHighlights();
    safeCleanup(page);
    return { canvasOk: false };
  }

  if (!$('#readerLoading').hidden) {
    updatePageUI();
    updateGoalBar(curBook);
    $('#readerLoading').hidden = true;
  }
  if (canvasOk && curPage === 1 && curBook && !curBook.cover) {
    maybeGenerateCover(page);
  }

  // Text layer
  const tl = $('#textLayer');
  tl.innerHTML = '';
  tl.style.setProperty('--scale-factor', String(scale));
  tl.style.width = viewport.width + 'px';
  tl.style.height = viewport.height + 'px';

  if (!textLayerBroken && pdfjsLib) {
    const textBudgets = [TEXT_BUDGET, TEXT_BUDGET_LAST];
    for (let attempt = 0; attempt < textBudgets.length; attempt++) {
      try {
        const textContent = await page.getTextContent({ disableNormalization: true });
        if (stale()) break;
        textLayerTask = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: tl,
          viewport,
        });
        await withTimeout(textLayerTask.render(), textBudgets[attempt]);
        break;
      } catch (e) {
        if (stale()) break;
        console.warn(e);
        try { textLayerTask.cancel(); } catch (err) {}
        textLayerTask = null;
        tl.innerHTML = '';
        if (attempt === textBudgets.length - 1) textLayerBroken = true;
      }
    }
  }

  if (stale()) { cleanupWhenIdle(page); return { canvasOk: true, cancelled: true }; }

  prepareDrawCanvas(true);
  paintHighlights();
  if (keepScroll && typeof keepScroll === 'object' && stage) {
    requestAnimationFrame(() => {
      if (stale()) return;
      if (stage.scrollWidth > stage.clientWidth) {
        stage.scrollLeft = Math.max(0, keepScroll.rx * stage.scrollWidth - stage.clientWidth / 2);
      }
      if (stage.scrollHeight > stage.clientHeight) {
        stage.scrollTop = Math.max(0, keepScroll.ry * stage.scrollHeight - stage.clientHeight / 2);
      }
    });
  } else if (!keepScroll) {
    stage.scrollTop = 0;
  }

  // Prune isolated offscreen buffers outside [atPage - 1, atPage + 1]
  prunePageBuffers(atPage);
  cleanupWhenIdle(page);
  schedulePrewarm(atPage + 1, scale, doc, seq, myRender);
  return { canvasOk: true };
}

function schedulePrewarm(nextPage, scale, doc, seq, myRender) {
  cancelPrewarm();
  if (!doc || !curBook || nextPage > (curBook.numPages || 0) || engine !== 'internal') return;
  if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
  const hit = pageBufferMap.get(nextPage);
  if (hit && hit.complete && Math.abs((hit.scale || 0) - scale) < 1e-4) return;
  prewarmTimer = setTimeout(async () => {
    prewarmTimer = null;
    if (myRender !== renderSeq || doc !== pdfDoc || seq !== openSeq || engine !== 'internal') return;
    let offscreen = null;
    let p = null;
    try {
      p = await doc.getPage(nextPage);
      if (myRender !== renderSeq || doc !== pdfDoc || seq !== openSeq) return;
      const vp = p.getViewport({ scale });
      offscreen = document.createElement('canvas');
      const { safeDpr } = setupPageCanvas(offscreen, vp, zoom, window.devicePixelRatio || 1);
      const octx = offscreen.getContext('2d');
      if (!octx) return;
      prewarmTask = p.render({
        canvasContext: octx,
        viewport: vp,
        transform: safeDpr !== 1 ? [safeDpr, 0, 0, safeDpr, 0, 0] : null,
      });
      await withTimeout(prewarmTask.promise, CANVAS_BUDGET);
      prewarmTask = null;
      if (myRender !== renderSeq || doc !== pdfDoc || seq !== openSeq) {
        releaseCanvas(offscreen);
        return;
      }
      pageBufferMap.set(nextPage, {
        canvas: offscreen,
        width: offscreen.width,
        height: offscreen.height,
        scale,
        complete: true,
      });
      prunePageBuffers(curPage);
    } catch {
      prewarmTask = null;
      if (offscreen) releaseCanvas(offscreen);
    } finally {
      if (p) safeCleanup(p);
    }
  }, 160);
}

const renderPageSafe = (keepScroll) => renderPage(keepScroll).catch(err => {
  console.warn('رندر صفحه انجام نشد:', err);
});

function updatePageUI() {
  const total = curBook?.numPages || 1;
  $('#pageLabel').textContent = curBook?.numPages ? `${faNum(curPage)} / ${faNum(curBook.numPages)}` : faNum(curPage);
  const range = $('#pageRange');
  if (range) {
    range.value = curPage;
    range.max = String(curBook?.numPages || 1);
  }
  const pctEl = $('#pagePopPct');
  if (pctEl) pctEl.textContent = `${faNum(Math.round((curPage / total) * 100))}٪`;
  const midBtn = $('#midPageBtn');
  if (midBtn) midBtn.disabled = total < 3;
  const prevBtn = $('#prevPage');
  const nextBtn = $('#nextPage');
  const firstBtn = $('#firstPageBtn');
  const lastBtn = $('#lastPageBtn');
  const edgePrev = $('#edgePrevPage');
  const edgeNext = $('#edgeNextPage');
  if (prevBtn) prevBtn.disabled = curPage <= 1;
  if (nextBtn) nextBtn.disabled = curPage >= total;
  if (firstBtn) firstBtn.disabled = curPage <= 1;
  if (lastBtn) lastBtn.disabled = curPage >= total;
  if (edgePrev) { edgePrev.disabled = curPage <= 1; edgePrev.hidden = total <= 1 || engine === 'browser'; }
  if (edgeNext) { edgeNext.disabled = curPage >= total; edgeNext.hidden = total <= 1 || engine === 'browser'; }

  const hasMarks = (curBook?.highlights || []).some(h => h.page === curPage);
  const undoBtn = $('#strokeUndoBtn');
  if (undoBtn) undoBtn.disabled = !hasMarks;
  syncDrawExtras();

  const isFallback = engine === 'browser';
  if ($('#dockPen')) $('#dockPen').disabled = isFallback;
  if ($('#hlTool')) $('#hlTool').disabled = isFallback;
  if ($('#eraserTool')) $('#eraserTool').disabled = isFallback;

  const read = curBook ? bookDone(curBook).has(curPage) : false;
  $('#pagePill').classList.toggle('is-read', read);
  $('#pagePill').setAttribute('aria-label', read
    ? `صفحهٔ ${faNum(curPage)} — خوانده شده`
    : `صفحهٔ ${faNum(curPage)}`);
  $('#pageWrap')?.classList.toggle('is-read', read);
  if (curBook?.numPages) {
    const done = bookDone(curBook).size;
    $('#readerPct').textContent = `${faNum(Math.round((done / curBook.numPages) * 100))}٪`;
  } else {
    $('#readerPct').textContent = '';
  }
  const notesBadge = $('#readerNotesBadge');
  if (notesBadge) {
    const totalNotes = (curBook?.highlights?.length || 0) + (curBook?.notes?.length || 0);
    notesBadge.textContent = faNum(totalNotes);
    notesBadge.hidden = totalNotes <= 0;
  }
  updateMarkBtn();
  sidebar.refresh();
}

function gotoPage(n) {
  const total = curBook?.numPages || Infinity;
  n = Math.max(1, Math.min(total, n));
  if (n === curPage && engine === 'internal') return;
  textLayerBroken = false;
  curPage = n;
  prunePageBuffers(n);
  updateBook(curBook.id, { lastPage: n, lastReadAt: Date.now() });
  curBook.lastPage = n;
  if (engine === 'browser') {
    $('#pdfFrame').src = `${pdfObjectUrl}#page=${n}&zoom=${Math.round(zoom * 100)}`;
  } else {
    renderPageSafe();
  }
  updatePageUI();
  updateGoalBar(curBook);
  startAutoRead();
}

function updateMarkBtn() {
  const btn = $('#markReadBtn');
  if (!btn || !curBook) return;
  const read = bookDone(curBook).has(curPage);
  btn.classList.toggle('is-read', read);
  btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg><span id="markReadText" class="mark-read-label">${read ? 'خوانده شد' : 'خواندم'}</span>`;
  btn.title = read ? 'خوانده شد — کلیک برای تغییر به خوانده‌نشده' : 'علامت‌گذاری صفحه به عنوان خوانده شده (خودکار هم پس از یک دقیقه ماندن)';
  btn.setAttribute('aria-pressed', String(read));
  btn.setAttribute('aria-label', read ? 'صفحه خوانده شد' : 'علامت‌گذاری صفحه به عنوان خوانده شده');
  $('#pageWrap')?.classList.toggle('is-read', read);
}

function togglePageRead(auto = false) {
  if (!auto) cancelAutoRead();
  const done = new Set(curBook.completedPages || []);
  const marked = !done.has(curPage);
  if (marked) done.add(curPage);
  else done.delete(curPage);
  curBook.completedPages = [...done];
  curBook.stats = withTodayPages(curBook.stats, marked ? 1 : -1);
  updateBook(curBook.id, { completedPages: curBook.completedPages, stats: curBook.stats, lastReadAt: Date.now() });
  updatePageUI();
  updateGoalBar(curBook);
  if (bookComplete(curBook)) celebrateCompletion();
}

function resolveDefaultFit() {
  const saved = loadReaderFit();
  if (saved) return saved;
  return (typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1024px)').matches) ? 'width' : 'page';
}

export {
  prunePageBuffers,
  pageBufferMap,
};
