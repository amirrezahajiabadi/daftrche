/* ═══ Projects Repository (Single Source of Truth) ═══
   Persists projects, sections and labels through js/store.js under
   `daftarche-projects-v1` (included automatically in backups). */

import { readJSON, scheduleSave } from './store.js';
import { notify } from './bus.js';
import { state } from './state.js';
import { saveTasks } from './store.js';
import {
  PROJECTS_STORAGE_KEY,
  ensureMigratedProjectsState,
  migrateTasksToProjects,
  normalizeProject,
  normalizeSection,
  normalizeLabel,
  buildProjectTree,
  makeId,
} from './projects-data.js';

let cache = null;

function persist() {
  scheduleSave(PROJECTS_STORAGE_KEY, cache);
  notify();
}

export function loadProjectsState({ migrateTasks = true } = {}) {
  if (cache) return cache;
  const raw = readJSON(PROJECTS_STORAGE_KEY, null);
  const { state: migrated, changed } = ensureMigratedProjectsState(raw);
  cache = migrated;
  if (changed) scheduleSave(PROJECTS_STORAGE_KEY, cache);
  if (migrateTasks && Array.isArray(state.tasks)) {
    const res = migrateTasksToProjects(state.tasks, cache.projects);
    if (res.changed) {
      state.tasks = res.tasks;
      saveTasks(state.tasks);
    }
  }
  return cache;
}

export function resetProjectsCache() {
  cache = null;
}

export const getProjects = ({ includeDeleted = false, includeArchived = false } = {}) =>
  loadProjectsState().projects.filter(p => p && (includeDeleted || !p.deletedAt) && (includeArchived || !p.archived));

export const getProjectTree = (opts = {}) =>
  buildProjectTree(loadProjectsState().projects, opts);

export const getProjectById = (id, { includeDeleted = false } = {}) =>
  loadProjectsState().projects.find(p => p && p.id === id && (includeDeleted || !p.deletedAt)) || null;

export function createProject(data = {}) {
  const st = loadProjectsState();
  const now = Date.now();
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name) return { ok: false, error: 'نام پروژه نمی‌تونه خالی باشه.' };

  let parentId = typeof data.parentId === 'string' && data.parentId.trim() ? data.parentId.trim() : null;
  if (parentId) {
    const parent = st.projects.find(p => p && !p.deletedAt && p.id === parentId);
    if (!parent) parentId = null;
    else if (parent.parentId) parentId = parent.parentId; // enforce max depth 2
  }

  const record = normalizeProject({
    id: data.id || makeId('proj'),
    name,
    description: data.description || '',
    color: data.color || 'accent',
    legacyCat: null,
    parentId,
    viewMode: data.viewMode || 'list',
    favorite: Boolean(data.favorite),
    archived: false,
    order: st.projects.filter(p => !p.deletedAt).length,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  });
  if (!record) return { ok: false, error: 'اطلاعات پروژه معتبر نیست.' };
  st.projects.push(record);
  persist();
  return { ok: true, record };
}

export function updateProject(id, patch = {}) {
  const st = loadProjectsState();
  const p = st.projects.find(x => x && x.id === id);
  if (!p) return { ok: false, error: 'پروژه پیدا نشد.' };

  if ('name' in patch && typeof patch.name === 'string') {
    const name = patch.name.trim();
    if (!name) return { ok: false, error: 'نام پروژه نمی‌تونه خالی باشه.' };
    p.name = name.slice(0, 80);
  }
  if ('description' in patch && typeof patch.description === 'string') {
    p.description = patch.description.trim().slice(0, 280);
  }
  if ('color' in patch && typeof patch.color === 'string') {
    p.color = patch.color;
  }
  if ('viewMode' in patch && ['list', 'board'].includes(patch.viewMode)) {
    p.viewMode = patch.viewMode;
  }
  if ('favorite' in patch) p.favorite = Boolean(patch.favorite);
  if ('archived' in patch) p.archived = Boolean(patch.archived);
  if ('parentId' in patch) {
    const nextParent = typeof patch.parentId === 'string' && patch.parentId.trim() ? patch.parentId.trim() : null;
    if (!nextParent || nextParent === p.id) p.parentId = null;
    else {
      const parent = st.projects.find(x => x && !x.deletedAt && x.id === nextParent);
      p.parentId = parent ? (parent.parentId || parent.id) : null;
    }
  }
  p.updatedAt = Date.now();
  p.version = (p.version || 1) + 1;
  persist();
  return { ok: true, record: p };
}

