/* ═══ Notion-Style Block Pages — Pure Data Model (Sub-phase 1E) ═══
   Zero DOM dependencies — 100% deterministic & Node-testable.
   Supports lightweight offline block pages (max 2-level hierarchy),
   slash-command block types, markdown prefix shortcuts, [[wiki-links]],
   backlink lookup, clean .md export, and versioned backup merging. */

export const PAGES_STORAGE_KEY = 'daftarche-pages-v1';
export const MAX_PAGE_TITLE = 120;
export const MAX_BLOCK_TEXT = 4000;
export const MAX_BLOCKS_PER_PAGE = 300;

export const BLOCK_TYPES = Object.freeze([
  Object.freeze({ key: 'paragraph', label: 'متن ساده',     hint: 'پاراگراف معمولی',           shortcut: '' }),
  Object.freeze({ key: 'h1',        label: 'تیتر ۱',       hint: 'عنوان بزرگ بخش',            shortcut: '# ' }),
  Object.freeze({ key: 'h2',        label: 'تیتر ۲',       hint: 'زیرتیتر واضح',              shortcut: '## ' }),
  Object.freeze({ key: 'h3',        label: 'تیتر ۳',       hint: 'تیتر کوچک',                 shortcut: '### ' }),
  Object.freeze({ key: 'todo',      label: 'چک‌لیست',      hint: 'آیتم تیک‌خور / تبدیل به کار', shortcut: '[] ' }),
  Object.freeze({ key: 'bullet',    label: 'فهرست نقطه‌ای', hint: 'آیتم بولت‌دار',             shortcut: '- ' }),
  Object.freeze({ key: 'number',    label: 'فهرست شماره‌دار', hint: 'آیتم عددی',               shortcut: '1. ' }),
  Object.freeze({ key: 'quote',     label: 'نقل‌قول',      hint: 'جمله یا یادداشت برجسته',    shortcut: '> ' }),
  Object.freeze({ key: 'callout',   label: 'باکس نکته',    hint: 'نکتهٔ کلیدی با پس‌زمینه',   shortcut: '! ' }),
  Object.freeze({ key: 'code',      label: 'کد',           hint: 'متن تک‌عرض چپ‌چین',         shortcut: '```' }),
  Object.freeze({ key: 'divider',   label: 'خط جداکننده',  hint: 'جداکنندهٔ خط‌چین دفترچه',   shortcut: '---' }),
]);

const VALID_TYPES = new Set(BLOCK_TYPES.map(b => b.key));
const VALID_DIRS = new Set(['auto', 'rtl', 'ltr']);

const safeStr = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const safeTrim = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const safeEpoch = (v, fallback = Date.now()) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};
const safeVer = v => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : 1;
};

export const makePageId = (prefix = 'pg') =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function normalizeBlock(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = VALID_TYPES.has(raw.type) ? raw.type : 'paragraph';
  const dir = VALID_DIRS.has(raw.dir) ? raw.dir : (type === 'code' ? 'ltr' : 'auto');
  return {
    id: safeTrim(raw.id, 64) || makePageId('blk'),
    type,
    text: type === 'divider' ? '' : safeStr(raw.text, MAX_BLOCK_TEXT),
    checked: type === 'todo' ? Boolean(raw.checked) : false,
    dir,
  };
}

export function normalizePage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const now = Date.now();
  const createdAt = safeEpoch(raw.createdAt, now);
  const del = Number(raw.deletedAt);
  const blocks = (Array.isArray(raw.blocks) ? raw.blocks : [])
    .slice(0, MAX_BLOCKS_PER_PAGE)
    .map(normalizeBlock)
    .filter(Boolean);
  if (blocks.length === 0) {
    blocks.push(normalizeBlock({ type: 'paragraph', text: '' }));
  }
  return {
    id: safeTrim(raw.id, 64) || makePageId('pg'),
    title: safeTrim(raw.title, MAX_PAGE_TITLE) || 'صفحهٔ بدون عنوان',
    parentId: typeof raw.parentId === 'string' && raw.parentId.trim() ? raw.parentId.trim() : null,
    projectId: typeof raw.projectId === 'string' && raw.projectId.trim() ? raw.projectId.trim() : null,
    favorite: Boolean(raw.favorite),
    blocks,
    createdAt,
    updatedAt: safeEpoch(raw.updatedAt, createdAt),
    deletedAt: Number.isFinite(del) && del > 0 ? Math.floor(del) : null,
    version: safeVer(raw.version),
  };
}

export function starterPage(now = Date.now()) {
  return normalizePage({
    id: 'pg-welcome',
    title: 'راهنمای سریع صفحات',
    favorite: true,
    createdAt: now,
    updatedAt: now,
    version: 1,
    blocks: [
      { id: 'blk-w1', type: 'callout', text: 'این فضای یادداشت آفلاین توئه! با تایپ / منوی بلوک‌ها باز می‌شه و هر چک‌لیست رو می‌تونی مستقیم به یک کار تبدیل کنی.' },
      { id: 'blk-w2', type: 'h2', text: 'میانبرهای سریع' },
      { id: 'blk-w3', type: 'bullet', text: 'ابتدای خط بنویس # یا ## برای تیتر، - برای فهرست، [] برای چک‌لیست و > برای نقل‌قول.' },
      { id: 'blk-w4', type: 'todo', text: 'یک صفحهٔ تازه برای پروژه یا یادداشت‌های درسی‌ات بساز', checked: false },
      { id: 'blk-w5', type: 'divider' },
      { id: 'blk-w6', type: 'paragraph', text: 'برای اتصال صفحات به هم بنویس [[نام صفحه]] تا در پایین صفحهٔ مقصد لینک برگشتی نمایش داده بشه.' },
    ],
  });
}

