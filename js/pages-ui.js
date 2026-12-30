/* ═══ Notion-Style Block Pages Editor UI (Sub-phase 1E) ═══
   Mounts `صفحات و یادداشت‌ها` in #sideRail and #moreSheet, and manages the
   full-canvas calm 720px offline block editor with Slash menu (/), markdown
   shortcuts, checklist-to-task conversion, [[backlinks]] and .md export.

   Security: 100% DOM API / value / textContent — zero innerHTML with user text. */

import { $, faNum } from './utils.js';
import { subscribe } from './bus.js';
import { createTask } from './taskrepo.js';
import { confirmDialog, showNotice } from './dialog.js';
import { isNative, saveAndShareBlob } from './native.js';
import { getProjects } from './projects-repo.js';
import {
  BLOCK_TYPES,
  normalizeBlock,
  parseMarkdownShortcut,
  pageToMarkdown,
  makePageId,
} from './pages-data.js';
import {
  loadPagesState,
  getPageTree,
  getPageById,
  createPage,
  updatePage,
  deletePage,
  restorePage,
  getBacklinksForPage,
} from './pages-repo.js';

let initialized = false;
let activePageId = null;
let slashBlockId = null;
let slashQuery = '';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) node.style.setProperty(sk, sv);
    } else node.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function docSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M8 13h8M8 17h5');
  s.appendChild(p);
  return s;
}

function plusSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('width', '15'); s.setAttribute('height', '15');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2.3'); s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M12 5v14M5 12h14');
  s.appendChild(p);
  return s;
}

function autoResize(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.max(26, ta.scrollHeight) + 'px';
}

/* ── Sidebar & Mobile Sheet Tree ── */
function buildNavBox(suffix) {
  return el('div', { className: 'pg-nav-box', id: `pgNavBox-${suffix}` },
    el('div', { className: 'proj-nav-head' },
      el('span', { className: 'proj-nav-title', text: 'صفحات و یادداشت‌ها' }),
      el('button', {
        type: 'button',
        className: 'proj-add-mini',
        'aria-label': 'صفحهٔ جدید',
        title: 'صفحهٔ جدید',
        onclick: () => {
          window.dispatchEvent(new CustomEvent('close-more-sheet'));
          const res = createPage({ title: 'صفحهٔ جدید' });
          if (res.ok) openPageEditor(res.record.id);
        },
      }, plusSvg()),
    ),
    el('ul', { className: 'proj-nav-list', id: `pgNavList-${suffix}` }),
  );
}

function renderNavList(listEl) {
  if (!listEl) return;
  const tree = getPageTree();
  const frag = document.createDocumentFragment();
  const push = (pg, isChild = false) => {
    const btn = el('button', {
      type: 'button',
      className: `pg-nav-item${isChild ? ' is-child' : ''}${activePageId === pg.id ? ' active' : ''}`,
      'data-page-id': pg.id,
      onclick: () => {
        window.dispatchEvent(new CustomEvent('close-more-sheet'));
        openPageEditor(pg.id);
      },
    },
      docSvg(),
      el('span', { className: 'pg-nav-name', text: pg.title }),
    );
    frag.appendChild(el('li', {}, btn));
  };
  for (const r of tree) {
    push(r, false);
    for (const c of r.children || []) push(c, true);
  }
  listEl.replaceChildren(frag);
}

export function renderPageTrees() {
  renderNavList($('#pgNavList-rail'));
  renderNavList($('#pgNavList-more'));
}

/* ── Full-Canvas Editor ── */
function ensurePanel() {
  let panel = $('#pageEditorPanel');
  if (panel) return panel;
  panel = el('section', {
    className: 'page-editor-panel',
    id: 'pageEditorPanel',
    role: 'region',
    'aria-label': 'ویرایشگر صفحه',
    hidden: true,
  });
  document.body.appendChild(panel);
  return panel;
}

export function openPageEditor(pageId) {
  const page = getPageById(pageId);
  if (!page) return;
  /* Close other workspace overlays cleanly so panels and active states never stack */
  window.dispatchEvent(new CustomEvent('close-workspace-panels', { detail: { except: 'page' } }));

  activePageId = page.id;
  slashBlockId = null;
  slashQuery = '';
  ensurePanel().hidden = false;
  document.body?.classList.add('page-editor-open');
  renderPageTrees();
  renderPageEditor();
  window.dispatchEvent(new CustomEvent('workspace-panel-state'));
}

export function closePageEditor() {
  const panel = $('#pageEditorPanel');
  const hadState = activePageId !== null || document.body?.classList.contains('page-editor-open');
  if ((!panel || panel.hidden) && !hadState) return;
  activePageId = null;
  slashBlockId = null;
  if (panel) panel.hidden = true;
  document.body?.classList.remove('page-editor-open');
  renderPageTrees();
  window.dispatchEvent(new CustomEvent('workspace-panel-state'));
}

