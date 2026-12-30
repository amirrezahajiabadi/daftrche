/* ═══ Todoist-Grade Task Views — Pure Logic ═══
   Zero DOM dependencies — 100% deterministic & Node-testable.
   Powers Inbox, Upcoming (14-day rolling horizon), per-view Display options
   (layout, density, group, sort, filter, showDone), and overdue triage. */

import { dayKey, shiftKey, normalizeFa } from './utils.js';
import { P_LABEL } from './constants.js';
import { resolveTaskProjectId } from './projects-data.js';

export const DISPLAY_OPTS_KEY = 'daftarche-display-opts-v1';

export const DEFAULT_DISPLAY_OPTS = Object.freeze({
  layout: 'list',      // 'list' | 'board'
  density: 'default',  // 'default' | 'compact'
  groupBy: 'none',     // 'none' | 'priority' | 'project' | 'due'
  sortBy: 'manual',    // 'manual' | 'priority' | 'due' | 'duration' | 'created'
  filter: 'all',       // 'all' | 'overdue' | 'nodue' | 'recurring' | 'subtasks'
  showDone: false,
});

export function defaultDisplayOptsFor(view = 'inbox') {
  return view === 'upcoming'
    ? { ...DEFAULT_DISPLAY_OPTS, groupBy: 'due' }
    : { ...DEFAULT_DISPLAY_OPTS, groupBy: 'none' };
}

const VALID_GROUPS = {
  inbox: ['none', 'priority', 'project'],
  upcoming: ['due', 'priority', 'project'],
};
const VALID_FILTERS = {
  inbox: ['all', 'nodue', 'recurring', 'subtasks'],
  upcoming: ['all', 'overdue', 'recurring', 'subtasks'],
};

const PRI_RANK = { high: 3, mid: 2, low: 1 };
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeDisplayOpts(raw, view = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = view ? defaultDisplayOptsFor(view) : DEFAULT_DISPLAY_OPTS;
  const allowedGroups = view && VALID_GROUPS[view] ? VALID_GROUPS[view] : ['none', 'priority', 'project', 'due'];
  const allowedFilters = view && VALID_FILTERS[view] ? VALID_FILTERS[view] : ['all', 'overdue', 'nodue', 'recurring', 'subtasks'];
  return {
    layout: ['list', 'board'].includes(src.layout) ? src.layout : base.layout,
    density: ['default', 'compact'].includes(src.density) ? src.density : base.density,
    groupBy: allowedGroups.includes(src.groupBy) ? src.groupBy : base.groupBy,
    sortBy: ['manual', 'priority', 'due', 'duration', 'created'].includes(src.sortBy) ? src.sortBy : base.sortBy,
    filter: allowedFilters.includes(src.filter) ? src.filter : base.filter,
    showDone: Boolean(src.showDone),
  };
}

/**
 * Separates display preferences for Inbox and Upcoming while safely migrating
 * older flat preference objects without breaking either view.
 */
export function normalizeViewDisplayPrefs(raw) {
  if (raw && typeof raw === 'object' && ('inbox' in raw || 'upcoming' in raw)) {
    return {
      inbox: normalizeDisplayOpts(raw.inbox, 'inbox'),
      upcoming: normalizeDisplayOpts(raw.upcoming, 'upcoming'),
    };
  }
  return {
    inbox: normalizeDisplayOpts(raw, 'inbox'),
    upcoming: normalizeDisplayOpts(raw, 'upcoming'),
  };
}

export function isDefaultDisplayOpts(opts, view = 'inbox') {
  const cur = normalizeDisplayOpts(opts, view);
  const def = defaultDisplayOptsFor(view);
  return cur.layout === def.layout
    && cur.density === def.density
    && cur.groupBy === def.groupBy
    && cur.sortBy === def.sortBy
    && cur.filter === def.filter
    && cur.showDone === def.showDone;
}

