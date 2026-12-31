/* ═══ Shared App State (Singleton) ═══ */

import { loadTasks, loadName, loadHistory, loadMoods, loadPomo, loadJournal, loadStudy } from './store.js';
import { dayKey, dueKeyFromOffset, parseDurationMin, parseTimeRange } from './utils.js';
import { normalizeRepeat } from './task-recurrence.js';
import { normalizeSubtaskTree } from './subtask-tree.js';

const defaultTasks = () => [
  { id: 'a1', text: 'نسخهٔ جدید دفتَرچه را بازبینی کن', done: false, p: 'high', cat: 'project', dueDate: dayKey(new Date()), durationMin: null },
  { id: 'a2', text: 'چای تازه دم کن', done: true, p: 'low', cat: 'home', doneAt: Date.now(), durationMin: null },
  { id: 'a3', text: 'برای امتحان هفتهٔ بعد برنامه بریز', done: false, p: 'mid', cat: 'study', dueDate: dueKeyFromOffset(1), durationMin: null, timeFrom: 16 * 60, timeTo: 18 * 60 },
];

/* ═══ Migration: make every task safe with the extended model ═══
   Old tasks (without durationMin / completedAt) keep all of their data;
   only missing optional fields get safe defaults. Nothing is deleted. */
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeTask(t) {
  if (!t || typeof t !== 'object') return null;
  const task = { ...t };
  if (!task.id) task.id = Date.now() + '' + Math.random().toString(16).slice(2);
  task.durationMin = parseDurationMin(task.durationMin);
  // Migrate the old deadline field (due) to dueDate without losing data
  if (!task.dueDate && task.due) task.dueDate = task.due;
  delete task.due;
  task.dueDate = task.dueDate && DAY_KEY_RE.test(task.dueDate) ? task.dueDate : null;
  /* The optional span of the day this task is planned for («۱۴:۰۰ تا ۱۶:۰۰»).
     It is a plan, not an alarm: nothing schedules itself from it. Kept as two
     minutes-past-midnight numbers, validated as a pair — an old task, or a
     half-written one, comes back with no span rather than with half of one. */
  const span = parseTimeRange(task.timeFrom, task.timeTo);
  task.timeFrom = span ? span.from : null;
  task.timeTo = span ? span.to : null;
  if (!task.created) task.created = Date.now();
  task.doneAt = task.done ? (task.doneAt || Date.now()) : null;

  /* Metadata envelope (Sprint 1.2):
     updatedAt - epoch ms, client clock, written on mutation only
     version   - positive integer >= 1, incremented on every mutation (alias rev)
     deletedAt - epoch ms when soft-deleted (tombstone), null for active tasks */
  const up = Number(task.updatedAt);
  task.updatedAt = Number.isFinite(up) && up > 0 ? up : (task.doneAt || task.created || Date.now());

  const v = Number(task.version ?? task.rev);
  task.version = Number.isInteger(v) && v >= 1 ? v : 1;
  task.rev = task.version;

  const del = Number(task.deletedAt);
  task.deletedAt = Number.isFinite(del) && del > 0 ? del : null;

  /* Notification fields (optional, safe defaults for old data):
     notify         — per-task switch, user controlled
     notifiedStatus — dedupe marker so a task is never nagged repeatedly:
                      'none' | 'soon' (due today) | 'overdue' (past due) */
  task.notify = typeof task.notify === 'boolean' ? task.notify : false;
  if (!['none', 'soon', 'overdue'].includes(task.notifiedStatus)) task.notifiedStatus = 'none';

  task.subtasks = normalizeSubtaskTree(task.subtasks);
  task.kind = task.kind === 'goal' ? 'goal' : 'task';
  task.autoComplete = typeof task.autoComplete === 'boolean'
    ? task.autoComplete
    : (task.kind === 'goal');
  task.repeat = normalizeRepeat(task.repeat);
  task.courseId = typeof task.courseId === 'string' && task.courseId.trim() ? task.courseId.trim() : null;
  task.projectId = typeof task.projectId === 'string' && task.projectId.trim() ? task.projectId.trim() : null;
  task.sectionId = typeof task.sectionId === 'string' && task.sectionId.trim() ? task.sectionId.trim() : null;
  task.notes = typeof task.notes === 'string' ? task.notes.slice(0, 2000) : '';
  task.labels = Array.isArray(task.labels)
    ? [...new Set(task.labels.filter(l => typeof l === 'string' && l.trim()).map(l => l.trim().slice(0, 64)))].slice(0, 12)
    : [];
  return task;
}

/* The first-run seed goes through the same normalizer as stored tasks: it used
   to be handed over as written, which made the three starter tasks the only
   tasks in the app without a `created` stamp — invisible until the stats page
   asked when they were written down, and then it read as a list where nothing
   had ever been added. */
const normalizeTasks = list =>
  Array.isArray(list) ? list.map(normalizeTask).filter(Boolean) : defaultTasks().map(normalizeTask).filter(Boolean);

export const state = {
  tasks: normalizeTasks(loadTasks()),
  filter: 'all',
  noDue: false,
  goalsOnly: false,
  catFilter: 'all',
  query: '',
  selPri: 'mid',
  selCat: 'misc',
  selDue: 'none',
  selDur: null, // estimated duration (minutes) for the next task
  selKind: 'task', // 'task' | 'goal'
  userName: loadName(),
  history: loadHistory(),
  moods: loadMoods(),
  journal: loadJournal(),
  study: loadStudy(),
  pomoMin: loadPomo(),
  session: null, // active focus session (restored in initFocusPage from storage)
};

export const getTask = (id, { includeDeleted = false } = {}) =>
  state.tasks.find(t => t && t.id === id && (includeDeleted || !t.deletedAt));
