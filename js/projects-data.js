/* ═══ Projects, Sections & Labels — Pure Data Model & Migration ═══
   Zero DOM dependencies — 100% deterministic & Node-testable.
   Upgrades flat legacy categories (`CATS`) into a real Notion × Todoist
   project hierarchy while staying completely backwards-compatible with old
   tasks and backups.

   Hierarchy rule: max 2 levels (parent project -> child project) to keep the
   sidebar scannable and calm. */

import { CATS } from './constants.js';

export const PROJECTS_STORAGE_KEY = 'daftarche-projects-v1';
export const MAX_PROJECT_NAME = 80;
export const MAX_PROJECT_DESC = 280;
export const MAX_SECTION_NAME = 60;
export const MAX_LABEL_NAME = 32;
export const MAX_LABELS_PER_TASK = 12;
export const MAX_PROJECT_DEPTH = 2;

export const PROJECT_VIEW_MODES = Object.freeze(['list', 'board']);

/* Semantic color keys — mapped to CSS tokens in css/projects.css (zero raw hex
   inside component markup). */
export const PROJECT_COLORS = Object.freeze([
  Object.freeze({ key: 'accent', label: 'اصلی' }),
  Object.freeze({ key: 'blue',   label: 'آبی' }),
  Object.freeze({ key: 'violet', label: 'بنفش' }),
  Object.freeze({ key: 'green',  label: 'سبز' }),
  Object.freeze({ key: 'amber',  label: 'کهربایی' }),
  Object.freeze({ key: 'rose',   label: 'گل‌بهی' }),
  Object.freeze({ key: 'slate',  label: 'سربی' }),
]);

const VALID_COLOR_KEYS = new Set(PROJECT_COLORS.map(c => c.key));

const LEGACY_CAT_COLOR = Object.freeze({
  study: 'blue',
  project: 'violet',
  home: 'green',
  shopping: 'amber',
  health: 'rose',
  misc: 'slate',
});

const safeStr = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const safeEpoch = (v, fallback = Date.now()) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};
const safeVer = v => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : 1;
};

export const mapCatToProjectId = cat => {
  const key = typeof cat === 'string' ? cat.trim() : '';
  if (!key) return null;
  if (CATS.some(c => c.key === key)) return `proj-${key}`;
  return null;
};

export const makeId = (prefix = 'id') =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const projectColorVar = key =>
  `var(--proj-c-${VALID_COLOR_KEYS.has(key) ? key : 'accent'})`;

export function normalizeLabelIds(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id.slice(0, 64));
    if (out.length >= MAX_LABELS_PER_TASK) break;
  }
  return out;
}

export function normalizeProject(raw, fallbackOrder = 0) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = safeStr(raw.name, MAX_PROJECT_NAME);
  if (!name) return null;
  const now = Date.now();
  const createdAt = safeEpoch(raw.createdAt, now);
  const del = Number(raw.deletedAt);
  return {
    id: safeStr(raw.id, 64) || makeId('proj'),
    name,
    description: safeStr(raw.description, MAX_PROJECT_DESC),
    color: VALID_COLOR_KEYS.has(raw.color) ? raw.color : 'accent',
    legacyCat: typeof raw.legacyCat === 'string' && raw.legacyCat.trim() ? raw.legacyCat.trim() : null,
    parentId: typeof raw.parentId === 'string' && raw.parentId.trim() ? raw.parentId.trim() : null,
    viewMode: PROJECT_VIEW_MODES.includes(raw.viewMode) ? raw.viewMode : 'list',
    favorite: Boolean(raw.favorite),
    archived: Boolean(raw.archived),
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : fallbackOrder,
    createdAt,
    updatedAt: safeEpoch(raw.updatedAt, createdAt),
    deletedAt: Number.isFinite(del) && del > 0 ? Math.floor(del) : null,
    version: safeVer(raw.version),
  };
}

