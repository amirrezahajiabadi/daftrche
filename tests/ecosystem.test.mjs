/* Tests for Sub-phase 1F: Ecosystem integration (Project Focus minutes,
   per-project stats breakdown, and Library Highlights -> Notion Page blocks). */
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  projectFocusMinutes,
  projectStatsSummary,
  bookHighlightsToBlocks,
} from '../js/ecosystem.js';

test('projectFocusMinutes sums actualDurationMin across tasks in a project', () => {
  const tasks = [
    { id: 't1', text: 'ریاضی', projectId: 'proj-study', done: false },
    { id: 't2', text: 'زبان', cat: 'study', done: true },
    { id: 't3', text: 'خرید', cat: 'shopping', done: false },
  ];
  const history = [
    { taskId: 't1', actualDurationMin: 25 },
    { taskId: 't2', actualDurationMin: 30 },
    { taskId: 't3', actualDurationMin: 15 },
    { taskId: 'missing', actualDurationMin: 90 },
  ];
  assert.equal(projectFocusMinutes('proj-study', tasks, history), 55);
  assert.equal(projectFocusMinutes('proj-shopping', tasks, history), 15);
  assert.equal(projectFocusMinutes('proj-home', tasks, history), 0);
});

test('projectStatsSummary ranks projects by focus minutes then completion', () => {
  const projects = [
    { id: 'proj-home', name: 'خونه', color: 'green' },
    { id: 'proj-study', name: 'درس', color: 'blue' },
    { id: 'proj-old', name: 'آرشیو', archived: true },
  ];
  const tasks = [
    { id: 't1', projectId: 'proj-study', done: true },
    { id: 't2', projectId: 'proj-study', done: false },
    { id: 't3', projectId: 'proj-home', done: true },
  ];
  const history = [{ taskId: 't1', actualDurationMin: 40 }];
  const summary = projectStatsSummary(projects, tasks, history);
  assert.equal(summary.length, 2);
  assert.equal(summary[0].id, 'proj-study');
  assert.equal(summary[0].focusMin, 40);
  assert.equal(summary[0].pct, 50);
  assert.equal(summary[1].id, 'proj-home');
});

test('bookHighlightsToBlocks converts highlights and notes ordered by page', () => {
  const blocks = bookHighlightsToBlocks({
    title: 'عادت‌های اتمی',
    author: 'جیمز کلیر',
    numPages: 320,
    highlights: [
      { page: 24, text: 'سیستم‌ها از اهداف مهم‌ترند.', note: 'روی فرایند تمرکز کن' },
    ],
    notes: [
      { page: 12, text: 'شروع فصل اول عالی بود' },
    ],
  });
  assert.equal(blocks[0].type, 'callout');
  assert.match(blocks[0].text, /عادت‌های اتمی/);
  assert.equal(blocks[1].type, 'h3');
  assert.match(blocks[1].text, /۱۲/);
  assert.equal(blocks[2].type, 'paragraph');
  assert.equal(blocks[3].type, 'h3');
  assert.match(blocks[3].text, /۲۴/);
  assert.equal(blocks[4].type, 'quote');
  assert.equal(blocks[5].type, 'paragraph');
  assert.equal(blocks[5].text, 'روی فرایند تمرکز کن');
});