function focusBlock(blockId) {
  setTimeout(() => {
    const ta = $('#pageEditorPanel')?.querySelector(`[data-block-id="${blockId}"] .pe-block-input`);
    if (ta) { ta.focus(); autoResize(ta); }
  }, 15);
}

function saveBlocks(page, nextBlocks) {
  updatePage(page.id, { blocks: nextBlocks });
}

function buildSlashMenu(page, blkId, blocks) {
  const q = slashQuery.trim().toLowerCase();
  const matches = BLOCK_TYPES.filter(t => !q || t.label.includes(q) || t.key.includes(q) || t.hint.includes(q));
  const menu = el('div', { className: 'pe-slash-menu', role: 'menu', 'aria-label': 'انتخاب نوع بلوک' });
  if (!matches.length) {
    menu.appendChild(el('span', { style: { fontSize: '12px', color: 'var(--color-text-muted)', padding: '6px' }, text: 'موردی پیدا نشد.' }));
    return menu;
  }
  for (const t of matches) {
    menu.appendChild(el('button', {
      type: 'button',
      className: 'pe-slash-item',
      role: 'menuitem',
      onclick: () => {
        const next = blocks.map(b => b.id === blkId
          ? normalizeBlock({ ...b, type: t.key, text: b.text.replace(/^\/[^\s]*\s?/, '') })
          : b);
        slashBlockId = null;
        slashQuery = '';
        saveBlocks(page, next);
        renderPageEditor();
        if (t.key !== 'divider') focusBlock(blkId);
      },
    },
      el('strong', { text: t.label }),
      el('span', { text: t.shortcut ? `${t.hint} (${t.shortcut.trim()})` : t.hint }),
    ));
  }
  return menu;
}