export function normalizeSection(raw, fallbackOrder = 0) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = safeStr(raw.name, MAX_SECTION_NAME);
  const projectId = safeStr(raw.projectId, 64);
  if (!name || !projectId) return null;
  const now = Date.now();
  const createdAt = safeEpoch(raw.createdAt, now);
  const del = Number(raw.deletedAt);
  return {
    id: safeStr(raw.id, 64) || makeId('sec'),
    projectId,
    name,
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : fallbackOrder,
    createdAt,
    updatedAt: safeEpoch(raw.updatedAt, createdAt),
    deletedAt: Number.isFinite(del) && del > 0 ? Math.floor(del) : null,
    version: safeVer(raw.version),
  };
}

export function normalizeLabel(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = safeStr(raw.name, MAX_LABEL_NAME).replace(/^[@#]+/, '');
  if (!name) return null;
  const now = Date.now();
  const createdAt = safeEpoch(raw.createdAt, now);
  const del = Number(raw.deletedAt);
  return {
    id: safeStr(raw.id, 64) || makeId('lbl'),
    name,
    color: VALID_COLOR_KEYS.has(raw.color) ? raw.color : 'slate',
    createdAt,
    updatedAt: safeEpoch(raw.updatedAt, createdAt),
    deletedAt: Number.isFinite(del) && del > 0 ? Math.floor(del) : null,
    version: safeVer(raw.version),
  };
}

export function starterProjects(now = Date.now()) {
  return CATS.map((cat, idx) => ({
    id: `proj-${cat.key}`,
    name: cat.label,
    description: '',
    color: LEGACY_CAT_COLOR[cat.key] || 'accent',
    legacyCat: cat.key,
    parentId: null,
    viewMode: 'list',
    favorite: idx < 2,
    archived: false,
    order: idx,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  }));
}

export function emptyProjectsState() {
  return {
    schema: 1,
    migratedCats: false,
    projects: [],
    sections: [],
    labels: [],
  };
}

export function normalizeProjectsState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyProjectsState();
  const projects = (Array.isArray(raw.projects) ? raw.projects : [])
    .map((p, i) => normalizeProject(p, i))
    .filter(Boolean);
  const validProjIds = new Set(projects.map(p => p.id));

  /* Enforce shallow hierarchy (max depth 2): a child cannot parent another child,
     and dangling / self parent references are cleared safely. */
  const byId = new Map(projects.map(p => [p.id, p]));
  for (const p of projects) {
    if (!p.parentId) continue;
    if (p.parentId === p.id || !validProjIds.has(p.parentId)) {
      p.parentId = null;
      continue;
    }
    const parent = byId.get(p.parentId);
    if (parent && parent.parentId) p.parentId = parent.parentId;
  }

  const sections = (Array.isArray(raw.sections) ? raw.sections : [])
    .map((s, i) => normalizeSection(s, i))
    .filter(s => s && validProjIds.has(s.projectId));

  const labels = (Array.isArray(raw.labels) ? raw.labels : [])
    .map(normalizeLabel)
    .filter(Boolean);

  return {
    schema: 1,
    migratedCats: Boolean(raw.migratedCats),
    projects,
    sections,
    labels,
  };
}

/**
 * Ensures the 6 legacy CATS exist as starter projects on first migration,
 * without overwriting user edits or resurrecting deleted starter projects.
 */
export function ensureMigratedProjectsState(raw, now = Date.now()) {
  const st = normalizeProjectsState(raw);
  if (st.migratedCats) return { state: st, changed: false };
  const existingIds = new Set(st.projects.map(p => p.id));
  let changed = false;
  for (const starter of starterProjects(now)) {
    if (!existingIds.has(starter.id)) {
      st.projects.push(starter);
      changed = true;
    }
  }
  st.migratedCats = true;
  return { state: st, changed: true };
}

/**
 * Non-destructively attaches `projectId` to tasks that only carry legacy `cat`.
 */
export function migrateTasksToProjects(tasks, projects) {
  if (!Array.isArray(tasks)) return { tasks: [], changed: false };
  const activeIds = new Set(
    (Array.isArray(projects) ? projects : [])
      .filter(p => p && !p.deletedAt)
      .map(p => p.id)
  );
  let changed = false;
  const next = tasks.map(t => {
    if (!t || typeof t !== 'object') return t;
    if (t.projectId) return t;
    const mapped = mapCatToProjectId(t.cat);
    if (mapped && activeIds.has(mapped)) {
      changed = true;
      return { ...t, projectId: mapped };
    }
    return t;
  });
  return { tasks: next, changed };
}

/**
 * Builds an ordered 2-level tree of active (non-deleted, non-archived) projects.
 */
export function buildProjectTree(projects, { includeArchived = false } = {}) {
  const list = (Array.isArray(projects) ? projects : [])
    .filter(p => p && !p.deletedAt && (includeArchived || !p.archived))
    .slice()
    .sort((a, b) => (a.order - b.order) || (a.createdAt - b.createdAt));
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
 * Returns non-deleted archived projects sorted by most recently updated first.
 */
export function archivedProjects(projects) {
  return (Array.isArray(projects) ? projects : [])
    .filter(p => p && !p.deletedAt && p.archived)
    .slice()
    .sort((a, b) => (b.updatedAt - a.updatedAt) || (a.order - b.order));
}

/**
 * Pins favorite projects first while keeping relative order intact at both levels.
 */
export function sortProjectsFavoritesFirst(tree) {
  if (!Array.isArray(tree)) return [];
  const cmp = (a, b) => {
    const favDiff = Number(Boolean(b?.favorite)) - Number(Boolean(a?.favorite));
    if (favDiff !== 0) return favDiff;
    return (a.order - b.order) || (a.createdAt - b.createdAt);
  };
  return tree
    .slice()
    .sort(cmp)
    .map(p => ({
      ...p,
      children: Array.isArray(p.children) ? p.children.slice().sort(cmp) : [],
    }));
}

/**
 * Filters a project's task list by completion visibility and optional labelId.
 */
export function filterProjectTasks(tasks, { showDone = true, labelId = null } = {}) {
  if (!Array.isArray(tasks)) return [];
  return tasks.filter(t => {
    if (!t || t.deletedAt) return false;
    if (!showDone && t.done) return false;
    if (labelId) {
      if (!Array.isArray(t.labels) || !t.labels.includes(labelId)) return false;
    }
    return true;
  });
}

export function resolveTaskProjectId(task) {
  if (!task || typeof task !== 'object') return null;
  if (typeof task.projectId === 'string' && task.projectId.trim()) return task.projectId.trim();
  return mapCatToProjectId(task.cat);
}

export function tasksForProject(projectId, tasks, { includeDone = true } = {}) {
  if (!projectId || !Array.isArray(tasks)) return [];
  return tasks.filter(t => {
    if (!t || t.deletedAt) return false;
    if (!includeDone && t.done) return false;
    return resolveTaskProjectId(t) === projectId;
  });
}

export function calcProjectProgress(projectId, tasks) {
  const all = tasksForProject(projectId, tasks, { includeDone: true });
  const total = all.length;
  const done = all.filter(t => t.done).length;
  const open = total - done;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { total, done, open, pct };
}

/* Conflict-free merge by (version, updatedAt) per record ID for backups */
function mergeRecordList(localList, remoteList, normalizeFn) {
  const map = new Map();
  for (const item of [...(Array.isArray(localList) ? localList : []), ...(Array.isArray(remoteList) ? remoteList : [])]) {
    const rec = normalizeFn(item);
    if (!rec) continue;
    const prev = map.get(rec.id);
    if (!prev) { map.set(rec.id, rec); continue; }
    if (rec.version > prev.version || (rec.version === prev.version && rec.updatedAt >= prev.updatedAt)) {
      map.set(rec.id, rec);
    }
  }
  return [...map.values()];
}

export function mergeProjectsState(localRaw, remoteRaw) {
  const local = normalizeProjectsState(localRaw);
  const remote = normalizeProjectsState(remoteRaw);
  return normalizeProjectsState({
    schema: 1,
    migratedCats: local.migratedCats || remote.migratedCats,
    projects: mergeRecordList(local.projects, remote.projects, normalizeProject),
    sections: mergeRecordList(local.sections, remote.sections, normalizeSection),
    labels: mergeRecordList(local.labels, remote.labels, normalizeLabel),
  });
}
