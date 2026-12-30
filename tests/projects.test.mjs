/* Tests for Sub-phase 1C: Projects, Sections & Labels data model, migration,
   shallow hierarchy (max depth 2), task assignment and safe backup merge. */
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  starterProjects,
  ensureMigratedProjectsState,
  migrateTasksToProjects,
  buildProjectTree,
  calcProjectProgress,
  mapCatToProjectId,
  normalizeProjectsState,
  mergeProjectsState,
  resolveTaskProjectId,
  archivedProjects,
  sortProjectsFavoritesFirst,
  filterProjectTasks,
} from '../js/projects-data.js';
import {
  resetProjectsCache,
  loadProjectsState,
  createProject,
  updateProject,
  deleteProject,
  createSection,
  deleteSection,
  getSections,
  createLabel,
  getLabels,
  deleteLabel,
  getProjectById,
} from '../js/projects-repo.js';
import { createTask, updateTask } from '../js/taskrepo.js';
import { state } from '../js/state.js';

test('starter migration converts all 6 legacy CATS without overwriting later edits', () => {
  const first = ensureMigratedProjectsState(null, 1000);
  assert.equal(first.changed, true);
  assert.equal(first.state.migratedCats, true);
  assert.equal(first.state.projects.length, 6);
  assert.equal(mapCatToProjectId('study'), 'proj-study');
  assert.equal(mapCatToProjectId('unknown'), null);

  // Removing a starter project after migration must NOT resurrect it
  first.state.projects = first.state.projects.filter(p => p.id !== 'proj-misc');
  const second = ensureMigratedProjectsState(first.state, 2000);
  assert.equal(second.changed, false);
  assert.equal(second.state.projects.length, 5);
});

test('migrateTasksToProjects attaches projectId non-destructively', () => {
  const starters = starterProjects(100);
  const input = [
    { id: 't1', text: 'درس', cat: 'study', done: false },
    { id: 't2', text: 'سفارشی', cat: 'home', projectId: 'proj-study', done: false },
    { id: 't3', text: 'بدون دسته', done: true },
  ];
  const res = migrateTasksToProjects(input, starters);
  assert.equal(res.changed, true);
  assert.equal(res.tasks[0].projectId, 'proj-study');
  assert.equal(res.tasks[0].cat, 'study', 'legacy cat must stay untouched for backups');
  assert.equal(res.tasks[1].projectId, 'proj-study', 'existing projectId must win');
  assert.equal(res.tasks[2].projectId, undefined);
});

test('project hierarchy enforces max depth 2 and drops dangling/self parents', () => {
  const normalized = normalizeProjectsState({
    projects: [
      { id: 'p1', name: 'Root', order: 0 },
      { id: 'p2', name: 'Child', parentId: 'p1', order: 1 },
      { id: 'p3', name: 'Grandchild', parentId: 'p2', order: 2 },
      { id: 'p4', name: 'Self', parentId: 'p4', order: 3 },
      { id: 'p5', name: 'Dangling', parentId: 'missing', order: 4 },
    ],
  });
  const byId = new Map(normalized.projects.map(p => [p.id, p]));
  assert.equal(byId.get('p2').parentId, 'p1');
  assert.equal(byId.get('p3').parentId, 'p1', 'depth-3 flattens to depth-2 under root');
  assert.equal(byId.get('p4').parentId, null);
  assert.equal(byId.get('p5').parentId, null);

  const tree = buildProjectTree(normalized.projects);
  assert.equal(tree.length, 3);
  assert.equal(tree[0].children.length, 2);
});

test('progress calculation counts open and completed tasks by projectId or legacy cat', () => {
  const tasks = [
    { id: '1', text: 'a', projectId: 'proj-study', done: true },
    { id: '2', text: 'b', cat: 'study', done: false },
    { id: '3', text: 'c', projectId: 'proj-study', done: false, deletedAt: 123 },
    { id: '4', text: 'd', cat: 'home', done: false },
  ];
  assert.equal(resolveTaskProjectId(tasks[1]), 'proj-study');
  assert.deepEqual(calcProjectProgress('proj-study', tasks), {
    total: 2, done: 1, open: 1, pct: 50,
  });
});

