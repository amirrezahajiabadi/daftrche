/* ═══ Reader view controls ═══
   Lighting modes and brightness, zoom, settings sheet, the page-number popover,
   zen mode, fit-to-width and the touch/scroll gestures on the stage. It reads
   and writes the reader's state through the callbacks the coordinator passes. */
import { $, faNum } from './utils.js';
import { clampZoom } from './reader-state.js';
import { saveReaderFit } from './store.js';
import { isPenActive, isEraseActive } from './reader-annotations.js';

export const READER_MODES = ['mode-light', 'mode-sepia', 'mode-dark'];
export const READER_VIEW_MODES = ['view-mode-light', 'view-mode-sepia', 'view-mode-dark'];

export function createReaderView({
  getBook, getPage, getZoom, setZoom, getMode, setMode, getBright, setBright,
  getFitMode, setFitMode, getEngine, getPdfDoc, getPdfObjectUrl, getReaderZen, setReaderZen,
  gotoPage, renderPageSafe, hideTooltip,
}) {
function applyMode() {
  const stage = $('#readerStage');
  const view = $('#readerView');
  READER_MODES.forEach(m => stage?.classList.remove(m));
  stage?.classList.add(READER_MODES[getMode()]);
  if (view) {
    READER_VIEW_MODES.forEach(m => view.classList.remove(m));
    view.classList.add(READER_VIEW_MODES[getMode()]);
  }
  applyOptics();
  syncModeBtn();
  syncSettingsUI();
}

function syncModeBtn() {
  const btn = $('#dockMode');
  READER_MODES.forEach(m => btn.classList.remove(m));
  btn.classList.add(READER_MODES[getMode()]);
  btn.title = ['نور روز', 'سپیا', 'نور شب'][getMode()];
  btn.setAttribute('aria-label', btn.title);
}

function applyOptics() {
  const stage = $('#readerStage');
  stage.style.setProperty('--reader-bright', String(getBright()));
  stage.classList.toggle('has-fx', getMode() !== 0 || getBright() !== 1);
}

function setBrightness(percent) {
  setBright(Math.min(1.4, Math.max(0.6, percent / 100)));
  applyOptics();
  syncSettingsUI();
}

function applyZoom(next) {
  const z = clampZoom(next, 0.5, 3.0);
  if (z === getZoom()) return;
  const st = $('#readerStage');
  const scrollRatio = st ? {
    rx: st.scrollWidth > st.clientWidth ? (st.scrollLeft + st.clientWidth / 2) / st.scrollWidth : 0.5,
    ry: st.scrollHeight > st.clientHeight ? (st.scrollTop + st.clientHeight / 2) / st.scrollHeight : 0,
  } : true;
  setZoom(z);
  if (getEngine() === 'browser') {
    $('#pdfFrame').src = `${getPdfObjectUrl()}#page=${getPage()}&zoom=${Math.round(getZoom() * 100)}`;
  } else {
    renderPageSafe(scrollRatio);
  }
  syncSettingsUI();
}

function toggleSettings(on) {
  const open = typeof on === 'boolean' ? on : $('#settingsSheet').hidden;
  $('#settingsSheet').hidden = !open;
  $('#dockSettings').classList.toggle('on', open);
  $('#dockSettings').setAttribute('aria-expanded', String(open));
  if (open) toggleDockPop(null);
  syncSettingsUI();
}

function syncSettingsUI() {
  const b = Math.round(getBright() * 100);
  $('#readerBright').value = String(b);
  $('#brightVal').textContent = faNum(b) + '٪';
  $('#zoomVal').textContent = faNum(Math.round(getZoom() * 100)) + '٪';
  const zoomIn = $('#zoomIn');
  const zoomOut = $('#zoomOut');
  if (zoomIn) zoomIn.disabled = getZoom() >= 3.0;
  if (zoomOut) zoomOut.disabled = getZoom() <= 0.5;
  syncFitUI();
  document.querySelectorAll('#modeChips .set-chip').forEach(c => {
    const on = Number(c.dataset.mode) === getMode();
    c.classList.toggle('on', on);
    c.setAttribute('aria-pressed', String(on));
  });
}

function jumpToInputPage() {
  const inp = $('#pageJumpInput');
  const curBook = getBook();
  if (!inp || !curBook) return;
  const val = parseInt(inp.value, 10);
  if (Number.isFinite(val)) {
    const total = curBook.numPages || 1;
    const clamped = Math.max(1, Math.min(total, val));
    gotoPage(clamped);
    toggleDockPop(null);
  }
}

let openPop = null;
function toggleDockPop(sel) {
  const target = sel && sel !== openPop ? sel : null;
  openPop = target;
  hideTooltip();
  const pagePop = $('#pagePop');
  if (pagePop) pagePop.hidden = target !== '#pagePop';
  const pagePill = $('#pagePill');
  if (pagePill) {
    pagePill.classList.toggle('on', target === '#pagePop');
    pagePill.setAttribute('aria-expanded', String(target === '#pagePop'));
  }
  if (target === '#pagePop') {
    const input = $('#pageJumpInput');
    if (input) {
      input.value = getPage() || 1;
      input.min = '1';
      input.max = String(getBook()?.numPages || 999999);
      setTimeout(() => { try { input.focus(); input.select(); } catch (_) {} }, 50);
    }
  }
  if (target) $('#hlBar').hidden = true;
}

let zenHidden = false, scrollRaf = 0, lastScrollTop = 0;
function setZen(on) {
  if (on === zenHidden) return;
  zenHidden = on;
  const ribbon = $('#readerRibbon');
  if (ribbon) ribbon.classList.toggle('zen-scrolled', on);
  const dock = $('#readerDock');
  if (dock) dock.classList.toggle('zen', on);
  if (on) {
    const pagePop = $('#pagePop');
    if (pagePop && !pagePop.hidden) toggleDockPop(null);
  }
}

function onStageScroll() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const stage = $('#readerStage');
    const dy = stage.scrollTop - lastScrollTop;
    lastScrollTop = stage.scrollTop;
    if (stage.scrollTop < 16) setZen(false);
    else if (dy > 8) setZen(true);
    else if (dy < -8) setZen(false);
  });
}