export const isInboxTask = t =>
  Boolean(t && !t.deletedAt && !t.done && (!t.dueDate || !DAY_KEY_RE.test(t.dueDate)));

export const isOverdueTask = (t, todayStr = dayKey(new Date())) =>
  Boolean(t && !t.deletedAt && !t.done && t.dueDate && DAY_KEY_RE.test(t.dueDate) && t.dueDate < todayStr);

export const isUpcomingTask = (t, todayStr = dayKey(new Date())) =>
  Boolean(t && !t.deletedAt && !t.done && t.dueDate && DAY_KEY_RE.test(t.dueDate) && t.dueDate >= todayStr);

export function overdueIds(tasks, todayStr = dayKey(new Date())) {
  if (!Array.isArray(tasks)) return [];
  return tasks.filter(t => isOverdueTask(t, todayStr)).map(t => t.id);
}

/**
 * Builds a rolling N-day horizon starting from todayStr.
 * Each bucket carries `{ dateKey, offset, items, count }` for density dots.
 */
export function groupByDay(tasks, todayStr = dayKey(new Date()), days = 14) {
  const active = (Array.isArray(tasks) ? tasks : []).filter(t => t && !t.deletedAt && !t.done && t.dueDate);
  const buckets = [];
  const byDate = new Map();
  for (let i = 0; i < days; i++) {
    const key = i === 0 ? todayStr : shiftKey(todayStr, i);
    const bucket = { dateKey: key, offset: i, items: [], count: 0 };
    buckets.push(bucket);
    byDate.set(key, bucket);
  }
  const later = [];
  for (const t of active) {
    if (byDate.has(t.dueDate)) {
      const b = byDate.get(t.dueDate);
      b.items.push(t);
      b.count++;
    } else if (t.dueDate > buckets[buckets.length - 1].dateKey) {
      later.push(t);
    }
  }
  return { buckets, later };
}

function matchesFilter(t, filter, todayStr) {
  switch (filter) {
    case 'overdue': return isOverdueTask(t, todayStr);
    case 'nodue': return !t.dueDate;
    case 'recurring': return Boolean(t.repeat);
    case 'subtasks': return Array.isArray(t.subtasks) && t.subtasks.length > 0;
    default: return true;
  }
}

function compareTasks(a, b, sortBy) {
  if (sortBy === 'priority') {
    return (PRI_RANK[b.p] || 2) - (PRI_RANK[a.p] || 2);
  }
  if (sortBy === 'due') {
    const ad = a.dueDate || '9999-99-99';
    const bd = b.dueDate || '9999-99-99';
    return ad.localeCompare(bd);
  }
  if (sortBy === 'duration') {
    return (b.durationMin || 0) - (a.durationMin || 0);
  }
  if (sortBy === 'created') {
    return (b.created || 0) - (a.created || 0);
  }
  return 0;
}

export function sortTaskItems(items, sortBy = 'manual') {
  const list = Array.isArray(items) ? items.slice() : [];
  list.sort((a, b) => {
    const doneDiff = Number(Boolean(a.done)) - Number(Boolean(b.done));
    if (doneDiff !== 0) return doneDiff;
    if (sortBy === 'manual') return 0;
    return compareTasks(a, b, sortBy);
  });
  return list;
}

/**
 * Applies Display options (showDone, filter, search, sortBy, groupBy) and
 * returns an ordered list of `{ key, label, items }` groups.
 */