export function emptyPagesState() {
  return { schema: 1, seeded: false, pages: [] };
}

export function normalizePagesState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyPagesState();
  const pages = (Array.isArray(raw.pages) ? raw.pages : [])
    .map(normalizePage)
    .filter(Boolean);
  const byId = new Map(pages.map(p => [p.id, p]));
  /* Enforce shallow hierarchy (max 2 levels) */
  for (const p of pages) {
    if (!p.parentId) continue;
    if (p.parentId === p.id || !byId.has(p.parentId)) { p.parentId = null; continue; }
    const parent = byId.get(p.parentId);
    if (parent && parent.parentId) p.parentId = parent.parentId;
  }
  return { schema: 1, seeded: Boolean(raw.seeded), pages };
}

export function ensureSeededPagesState(raw, now = Date.now()) {
  const st = normalizePagesState(raw);
  if (st.seeded) return { state: st, changed: false };
  if (st.pages.length === 0) st.pages.push(starterPage(now));
  st.seeded = true;
  return { state: st, changed: true };
}

export function buildPageTree(pages) {
  const list = (Array.isArray(pages) ? pages : [])
    .filter(p => p && !p.deletedAt)
    .slice()
    .sort((a, b) => (Number(b.favorite) - Number(a.favorite)) || (b.updatedAt - a.updatedAt));
  const ids = new Set(list.map(p => p.id));
  const childrenMap = new Map();
  const roots = [];
  for (const p of list) {
    if (p.parentId && ids.has(p.parentId) && p.parentId !== p.id) {
      if (!childrenMap.has(p.parentId)) childrenMap.set(p.parentId, []);
      childrenMap.get(p.parentId).push(p);
    } else {
      roots.push(p);
    }
  }
  return roots.map(p => ({ ...p, children: childrenMap.get(p.id) || [] }));
}

/**
 * Detects a markdown block shortcut typed at the start of a paragraph.
 * Returns `{ type, text }` or `null`.
 */
export function parseMarkdownShortcut(rawText) {
  if (typeof rawText !== 'string') return null;
  if (rawText === '---') return { type: 'divider', text: '' };
  if (rawText === '```') return { type: 'code', text: '' };
  const rules = [
    ['### ', 'h3'],
    ['## ', 'h2'],
    ['# ', 'h1'],
    ['[] ', 'todo'],
    ['[ ] ', 'todo'],
    ['- ', 'bullet'],
    ['* ', 'bullet'],
    ['1. ', 'number'],
    ['> ', 'quote'],
    ['! ', 'callout'],
  ];
  for (const [prefix, type] of rules) {
    if (rawText.startsWith(prefix)) {
      return { type, text: rawText.slice(prefix.length) };
    }
  }
  return null;
}

const WIKI_LINK_RE = /\[\[([^\[\]]{1,120})\]\]/g;

export function extractWikiLinks(page) {
  if (!page || !Array.isArray(page.blocks)) return [];
  const found = new Set();
  for (const blk of page.blocks) {
    if (!blk || typeof blk.text !== 'string') continue;
    WIKI_LINK_RE.lastIndex = 0;
    let m;
    while ((m = WIKI_LINK_RE.exec(blk.text))) {
      const target = m[1].trim();
      if (target) found.add(target);
    }
  }
  return [...found];
}

export function findBacklinks(targetPage, allPages) {
  if (!targetPage || !Array.isArray(allPages)) return [];
  const needle = String(targetPage.title || '').trim().toLowerCase();
  if (!needle) return [];
  return allPages.filter(p => {
    if (!p || p.deletedAt || p.id === targetPage.id) return false;
    return extractWikiLinks(p).some(link => link.toLowerCase() === needle);
  });
}

export function pageToMarkdown(page) {
  if (!page) return '';
  const lines = [`# ${page.title || 'صفحهٔ بدون عنوان'}`, ''];
  let numIdx = 1;
  for (const blk of (page.blocks || [])) {
    if (!blk) continue;
    if (blk.type !== 'number') numIdx = 1;
    switch (blk.type) {
      case 'h1': lines.push(`# ${blk.text}`); break;
      case 'h2': lines.push(`## ${blk.text}`); break;
      case 'h3': lines.push(`### ${blk.text}`); break;
      case 'todo': lines.push(`- [${blk.checked ? 'x' : ' '}] ${blk.text}`); break;
      case 'bullet': lines.push(`- ${blk.text}`); break;
      case 'number': lines.push(`${numIdx++}. ${blk.text}`); break;
      case 'quote': lines.push(`> ${blk.text}`); break;
      case 'callout': lines.push(`> **نکته:** ${blk.text}`); break;
      case 'code': lines.push('```', blk.text, '```'); break;
      case 'divider': lines.push('---'); break;
      default: lines.push(blk.text); break;
    }
  }
  return lines.join('\n').trim() + '\n';
}

export function mergePagesState(localRaw, remoteRaw) {
  const local = normalizePagesState(localRaw);
  const remote = normalizePagesState(remoteRaw);
  const map = new Map();
  for (const item of [...local.pages, ...remote.pages]) {
    const p = normalizePage(item);
    if (!p) continue;
    const prev = map.get(p.id);
    if (!prev || p.version > prev.version || (p.version === prev.version && p.updatedAt >= prev.updatedAt)) {
      map.set(p.id, p);
    }
  }
  return normalizePagesState({
    schema: 1,
    seeded: local.seeded || remote.seeded,
    pages: [...map.values()],
  });
}