function onStageTap(e) {
  if (e.target.closest('#hlBar,.dock-pop,.sheet,.overlay,.reader-ribbon,.reader-page-pop,.reader-subribbon')) return;
  if (zenHidden) setZen(false);
  else toggleDockPop(null);
}

let swipeOrigin = null;
function inActiveSelection(node) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  if (!node || sel.containsNode?.(node, true)) return true;
  return [...sel.getClientRects()].some(r => r.width > 1 && r.height > 1);
}

function onStageTouchStart(e) {
  swipeOrigin = null;
  if (e.touches.length !== 1) return;
  if (getZoom() !== 1 || isPenActive() || isEraseActive()) return;
  if ($('#readerView').hidden) return;
  if (e.target.closest('#hlBar,.dock-pop,.sheet,.overlay,.reader-page-pop,.reader-subribbon,#notesSheet')) return;
  if (inActiveSelection(e.target)) return;
  const t = e.touches[0];
  swipeOrigin = { x: t.clientX, y: t.clientY };
}

function onStageTouchEnd(e) {
  const start = swipeOrigin;
  swipeOrigin = null;
  if (!start || e.touches.length) return;
  const t = e.changedTouches[0];
  if (!t) return;
  const dx = t.clientX - start.x;
  const dy = t.clientY - start.y;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const curBook = getBook();
  const curPage = getPage();
  if (curBook && curPage >= (curBook.numPages || 1) && dx > 0) return;
  if (curPage <= 1 && dx < 0) return;
  e.preventDefault();
  gotoPage(curPage + (dx > 0 ? 1 : -1));
}


function syncFitUI() {
  const btn = $('#fitToggle');
  if (!btn) return;
  const isWidth = getFitMode() === 'width';
  btn.classList.toggle('on', isWidth);
  btn.setAttribute('aria-pressed', String(isWidth));
  btn.title = isWidth ? 'تناسب با عرض (کلیک برای تمام‌صفحه) [W]' : 'تمام‌صفحه (کلیک برای تناسب با عرض) [W]';
  btn.dataset.tipLabel = isWidth ? 'نمای تمام‌صفحه' : 'تناسب با عرض';
  btn.setAttribute('aria-label', btn.title);
}

function toggleFitMode() {
  const next = getFitMode() === 'width' ? 'page' : 'width';
  setFitMode(next);
  setZoom(1);
  saveReaderFit(next);
  syncFitUI();
  syncSettingsUI();
  if (getEngine() === 'browser' && getPdfObjectUrl()) {
    $('#pdfFrame').src = `${getPdfObjectUrl()}#page=${getPage()}&zoom=${Math.round(getZoom() * 100)}`;
  } else if (getPdfDoc()) {
    renderPageSafe();
  }
}

function toggleReaderZen(force) {
  const next = typeof force === 'boolean' ? force : !getReaderZen();
  if (next === getReaderZen()) return;
  setReaderZen(next);
  const readerZen = next;
  $('#readerView')?.classList.toggle('is-zen', readerZen);
  const exitBtn = $('#zenExitBtn');
  if (exitBtn) exitBtn.hidden = !readerZen;
  const btn = $('#zenBtn');
  if (btn) {
    btn.classList.toggle('on', readerZen);
    btn.setAttribute('aria-pressed', String(readerZen));
    btn.textContent = readerZen ? 'بازگشت از تمام‌صفحه (F)' : 'نمای تمام‌صفحه (F)';
  }
  if (readerZen) toggleDockPop(null);
  if (getPdfDoc() && getEngine() === 'internal' && !$('#readerView')?.hidden) {
    setTimeout(() => renderPageSafe(true), 60);
  }
}

  function resetScroll() { lastScrollTop = 0; }

  return {
    resetScroll,
    applyMode, syncModeBtn, applyOptics, setBrightness, applyZoom, toggleSettings,
    syncSettingsUI, jumpToInputPage, toggleDockPop, setZen, onStageScroll, onStageTap,
    onStageTouchStart, onStageTouchEnd, syncFitUI, toggleFitMode, toggleReaderZen,
  };
}
