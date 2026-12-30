/* ═══ Task Row Chips & Date/Time Label Helpers ═══
   Extracted from js/tasks.js for modularity; re-exported from js/tasks.js
   so existing callers keep their exact import paths. */

import { state } from './state.js';
import { loadStudy } from './store.js';
import { normalizeStudyData, courseColorCss } from './study-logic.js';
import { faNum, startOfToday, formatDuration, formatClock, esc } from './utils.js';
import { REPEAT_LABELS, calcSubtaskProgress } from './task-recurrence.js';

export function refreshDurChip(li, task) {
  const btn = li.querySelector('.dur-chip');
  if (!btn) return;
  if (!task.durationMin) {
    btn.className = 'dur-chip none';
    btn.textContent = '+ زمان';
    btn.title = 'افزودن زمان تقریبی';
    return;
  }
  const label = formatDuration(task.durationMin);
  btn.className = 'dur-chip';
  btn.textContent = label;
  btn.title = `زمان تقریبی: ${label} — کلیک برای تغییر`;
}

export function dueLabel(key, formatDate) {
  if (!key) return null;
  const d = new Date(key + 'T00:00:00');
  const diff = Math.round((d - startOfToday()) / 864e5);
  const date = formatDate(d);
  if (diff < 0) return { cls: 'late', text: 'گذشته از مهلت', date };
  if (diff === 0) return { cls: 'today', text: 'امروز', date };
  if (diff === 1) return { cls: 'soon', text: 'فردا', date };
  if (diff === 2) return { cls: 'soon', text: 'پس‌فردا', date };
  if (diff <= 7) return { cls: 'soon', text: `${faNum(diff)} روز دیگه`, date };
  return { cls: 'far', text: date, date, ltr: true };
}

export function refreshDueChip(li, task, formatDate) {
  const btn = li.querySelector('.due-chip');
  if (!btn) return;
  if (!task.dueDate) { btn.className = 'due-chip none'; btn.innerHTML = '+ مهلت'; btn.title = 'افزودن مهلت'; return; }
  const dl = dueLabel(task.dueDate, formatDate);
  const doneLate = task.done && dl.cls === 'late';
  btn.className = `due-chip ${doneLate ? 'far' : dl.cls}`;
  btn.innerHTML = doneLate || dl.ltr ? `<span dir="ltr">${doneLate ? dl.date : dl.text}</span>` : dl.text;
  btn.title = `مهلت — ${dl.date} — کلیک برای تغییر`;
}

export function timeRangeLabel(task) {
  const from = formatClock(task && task.timeFrom);
  const to = formatClock(task && task.timeTo);
  return from && to ? `${from} تا ${to}` : null;
}

const REPEAT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 014-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 01-4 4H3"/></svg>';
const SUBTASK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>';

export function repeatChipHtml(task) {
  if (!task || !task.repeat || !REPEAT_LABELS[task.repeat]) return '';
  return `<span class="repeat-chip" title="تکرار ${esc(REPEAT_LABELS[task.repeat])}">${REPEAT_ICON}<span>${esc(REPEAT_LABELS[task.repeat])}</span></span>`;
}

export function courseChipHtml(task) {
  if (!task || !task.courseId) return '';
  const data = normalizeStudyData(state.study && typeof state.study === 'object' ? state.study : loadStudy());
  const course = data.courses.find(c => c && !c.deletedAt && c.id === task.courseId);
  if (!course) return '';
  return `<span class="course-chip" style="--course-c:${courseColorCss(course.colorToken)}" title="درس مرتبط: ${esc(course.name)}">${esc(course.name)}</span>`;
}

export function subtaskChipHtml(task) {
  const subs = Array.isArray(task?.subtasks) ? task.subtasks : [];
  if (!subs.length) return '';
  const { done, total } = calcSubtaskProgress(subs);
  const allDone = done === total && total > 0;
  return `<button type="button" class="sub-chip${allDone ? ' all-done' : ''}" aria-expanded="false" title="مشاهده زیرکارها">${SUBTASK_ICON}<span>${faNum(done)}/${faNum(total)}</span></button>`;
}

export function subtaskListHtml(task, expanded = false) {
  const subs = Array.isArray(task?.subtasks) ? task.subtasks : [];
  if (!subs.length) return '';
  const items = subs.map(s => `
    <li class="subtask-item${s.done ? ' done' : ''}">
      <button type="button" class="subtask-toggle" data-sub-id="${esc(s.id)}" aria-pressed="${Boolean(s.done)}">
        <span class="subtask-box" aria-hidden="true"></span>
        <span class="subtask-text">${esc(s.text)}</span>
      </button>
    </li>
  `).join('');
  return `<ul class="subtask-list"${expanded ? '' : ' hidden'}>${items}</ul>`;
}
