/* ═══ Hierarchical Subtask / Goal Tree Unit Tests ═══
   Covers Phase 1 deliverables:
     · 2-level normalization, depth clamping, legacy backward compatibility
     · Leaf-weighted progress, duration rollup, next actionable step
     · Top-down and bottom-up completion cascades
     · Auto-complete parent task via taskrepo.updateTask (one-shot, no spurious re-fire)
     · Multi-line bulk syllabus parser (numbered + indented sub-lessons)
     · Reorder (move up/down) at level 1 and level 2
     · Recurring goal spawn resets both levels */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_GOAL_LESSONS,
  MAX_CHILD_SUBTASKS,
  normalizeSubtaskTree,
  isGoalTask,
  calcTreeProgress,
  calcLessonChildProgress,
  addTreeNode,
  toggleTreeNode,
  updateTreeNode,
  removeTreeNode,
  moveTreeNode,
  parseBulkSyllabus,
  flattenTreeLeaves,
  collectTreeSearchText,
  shouldAutoCompleteParent,
} from '../js/subtask-tree.js';
import { state, normalizeTask } from '../js/state.js';
import { resetPending } from '../js/store.js';
import { createTask, updateTask } from '../js/taskrepo.js';

class FakeStorage {
  constructor() { this.map = new Map(); }
  get length() { return this.map.size; }
  key(i) { return Array.from(this.map.keys())[i] ?? null; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(String(k), String(v)); }
  removeItem(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

function resetEnv() {
  resetPending();
  globalThis.localStorage = new FakeStorage();
  state.tasks = [];
}

test('normalizeSubtaskTree preserves legacy tasks and clamps depth to 2 levels', () => {
  const legacy = normalizeSubtaskTree([
    { id: 'l1', text: 'مرور واژه‌ها', done: true },
    { id: 'l2', text: '   ', done: false },
  ]);
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].id, 'l1');
  assert.equal(legacy[0].done, true);
  assert.deepEqual(legacy[0].children, []);

  // 3rd level children are dropped (strict max depth = 2)
  const deep = normalizeSubtaskTree([
    {
      id: 'top',
      text: 'فصل ۱',
      p: 'high',
      durationMin: 40,
      children: [
        {
          id: 'ch1',
          text: 'درس ۱.۱',
          durationMin: 15,
          children: [{ id: 'grandchild', text: 'نباید باشد' }],
        },
      ],
    },
  ]);
  assert.equal(deep[0].p, 'high');
  assert.equal(deep[0].children.length, 1);
  assert.equal('children' in deep[0].children[0], false);

  // Caps at MAX_GOAL_LESSONS and MAX_CHILD_SUBTASKS
  const manyLessons = Array.from({ length: MAX_GOAL_LESSONS + 5 }, (_, i) => ({ id: `t-${i}`, text: `درس ${i}` }));
  assert.equal(normalizeSubtaskTree(manyLessons).length, MAX_GOAL_LESSONS);

  const manyChildren = Array.from({ length: MAX_CHILD_SUBTASKS + 5 }, (_, i) => ({ id: `c-${i}`, text: `زیر ${i}` }));
  assert.equal(normalizeSubtaskTree([{ id: 'p', text: 'مادر', children: manyChildren }])[0].children.length, MAX_CHILD_SUBTASKS);
});

test('calcTreeProgress computes leaf-weighted progress, remaining time and nextStep', () => {
  const tree = [
    {
      id: 'l1',
      text: 'مقدمات',
      done: false,
      durationMin: 60,
      children: [
        { id: 'c1', text: 'ویدیوی اول', done: true, durationMin: 10 },
        { id: 'c2', text: 'تمرین اول', done: false, durationMin: 20 },
      ],
    },
    {
      id: 'l2',
      text: 'جمع‌بندی',
      done: false,
      p: 'high',
      durationMin: 30,
      children: [],
    },
  ];
  const p = calcTreeProgress(tree);
  assert.equal(p.total, 3);
  assert.equal(p.done, 1);
  assert.equal(p.pct, 33);
  assert.equal(p.totalMin, 60); // 10+20 from children + 30 from l2
  assert.equal(p.remainingMin, 50); // 20 from c2 + 30 from l2
  assert.equal(p.nextStep.id, 'c2');
  assert.equal(p.nextStep.parentText, 'مقدمات');

  assert.deepEqual(calcLessonChildProgress(tree[0]), { done: 1, total: 2, pct: 50 });
});