export function renderPageEditor() {
  const panel = $('#pageEditorPanel');
  if (!panel || panel.hidden || !activePageId) return;
  const page = getPageById(activePageId);
  if (!page) { closePageEditor(); return; }

  const inner = el('div', { className: 'pe-inner' });

  /* Top bar */
  const projects = getProjects();
  const projSel = el('select', {
    className: 'pe-proj-sel',
    'aria-label': 'اتصال به پروژه',
    onchange: () => {
      updatePage(page.id, { projectId: projSel.value || null });
      showNotice(projSel.value ? 'صفحه به پروژه متصل شد.' : 'اتصال به پروژه برداشته شد.');
    },
  },
    el('option', { value: '', text: 'صفحهٔ شخصی' }),
    ...projects.map(p => el('option', { value: p.id, text: `پروژه: ${p.name}` })),
  );
  projSel.value = page.projectId && projects.some(p => p.id === page.projectId) ? page.projectId : '';

  inner.appendChild(el('div', { className: 'pe-top' },
    el('button', { type: 'button', className: 'proj-hub-back', text: '→ بازگشت', onclick: closePageEditor }),
    el('div', { className: 'pe-top-actions' },
      projSel,
      el('button', {
        type: 'button',
        className: 'ui-chip-soft',
        style: { minHeight: '34px', fontSize: '12px', paddingInline: '10px' },
        text: 'خروجی .md',
        onclick: async () => {
          const md = pageToMarkdown(page);
          const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
          const safeName = (page.title || 'note').replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '-').slice(0, 40) || 'note';
          if (isNative()) {
            await saveAndShareBlob(blob, `${safeName}.md`, { title: page.title });
          } else {
            const url = URL.createObjectURL(blob);
            const a = el('a', { href: url, download: `${safeName}.md` });
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
          }
          showNotice('فایل Markdown آماده شد.');
        },
      }),
      el('button', {
        type: 'button',
        className: 'ui-pill-dashed',
        style: { minHeight: '34px', fontSize: '12px', paddingInline: '10px' },
        text: 'حذف',
        onclick: async () => {
          const ok = await confirmDialog({
            title: 'حذف صفحه',
            message: `صفحهٔ «${page.title}» حذف شود؟`,
            confirmLabel: 'حذف',
          });
          if (!ok) return;
          const id = page.id;
          deletePage(id);
          closePageEditor();
          showNotice('صفحه حذف شد.', { actionLabel: 'برگردون', onAction: () => { restorePage(id); openPageEditor(id); } });
        },
      }),
    ),
  ));

  /* Page Title */
  const titleIn = el('input', {
    className: 'pe-title',
    type: 'text',
    maxlength: '120',
    placeholder: 'عنوان صفحه…',
    'aria-label': 'عنوان صفحه',
    oninput: () => {
      updatePage(page.id, { title: titleIn.value });
      renderPageTrees();
    },
  });
  titleIn.value = page.title;
  inner.appendChild(titleIn);

  /* Blocks */
  const blocksWrap = el('div', { className: 'pe-blocks' });
  const blocks = page.blocks || [];
  let numCounter = 1;

  blocks.forEach((blk, idx) => {
    if (blk.type !== 'number') numCounter = 1;
    const row = el('div', {
      className: `pe-block${blk.checked ? ' is-checked' : ''}`,
      'data-type': blk.type,
      'data-block-id': blk.id,
    });

    if (blk.type === 'divider') {
      row.appendChild(el('hr', { className: 'pe-divider' }));
    } else {
      if (blk.type === 'todo') {
        const cb = el('input', {
          type: 'checkbox',
          className: 'pe-todo-cb',
          'aria-label': 'تیک چک‌لیست',
          onchange: () => {
            const next = blocks.map(b => b.id === blk.id ? { ...b, checked: cb.checked } : b);
            saveBlocks(page, next);
            renderPageEditor();
          },
        });
        cb.checked = Boolean(blk.checked);
        row.appendChild(el('span', { className: 'pe-marker' }, cb));
      } else if (blk.type === 'bullet') {
        row.appendChild(el('span', { className: 'pe-marker', 'aria-hidden': 'true', text: '•' }));
      } else if (blk.type === 'number') {
        row.appendChild(el('span', { className: 'pe-marker', 'aria-hidden': 'true', text: `${faNum(numCounter++)}.` }));
      }

      const ta = el('textarea', {
        className: 'pe-block-input',
        rows: '1',
        dir: blk.type === 'code' ? 'ltr' : (blk.dir === 'auto' ? 'rtl' : blk.dir),
        placeholder: idx === 0 ? 'شروع کن به نوشتن… یا / را بزن' : 'بنویس یا / را بزن',
        oninput: () => {
          autoResize(ta);
          const val = ta.value;
          /* Markdown prefix auto-convert */
          if (blk.type === 'paragraph') {
            const sc = parseMarkdownShortcut(val);
            if (sc) {
              const next = blocks.map(b => b.id === blk.id ? normalizeBlock({ ...b, type: sc.type, text: sc.text }) : b);
              saveBlocks(page, next);
              renderPageEditor();
              if (sc.type !== 'divider') focusBlock(blk.id);
              return;
            }
          }
          /* Slash menu trigger */
          if (val.startsWith('/')) {
            slashBlockId = blk.id;
            slashQuery = val.slice(1).split(/\s/)[0] || '';
            const next = blocks.map(b => b.id === blk.id ? { ...b, text: val } : b);
            saveBlocks(page, next);
            const oldMenu = blocksWrap.querySelector('.pe-slash-menu');
            const newMenu = buildSlashMenu(page, blk.id, next);
            if (oldMenu) oldMenu.replaceWith(newMenu);
            else row.after(newMenu);
            return;
          }
          if (slashBlockId === blk.id) {
            slashBlockId = null;
            slashQuery = '';
            blocksWrap.querySelector('.pe-slash-menu')?.remove();
          }
          const next = blocks.map(b => b.id === blk.id ? { ...b, text: val } : b);
          saveBlocks(page, next);
        },
        onkeydown: e => {
          if (e.key === 'Enter' && !e.shiftKey && blk.type !== 'code') {
            e.preventDefault();
            const newBlk = normalizeBlock({
              id: makePageId('blk'),
              type: ['todo', 'bullet', 'number'].includes(blk.type) ? blk.type : 'paragraph',
              text: '',
            });
            const next = [...blocks.slice(0, idx + 1), newBlk, ...blocks.slice(idx + 1)];
            saveBlocks(page, next);
            renderPageEditor();
            focusBlock(newBlk.id);
          } else if (e.key === 'Backspace' && !ta.value && blocks.length > 1) {
            e.preventDefault();
            const prevId = blocks[Math.max(0, idx - 1)].id;
            const next = blocks.filter(b => b.id !== blk.id);
            saveBlocks(page, next);
            renderPageEditor();
            focusBlock(prevId);
          }
        },
      });
      ta.value = blk.text || '';
      row.appendChild(ta);
      requestAnimationFrame(() => autoResize(ta));
    }

    /* Progressive-disclosure block tools */
    const tools = el('div', { className: 'pe-blk-tools' },
      blk.type === 'todo' && blk.text.trim()
        ? el('button', {
            type: 'button',
            className: 'pe-tool-btn is-task',
            title: 'تبدیل به کار واقعی',
            text: '← کار',
            onclick: () => {
              createTask({ text: blk.text.trim(), projectId: page.projectId || null });
              showNotice('به کارها اضافه شد.');
            },
          })
        : null,
      blk.type !== 'divider' && blk.type !== 'code'
        ? el('button', {
            type: 'button',
            className: 'pe-tool-btn',
            title: 'تغییر جهت متن',
            text: blk.dir === 'ltr' ? 'چپ' : blk.dir === 'rtl' ? 'راست' : 'خودکار',
            onclick: () => {
              const order = ['auto', 'rtl', 'ltr'];
              const nextDir = order[(order.indexOf(blk.dir || 'auto') + 1) % order.length];
              saveBlocks(page, blocks.map(b => b.id === blk.id ? { ...b, dir: nextDir } : b));
              renderPageEditor();
            },
          })
        : null,
      idx > 0
        ? el('button', {
            type: 'button', className: 'pe-tool-btn', title: 'بالا', text: '↑',
            onclick: () => {
              const next = blocks.slice();
              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
              saveBlocks(page, next); renderPageEditor();
            },
          })
        : null,
      idx < blocks.length - 1
        ? el('button', {
            type: 'button', className: 'pe-tool-btn', title: 'پایین', text: '↓',
            onclick: () => {
              const next = blocks.slice();
              [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
              saveBlocks(page, next); renderPageEditor();
            },
          })
        : null,
      blocks.length > 1
        ? el('button', {
            type: 'button', className: 'pe-tool-btn is-del', title: 'حذف بلوک', text: '×',
            onclick: () => { saveBlocks(page, blocks.filter(b => b.id !== blk.id)); renderPageEditor(); },
          })
        : null,
    );
    row.appendChild(tools);
    blocksWrap.appendChild(row);
    if (slashBlockId === blk.id) blocksWrap.appendChild(buildSlashMenu(page, blk.id, blocks));
  });
  inner.appendChild(blocksWrap);

  /* Quick Add Block Buttons */
  inner.appendChild(el('div', { className: 'pe-add-row' },
    el('button', {
      type: 'button', className: 'ui-pill-dashed', style: { minHeight: '34px', fontSize: '12px' }, text: '+ متن',
      onclick: () => {
        const b = normalizeBlock({ id: makePageId('blk'), type: 'paragraph', text: '' });
        saveBlocks(page, [...blocks, b]); renderPageEditor(); focusBlock(b.id);
      },
    }),
    el('button', {
      type: 'button', className: 'ui-chip-soft', style: { minHeight: '34px', fontSize: '12px' }, text: '+ چک‌لیست',
      onclick: () => {
        const b = normalizeBlock({ id: makePageId('blk'), type: 'todo', text: '' });
        saveBlocks(page, [...blocks, b]); renderPageEditor(); focusBlock(b.id);
      },
    }),
    el('button', {
      type: 'button', className: 'ui-chip-soft', style: { minHeight: '34px', fontSize: '12px' }, text: '+ تیتر',
      onclick: () => {
        const b = normalizeBlock({ id: makePageId('blk'), type: 'h2', text: '' });
        saveBlocks(page, [...blocks, b]); renderPageEditor(); focusBlock(b.id);
      },
    }),
  ));

  /* Backlinks (pages referencing [[this page]]) */
  const backs = getBacklinksForPage(page.id);
  if (backs.length > 0) {
    inner.appendChild(el('div', { className: 'pe-backlinks' },
      el('span', { className: 'pe-backlinks-title', text: `صفحات مرتبط (${faNum(backs.length)})` }),
      el('div', { className: 'pe-backlink-list' },
        ...backs.map(bp => el('button', {
          type: 'button',
          className: 'ui-chip-soft',
          style: { minHeight: '32px', fontSize: '12px' },
          text: bp.title,
          onclick: () => openPageEditor(bp.id),
        })),
      ),
    ));
  }

  panel.replaceChildren(inner);
}

export function initPagesUI() {
  if (initialized) return;
  initialized = true;
  loadPagesState();

  const railMore = $('#sideRailMoreBox');
  if (railMore && !$('#pgNavBox-rail')) {
    railMore.parentNode.insertBefore(buildNavBox('rail'), railMore);
  }
  const moreList = $('#moreList');
  if (moreList && !$('#pgNavBox-more')) {
    moreList.appendChild(buildNavBox('more'));
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (slashBlockId) { slashBlockId = null; slashQuery = ''; renderPageEditor(); }
      else if (!$('#pageEditorPanel')?.hidden) closePageEditor();
    }
  });

  window.addEventListener('close-workspace-panels', e => {
    if (e.detail?.except !== 'page') closePageEditor();
  });
  window.addEventListener('navigate', () => closePageEditor());
  renderPageTrees();
  subscribe(() => {
    renderPageTrees();
  });
}
