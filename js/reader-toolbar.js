/* ═══ PDF Reader Toolbar Command Registry & Photoshop Dock Controller ═══ */

import { $, esc } from './utils.js';

/**
 * Single source of truth for every command inside the PDF launcher dock and top HUD.
 * Consumed by the toolbar UI, magnetic shortcut tooltips, and unified keyboard handler.
 */
export const TOOL_REGISTRY = [
  { id: 'prevPage',    group: 'nav',  label: 'صفحهٔ قبل',           shortcut: '→',      action: 'prevPage' },
  { id: 'pagePill',    group: 'nav',  label: 'پرش به صفحه',         shortcut: '',       action: 'togglePagePop' },
  { id: 'nextPage',    group: 'nav',  label: 'صفحهٔ بعد',           shortcut: '←',      action: 'nextPage' },
  { id: 'markReadBtn', group: 'nav',  label: 'علامت خوانده‌شده',    shortcut: 'M',      action: 'markRead' },
  { id: 'hlTool',      group: 'draw', label: 'هایلایتر',            shortcut: 'H',      action: 'highlight' },
  { id: 'dockPen',     group: 'draw', label: 'قلم تحریری',          shortcut: 'P',      action: 'pen' },
  { id: 'eraserTool',  group: 'draw', label: 'پاک‌کن',               shortcut: 'E',      action: 'eraser' },
  { id: 'strokeUndoBtn', group: 'draw', label: 'لغو آخرین علامت',    shortcut: 'Ctrl+Z', action: 'undoStroke' },
  { id: 'addNoteBtn',  group: 'draw', label: 'یادداشت روی صفحه',    shortcut: 'N',      action: 'addNote' },
  { id: 'zoomIn',      group: 'zoom', label: 'بزرگ‌نمایی',           shortcut: '+',      action: 'zoomIn' },
  { id: 'zoomVal',     group: 'zoom', label: 'بازنشانی بزرگ‌نمایی', shortcut: '0',      action: 'zoomReset' },
  { id: 'zoomOut',     group: 'zoom', label: 'کوچک‌نمایی',          shortcut: '−',      action: 'zoomOut' },
  { id: 'fitToggle',   group: 'zoom', label: 'تناسب با عرض / صفحه', shortcut: 'W',      action: 'fitToggle' },
];

const TOOL_BY_ID = new Map(TOOL_REGISTRY.map(t => [t.id, t]));

/**
 * Coordinates the desktop Photoshop left workstation dock, magnetic tooltips,
 * and unified keyboard shortcut dispatch inside `#readerView`.
 */
export function createReaderToolbar({ isReaderOpen, actions }) {
  const isDesktopDock = () =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 821px)').matches;

  let tipTimer = null;

  function hideTooltip() {
    clearTimeout(tipTimer);
    tipTimer = null;
    const tip = $('#readerToolTip');
    if (tip) tip.hidden = true;
  }

  function showTooltipFor(btn) {
    if (!btn || !isDesktopDock()) return;
    const meta = TOOL_BY_ID.get(btn.id);
    const tip = $('#readerToolTip');
    if (!meta || !tip) return;
    const dock = $('.reader-island-tools');
    if (!dock) return;

    const btnRect = btn.getBoundingClientRect();
    const dockRect = dock.getBoundingClientRect();
    if (!btnRect.height || !dockRect.width) return;

    const keyHtml = meta.shortcut ? `<kbd>${esc(meta.shortcut)}</kbd>` : '';
    tip.innerHTML = `<span>${esc(btn.dataset.tipLabel || meta.label)}</span>${keyHtml}`;
    const isRtl = typeof getComputedStyle === 'function' ? getComputedStyle(tip).direction !== 'ltr' : true;
    const isVertical = dockRect.height > dockRect.width * 1.5;
    tip.classList.toggle('is-side', isVertical);
    if (isVertical) {
      tip.style.top = `${Math.round(btnRect.top + btnRect.height / 2)}px`;
      tip.style.insetInlineStart = 'auto';
      tip.style.insetInlineEnd = isRtl
        ? `${Math.round(dockRect.right + 10)}px`
        : `${Math.round((window.innerWidth - dockRect.left) + 10)}px`;
    } else {
      tip.style.top = `${Math.round(btnRect.bottom + 8)}px`;
      tip.style.insetInlineEnd = 'auto';
      const centerPx = btnRect.left + btnRect.width / 2;
      const fromStart = isRtl ? (window.innerWidth - centerPx) : centerPx;
      const clamped = Math.max(72, Math.min(window.innerWidth - 72, fromStart));
      tip.style.insetInlineStart = `${Math.round(clamped)}px`;
    }
    tip.hidden = false;
  }

  function dispatchAction(name) {
    const fn = actions?.[name];
    if (typeof fn === 'function') fn();
  }

  function handleKeydown(e) {
    if (!isReaderOpen?.()) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;

    const k = e.key;
    const noMod = !e.ctrlKey && !e.metaKey && !e.altKey;

    if (k === 'ArrowRight' || k === 'PageDown') {
      dispatchAction('nextPage');
      if (k === 'PageDown') e.preventDefault();
      return;
    }
    if (k === 'ArrowLeft' || k === 'PageUp') {
      dispatchAction('prevPage');
      if (k === 'PageUp') e.preventDefault();
      return;
    }
    if ((k === 'z' || k === 'Z') && (e.ctrlKey || e.metaKey)) {
      dispatchAction('undoStroke');
      e.preventDefault();
      return;
    }
    if (k === 'Escape') {
      hideTooltip();
      dispatchAction('escape');
      return;
    }
    if (!noMod) return;

    const low = k.toLowerCase();
    const map = {
      '+': 'zoomIn', '=': 'zoomIn',
      '-': 'zoomOut', '_': 'zoomOut',
      '0': 'zoomReset',
      'w': 'fitToggle',
      'm': 'markRead',
      't': 'timerToggle',
      'b': 'sidebarToggle',
      'f': 'zenToggle',
      'n': 'addNote',
      'p': 'pen',
      'h': 'highlight',
      'e': 'eraser',
    };
    const act = map[low];
    if (act) {
      dispatchAction(act);
      e.preventDefault();
    }
  }

  function bindEvents() {
    const dock = $('.reader-island-tools');
    if (dock) {
      // Uniform click bindings for non-annotation controls (annotations module binds hl/pen/eraser/undo)
      for (const id of ['prevPage', 'nextPage', 'pagePill', 'markReadBtn', 'addNoteBtn', 'zoomIn', 'zoomOut', 'zoomVal', 'fitToggle']) {
        const meta = TOOL_BY_ID.get(id);
        const el = $(`#${id}`);
        if (!el || !meta) continue;
        el.addEventListener('click', () => {
          hideTooltip();
          dispatchAction(meta.action);
        });
      }

      dock.addEventListener('pointerover', e => {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        const btn = e.target.closest('.r-tool-btn, .dock-page, .mark-read, .zoom-pill');
        if (!btn) return;
        clearTimeout(tipTimer);
        tipTimer = setTimeout(() => showTooltipFor(btn), 180);
      });
      dock.addEventListener('pointerout', e => {
        if (!dock.contains(e.relatedTarget)) hideTooltip();
        else {
          clearTimeout(tipTimer);
          const nextBtn = e.relatedTarget?.closest?.('.r-tool-btn, .dock-page, .mark-read, .zoom-pill');
          if (!nextBtn) hideTooltip();
        }
      });
      dock.addEventListener('scroll', hideTooltip, { passive: true });
    }

    document.addEventListener('keydown', handleKeydown);
  }

  return {
    bindEvents,
    hideTooltip,
  };
}