test('toggleTreeNode cascades top-down and bottom-up accurately', () => {
  let tree = addTreeNode([], { id: 'l1', text: 'فصل ۱', children: [{ id: 'c1', text: 'درس ۱' }, { id: 'c2', text: 'درس ۲' }] });
  // Bottom-up: completing first child leaves parent open
  tree = toggleTreeNode(tree, 'c1', { now: 1000 });
  assert.equal(tree[0].done, false);
  // Bottom-up: completing last child marks parent done
  tree = toggleTreeNode(tree, 'c2', { now: 2000 });
  assert.equal(tree[0].done, true);
  // Reopening one child reopens parent
  tree = toggleTreeNode(tree, 'c1', { now: 3000 });
  assert.equal(tree[0].done, false);
  // Top-down: checking parent marks all children done
  tree = toggleTreeNode(tree, 'l1', { forcedDone: true, now: 4000 });
  assert.equal(tree[0].done, true);
  assert.equal(tree[0].children.every(c => c.done), true);
  // Adding unchecked child reopens parent
  tree = addTreeNode(tree, { id: 'c3', text: 'درس ۳' }, { parentId: 'l1' });
  assert.equal(tree[0].done, false);
  // Removing unchecked child re-closes parent
  tree = removeTreeNode(tree, 'c3');
  assert.equal(tree[0].done, true);
});

test('updateTreeNode and moveTreeNode work immutably at both levels', () => {
  let tree = addTreeNode([], { id: 'a', text: 'الف' });
  tree = addTreeNode(tree, { id: 'b', text: 'ب' });
  tree = addTreeNode(tree, { id: 'a1', text: 'الف-۱' }, { parentId: 'a' });
  tree = addTreeNode(tree, { id: 'a2', text: 'الف-۲' }, { parentId: 'a' });

  tree = updateTreeNode(tree, 'a1', { p: 'high', durationMin: 25, dueDate: '2026-10-01', notes: 'نکته مهم' });
  assert.equal(tree[0].children[0].p, 'high');
  assert.equal(tree[0].children[0].durationMin, 25);
  assert.equal(tree[0].children[0].dueDate, '2026-10-01');
  assert.equal(tree[0].children[0].notes, 'نکته مهم');

  tree = moveTreeNode(tree, 'b', 'up');
  assert.deepEqual(tree.map(l => l.id), ['b', 'a']);

  tree = moveTreeNode(tree, 'a2', 'up');
  assert.deepEqual(tree[1].children.map(c => c.id), ['a2', 'a1']);
});

test('parseBulkSyllabus groups indented and bulleted lines under preceding lesson', () => {
  const input = [
    '1. گرامر پایه',
    '  - حال ساده',
    '- حال استمراری',
    '2) مهارت شنیداری',
    '↳ پادکست شماره ۱',
  ].join('\n');
  const parsed = parseBulkSyllabus(input);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].text, 'گرامر پایه');
  assert.deepEqual(parsed[0].children.map(c => c.text), ['حال ساده', 'حال استمراری']);
  assert.equal(parsed[1].text, 'مهارت شنیداری');
  assert.deepEqual(parsed[1].children.map(c => c.text), ['پادکست شماره ۱']);
});

test('TaskRepo auto-completes goal when last lesson is checked and resets nested recurring goal', () => {
  resetEnv();
  const created = createTask({
    id: 'goal-1',
    text: 'دوره زبان انگلیسی',
    kind: 'goal',
    repeat: 'weekly',
    subtasks: [
      { id: 'l1', text: 'درس ۱', done: false, children: [{ id: 'c1', text: 'ویدیو', done: false }] },
      { id: 'l2', text: 'درس ۲', done: false },
    ],
  });
  assert.equal(created.ok, true);
  assert.equal(isGoalTask(created.record), true);
  assert.equal(created.record.autoComplete, true);

  // Check first leaf -> parent stays open
  let res = updateTask('goal-1', { subtasks: toggleTreeNode(created.record.subtasks, 'c1') });
  assert.equal(res.record.done, false);
  assert.equal(res.autoCompletedParent, undefined);

  // Check last leaf -> parent auto-completes and spawns reset weekly copy
  res = updateTask('goal-1', { subtasks: toggleTreeNode(res.record.subtasks, 'l2') });
  assert.equal(res.record.done, true);
  assert.equal(res.autoCompletedParent, true);
  assert.ok(res.spawnedTask);
  assert.equal(res.spawnedTask.kind, 'goal');
  assert.equal(res.spawnedTask.subtasks[0].done, false);
  assert.equal(res.spawnedTask.subtasks[0].children[0].done, false);
  assert.equal(res.spawnedTask.subtasks[1].done, false);

  // Plain legacy task normalization defaults
  const plain = normalizeTask({ id: 'old', text: 'کار عادی', done: false });
  assert.equal(plain.kind, 'task');
  assert.equal(plain.autoComplete, false);
  assert.equal(shouldAutoCompleteParent(plain, [], [{ id: 'x', text: 'x', done: true }]), false);

  // Flatten and search helpers
  assert.equal(flattenTreeLeaves(created.record).length, 2);
  assert.match(collectTreeSearchText(created.record.subtasks), /ویدیو/);
});
