/* Tests for Sub-phase 1E: Notion-style block pages, markdown shortcuts,
   wiki-link backlinks, .md export, hierarchy depth limit and repo CRUD. */
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePagesState,
  ensureSeededPagesState,
  parseMarkdownShortcut,
  extractWikiLinks,
  findBacklinks,
  pageToMarkdown,
  mergePagesState,
} from '../js/pages-data.js';
import {
  resetPagesCache,
  loadPagesState,
  createPage,
  updatePage,
  deletePage,
  restorePage,
  getPageById,
  getBacklinksForPage,
} from '../js/pages-repo.js';

test('starter page seeds once and never resurrects after deletion', () => {
  const first = ensureSeededPagesState(null, 1000);
  assert.equal(first.changed, true);
  assert.equal(first.state.seeded, true);
  assert.equal(first.state.pages.length, 1);

  first.state.pages = [];
  const second = ensureSeededPagesState(first.state, 2000);
  assert.equal(second.changed, false);
  assert.equal(second.state.pages.length, 0);
});

test('parseMarkdownShortcut recognizes all inline block prefixes', () => {
  assert.deepEqual(parseMarkdownShortcut('# تیتر'), { type: 'h1', text: 'تیتر' });
  assert.deepEqual(parseMarkdownShortcut('## بخش'), { type: 'h2', text: 'بخش' });
  assert.deepEqual(parseMarkdownShortcut('[] خرید'), { type: 'todo', text: 'خرید' });
  assert.deepEqual(parseMarkdownShortcut('- مورد'), { type: 'bullet', text: 'مورد' });
  assert.deepEqual(parseMarkdownShortcut('> نکته'), { type: 'quote', text: 'نکته' });
  assert.deepEqual(parseMarkdownShortcut('---'), { type: 'divider', text: '' });
  assert.equal(parseMarkdownShortcut('متن عادی'), null);
});

test('wiki-links and backlinks connect pages accurately', () => {
  const target = { id: 'p1', title: 'پروژه ۴', blocks: [{ type: 'paragraph', text: 'هدف‌ها' }] };
  const source = { id: 'p2', title: 'ایده‌ها', blocks: [{ type: 'paragraph', text: 'مرتبط با [[پروژه ۴]] و [[کتاب]]' }] };
  assert.deepEqual(extractWikiLinks(source), ['پروژه ۴', 'کتاب']);
  const backs = findBacklinks(target, [target, source]);
  assert.deepEqual(backs.map(p => p.id), ['p2']);
});

test('pageToMarkdown exports clean standard markdown', () => {
  const md = pageToMarkdown({
    title: 'خلاصه',
    blocks: [
      { type: 'h2', text: 'کارها' },
      { type: 'todo', text: 'تست', checked: true },
      { type: 'todo', text: 'انتشار', checked: false },
      { type: 'divider', text: '' },
      { type: 'code', text: 'const x = 1;' },
    ],
  });
  assert.match(md, /^# خلاصه/m);
  assert.match(md, /^## کارها/m);
  assert.match(md, /^- \[x\] تست/m);
  assert.match(md, /^- \[ \] انتشار/m);
  assert.match(md, /---\n```\nconst x = 1;\n```/);
});

test('pages hierarchy enforces max depth 2 and merge resolves by version', () => {
  const norm = normalizePagesState({
    pages: [
      { id: 'r', title: 'Root' },
      { id: 'c', title: 'Child', parentId: 'r' },
      { id: 'g', title: 'Grand', parentId: 'c' },
    ],
  });
  assert.equal(norm.pages.find(p => p.id === 'g').parentId, 'r');

  const merged = mergePagesState(
    { seeded: true, pages: [{ id: 'p1', title: 'قدیم', version: 1, updatedAt: 100 }] },
    { seeded: true, pages: [{ id: 'p1', title: 'جدید', version: 2, updatedAt: 90 }] },
  );
  assert.equal(merged.pages[0].title, 'جدید');
});

test('pages repo supports create, update, backlinks, soft-delete and restore', () => {
  resetPagesCache();
  localStorage.clear();
  loadPagesState();

  const a = createPage({ title: 'الگوریتم‌ها', blocks: [{ type: 'paragraph', text: 'مفاهیم پایه' }] });
  const b = createPage({ title: 'مرور امتحان', blocks: [{ type: 'paragraph', text: 'مرور [[الگوریتم‌ها]]' }] });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.deepEqual(getBacklinksForPage(a.record.id).map(p => p.id), [b.record.id]);

  updatePage(a.record.id, { title: 'الگوریتم‌های پیشرفته' });
  assert.equal(getPageById(a.record.id).version, 2);

  deletePage(b.record.id);
  assert.equal(getPageById(b.record.id), null);
  restorePage(b.record.id);
  assert.ok(getPageById(b.record.id));
});