export function deleteProject(id) {
  const st = loadProjectsState();
  const p = st.projects.find(x => x && x.id === id && !x.deletedAt);
  if (!p) return { ok: false, error: 'پروژه پیدا نشد.' };
  const now = Date.now();
  p.deletedAt = now;
  p.updatedAt = now;
  p.version = (p.version || 1) + 1;
  /* Detach children safely so none are orphaned */
  for (const child of st.projects) {
    if (child && !child.deletedAt && child.parentId === id) {
      child.parentId = null;
      child.updatedAt = now;
      child.version = (child.version || 1) + 1;
    }
  }
  persist();
  return { ok: true, record: p };
}

export const getSections = projectId =>
  loadProjectsState().sections
    .filter(s => s && !s.deletedAt && s.projectId === projectId)
    .slice()
    .sort((a, b) => (a.order - b.order) || (a.createdAt - b.createdAt));

export function createSection(projectId, name) {
  const st = loadProjectsState();
  if (!getProjectById(projectId)) return { ok: false, error: 'پروژه پیدا نشد.' };
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!clean) return { ok: false, error: 'نام بخش نمی‌تونه خالی باشه.' };
  const now = Date.now();
  const record = normalizeSection({
    id: makeId('sec'),
    projectId,
    name: clean,
    order: getSections(projectId).length,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  });
  if (!record) return { ok: false, error: 'اطلاعات بخش معتبر نیست.' };
  st.sections.push(record);
  persist();
  return { ok: true, record };
}

export function updateSection(id, patch = {}) {
  const st = loadProjectsState();
  const s = st.sections.find(x => x && x.id === id && !x.deletedAt);
  if (!s) return { ok: false, error: 'بخش پیدا نشد.' };
  if ('name' in patch && typeof patch.name === 'string' && patch.name.trim()) {
    s.name = patch.name.trim().slice(0, 60);
  }
  if ('order' in patch && Number.isFinite(Number(patch.order))) {
    s.order = Number(patch.order);
  }
  s.updatedAt = Date.now();
  s.version = (s.version || 1) + 1;
  persist();
  return { ok: true, record: s };
}

export function deleteSection(id) {
  const st = loadProjectsState();
  const s = st.sections.find(x => x && x.id === id && !x.deletedAt);
  if (!s) return { ok: false, error: 'بخش پیدا نشد.' };
  const now = Date.now();
  s.deletedAt = now;
  s.updatedAt = now;
  s.version = (s.version || 1) + 1;
  persist();
  return { ok: true, record: s };
}

export const getLabels = () =>
  loadProjectsState().labels.filter(l => l && !l.deletedAt);

export function createLabel(name, color = 'slate') {
  const st = loadProjectsState();
  const clean = typeof name === 'string' ? name.trim().replace(/^[@#]+/, '') : '';
  if (!clean) return { ok: false, error: 'نام برچسب نمی‌تونه خالی باشه.' };
  const dup = st.labels.find(l => l && !l.deletedAt && l.name === clean);
  if (dup) return { ok: true, record: dup };
  const now = Date.now();
  const record = normalizeLabel({
    id: makeId('lbl'),
    name: clean,
    color,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    version: 1,
  });
  st.labels.push(record);
  persist();
  return { ok: true, record };
}

export function deleteLabel(id) {
  const st = loadProjectsState();
  const l = st.labels.find(x => x && x.id === id && !x.deletedAt);
  if (!l) return { ok: false, error: 'برچسب پیدا نشد.' };
  const now = Date.now();
  l.deletedAt = now;
  l.updatedAt = now;
  l.version = (l.version || 1) + 1;
  persist();
  return { ok: true, record: l };
}
