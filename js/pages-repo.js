/* ═══ Block Pages Repository (Single Source of Truth) ═══
   Persists Notion-style offline pages through js/store.js under
   `daftarche-pages-v1` (included automatically in backups). */

import { readJSON, scheduleSave } from './store.js';
import { notify } from './bus.js';
import {
  PAGES_STORAGE_KEY,
  ensureSeededPagesState,
  normalizePage,
  normalizeBlock,
  buildPageTree,
  findBacklinks,
  makePageId,
} from './pages-data.js';

let cache = null;

function persist() {
  scheduleSave(PAGES_STORAGE_KEY, cache);
  notify();
}

export function loadPagesState() {
  if (cache) return cache;
  const raw = readJSON(PAGES_STORAGE_KEY, null);
  const { state: seeded, changed } = ensureSeededPagesState(raw);
  cache = seeded;
  if (changed) scheduleSave(PAGES_STORAGE_KEY, cache);
  return cache;
}

export function resetPagesCache() {
  cache = null;
}

export const getPages = ({ includeDeleted = false } = {}) =>
  loadPagesState().pages.filter(p => p && (includeDeleted || !p.deletedAt));

export const getPageTree = () =>
  buildPageTree(loadPagesState().pages);

export const getPageById = (id, { includeDeleted = false } = {}) =>
  loadPagesState().pages.find(p => p && p.id === id && (includeDeleted || !p.deletedAt)) || null;

export function getBacklinksForPage(id) {
  const page = getPageById(id);
  if (!page) return [];
  return findBacklinks(page, getPages());
}

export function createPage(data = {}) {
  const st = loadPagesState();
  const now = Date.now();
  const record = normalizePage({
    id: data.id || makePageId('pg'),
    title: data.title || 'صفحهٔ جدید',
    parentId: data.parentId || null,
    projectId: data.projectId || null,
    favorite: Boolean(data.favorite),
    blocks: Array.isArray(data.blocks) && data.blocks.length ? data.blocks : [{ type: 'paragraph', text: '' }],
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  });
  st.pages.unshift(record);
  persist();
  return { ok: true, record };
}

export function updatePage(id, patch = {}) {
  const st = loadPagesState();
  const p = st.pages.find(x => x && x.id === id && !x.deletedAt);
  if (!p) return { ok: false, error: 'صفحه پیدا نشد.' };
  if ('title' in patch && typeof patch.title === 'string') {
    p.title = patch.title.trim().slice(0, 120) || 'صفحهٔ بدون عنوان';
  }
  if ('projectId' in patch) {
    p.projectId = typeof patch.projectId === 'string' && patch.projectId.trim() ? patch.projectId.trim() : null;
  }
  if ('favorite' in patch) p.favorite = Boolean(patch.favorite);
  if ('blocks' in patch && Array.isArray(patch.blocks)) {
    p.blocks = patch.blocks.map(normalizeBlock).filter(Boolean);
    if (p.blocks.length === 0) p.blocks.push(normalizeBlock({ type: 'paragraph', text: '' }));
  }
  p.updatedAt = Date.now();
  p.version = (p.version || 1) + 1;
  persist();
  return { ok: true, record: p };
}

export function deletePage(id) {
  const st = loadPagesState();
  const p = st.pages.find(x => x && x.id === id && !x.deletedAt);
  if (!p) return { ok: false, error: 'صفحه پیدا نشد.' };
  const now = Date.now();
  p.deletedAt = now;
  p.updatedAt = now;
  p.version = (p.version || 1) + 1;
  for (const c of st.pages) {
    if (c && !c.deletedAt && c.parentId === id) {
      c.parentId = null;
      c.updatedAt = now;
      c.version = (c.version || 1) + 1;
    }
  }
  persist();
  return { ok: true, record: p };
}

export function restorePage(id) {
  const st = loadPagesState();
  const p = st.pages.find(x => x && x.id === id);
  if (!p) return { ok: false, error: 'صفحه پیدا نشد.' };
  p.deletedAt = null;
  p.updatedAt = Date.now();
  p.version = (p.version || 1) + 1;
  persist();
  return { ok: true, record: p };
}