export function applyDisplayOptions(tasks, opts, {
  todayStr = dayKey(new Date()),
  query = '',
  projectNameOf = id => id || 'بدون پروژه',
} = {}) {
  const o = normalizeDisplayOpts(opts);
  const q = normalizeFa(query.trim());

  let list = (Array.isArray(tasks) ? tasks : []).filter(t => {
    if (!t || t.deletedAt) return false;
    if (!o.showDone && t.done) return false;
    if (!matchesFilter(t, o.filter, todayStr)) return false;
    if (q && !normalizeFa(t.text || '').includes(q) && !normalizeFa(t.notes || '').includes(q)) return false;
    return true;
  });

  list = sortTaskItems(list, o.sortBy);

  if (o.groupBy === 'none') {
    return [{ key: 'all', label: 'همهٔ کارها', items: list }];
  }

  if (o.groupBy === 'priority') {
    const order = ['high', 'mid', 'low'];
    return order
      .map(p => ({
        key: `pri-${p}`,
        label: `اولویت ${P_LABEL[p] || p}`,
        items: list.filter(t => (t.p || 'mid') === p),
      }))
      .filter(g => g.items.length > 0 || o.layout === 'board');
  }

  if (o.groupBy === 'project') {
    const map = new Map();
    for (const t of list) {
      const pid = resolveTaskProjectId(t) || '__none__';
      if (!map.has(pid)) {
        map.set(pid, {
          key: `proj-${pid}`,
          label: pid === '__none__' ? 'بدون پروژه' : projectNameOf(pid),
          items: [],
        });
      }
      map.get(pid).items.push(t);
    }
    return [...map.values()];
  }

  if (o.groupBy === 'due') {
    const overdue = [];
    const today = [];
    const tomorrow = [];
    const later = [];
    const none = [];
    const tomorrowStr = shiftKey(todayStr, 1);
    for (const t of list) {
      if (!t.dueDate) none.push(t);
      else if (t.dueDate < todayStr) overdue.push(t);
      else if (t.dueDate === todayStr) today.push(t);
      else if (t.dueDate === tomorrowStr) tomorrow.push(t);
      else later.push(t);
    }
    return [
      { key: 'due-overdue', label: 'عقب‌افتاده', items: overdue },
      { key: 'due-today', label: 'امروز', items: today },
      { key: 'due-tomorrow', label: 'فردا', items: tomorrow },
      { key: 'due-later', label: 'روزهای بعد', items: later },
      { key: 'due-none', label: 'بدون مهلت', items: none },
    ].filter(g => g.items.length > 0 || o.layout === 'board');
  }

  return [{ key: 'all', label: 'همهٔ کارها', items: list }];
}

/**
 * Upcoming view data builder:
 * - Always computes the 14-day rolling horizon buckets (density dots stay truthful)
 * - Fully honors Display options (`filter`, `showDone`, `sortBy`, `groupBy`)
 */
export function buildUpcomingView(tasks, opts, {
  todayStr = dayKey(new Date()),
  days = 14,
  projectNameOf = id => id || 'بدون پروژه',
} = {}) {
  const o = normalizeDisplayOpts(opts, 'upcoming');
  const dated = (Array.isArray(tasks) ? tasks : []).filter(t => t && !t.deletedAt && t.dueDate && DAY_KEY_RE.test(t.dueDate));
  const filtered = dated.filter(t => {
    if (!o.showDone && t.done) return false;
    if (!matchesFilter(t, o.filter, todayStr)) return false;
    return true;
  });

  const sorted = sortTaskItems(filtered, o.sortBy);
  const { buckets: rawBuckets } = groupByDay(
    dated.filter(t => !t.done && t.dueDate >= todayStr),
    todayStr,
    days,
  );
  const buckets = rawBuckets.map(b => ({
    ...b,
    items: sorted.filter(t => t.dueDate === b.dateKey),
  }));
  const lastDay = buckets[buckets.length - 1]?.dateKey || todayStr;
  const later = sorted.filter(t => t.dueDate > lastDay);
  const overdue = sortTaskItems(dated.filter(t => isOverdueTask(t, todayStr)), o.sortBy);

  const nonDayGroups = o.groupBy === 'due'
    ? null
    : applyDisplayOptions(
        o.filter === 'overdue' ? overdue : sorted.filter(t => t.dueDate >= todayStr),
        { ...o, filter: 'all' },
        { todayStr, projectNameOf },
      );

  return { buckets, later, overdue, groups: nonDayGroups };
}
