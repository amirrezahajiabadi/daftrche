/* ═══ Ecosystem Integration — Pure Logic (Sub-phase 1F) ═══
   Zero DOM dependencies — 100% deterministic & Node-testable.
   Connects Projects, Tasks, Focus History, Library Highlights, and Block Pages. */

import { faNum } from './utils.js';
import { resolveTaskProjectId, calcProjectProgress } from './projects-data.js';
import { normalizeBlock, makePageId } from './pages-data.js';

/**
 * Total focus minutes accumulated across all tasks belonging to `projectId`.
 */
export function projectFocusMinutes(projectId, tasks, history) {
  if (!projectId || !Array.isArray(tasks) || !Array.isArray(history)) return 0;
  const taskIds = new Set(
    tasks
      .filter(t => t && !t.deletedAt && resolveTaskProjectId(t) === projectId)
      .map(t => t.id)
  );
  if (taskIds.size === 0) return 0;
  let total = 0;
  for (const h of history) {
    if (!h || !h.taskId || !taskIds.has(h.taskId)) continue;
    const min = Number(h.actualDurationMin);
    if (Number.isFinite(min) && min > 0) total += Math.round(min);
  }
  return total;
}

/**
 * Returns per-project progress + focus minutes summary sorted by activity.
 */
export function projectStatsSummary(projects, tasks, history) {
  const list = (Array.isArray(projects) ? projects : []).filter(p => p && !p.deletedAt && !p.archived);
  return list
    .map(p => {
      const prog = calcProjectProgress(p.id, tasks);
      const focusMin = projectFocusMinutes(p.id, tasks, history);
      return {
        id: p.id,
        name: p.name,
        color: p.color || 'accent',
        ...prog,
        focusMin,
      };
    })
    .sort((a, b) => (b.focusMin - a.focusMin) || (b.done - a.done) || (b.open - a.open));
}

/**
 * Converts a library book's highlights & notes into Notion-style block objects.
 */
export function bookHighlightsToBlocks(book) {
  if (!book || typeof book !== 'object') return [];
  const highlights = Array.isArray(book.highlights) ? book.highlights : [];
  const notes = Array.isArray(book.notes) ? book.notes : [];

  const items = [];
  for (const h of highlights) {
    if (!h || typeof h !== 'object') continue;
    const txt = String(h.text || h.quote || '').trim();
    if (!txt) continue;
    items.push({ kind: 'highlight', page: Number(h.page) || 0, text: txt, note: String(h.note || '').trim() });
  }
  for (const n of notes) {
    if (!n || typeof n !== 'object') continue;
    const txt = String(n.text || n.body || '').trim();
    if (!txt) continue;
    items.push({ kind: 'note', page: Number(n.page) || 0, text: txt, note: '' });
  }

  items.sort((a, b) => a.page - b.page);

  const metaParts = [];
  if (book.author) metaParts.push(`نویسنده: ${book.author}`);
  if (book.numPages) metaParts.push(`${faNum(book.numPages)} صفحه`);
  metaParts.push(`${faNum(items.length)} یادداشت و هایلایت`);

  const blocks = [
    normalizeBlock({
      id: makePageId('blk'),
      type: 'callout',
      text: `خلاصهٔ «${book.title || 'کتاب'}» — ${metaParts.join(' · ')}`,
    }),
  ];

  if (items.length === 0) {
    blocks.push(normalizeBlock({
      id: makePageId('blk'),
      type: 'paragraph',
      text: 'هنوز هایلایت یا یادداشتی برای این کتاب ثبت نشده.',
    }));
    return blocks;
  }

  let lastPage = -1;
  for (const item of items) {
    if (item.page > 0 && item.page !== lastPage) {
      lastPage = item.page;
      blocks.push(normalizeBlock({
        id: makePageId('blk'),
        type: 'h3',
        text: `صفحهٔ ${faNum(item.page)}`,
      }));
    }
    blocks.push(normalizeBlock({
      id: makePageId('blk'),
      type: item.kind === 'highlight' ? 'quote' : 'paragraph',
      text: item.text,
    }));
    if (item.note) {
      blocks.push(normalizeBlock({
        id: makePageId('blk'),
        type: 'paragraph',
        text: item.note,
      }));
    }
  }
  return blocks;
}
