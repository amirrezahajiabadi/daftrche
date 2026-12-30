/* Tests for Sub-phase 1D: Inbox, Upcoming 14-day horizon, Display options,
   overdue triage and task.notes persistence. */
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDisplayOpts,
  normalizeViewDisplayPrefs,
  isDefaultDisplayOpts,
  isInboxTask,
  isOverdueTask,
  isUpcomingTask,
  overdueIds,
  groupByDay,
  applyDisplayOptions,
  buildUpcomingView,
  sortTaskItems,
} from '../js/taskviews-data.js';
import { createTask, updateTask } from '../js/taskrepo.js';
import { state } from '../js/state.js';

const TODAY = '2026-12-28';

test('smart view predicates partition inbox, overdue and upcoming accurately', () => {
  const tasks = [
    { id: '1', text: 'inbox', done: false, dueDate: null },
    { id: '2', text: 'late', done: false, dueDate: '2026-12-27' },
    { id: '3', text: 'today', done: false, dueDate: '2026-12-28' },
    { id: '4', text: 'future', done: false, dueDate: '2027-01-03' },
    { id: '5', text: 'done', done: true, dueDate: null },
    { id: '6', text: 'deleted', done: false, dueDate: '2026-12-27', deletedAt: 10 },
  ];
  assert.deepEqual(tasks.filter(isInboxTask).map(t => t.id), ['1']);
  assert.deepEqual(overdueIds(tasks, TODAY), ['2']);
  assert.equal(isOverdueTask(tasks[1], TODAY), true);
  assert.deepEqual(tasks.filter(t => isUpcomingTask(t, TODAY)).map(t => t.id), ['3', '4']);
});

test('groupByDay builds a 14-day horizon with counts and separates later tasks', () => {
  const tasks = [
    { id: 'a', text: 'today 1', done: false, dueDate: '2026-12-28' },
    { id: 'b', text: 'today 2', done: false, dueDate: '2026-12-28' },
    { id: 'c', text: 'day 3', done: false, dueDate: '2026-12-30' },
    { id: 'd', text: 'later', done: false, dueDate: '2027-02-01' },
  ];
  const { buckets, later } = groupByDay(tasks, TODAY, 14);
  assert.equal(buckets.length, 14);
  assert.equal(buckets[0].count, 2);
  assert.equal(buckets[2].count, 1);
  assert.deepEqual(later.map(t => t.id), ['d']);
});

test('applyDisplayOptions filters, sorts and groups deterministically', () => {
  const tasks = [
    { id: '1', text: 'low', p: 'low', cat: 'home', dueDate: '2026-12-28', durationMin: 10, done: false },
    { id: '2', text: 'high', p: 'high', cat: 'study', dueDate: '2026-12-27', durationMin: 45, done: false },
    { id: '3', text: 'done high', p: 'high', cat: 'study', dueDate: null, done: true },
  ];
  const opts = normalizeDisplayOpts({ sortBy: 'priority', groupBy: 'priority', showDone: false });
  const groups = applyDisplayOptions(tasks, opts, { todayStr: TODAY });
  assert.equal(groups.length, 2);
  assert.equal(groups[0].key, 'pri-high');
  assert.deepEqual(groups[0].items.map(t => t.id), ['2']);

  const lateGroups = applyDisplayOptions(tasks, { filter: 'overdue' }, { todayStr: TODAY });
  assert.deepEqual(lateGroups[0].items.map(t => t.id), ['2']);

  const byProj = applyDisplayOptions(tasks, { groupBy: 'project', showDone: true }, {
    todayStr: TODAY,
    projectNameOf: id => (id === 'proj-study' ? 'درس' : 'خانه'),
  });
  assert.equal(byProj.length, 2);
});

test('task.notes is preserved on create and update through taskrepo', () => {
  state.tasks = [];
  const res = createTask({ text: 'یادداشت‌دار', notes: 'توضیح اولیه' });
  assert.equal(res.ok, true);
  assert.equal(res.record.notes, 'توضیح اولیه');
  updateTask(res.record.id, { notes: 'ویرایش‌شده' });
  assert.equal(res.record.notes, 'ویرایش‌شده');
});

test('normalizeViewDisplayPrefs isolates inbox and upcoming options safely', () => {
  const migrated = normalizeViewDisplayPrefs({ filter: 'nodue', groupBy: 'due', sortBy: 'priority', showDone: true });
  assert.equal(migrated.inbox.filter, 'nodue');
  assert.equal(migrated.inbox.groupBy, 'none', 'due grouping is invalid for inbox');
  assert.equal(migrated.upcoming.filter, 'all', 'nodue filter must not bleed into upcoming');
  assert.equal(migrated.upcoming.groupBy, 'due');
  assert.equal(migrated.upcoming.sortBy, 'priority');
  assert.equal(isDefaultDisplayOpts(migrated.inbox, 'inbox'), false);
  assert.equal(isDefaultDisplayOpts({ layout: 'list', density: 'default', groupBy: 'due', sortBy: 'manual', filter: 'all', showDone: false }, 'upcoming'), true);
});

test('buildUpcomingView honors filter, sortBy, showDone and groupBy while keeping horizon counts truthful', () => {
  const tasks = [
    { id: 'o1', text: 'late', p: 'high', dueDate: '2026-12-27', done: false, repeat: 'daily' },
    { id: 't1', text: 'today low', p: 'low', dueDate: '2026-12-28', durationMin: 15, done: false },
    { id: 't2', text: 'today high', p: 'high', dueDate: '2026-12-28', durationMin: 60, done: false, repeat: 'weekly' },
    { id: 't3', text: 'today done', p: 'mid', dueDate: '2026-12-28', done: true },
    { id: 'f1', text: 'later', p: 'mid', dueDate: '2027-02-01', done: false },
  ];
  const def = buildUpcomingView(tasks, { groupBy: 'due', showDone: false }, { todayStr: TODAY });
  assert.equal(def.buckets[0].count, 2);
  assert.equal(def.overdue.length, 1);
  assert.equal(def.later.length, 1);
  assert.equal(def.groups, null);

  const rec = buildUpcomingView(tasks, { filter: 'recurring', showDone: true, sortBy: 'priority' }, { todayStr: TODAY });
  assert.equal(rec.buckets[0].count, 2, 'horizon dots always reflect all active tasks');
  assert.deepEqual(rec.buckets[0].items.map(t => t.id), ['t2']);

  const byPri = buildUpcomingView(tasks, { groupBy: 'priority', sortBy: 'duration' }, { todayStr: TODAY });
  assert.ok(Array.isArray(byPri.groups));
  assert.equal(byPri.groups[0].key, 'pri-high');
  assert.deepEqual(byPri.groups[0].items.map(t => t.id), ['t2']);

  assert.deepEqual(sortTaskItems(tasks.slice(1, 4), 'priority').map(t => t.id), ['t2', 't1', 't3']);
});
