/* ═══ PDF Reader Sidebar (Outline/TOC, Fast Page Grid & Live Notes) ═══ */

import { $, faNum, esc } from './utils.js';

/**
 * Coordinates the dockable/sheet sidebar inside the dedicated PDF reader.
 * Owns TOC outline extraction, incremental page-grid updates, and live notes sync.
 */
export function createReaderSidebar({
  getPdfDoc,
  getBook,
  getCurPage,
  getDoneSet,
  onGotoPage,
  onBuildNotes,
  onExportNotes,
  onToggleLayout,
  onHidePopovers,
}) {
  let open = false;
  let tab = 'pages';
  let outlineCache = null;
  let outlineSeq = 0;
  let renderedPagesBookKey = '';
  const thumbCache = new Map();
  let thumbSeq = 0;
  let thumbQueue = [];
  let thumbRunning = false;
  let thumbObserver = null;
  const THUMB_CAP = 24;

  const isDesktop = () =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 1024px)').matches;

  async function resolveDest(doc, dest) {
    try {
      const arr = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
      if (!Array.isArray(arr) || !arr[0]) return null;
      const idx = await doc.getPageIndex(arr[0]);
      return Number.isInteger(idx) ? idx + 1 : null;
    } catch {
      return null;
    }
  }

  function collectOutlineNodes(nodes, level = 0, out = []) {
    for (const node of (Array.isArray(nodes) ? nodes : [])) {
      if (!node || out.length >= 300) break;
      out.push({
        title: String(node.title || 'بخش بدون عنوان').trim(),
        dest: node.dest || null,
        level: Math.min(level, 3),
        page: null,
      });
      if (Array.isArray(node.items) && node.items.length && out.length < 300) {
        collectOutlineNodes(node.items, level + 1, out);
      }
    }
    return out;
  }

  async function resolveOutlineBatched(doc, items, mySeq) {
    const CHUNK = 24;
    for (let i = 0; i < items.length; i += CHUNK) {
      if (mySeq !== outlineSeq) return false;
      const slice = items.slice(i, i + CHUNK);
      const pages = await Promise.all(slice.map(it => (it.dest ? resolveDest(doc, it.dest) : Promise.resolve(null))));
      slice.forEach((it, idx) => { it.page = pages[idx]; });
    }
    return mySeq === outlineSeq;
  }

  function paintOutline(pane, items) {
    if (!items.length) {
      pane.innerHTML = '<p class="rsb-empty">این فایل PDF سرفصل توکار ندارد؛ از تب «صفحه‌ها» برای مرور سریع استفاده کن.</p>';
      return;
    }
    pane.innerHTML = '';
    const frag = document.createDocumentFragment();
    items.forEach(it => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rsb-toc-item';
      btn.style.setProperty('--lvl', String(it.level));
      btn.disabled = !it.page;
      btn.innerHTML = `<span class="rsb-toc-title">${esc(it.title)}</span>${it.page ? `<span class="rsb-toc-pg">${faNum(it.page)}</span>` : ''}`;
      if (it.page) {
        btn.addEventListener('click', () => {
          onGotoPage?.(it.page);
          if (!isDesktop()) toggle(false);
        });
      }
      frag.appendChild(btn);
    });
    pane.appendChild(frag);
  }

  async function loadOutline() {
    const pane = $('#rsbToc');
    if (!pane) return;
    const doc = getPdfDoc?.();
    if (!doc) {
      pane.innerHTML = '<p class="rsb-empty">فهرست فقط در نمایشگر اختصاصی در دسترس است.</p>';
      return;
    }
    if (Array.isArray(outlineCache)) {
      paintOutline(pane, outlineCache);
      return;
    }
    const mySeq = outlineSeq;
    pane.innerHTML = '<p class="rsb-empty">در حال خواندن سرفصل‌ها…</p>';
    try {
      const raw = await doc.getOutline();
      if (mySeq !== outlineSeq) return;
      const items = raw?.length ? collectOutlineNodes(raw) : [];
      if (items.length) {
        const alive = await resolveOutlineBatched(doc, items, mySeq);
        if (!alive) return;
      }
      outlineCache = items;
      paintOutline(pane, outlineCache);
    } catch {
      if (mySeq !== outlineSeq) return;
      outlineCache = [];
      paintOutline(pane, outlineCache);
    }
  }

  function stopThumbs() {
    thumbSeq++;
    thumbQueue = [];
    if (thumbObserver) {
      thumbObserver.disconnect();
      thumbObserver = null;
    }
  }

  async function renderNextThumb() {
    if (thumbRunning) return;
    thumbRunning = true;
    try {
      while (thumbQueue.length) {
        const mySeq = thumbSeq;
        if (!open || tab !== 'pages') break;
        const doc = getPdfDoc?.();
        if (!doc) break;
        const tile = thumbQueue.shift();
        const p = Number(tile?.dataset?.page);
        if (!tile || !p || !tile.isConnected) continue;
        const img = tile.querySelector('.rsb-thumb-img');
        if (!img) continue;
        if (thumbCache.has(p)) {
          img.src = thumbCache.get(p);
          img.hidden = false;
          continue;
        }
        let page = null;
        let c = null;
        try {
          page = await doc.getPage(p);
          if (mySeq !== thumbSeq || !open || !tile.isConnected) break;
          const base = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: 132 / (base.width || 1) });
          c = document.createElement('canvas');
          c.width = Math.max(1, Math.floor(vp.width));
          c.height = Math.max(1, Math.floor(vp.height));
          const ctx = c.getContext('2d');
          if (ctx) {
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            if (mySeq !== thumbSeq || !tile.isConnected) break;
            const url = c.toDataURL('image/jpeg', 0.65);
            if (thumbCache.size >= THUMB_CAP) {
              const oldest = thumbCache.keys().next().value;
              thumbCache.delete(oldest);
            }
            thumbCache.set(p, url);
            img.src = url;
            img.hidden = false;
          }
        } catch {
          /* keep numeric paper placeholder silently */
        } finally {
          if (c) { c.width = 0; c.height = 0; }
          try { page?.cleanup?.(); } catch {}
        }
      }
    } finally {
      thumbRunning = false;
    }
  }

  function observeThumbs(grid) {
    if (thumbObserver) thumbObserver.disconnect();
    const doc = getPdfDoc?.();
    if (!doc || !grid) return;
    if (typeof IntersectionObserver !== 'function') {
      for (const el of [...grid.children].slice(0, 8)) {
        if (!thumbQueue.includes(el)) thumbQueue.push(el);
      }
      renderNextThumb();
      return;
    }
    const root = $('.rsb-body');
    thumbObserver = new IntersectionObserver(entries => {
      for (const ent of entries) {
        if (!ent.isIntersecting) continue;
        const el = ent.target;
        thumbObserver?.unobserve(el);
        const p = Number(el.dataset.page);
        if (thumbCache.has(p)) {
          const img = el.querySelector('.rsb-thumb-img');
          if (img) { img.src = thumbCache.get(p); img.hidden = false; }
        } else if (!thumbQueue.includes(el)) {
          thumbQueue.push(el);
        }
      }
      if (thumbQueue.length) renderNextThumb();
    }, { root: root || null, rootMargin: '140px' });
    for (const el of grid.children) thumbObserver.observe(el);
  }

  function renderPages() {
    const pane = $('#rsbPages');
    const book = getBook?.();
    if (!pane || !book) return;
    const total = book.numPages || 1;
    const curPage = getCurPage?.() || 1;
    const doneSet = getDoneSet?.(book) || new Set();
    const notePages = new Set([
      ...(book.highlights || []).map(h => h.page),
      ...(book.notes || []).map(n => n.page),
    ]);

    const halfWin = 300;
    const start = total > 600 ? Math.max(1, curPage - halfWin) : 1;
    const end = total > 600 ? Math.min(total, curPage + halfWin) : total;
    const cacheKey = `${book.id}:${start}-${end}:${total}`;

    let grid = pane.querySelector('.rsb-pages-grid');
    if (renderedPagesBookKey !== cacheKey || !grid) {
      renderedPagesBookKey = cacheKey;
      pane.innerHTML = '';
      grid = document.createElement('div');
      grid.className = 'rsb-pages-grid' + (total <= 8 ? ' is-compact' : '');
      const frag = document.createDocumentFragment();
      for (let p = start; p <= end; p++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'rsb-page-tile';
        b.dataset.page = String(p);
        b.innerHTML = `<div class="rsb-thumb-frame"><img class="rsb-thumb-img" alt="" hidden><span class="rsb-thumb-num">${faNum(p)}</span></div><div class="rsb-tile-meta"><b>${faNum(p)}</b><span class="rsb-tile-dots" aria-hidden="true"></span></div>`;
        frag.appendChild(b);
      }
      grid.appendChild(frag);
      grid.addEventListener('click', e => {
        const btn = e.target.closest('.rsb-page-tile[data-page]');
        if (!btn) return;
        const p = Number(btn.dataset.page);
        if (p > 0) {
          onGotoPage?.(p);
          if (!isDesktop()) toggle(false);
        }
      });
      pane.appendChild(grid);
    }

    for (const btn of grid.children) {
      const p = Number(btn.dataset.page);
      const isRead = doneSet.has(p);
      btn.classList.toggle('on', p === curPage);
      btn.classList.toggle('is-read', isRead);
      btn.classList.toggle('has-note', notePages.has(p));
      btn.setAttribute('aria-label', `صفحهٔ ${faNum(p)}${isRead ? ' — خوانده شده' : ''}`);
    }
    observeThumbs(grid);
    grid.querySelector('.rsb-page-tile.on')?.scrollIntoView?.({ block: 'nearest' });
  }

  function renderPane() {
    if (!open) return;
    if (tab === 'toc') loadOutline();
    else if (tab === 'pages') renderPages();
    else if (tab === 'notes') onBuildNotes?.($('#rsbNotesList'), true);
  }

  function setTab(nextTab) {
    tab = ['toc', 'pages', 'notes'].includes(nextTab) ? nextTab : 'toc';
    document.querySelectorAll('.rsb-tab[data-rsb-tab]').forEach(b => {
      const on = b.dataset.rsbTab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    const tocPane = $('#rsbToc');
    const pagesPane = $('#rsbPages');
    const notesPane = $('#rsbNotes');
    if (tocPane) tocPane.hidden = tab !== 'toc';
    if (pagesPane) pagesPane.hidden = tab !== 'pages';
    if (notesPane) notesPane.hidden = tab !== 'notes';
    renderPane();
  }

  function toggle(force, nextTab) {
    const next = typeof force === 'boolean' ? force : !open;
    if (nextTab) tab = nextTab;
    if (next === open && !nextTab) return;
    open = next;
    const aside = $('#readerSidebar');
    const ws = $('#readerWorkspace');
    const btn = $('#sidebarToggle');
    if (aside) aside.hidden = !open;
    if (ws) ws.classList.toggle('has-sidebar', open);
    if (btn) {
      btn.classList.toggle('on', open);
      btn.setAttribute('aria-pressed', String(open));
    }
    if (open) {
      onHidePopovers?.();
      setTab(tab);
    }
    onToggleLayout?.(open);
  }

  function resetBook() {
    outlineCache = null;
    outlineSeq++;
    thumbCache.clear();
    stopThumbs();
    renderedPagesBookKey = '';
    tab = 'pages';
    const toc = $('#rsbToc');
    const pages = $('#rsbPages');
    if (toc) toc.innerHTML = '';
    if (pages) pages.innerHTML = '';
    toggle(false);
  }

  function bindEvents() {
    $('#sidebarToggle')?.addEventListener('click', () => toggle());
    $('#rsbClose')?.addEventListener('click', () => toggle(false));
    $('#rsbNotesExport')?.addEventListener('click', () => onExportNotes?.());
    document.querySelectorAll('.rsb-tab[data-rsb-tab]').forEach(t => {
      t.addEventListener('click', () => setTab(t.dataset.rsbTab));
    });
  }

  return {
    bindEvents,
    toggle,
    setTab,
    refresh: renderPane,
    resetBook,
    isOpen: () => open,
    getTab: () => tab,
  };
}