test('repository CRUD for projects, sections, labels and tasks works cleanly', () => {
  resetProjectsCache();
  localStorage.clear();
  state.tasks = [];

  const st = loadProjectsState();
  assert.ok(st.projects.length >= 6);

  const created = createProject({ name: 'بازطراحی نسخه ۴', color: 'violet', description: 'پروژهٔ تستی' });
  assert.equal(created.ok, true);
  assert.equal(created.record.version, 1);

  const sec = createSection(created.record.id, 'در حال انجام');
  assert.equal(sec.ok, true);
  assert.equal(getSections(created.record.id).length, 1);

  const lbl = createLabel('@فوری', 'rose');
  assert.equal(lbl.ok, true);
  assert.equal(lbl.record.name, 'فوری');
  assert.equal(getLabels().length, 1);

  const t = createTask({
    text: 'پیاده‌سازی پروژه',
    projectId: created.record.id,
    sectionId: sec.record.id,
    labels: [lbl.record.id],
  });
  assert.equal(t.ok, true);
  assert.equal(t.record.projectId, created.record.id);
  assert.equal(t.record.sectionId, sec.record.id);
  assert.deepEqual(t.record.labels, [lbl.record.id]);

  updateTask(t.record.id, { sectionId: null, labels: [lbl.record.id, lbl.record.id] });
  assert.equal(t.record.sectionId, null);
  assert.deepEqual(t.record.labels, [lbl.record.id]);

  const upd = updateProject(created.record.id, { viewMode: 'board', name: 'نسخه ۴' });
  assert.equal(upd.ok, true);
  assert.equal(upd.record.version, 2);
  assert.equal(getProjectById(created.record.id).viewMode, 'board');

  deleteSection(sec.record.id);
  assert.equal(getSections(created.record.id).length, 0);

  deleteLabel(lbl.record.id);
  assert.equal(getLabels().length, 0);

  deleteProject(created.record.id);
  assert.equal(getProjectById(created.record.id), null);
  assert.ok(getProjectById(created.record.id, { includeDeleted: true }).deletedAt > 0);
});

test('mergeProjectsState resolves conflicts by version then updatedAt', () => {
  const local = {
    migratedCats: true,
    projects: [{ id: 'p1', name: 'قدیمی', version: 1, updatedAt: 100 }],
    sections: [],
    labels: [],
  };
  const remote = {
    migratedCats: true,
    projects: [
      { id: 'p1', name: 'جدید', version: 2, updatedAt: 90 },
      { id: 'p2', name: 'از راه دور', version: 1, updatedAt: 120 },
    ],
    sections: [],
    labels: [],
  };
  const merged = mergeProjectsState(local, remote);
  assert.equal(merged.projects.length, 2);
  assert.equal(merged.projects.find(p => p.id === 'p1').name, 'جدید');
});

test('archivedProjects, sortProjectsFavoritesFirst and filterProjectTasks behave predictably', () => {
  const list = [
    { id: 'a', name: 'اول', favorite: false, archived: false, order: 0, createdAt: 1, updatedAt: 10 },
    { id: 'b', name: 'ویژه', favorite: true, archived: false, order: 2, createdAt: 2, updatedAt: 20 },
    { id: 'c', name: 'بایگانی قدیم', favorite: false, archived: true, order: 1, createdAt: 3, updatedAt: 100 },
    { id: 'd', name: 'بایگانی جدید', favorite: false, archived: true, order: 3, createdAt: 4, updatedAt: 200 },
    { id: 'e', name: 'حذف‌شده', favorite: false, archived: true, order: 4, createdAt: 5, updatedAt: 300, deletedAt: 999 },
    { id: 'f', name: 'زیر ۱', parentId: 'b', favorite: false, archived: false, order: 0, createdAt: 6, updatedAt: 6 },
    { id: 'g', name: 'زیر ویژه', parentId: 'b', favorite: true, archived: false, order: 1, createdAt: 7, updatedAt: 7 },
  ];
  const arch = archivedProjects(list);
  assert.deepEqual(arch.map(x => x.id), ['d', 'c']);

  const sorted = sortProjectsFavoritesFirst(buildProjectTree(list));
  assert.deepEqual(sorted.map(x => x.id), ['b', 'a']);
  assert.deepEqual(sorted[0].children.map(x => x.id), ['g', 'f']);

  const tasks = [
    { id: '1', done: false, labels: ['lbl-1'] },
    { id: '2', done: true, labels: ['lbl-1'] },
    { id: '3', done: false, labels: ['lbl-2'] },
    { id: '4', done: false, labels: ['lbl-1'], deletedAt: 123 },
  ];
  assert.deepEqual(filterProjectTasks(tasks, { showDone: true }).map(t => t.id), ['1', '2', '3']);
  assert.deepEqual(filterProjectTasks(tasks, { showDone: false }).map(t => t.id), ['1', '3']);
  assert.deepEqual(filterProjectTasks(tasks, { showDone: true, labelId: 'lbl-1' }).map(t => t.id), ['1', '2']);
  assert.deepEqual(filterProjectTasks(tasks, { showDone: false, labelId: 'lbl-1' }).map(t => t.id), ['1']);
});
