import { state, getTask } from './state.js';
import { saveTasks, requestPersistentStorage } from './store.js';
import { taskRepo, createTask, updateTask, softDeleteTask, restoreTask, reorderTasks } from './taskrepo.js';
import { prefersReducedMotion } from './motion.js';
import { $, faNum, startOfToday, dueKeyFromOffset, normalizeFa, parseDurationMin, formatDuration, formatClock, parseTimeRange, reorderSubset, isOverdueTask, stepOrder } from './utils.js';
import {
  isGoalTask,
  normalizeSubtaskTree,
  toggleTreeNode,
  subtaskTreeSignature,
} from './subtask-tree.js';
import { openGoalSheet, showGoalToast } from './goal-sheet.js';
import {
  refreshDurChip,
  dueLabel as _dueLabel,
  refreshDueChip as _refreshDueChip,
  timeRangeLabel,
  repeatChipHtml,
  courseChipHtml,
  subtaskChipHtml,
  goalSummaryHtml,
  subtaskListHtml,
} from './task-chips.js';
export { timeRangeLabel };
import { P_LABEL, CATS, ICONS, PRI_ICONS, LIB_ICONS } from './constants.js';
import { notify } from './bus.js';
import { bellHtml, refreshBell, setTaskNotify, notificationsSupported, bindPersistence } from './notifications.js';
import { confetti } from './confetti.js';
import { recordDay } from './week.js';
import { openFocus, clearFocus } from './focus.js';
import { openDuePicker } from './duepicker.js';
import { formatJalaliDate } from './jalali.js';
import { rememberDone } from './ledger.js';
import { openChipPicker, closeChipPicker, openTaskEditor, initTaskEditor, catOptions, priOptions, durOptions } from './taskedit.js';
import { parseQuickAdd, renderQuickAddPreview, stripQuickAddToken } from './quickadd.js';
import {
  DEFAULT_BATCH_SIZE,
  computeWindowSlice,
  getNextBatchSlice,
  canAppendMore,
} from './list-window.js';

let listEl = typeof document !== 'undefined' ? $('#taskList') : null;
export const getListEl = () => {
  if (!listEl && typeof document !== 'undefined') listEl = $('#taskList');
  return listEl;
};
const save = () => saveTasks(state.tasks);

/* The notifications module persists through these hooks so it never touches
   the task list's internals directly. */
bindPersistence({ save, notify });

/* Status is one question (what state is it in?) and «بدون مهلت» is another (does
   it have a date?). They used to share one row of pills, so «بدون مهلت» silently
   hid every finished task and could not be combined with a category. Status
   decides here; the no-deadline flag narrows whatever status is chosen. */
export const matches = t => {
  if (!t || typeof t !== 'object') return false;
  if (state.filter === 'overdue') return isOverdueTask(t, dueKeyFromOffset(0));
  if (state.filter === 'active') return !t.done;
  if (state.filter === 'done') return !!t.done;
  return true;
};
export const visible = () => (Array.isArray(state.tasks) ? state.tasks : []).filter(t =>
  t &&
  !t.deletedAt &&
  matches(t) &&
  (!state.noDue || !t.dueDate) &&
  (!state.goalsOnly || isGoalTask(t)) &&
  (state.catFilter === 'all' || (t.cat || 'misc') === state.catFilter) &&
  (!state.query || normalizeFa(t.text || '').includes(normalizeFa(state.query)))
);

function animatePriDotChange(dot) {
  dot.classList.remove('changed'); void dot.offsetWidth; dot.classList.add('changed');
  setTimeout(() => dot.classList.remove('changed'), 650);
}

/* A row near the bottom of the screen would otherwise open its menu under the
   floating dock. Measure the menu once it is visible and, if it would reach
   into the dock's strip, flip it above the button instead. */
function openMenuAboveNav(menu) {
  menu.classList.remove('up');
  menu.style.insetInlineStart = '';
  menu.style.insetInlineEnd = '';
  const wrapRect = menu.parentElement?.getBoundingClientRect() || menu.getBoundingClientRect();
  const menuH = menu.offsetHeight || 193;
  const menuW = menu.offsetWidth || 140;
  const parsedNav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height'));
  const navHeight = Number.isFinite(parsedNav) ? parsedNav : 64;
  const navTop = innerHeight - navHeight - 16;
  if (wrapRect.bottom + 4 + menuH > navTop && wrapRect.top - 4 - menuH >= 8) {
    menu.classList.add('up');
  }
  const isRtl = getComputedStyle(menu).direction === 'rtl';
  const menuLeft = isRtl ? wrapRect.left : wrapRect.right - menuW;
  const menuRight = menuLeft + menuW;
  if (menuLeft < 4) {
    menu.style.insetInlineEnd = 'auto';
    menu.style.insetInlineStart = '0';
  } else if (menuRight > innerWidth - 4) {
    menu.style.insetInlineStart = 'auto';
    menu.style.insetInlineEnd = '0';
  }
}

function animateChipFlip(chip) {
  chip.classList.remove('flipped'); void chip.offsetWidth; chip.classList.add('flipped');
  setTimeout(() => chip.classList.remove('flipped'), 450);
}

/* ── Due Date (Jalali) ── */
export const dueLabel = key => _dueLabel(key, formatJalaliDate);
const refreshDueChip = (li, task) => _refreshDueChip(li, task, formatJalaliDate);

/* ── Build Item ── */
function createTaskEl(task, delay = 0) {
  const li = document.createElement('li');
  const goalMode = isGoalTask(task);
  li.className = 'task' + (task.done ? ' done' : '') + (goalMode ? ' is-goal' : '');
  li.dataset.id = task.id; li.dataset.p = task.p || 'mid';
  li.draggable = true; li.style.animationDelay = delay + 'ms';
  const cat = CATS.find(c => c.key === (task.cat || 'misc')) || CATS[5];
  const dl = dueLabel(task.dueDate);
  const doneLate = dl && task.done && dl.cls === 'late';
  const dueText = dl && (doneLate || dl.ltr) ? `<span dir="ltr">${doneLate ? dl.date : dl.text}</span>` : dl ? dl.text : '';
  const dueHtml = dl
    ? `<button class="due-chip ${doneLate ? 'far' : dl.cls}" title="مهلت — ${dl.date} — کلیک برای تغییر">${dueText}</button>`
    : `<button class="due-chip none" title="افزودن مهلت">+ مهلت</button>`;
  const durLabel = formatDuration(task.durationMin);
  const durHtml = durLabel
    ? `<button class="dur-chip" title="زمان تقریبی: ${durLabel} — کلیک برای تغییر" aria-haspopup="menu">${durLabel}</button>`
    : `<button class="dur-chip none" title="افزودن زمان تقریبی" aria-haspopup="menu">+ زمان</button>`;
  const spanLabel = timeRangeLabel(task);
  const spanHtml = spanLabel ? `<span class="span-chip" title="بازهٔ این کار در روز">${spanLabel}</span>` : '';
  const courseHtml = courseChipHtml(task);
  const repHtml = repeatChipHtml(task);
  const subChip = subtaskChipHtml(task);
  const goalHtml = goalSummaryHtml(task);
  const subList = subtaskListHtml(task, false);
  li.innerHTML = `
    <span class="grip" aria-hidden="true">${ICONS.grip}</span>
    <button class="pri-dot" title="اولویت: ${P_LABEL[li.dataset.p]} — کلیک برای تغییر" aria-label="اولویت: ${P_LABEL[li.dataset.p]} — تغییر" aria-haspopup="menu">${PRI_ICONS[li.dataset.p]}</button>
    <button class="check" aria-label="تکمیل">${ICONS.check}</button>
    <span class="title"></span>
    <button class="cat-tag" style="--cc:${cat.color}" title="دسته: ${cat.label} — کلیک برای تغییر" aria-haspopup="menu">${cat.label}</button>
    ${courseHtml}
    ${spanHtml}
    ${durHtml}
    ${dueHtml}
    ${repHtml}
    ${subChip}
    ${notificationsSupported() ? bellHtml(task) : ''}
    <div class="task-menu-wrap">
      <button class="task-more-btn" type="button" aria-label="عملیات کار" title="عملیات بیشتر" aria-haspopup="menu" aria-expanded="false">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
      </button>
      <div class="task-menu" role="menu" hidden>
        <button type="button" class="task-menu-item item-edit" role="menuitem">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>
          <span>ویرایش</span>
        </button>
        <button type="button" class="task-menu-item item-goal" role="menuitem">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>
          <span>${goalMode ? 'مدیریت درس‌ها و مراحل' : 'تبدیل به هدف / دوره'}</span>
        </button>
        <button type="button" class="task-menu-item item-up" role="menuitem">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>
          <span>بردن بالا</span>
        </button>
        <button type="button" class="task-menu-item item-down" role="menuitem">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M19 12l-7 7-7-7"/></svg>
          <span>بردن پایین</span>
        </button>
        <button type="button" class="task-menu-item item-focus" role="menuitem">
          ${ICONS.clock}
          <span>شروع تمرکز</span>
        </button>
        <button type="button" class="task-menu-item item-del danger" role="menuitem">
          ${ICONS.trash}
          <span>حذف</span>
        </button>
      </div>
    </div>
    ${goalHtml}
    ${subList}`;
  li.querySelector('.title').textContent = task.text;
  return li;
}

/* ── Lightweight Header Counters & Today's Progress Bar ──
   Updates the footer counter, category chips, and Today's progress track
   (aria-valuenow and width percentage) directly without rebuilding list DOM nodes. */
export function updateCountersAndProgress() {
  if (typeof document === 'undefined') return;
  const tasks = (Array.isArray(state.tasks) ? state.tasks : []).filter(t => t && typeof t === 'object' && !t.deletedAt);
  const total = tasks.length;
  const doneCount = tasks.filter(t => t.done).length;
  const t0 = startOfToday().getTime();
  const todayDoneCount = tasks.filter(t => t.done && t.doneAt && t.doneAt >= t0).length;

  // 1. Task list footer counter
  const counter = $('#counter');
  if (counter) {
    counter.textContent = total
      ? `${faNum(total - doneCount)} کار باقی‌مانده` + (todayDoneCount ? ` · امروز ${faNum(todayDoneCount)} کار انجام دادی` : '')
      : '';
  }
  const clearBtn = $('#clearBtn');
  if (clearBtn) clearBtn.style.visibility = doneCount ? 'visible' : 'hidden';

  // 2. Category badge counts
  document.querySelectorAll('.cats .cat-chip').forEach(ch => {
    const cntEl = ch.querySelector('.cnt');
    if (!cntEl) return;
    const k = ch.dataset.cat;
    if (ch.dataset.flag === 'nodue') {
      const n = tasks.filter(t => !t.done && !t.dueDate).length;
      cntEl.textContent = n ? faNum(n) : '';
      return;
    }
    if (ch.dataset.flag === 'goals') {
      const n = tasks.filter(t => !t.done && isGoalTask(t)).length;
      cntEl.textContent = n ? faNum(n) : '';
      return;
    }
    const n = k === 'all'
      ? tasks.filter(t => !t.done).length
      : tasks.filter(t => !t.done && (t.cat || 'misc') === k).length;
    cntEl.textContent = n ? faNum(n) : '';
  });

  // 3. Today's Progress Bar (aria-valuenow and width percentage)
  const bar = $('#todayProgBar');
  const track = $('#todayProgTrack');
  const text = $('#todayProgText');
  if (bar && track) {
    const todayK = dueKeyFromOffset(0);
    const pendingToday = tasks.filter(t => !t.done && t.dueDate && t.dueDate <= todayK);
    const doneToday = tasks.filter(t => t.done && ((t.doneAt && t.doneAt >= t0) || (t.dueDate && t.dueDate === todayK)));
    const todayTotal = pendingToday.length + doneToday.length;
    if (!todayTotal) {
      bar.style.width = '0%';
      track.setAttribute('aria-valuenow', '0');
      if (text) text.textContent = 'هنوز کاری برای امروز ثبت نشده';
    } else {
      const pct = Math.round((doneToday.length / todayTotal) * 100);
      bar.style.width = pct + '%';
      track.setAttribute('aria-valuenow', String(pct));
      bar.classList.toggle('full', pct === 100);
      if (text) {
        text.innerHTML = pct === 100
          ? `آفرین! هر <b>${faNum(todayTotal)}</b> کار امروز انجام شد ${LIB_ICONS.spark}`
          : `<b>${faNum(doneToday.length)}</b> از <b>${faNum(todayTotal)}</b> کار انجام شده · ${faNum(pct)}٪`;
      }
    }
  }
}

/* Surgical DOM update for a single task row — updates attributes, title, tags, chips in-place */
export function updateTaskRow(li, task) {
  if (!li || !task) return;
  li.dataset.p = task.p || 'mid';
  li.classList.toggle('done', !!task.done);

  const titleEl = li.querySelector('.title');
  if (titleEl) titleEl.textContent = task.text;

  const dot = li.querySelector('.pri-dot');
  if (dot) {
    dot.innerHTML = PRI_ICONS[li.dataset.p];
    dot.title = `اولویت: ${P_LABEL[li.dataset.p]} — کلیک برای تغییر`;
    dot.setAttribute('aria-label', `اولویت: ${P_LABEL[li.dataset.p]} — تغییر`);
  }

  const cat = CATS.find(c => c.key === (task.cat || 'misc')) || CATS[5];
  const catBtn = li.querySelector('.cat-tag');
  if (catBtn) {
    catBtn.style.setProperty('--cc', cat.color);
    catBtn.textContent = cat.label;
    catBtn.title = `دسته: ${cat.label} — کلیک برای تغییر`;
  }

  refreshDueChip(li, task);
  refreshDurChip(li, task);
  if (notificationsSupported()) refreshBell(li, task);

  const spanLabel = timeRangeLabel(task);
  let spanEl = li.querySelector('.span-chip');
  if (spanLabel) {
    if (!spanEl) {
      spanEl = document.createElement('span');
      spanEl.className = 'span-chip';
      spanEl.title = 'بازهٔ این کار در روز';
      li.querySelector('.cat-tag')?.after(spanEl);
    }
    spanEl.textContent = spanLabel;
  } else if (spanEl) {
    spanEl.remove();
  }

  const oldCourse = li.querySelector('.course-chip');
  if (oldCourse) oldCourse.remove();
  const courseHtml = courseChipHtml(task);
  if (courseHtml) {
    li.querySelector('.cat-tag')?.insertAdjacentHTML('afterend', courseHtml);
  }

  const oldRep = li.querySelector('.repeat-chip');
  if (oldRep) oldRep.remove();
  const repHtml = repeatChipHtml(task);
  if (repHtml) {
    const anchor = li.querySelector('.due-chip') || li.querySelector('.dur-chip') || li.querySelector('.cat-tag');
    anchor?.insertAdjacentHTML('afterend', repHtml);
  }

  const oldGoal = li.querySelector('.goal-card-summary');
  if (oldGoal) oldGoal.remove();
  li.classList.toggle('is-goal', isGoalTask(task));
  const goalItemLabel = li.querySelector('.item-goal span');
  if (goalItemLabel) goalItemLabel.textContent = isGoalTask(task) ? 'مدیریت درس‌ها و مراحل' : 'تبدیل به هدف / دوره';
  const nextGoalHtml = goalSummaryHtml(task);

  const oldSubList = li.querySelector('.subtask-list');
  const wasExpanded = Boolean(oldSubList && !oldSubList.hidden);
  if (oldSubList) oldSubList.remove();
  const oldSubChip = li.querySelector('.sub-chip');
  if (oldSubChip) oldSubChip.remove();

  const subChipHtml = subtaskChipHtml(task);
  if (subChipHtml) {
    const anchor = li.querySelector('.repeat-chip') || li.querySelector('.due-chip') || li.querySelector('.dur-chip') || li.querySelector('.cat-tag');
    anchor?.insertAdjacentHTML('afterend', subChipHtml);
    const chipEl = li.querySelector('.sub-chip');
    if (chipEl) chipEl.setAttribute('aria-expanded', String(wasExpanded));
  }
  if (nextGoalHtml) li.insertAdjacentHTML('beforeend', nextGoalHtml);
  if (subChipHtml) li.insertAdjacentHTML('beforeend', subtaskListHtml(task, wasExpanded));
}

/* ── Chunked Rendering (Infinite Scroll) for Large Lists ──
   In unbounded lists ("All Tasks", "Completed Tasks", etc.), rendering hundreds of
   rows at once blocks the main thread. We render an initial batch of 40 items, and
   observe a sentinel element via IntersectionObserver to append subsequent 40-item
   chunks with DocumentFragment as the user scrolls. */
const CHUNK_SIZE = 40;
const STAGGER_MS = 45;
const STAGGER_CAP = 6;

let renderedCount = 0;
let sentinelEl = null;
let listObserver = null;

function appendNextChunk(allRows) {
  if (!canAppendMore(renderedCount, allRows.length)) {
    if (listObserver) { listObserver.disconnect(); listObserver = null; }
    if (sentinelEl && sentinelEl.isConnected) sentinelEl.remove();
    sentinelEl = null;
    return;
  }

  const nextBatch = getNextBatchSlice(allRows, renderedCount, CHUNK_SIZE);
  renderedCount += nextBatch.length;

  const frag = document.createDocumentFragment();
  nextBatch.forEach(t => frag.appendChild(createTaskEl(t, 0)));

  if (sentinelEl && sentinelEl.isConnected) {
    listEl.insertBefore(frag, sentinelEl);
  } else {
    listEl.appendChild(frag);
  }

  if (renderedCount >= allRows.length) {
    if (listObserver) { listObserver.disconnect(); listObserver = null; }
    if (sentinelEl && sentinelEl.isConnected) sentinelEl.remove();
    sentinelEl = null;
  }
}

function setupSentinelObserver(allRows) {
  if (!sentinelEl) return;
  if (typeof IntersectionObserver === 'undefined') {
    // Graceful fallback for non-browser / test environments
    if (sentinelEl.isConnected) sentinelEl.remove();
    sentinelEl = null;
    const remaining = allRows.slice(renderedCount);
    if (remaining.length) {
      const frag = document.createDocumentFragment();
      remaining.forEach(t => frag.appendChild(createTaskEl(t, 0)));
      listEl.appendChild(frag);
      renderedCount = allRows.length;
    }
    return;
  }

  listObserver = new IntersectionObserver(entries => {
    const entry = entries[0];
    if (entry && entry.isIntersecting) {
      appendNextChunk(allRows);
    }
  }, { rootMargin: '300px 0px' });

  listObserver.observe(sentinelEl);
}

let lastRenderSig = '';

export function renderList(force = false) {
  const lEl = getListEl();
  if (!lEl || typeof document === 'undefined') return;
  const rows = visible();
  const currentSig = [
    state.filter, state.catFilter, state.noDue, state.goalsOnly, state.query,
    rows.length,
    rows.map(t => {
      const subs = subtaskTreeSignature(t.subtasks);
      return `${t.id}:${t.kind || 'task'}:${t.done ? 1 : 0}:${t.p || 'mid'}:${t.cat || 'misc'}:${t.dueDate || ''}:${t.durationMin || ''}:${t.timeFrom ?? ''}:${t.timeTo ?? ''}:${t.courseId || ''}:${t.notify ? 1 : 0}:${t.repeat || ''}:${t.text || ''}:${subs}`;
    }).join(',')
  ].join('|');

  if (!force && currentSig === lastRenderSig && lEl.children.length > 0) {
    updateCountersAndProgress();
    return;
  }
  lastRenderSig = currentSig;
  if (listObserver) { listObserver.disconnect(); listObserver = null; }
  const win = computeWindowSlice(rows, 0, CHUNK_SIZE);
  renderedCount = win.renderedCount;

  const frag = document.createDocumentFragment();
  win.slice.forEach((t, i) => frag.appendChild(createTaskEl(t, Math.min(i, STAGGER_CAP) * STAGGER_MS)));

  if (win.hasMore) {
    sentinelEl = document.createElement('li');
    sentinelEl.className = 'task-sentinel';
    sentinelEl.setAttribute('aria-hidden', 'true');
    sentinelEl.style.cssText = 'height:1px;list-style:none;margin:0;padding:0;border:0;pointer-events:none;';
    frag.appendChild(sentinelEl);
  } else {
    sentinelEl = null;
  }

  if (lEl) lEl.replaceChildren(frag);
  if (sentinelEl) {
    setupSentinelObserver(rows);
  }
  updateEmpty();
  updateCountersAndProgress();
}

export function updateEmpty() {
  if (typeof document === 'undefined') return;
  const lEl = getListEl();
  const anyVisible = lEl ? [...lEl.querySelectorAll('.task')].some(el => !el.classList.contains('removing')) : false;
  const emptyEl = $('#empty');
  if (emptyEl) emptyEl.hidden = anyVisible;
  // The empty-state CTA is presentation-only and rebuilt on each render
  $('#emptyAddBtn')?.remove();
  if (anyVisible || !emptyEl) return;
  const tasks = (Array.isArray(state.tasks) ? state.tasks : []).filter(t => t && !t.deletedAt);
  const allDone = tasks.length && tasks.every(t => t.done);
  const artDone = $('#artDone'); if (artDone) artDone.hidden = !allDone;
  const artEmpty = $('#artEmpty'); if (artEmpty) artEmpty.hidden = allDone;
  const voc = state.userName ? `${state.userName} جان، ` : '';
  const emptyMsg = $('#emptyMsg');
  if (emptyMsg) {
    emptyMsg.textContent =
      state.query ? 'چیزی پیدا نشد. عبارت دیگری را امتحان کن.'
      : !tasks.length ? 'فعلاً کاری روی میز نیست.'
      : state.catFilter !== 'all' ? `توی دستهٔ «${CATS.find(c => c.key === state.catFilter)?.label}» کاری نیست.`
      : state.noDue ? 'کار بدون مهلتی پیدا نشد.'
      : state.goalsOnly ? 'هنوز هدف یا دوره‌ای ثبت نکرده‌ای.'
      : state.filter === 'overdue' ? 'هیچ کاری عقب نیفتاده. آفرین.'
      : state.filter === 'done' ? 'هنوز کاری را تمام نکرده‌ای.'
      : allDone ? 'همهٔ کارهات انجام شده.'
      : voc + 'لیستت خالیه. اولین کارت رو اضافه کن.';
  }
  // A single calm CTA when the shelf is truly empty — no pressure copy
  if (!tasks.length || allDone) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'empty-add';
    btn.id = 'emptyAddBtn';
    btn.textContent = allDone ? 'افزودن کار جدید' : 'افزودن کار';
    btn.addEventListener('click', () => $('#taskInput')?.focus());
    emptyEl.appendChild(btn);
  }
}

/* ── Actions ── */

/* Shared completion helper used by the Tasks page and the Today list */
export function setTaskDone(id, done) {
  const task = getTask(id);
  if (!task || task.done === done) return;
  updateTask(id, { done });
  if (done) {
    recordDay();
    /* The day book keeps what this day showed, so a task deleted tomorrow cannot
       take today's tick back out of the achievements (js/ledger.js). */
    rememberDone();
  }
  const tasks = (Array.isArray(state.tasks) ? state.tasks : []).filter(t => t && typeof t === 'object' && !t.deletedAt);
  if (done && tasks.length > 0 && tasks.every(t => t.done)) confetti();
}

function toggleTask(li, task) {
  const willSpawnRecurring = !task.done && Boolean(task.repeat);
  setTaskDone(task.id, !task.done);
  li.classList.toggle('done', task.done);
  refreshDueChip(li, task);
  /* A small answer to every tick, not just to the last one: the box pops, and the
     «امروز N کار» line in the footer bumps (js/progress.js writes it). */
  if (task.done) {
    li.classList.add('just-done'); setTimeout(() => li.classList.remove('just-done'), 700);
    const c = $('#counter'); if (c) { c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); }
  }
  updateCountersAndProgress();
  if (willSpawnRecurring) renderList(true);
  else if (!matches(task)) setTimeout(() => hideFromView(li), 650);
}

/* Shared creation used by the Tasks form and the Today quick add */
export function addTask(text, p = 'mid', cat = 'misc', dueDate, durationMin = null, time = null, extra = {}) {
  const res = createTask({
    text, p, cat, dueDate, durationMin,
    timeFrom: time && time.from,
    timeTo: time && time.to,
    ...extra,
  });
  tryPersistStorage();
  return res.record;
}

function tryPersistStorage() {
  requestPersistentStorage();
}

/* ── Moving a task to another day ──
   Changing which day a task is for is a due-date change and nothing else, and
   the due picker already knew how to make one. This is that same change as one
   shared door, so the planner's drag and its arrow keys cannot drift from the
   picker: the span is left alone («۲ تا ۴» is which hours of the day, not which
   day, so a task carried to Thursday is still an afternoon task on Thursday),
   and a moved deadline re-arms the reminder exactly as the picker does — a task
   that already rang has to be able to ring again on its new day. */
export function moveTaskToDay(id, key) {
  const task = getTask(id);
  const to = key || null;
  if (!task || (task.dueDate || null) === to) return false;
  updateTask(id, { dueDate: to, notifiedStatus: 'none' });
  return true;
}

/* ── Undo Toast ── */
/* Deletions arrive in the order they were made, because a hand that is tidying
   a list rarely stops after one. Each entry remembers the task and *where it
   sat among that day's visible rows* — an index into state.tasks is useless
   for putting it back, since the list a reader is looking at is filtered and
   the array is not. */
let undoTimer = null, undoQueue = [];
function showUndo(task, index) {
  undoQueue.push({ task, index });
  /* The toast names the task that was just deleted, not the first of the run. */
  const toast = $('#undoToast');
  if (!toast) return;
  const title = task && task.text ? (task.text.length > 25 ? task.text.slice(0, 24).trim() + '…' : task.text) : 'کار';
  const label = toast.querySelector('.toast-text');
  if (label) {
    label.textContent = undoQueue.length > 1
      ? `${faNum(undoQueue.length)} کار حذف شد`
      : `${title} حذف شد`;
  }
  // Reset the toast bar animation
  const bar = toast.querySelector('.toast-bar');
  if (bar) {
    bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
  }
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add('show'));
  clearTimeout(undoTimer);
  undoTimer = setTimeout(commitUndo, 5000);
}
function commitUndo() {
  undoQueue = [];
  if (typeof document === 'undefined') return;
  const toast = $('#undoToast');
  if (toast) {
    toast.classList.remove('show');
    setTimeout(() => { toast.hidden = true; }, 300);
  }
}
export function performUndo() {
  if (!undoQueue.length) return;
  clearTimeout(undoTimer);
  const items = undoQueue.slice();
  undoQueue = [];

  // When restoring multiple tasks (e.g. from clearDoneTasks), restoring in ascending order
  // of original index accurately reconstructs their exact positions in state.tasks!
  if (items.length > 1) {
    items.sort((a, b) => a.index - b.index);
    for (const { task, index } of items) {
      if (!state.tasks.some(t => t && t.id === task.id)) {
        const at = Math.min(index, state.tasks.length);
        state.tasks.splice(at, 0, task);
      }
      if (!task.deletedAt) task.deletedAt = Date.now();
      if (task.id) restoreTask(task.id);
      else { task.deletedAt = null; save(); notify(); }
    }
    if (typeof document !== 'undefined') renderList();
    commitUndo();
    return;
  }

  // Single task restore
  const { task, index } = items[0];
  if (!state.tasks.some(t => t && t.id === task.id)) {
    const at = Math.min(index, state.tasks.length);
    state.tasks.splice(at, 0, task);
  }
  if (!task.deletedAt) task.deletedAt = Date.now();
  if (task.id) restoreTask(task.id);
  else { task.deletedAt = null; save(); notify(); }

  if (typeof document !== 'undefined') {
    const shown = visible();
    const lEl = getListEl();
    if (lEl && shown.includes(task)) {
      const el = createTaskEl(task);
      const pos = shown.indexOf(task);
      const nextId = shown[pos + 1]?.id;
      const nextEl = nextId ? lEl.querySelector(`[data-id="${nextId}"]`) : null;
      if (nextEl) lEl.insertBefore(el, nextEl);
      else if (sentinelEl && sentinelEl.isConnected) lEl.insertBefore(el, sentinelEl);
      else lEl.appendChild(el);
      renderedCount++;
    }
    updateEmpty();
    updateCountersAndProgress();
  }
  commitUndo();
}

/* Shared exit animation for removing an item from the list (visual only, no state change) */
function animateOut(el, onDone) {
  /* Marked before the first frame so a reconcile on another page (the Today
     list) can tell "leaving on purpose" from "no longer in this view" and
     leave the exit animation alone. */
  if (!el) { onDone && onDone(); return; }
  el.dataset.exiting = '1';
  const startH = el.offsetHeight;
  el.style.height = startH + 'px';
  el.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      el.classList.add('removing');
      el.style.height = '0';
      el.style.paddingTop = '0';
      el.style.paddingBottom = '0';
      el.style.marginTop = '0';
      el.style.marginBottom = '0';
      el.style.opacity = '0';
    });
  });
  setTimeout(() => {
    el.remove();
    updateEmpty();
    onDone && onDone();
  }, 290);
}

/* Actually delete a task (trash button) — removes it from state and shows the undo toast */
export function collapse(el, id) {
  const tasks = (Array.isArray(state.tasks) ? state.tasks : []).filter(t => t && !t.deletedAt);
  const task = tasks.find(t => t && t.id === id);
  const taskIndex = tasks.findIndex(t => t && t.id === id);
  softDeleteTask(id);
  if (state.session && state.session.taskId === id) clearFocus();
  renderedCount = Math.max(0, renderedCount - 1);
  animateOut(el, () => {
    updateCountersAndProgress();
  });
  if (task && taskIndex >= 0) showUndo(task, taskIndex);
}

/* Hide a task from the current view when it no longer matches the filter/category
   (e.g. after checking it off in the "Active" filter, or changing its category while a category filter is set)
   Unlike collapse, this function does not remove any data from state.tasks. */
export function hideFromView(el) {
  animateOut(el, () => {
    updateCountersAndProgress();
  });
}

/* Clears all completed tasks regardless of active filter or chunked scroll batch */
export function clearDoneTasks() {
  const currentTasks = Array.isArray(state.tasks) ? state.tasks : [];
  const doneEntries = [];
  currentTasks.forEach((task, index) => {
    if (task && task.done && !task.deletedAt) {
      doneEntries.push({ task, index });
    }
  });
  if (!doneEntries.length) return;
  const doneIds = new Set(doneEntries.map(e => e.task.id));
  state.tasks = currentTasks.filter(t => t && (!t.done || t.deletedAt));
  save();
  if (state.session && doneIds.has(state.session.taskId)) clearFocus();

  if (typeof document !== 'undefined') {
    const lEl = getListEl();
    const renderedDone = lEl ? [...lEl.querySelectorAll('.task.done')] : [];
    renderedDone.forEach(el => el.remove());
    renderedCount = Math.max(0, renderedCount - renderedDone.length);
    updateEmpty();
    updateCountersAndProgress();
  }
  notify();

  doneEntries.forEach(entry => undoQueue.push(entry));
  if (typeof document !== 'undefined') {
    const toast = $('#undoToast');
    if (toast) {
      const label = toast.querySelector('.toast-text');
      if (label) label.textContent = `${faNum(doneEntries.length)} کار انجام‌شده پاک شد`;
      const bar = toast.querySelector('.toast-bar');
      if (bar) { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; }
      toast.hidden = false;
      requestAnimationFrame(() => toast.classList.add('show'));
      clearTimeout(undoTimer);
      undoTimer = setTimeout(commitUndo, 5000);
    }
  }
}

function startEditTitle(titleEl, task) {
  const inp = document.createElement('input'); inp.className = 'title-input'; inp.value = task.text;
  titleEl.replaceWith(inp); inp.focus(); inp.select();
  let doneE = false;
  const finish = () => {
    if (doneE) return;
    doneE = true;
    const v = inp.value.trim();
    if (v && v !== task.text) {
      updateTask(task.id, { text: v });
    }
    titleEl.textContent = task.text;
    inp.replaceWith(titleEl);
  };
  inp.addEventListener('blur', finish);
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') finish();
    if (ev.key === 'Escape') {
      doneE = true;
      titleEl.textContent = task.text;
      inp.replaceWith(titleEl);
    }
  });
}

export function flashTask(id) {
  const el = listEl.querySelector(`[data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600);
}

/* ── Drag and Drop ── */
function syncOrder() {
  /* Only the rows on screen were reordered. Tasks a filter or a search hides keep
     the slots they held — they used to be appended after the visible ones, so
     dragging inside «انجام شده» silently re-sorted the whole list. */
  const order = [...listEl.querySelectorAll('.task')].map(el => el.dataset.id);
  reorderTasks(order);
}

/* ── Edits from the pickers and the sheet ── */
function setPriority(li, task, p) {
  if (!P_LABEL[p] || p === (task.p || 'mid')) return;
  updateTask(task.id, { p });
  li.dataset.p = p;
  const dot = li.querySelector('.pri-dot');
  if (dot) {
    dot.innerHTML = PRI_ICONS[p];
    dot.title = `اولویت: ${P_LABEL[p]} — کلیک برای تغییر`;
    dot.setAttribute('aria-label', `اولویت: ${P_LABEL[p]} — تغییر`);
    animatePriDotChange(dot);
  }
}

export function applyEdits(task, c) {
  const dateChanged = (task.dueDate || null) !== (c.dueDate || null);
  const patch = {
    text: c.text,
    p: P_LABEL[c.p] ? c.p : (task.p || 'mid'),
    cat: CATS.some(x => x.key === c.cat) ? c.cat : (task.cat || 'misc'),
    dueDate: c.dueDate || null,
    durationMin: c.durationMin,
  };
  // A new deadline re-arms the reminder so nothing fires twice for one date
  if (dateChanged) patch.notifiedStatus = 'none';
  if ('timeFrom' in c || 'timeTo' in c) {
    patch.timeFrom = c.timeFrom;
    patch.timeTo = c.timeTo;
  }
  if ('repeat' in c) patch.repeat = c.repeat;
  if ('subtasks' in c) patch.subtasks = c.subtasks;
  if ('courseId' in c) patch.courseId = c.courseId;
  updateTask(task.id, patch);

  const lEl = getListEl();
  const row = lEl ? lEl.querySelector(`[data-id="${task.id}"]`) : null;
  if (row) {
    if (!matches(task) || (state.catFilter !== 'all' && (task.cat || 'misc') !== state.catFilter) || (state.noDue && task.dueDate)) {
      hideFromView(row);
    } else {
      updateTaskRow(row, task);
      row.classList.add('flash');
      setTimeout(() => row.classList.remove('flash'), 1200);
    }
  } else if (matches(task) && (state.catFilter === 'all' || (task.cat || 'misc') === state.catFilter) && (!state.noDue || !task.dueDate)) {
    renderList();
  }
  updateEmpty();
  updateCountersAndProgress();
}

/* ── Reordering without a mouse ──
   One step up or down among the rows on screen: the ⋯ menu's «بردن بالا/پایین»
   and Alt+↑/↓ on a focused row both land here. The DOM is swapped and the
   saved order follows through syncOrder, the same path a drag uses. */
const liveNote = msg => { const n = $('#taskLive'); if (n) { n.textContent = ''; n.textContent = msg; } };
export function moveTask(id, step) {
  const rows = [...listEl.querySelectorAll('.task:not(.removing)')];
  const ids = rows.map(r => r.dataset.id);
  const next = stepOrder(ids, id, step);
  if (next === ids) { liveNote(step < 0 ? 'این کار بالاترین است.' : 'این کار پایین‌ترین است.'); return false; }
  const li = rows[ids.indexOf(id)], other = rows[ids.indexOf(id) + step];
  const hadFocus = li.contains(document.activeElement);
  const first = li.getBoundingClientRect().top;
  if (step < 0) listEl.insertBefore(li, other); else listEl.insertBefore(other, li);
  syncOrder();
  if (hadFocus) { li.setAttribute('tabindex', '-1'); li.focus({ preventScroll: true }); }
  li.scrollIntoView({ block: 'nearest' });
  const dy = first - li.getBoundingClientRect().top;
  if (dy && !prefersReducedMotion()) {
    li.style.transition = 'none'; li.style.transform = `translateY(${dy}px)`;
    requestAnimationFrame(() => { li.style.transition = 'transform 200ms cubic-bezier(.2,0,0,1)'; li.style.transform = ''; });
  }
  liveNote(`به جایگاه ${faNum(ids.indexOf(id) + step + 1)} از ${faNum(ids.length)} رفت.`);
  return true;
}

/* Re-seats `dragging` among its siblings for a pointer at `clientY`. Shared by the
   mouse drag (dragover) and the touch drag (the grip), so the two cannot differ. */
function placeRow(dragging, clientY) {
  const siblings = [...listEl.querySelectorAll('.task')].filter(el => el !== dragging);
  const target = siblings.find(el => clientY < el.getBoundingClientRect().top + el.offsetHeight / 2) || null;
  if (target === dragging.nextElementSibling) return;
  if (!target && dragging === listEl.lastElementChild) return;
  const rects = new Map();
  siblings.forEach(el => rects.set(el, el.getBoundingClientRect().top));
  if (target) listEl.insertBefore(dragging, target); else listEl.appendChild(dragging);
  siblings.forEach(el => {
    const delta = rects.get(el) - el.getBoundingClientRect().top;
    if (delta !== 0) {
      el.style.transition = 'none';
      el.style.transform = `translateY(${delta}px)`;
      requestAnimationFrame(() => {
        el.style.transition = 'transform 220ms cubic-bezier(.2,0,0,1)';
        el.style.transform = '';
      });
    }
  });
}

const initializedLists = new WeakSet();
const initializedForms = new WeakSet();

/* ── Events ── */
export function initTasks() {
  if (!listEl && typeof document !== 'undefined') listEl = $('#taskList');
  if (!listEl) return;
  if (initializedLists.has(listEl)) return;
  initializedLists.add(listEl);
  initTaskEditor();
  listEl.addEventListener('click', async e => {
    const li = e.target.closest('.task'); if (!li) return;
    const task = getTask(li.dataset.id); if (!task) return;
    if (e.target.closest('.check')) toggleTask(li, task);
    else if (e.target.closest('.sub-chip')) {
      const chip = e.target.closest('.sub-chip');
      const subList = li.querySelector('.subtask-list');
      if (subList) {
        const nextHidden = !subList.hidden;
        subList.hidden = nextHidden;
        chip.setAttribute('aria-expanded', String(!nextHidden));
      }
    }
    else if (e.target.closest('.subtask-toggle') || e.target.closest('.goal-next-check')) {
      const btn = e.target.closest('.subtask-toggle, .goal-next-check');
      const subId = btn.dataset.subId;
      if (subId) {
        const prevSubs = normalizeSubtaskTree(task.subtasks);
        const prevDone = Boolean(task.done);
        const res = updateTask(task.id, { subtasks: toggleTreeNode(task.subtasks, subId) });
        if (res.autoCompletedParent) {
          recordDay();
          rememberDone();
          confetti();
          showGoalToast(`آفرین! «${task.text}» کامل شد`, () => {
            updateTask(task.id, { subtasks: prevSubs, done: prevDone, _skipAutoComplete: true, _skipRecurSpawn: true });
            renderList(true);
            updateCountersAndProgress();
          });
        }
        updateTaskRow(li, task);
        updateCountersAndProgress();
        if (res.spawnedTask) renderList(true);
        else if (res.autoCompletedParent && !matches(task)) setTimeout(() => hideFromView(li), 750);
      }
    }
    else if (e.target.closest('.goal-open-btn')) {
      openGoalSheet(task.id, { opener: e.target.closest('.goal-open-btn') });
    }
    else if (e.target.closest('.goal-next-focus')) {
      const btn = e.target.closest('.goal-next-focus');
      openFocus(task.id, {
        nodeId: btn.dataset.focusNode || null,
        label: btn.dataset.focusLabel || null,
        durationMin: Number(btn.dataset.focusDur) || null,
      });
    }
    else if (e.target.closest('.item-goal')) {
      const menu = li.querySelector('.task-menu');
      if (menu) menu.hidden = true;
      li.classList.remove('menu-open');
      openGoalSheet(task.id, { promoteToGoal: true, opener: li.querySelector('.task-more-btn') });
    }
    else if (e.target.closest('.task-more-btn')) {
      const wrap = e.target.closest('.task-menu-wrap');
      const menu = wrap?.querySelector('.task-menu');
      const btn = wrap?.querySelector('.task-more-btn');
      const wasHidden = menu?.hidden;
      document.querySelectorAll('.task-menu').forEach(m => { m.hidden = true; });
      document.querySelectorAll('.task.menu-open').forEach(r => r.classList.remove('menu-open'));
      document.querySelectorAll('.task-more-btn').forEach(b => { b.setAttribute('aria-expanded', 'false'); });
      if (menu && wasHidden) {
        menu.hidden = false;
        li.classList.add('menu-open');
        btn?.setAttribute('aria-expanded', 'true');
        openMenuAboveNav(menu);
      }
    }
    else if (e.target.closest('.item-edit')) {
      const menu = li.querySelector('.task-menu');
      if (menu) menu.hidden = true;
      li.classList.remove('menu-open');
      openTaskEditor(task, changes => applyEdits(task, changes), li.querySelector('.task-more-btn'));
    }
    else if (e.target.closest('.item-up') || e.target.closest('.item-down')) {
      const up = !!e.target.closest('.item-up');
      const menu = li.querySelector('.task-menu');
      if (menu) menu.hidden = true;
      li.classList.remove('menu-open');
      li.querySelector('.task-more-btn')?.setAttribute('aria-expanded', 'false');
      moveTask(task.id, up ? -1 : 1);
    }
    else if (e.target.closest('.item-focus') || e.target.closest('.focus-btn')) {
      const menu = li.querySelector('.task-menu');
      if (menu) menu.hidden = true;
      li.classList.remove('menu-open');
      openFocus(task.id);
    }
    else if (e.target.closest('.item-del') || e.target.closest('.del')) {
      const menu = li.querySelector('.task-menu');
      if (menu) menu.hidden = true;
      li.classList.remove('menu-open');
      collapse(li, task.id);
    }
    else if (e.target.closest('.pri-dot')) {
      const dot = e.target.closest('.pri-dot');
      openChipPicker(dot, {
        label: 'اولویت', options: priOptions(), current: task.p || 'mid',
        onPick: v => { setPriority(li, task, v); dot.isConnected && dot.focus({ preventScroll: true }); },
      });
    }
    else if (e.target.closest('.cat-tag')) {
      const btn = e.target.closest('.cat-tag');
      openChipPicker(btn, {
        label: 'دسته', options: catOptions(), current: task.cat || 'misc',
        onPick: v => {
          const nxt = CATS.find(c => c.key === v); if (!nxt || nxt.key === (task.cat || 'misc')) { btn.focus({ preventScroll: true }); return; }
          updateTask(task.id, { cat: nxt.key });
          btn.style.setProperty('--cc', nxt.color); btn.textContent = nxt.label;
          btn.title = `دسته: ${nxt.label} — کلیک برای تغییر`;
          animateChipFlip(btn);
          if (state.catFilter !== 'all' && state.catFilter !== nxt.key) setTimeout(() => hideFromView(li), 500);
          else btn.focus({ preventScroll: true });
        },
      });
    }
    else if (e.target.closest('.due-chip')) {
      // Open the Jalali date picker to add / change / remove the deadline
      openDuePicker({
        current: task.dueDate || null,
        onPick: key => {
          const dateChanged = task.dueDate !== key;
          updateTask(task.id, { dueDate: key, ...(dateChanged ? { notifiedStatus: 'none' } : {}) });
          refreshDueChip(li, task);
          const chip = li.querySelector('.due-chip');
          if (chip) animateChipFlip(chip);
        },
      });
    }
    else if (e.target.closest('.bell-btn')) {
      const next = !(task.notify === true);
      const granted = await setTaskNotify(task, next);
      if (granted) {
        refreshBell(li, task);
        const bell = li.querySelector('.bell-btn');
        if (bell) animateChipFlip(bell);
      }
    }
    else if (e.target.closest('.dur-chip')) {
      const btn = e.target.closest('.dur-chip');
      openChipPicker(btn, {
        label: 'زمان تقریبی', options: durOptions(), current: task.durationMin || null,
        custom: { label: 'یا زمان دلخواه (دقیقه)' },
        onPick: v => {
          updateTask(task.id, { durationMin: parseDurationMin(v) });
          refreshDurChip(li, task); const chip = li.querySelector('.dur-chip');
          if (chip) { animateChipFlip(chip); chip.focus({ preventScroll: true }); }
        },
      });
    }
  });

  /* Outside click and Escape to close task menus */
  document.addEventListener('click', e => {
    if (!e.target.closest('.task-menu-wrap')) {
      document.querySelectorAll('.task-menu').forEach(m => { m.hidden = true; });
      document.querySelectorAll('.task.menu-open').forEach(r => r.classList.remove('menu-open'));
      document.querySelectorAll('.task-more-btn').forEach(b => { b.setAttribute('aria-expanded', 'false'); });
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.task-menu').forEach(m => { m.hidden = true; });
      document.querySelectorAll('.task.menu-open').forEach(r => r.classList.remove('menu-open'));
      document.querySelectorAll('.task-more-btn').forEach(b => { b.setAttribute('aria-expanded', 'false'); });
    }
  });

  /* Double-click on a title renames it in place; every other field has its picker. */
  listEl.addEventListener('dblclick', e => {
    const li = e.target.closest('.task'); if (!li) return;
    const task = getTask(li.dataset.id); if (!task) return;
    const titleEl = e.target.closest('.title');
    if (titleEl) {
      startEditTitle(titleEl, task);
      return;
    }
  });

  let activeDragId = null;
  const clearDragVisuals = () => {
    document.querySelectorAll('.task.dragging').forEach(el => el.classList.remove('dragging'));
    document.querySelectorAll('.task').forEach(el => {
      el.style.transition = '';
      el.style.transform = '';
    });
    document.querySelectorAll('.drag-target-over').forEach(el => el.classList.remove('drag-target-over'));
    activeDragId = null;
  };

  listEl.addEventListener('dragstart', e => {
    const li = e.target.closest('.task');
    if (!li) return;
    activeDragId = li.dataset.id;
    e.dataTransfer.setData('text/plain', li.dataset.id);
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => {
      li.classList.add('dragging');
    }, 0);
  });

  listEl.addEventListener('dragend', () => {
    clearDragVisuals();
    syncOrder();
  });

  listEl.addEventListener('drop', e => {
    e.preventDefault();
    clearDragVisuals();
    syncOrder();
  });

  listEl.addEventListener('dragover', e => {
    e.preventDefault();
    const dragging = listEl.querySelector('.task.dragging') || (activeDragId ? listEl.querySelector(`[data-id="${activeDragId}"]`) : null);
    if (!dragging) return;
    placeRow(dragging, e.clientY);
  });

  /* Touch / pen: the grip is the handle. Native drag-and-drop does not start from
     a finger on most phones, so the grip follows the pointer itself. */
  listEl.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.grip');
    if (!grip || e.pointerType === 'mouse' || e.button > 0) return;
    const li = grip.closest('.task'); if (!li) return;
    e.preventDefault();
    li.classList.add('dragging', 'touch-drag');
    try { grip.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    const move = ev => { placeRow(li, ev.clientY); const r = li.getBoundingClientRect();
      if (ev.clientY < 90) scrollBy(0, -12); else if (ev.clientY > innerHeight - 140) scrollBy(0, 12); void r; };
    const end = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      li.classList.remove('dragging', 'touch-drag');
      clearDragVisuals(); syncOrder();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  });

  /* Cross-section drag: Category chips (#cats) */
  const catsBar = $('#cats');
  if (catsBar) {
    catsBar.addEventListener('dragover', e => {
      const chip = e.target.closest('.cat-chip');
      if (!chip || chip.dataset.cat === 'all') return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      catsBar.querySelectorAll('.cat-chip.drag-target-over').forEach(c => {
        if (c !== chip) c.classList.remove('drag-target-over');
      });
      chip.classList.add('drag-target-over');
    });
    catsBar.addEventListener('dragleave', e => {
      const chip = e.target.closest('.cat-chip');
      if (chip && !chip.contains(e.relatedTarget)) {
        chip.classList.remove('drag-target-over');
      }
    });
    catsBar.addEventListener('drop', e => {
      const chip = e.target.closest('.cat-chip');
      if (!chip || chip.dataset.cat === 'all') return;
      e.preventDefault();
      chip.classList.remove('drag-target-over');
      const id = e.dataTransfer.getData('text/plain') || activeDragId;
      const task = getTask(id);
      if (!task) return;
      /* Dropping on «بدون مهلت» takes the deadline off (it used to be a pill). */
      if (chip.dataset.flag === 'nodue') {
        if (task.dueDate) {
          updateTask(id, { dueDate: null });
          const el = listEl.querySelector(`[data-id="${id}"]`);
          if (el) {
            refreshDueChip(el, task);
            if (state.noDue) hideFromView(el);
          }
          updateCountersAndProgress();
        }
        return;
      }
      const targetCat = chip.dataset.cat;
      if (task.cat !== targetCat) {
        updateTask(id, { cat: targetCat });
        chip.classList.remove('drop-pop');
        void chip.offsetWidth;
        chip.classList.add('drop-pop');
        setTimeout(() => chip.classList.remove('drop-pop'), 260);
        const el = listEl.querySelector(`[data-id="${id}"]`);
        if (el) {
          if (state.catFilter !== 'all' && state.catFilter !== targetCat) {
            hideFromView(el);
          } else {
            updateTaskRow(el, task);
          }
        }
        updateCountersAndProgress();
      }
    });
  }

  /* Cross-section drag: Filter buttons (#filters) */
  const filtersBar = $('#filters');
  if (filtersBar) {
    filtersBar.addEventListener('dragover', e => {
      const btn = e.target.closest('button[data-filter]');
      if (!btn) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      filtersBar.querySelectorAll('button.drag-target-over').forEach(b => {
        if (b !== btn) b.classList.remove('drag-target-over');
      });
      btn.classList.add('drag-target-over');
    });
    filtersBar.addEventListener('dragleave', e => {
      const btn = e.target.closest('button[data-filter]');
      if (btn && !btn.contains(e.relatedTarget)) {
        btn.classList.remove('drag-target-over');
      }
    });
    filtersBar.addEventListener('drop', e => {
      const btn = e.target.closest('button[data-filter]');
      if (!btn) return;
      e.preventDefault();
      btn.classList.remove('drag-target-over');
      const id = e.dataTransfer.getData('text/plain') || activeDragId;
      const task = getTask(id);
      if (!task) return;
      const f = btn.dataset.filter;
      btn.classList.remove('drop-pop');
      void btn.offsetWidth;
      btn.classList.add('drop-pop');
      setTimeout(() => btn.classList.remove('drop-pop'), 260);

      if (f === 'done' && !task.done) {
        setTaskDone(task.id, true);
        const el = listEl.querySelector(`[data-id="${task.id}"]`);
        if (el) {
          el.classList.toggle('done', true);
          refreshDueChip(el, task);
          if (!matches(task)) hideFromView(el);
        }
        updateCountersAndProgress();
      } else if (f === 'active' && task.done) {
        setTaskDone(task.id, false);
        const el = listEl.querySelector(`[data-id="${task.id}"]`);
        if (el) {
          el.classList.toggle('done', false);
          refreshDueChip(el, task);
          if (!matches(task)) hideFromView(el);
        }
        updateCountersAndProgress();
      }
    });
  }

  /* Cross-section drag: Today nav tabs ([data-page="today"]) */
  document.querySelectorAll('[data-page="today"]').forEach(tab => {
    tab.addEventListener('dragover', e => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      tab.classList.add('drag-target-over');
    });
    tab.addEventListener('dragleave', e => {
      if (!tab.contains(e.relatedTarget)) tab.classList.remove('drag-target-over');
    });
    tab.addEventListener('drop', e => {
      e.preventDefault();
      tab.classList.remove('drag-target-over');
      const id = e.dataTransfer.getData('text/plain') || activeDragId;
      const task = getTask(id);
      if (!task) return;
      updateTask(id, { dueDate: dueKeyFromOffset(0) });
      tab.classList.remove('drop-pop');
      void tab.offsetWidth;
      tab.classList.add('drop-pop');
      setTimeout(() => tab.classList.remove('drop-pop'), 260);
      const el = listEl.querySelector(`[data-id="${id}"]`);
      if (el) {
        refreshDueChip(el, task);
        if (state.noDue) hideFromView(el);
      }
      updateCountersAndProgress();
    });
  });

  window.addEventListener('dragend', clearDragVisuals);

  /* Clear-search button with 120ms debounce */
  const searchInput = $('#searchInput'), searchClear = $('#searchClear');
  if (searchInput && searchClear) {
    let sT = null;
    searchInput.addEventListener('input', () => {
      searchClear.hidden = !searchInput.value;
      clearTimeout(sT);
      sT = setTimeout(() => {
        state.query = searchInput.value.trim();
        renderList();
      }, 120);
    });
    searchClear.addEventListener('click', () => {
      clearTimeout(sT);
      searchInput.value = ''; state.query = ''; searchClear.hidden = true;
      renderList(); searchInput.focus();
    });
  }

  /* Undo button */
  const undoBtn = $('#undoBtn');
  if (undoBtn) undoBtn.addEventListener('click', performUndo);
}

/* ── Add Form ── */
export function initAddForm() {
  const formEl = $('#addForm');
  if (!formEl) return;
  if (initializedForms.has(formEl)) return;
  initializedForms.add(formEl);
  /* The four option rows live behind «جزئیات». The text box alone is the fast
     path (the parser fills the rest from the sentence); the dot on the toggle says
     that something other than the defaults is already chosen, so a collapsed form
     never hides a setting that is about to be applied. */
  const more = $('#addMore'), moreBtn = $('#addMoreToggle'), addErr = $('#addError');
  const hasDetails = () => state.selPri !== 'mid' || state.selDue !== 'none' || state.selDur != null;
  const syncMoreBtn = () => { if (moreBtn) moreBtn.classList.toggle('has-values', hasDetails()); };
  /* Details that came from the typed sentence, as opposed to a chip the person
     tapped. Only these are given back when the sentence stops saying them, and
     when the task is saved — otherwise «فردا ۳۰ دقیقه #خرید» left tomorrow, thirty
     minutes and the shopping category on every task typed afterwards, and with
     the rows folded away nothing on screen said so. A tapped chip stays sticky. */
  const fromText = { due: false, dur: false };
  const resetDetail = key => {
    fromText[key] = false;
    if (key === 'due') {
      state.selDue = 'none';
      if (typeof renderDueRow === 'function') renderDueRow();
    } else if (key === 'dur') {
      state.selDur = null;
      $('#durRow .sel')?.classList.remove('sel');
      $('#durRow button[data-dur="none"]')?.classList.add('sel');
    }
    syncMoreBtn();
  };
  if (more && moreBtn) {
    moreBtn.addEventListener('click', () => {
      const open = more.hidden;
      more.hidden = !open;
      moreBtn.setAttribute('aria-expanded', String(open));
    });
  }

  const kindSeg = $('#addKindSeg');
  const taskInputEl = $('#taskInput');
  const syncKindUI = () => {
    if (!kindSeg) return;
    kindSeg.querySelectorAll('.add-kind-btn').forEach(b => {
      const on = b.dataset.kind === (state.selKind || 'task');
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    });
    if (taskInputEl) {
      taskInputEl.placeholder = state.selKind === 'goal'
        ? 'عنوان هدف یا دوره (مثلاً زبان انگلیسی)…'
        : 'یه کار جدید بنویس…';
    }
  };
  if (kindSeg) {
    kindSeg.addEventListener('click', e => {
      const b = e.target.closest('.add-kind-btn');
      if (!b) return;
      state.selKind = b.dataset.kind === 'goal' ? 'goal' : 'task';
      syncKindUI();
      taskInputEl?.focus();
    });
  }

  $('#priRow').addEventListener('click', e => {
    const b = e.target.closest('button[data-p]'); if (!b) return;
    document.querySelector('.pri-row .sel')?.classList.remove('sel');
    b.classList.add('sel'); state.selPri = b.dataset.p;
  });
  /* The category is no longer chosen in this form: the chips bar above the list is
     the one place that holds it. A task is filed under the category chip that is
     open (or under #tag from the sentence), and the row's chip or the edit sheet
     changes it afterwards. */
  /* Due date row: quick options امروز/فردا/پس‌فردا + Jalali picker for a custom date */
  const dueRow = $('#dueRow');
  const dueCustomBtn = $('#dueCustom');
  const renderDueRow = () => {
    if (!dueRow || !dueCustomBtn) return;
    syncMoreBtn();
    dueRow.querySelectorAll('button[data-due]').forEach(b => b.classList.remove('sel'));
    if (/^\d{4}-\d{2}-\d{2}$/.test(state.selDue)) {
      dueCustomBtn.classList.add('sel');
      dueCustomBtn.textContent = formatJalaliDate(new Date(state.selDue + 'T00:00:00'));
    } else {
      const q = dueRow.querySelector(`button[data-due="${state.selDue}"]`);
      if (q) q.classList.add('sel');
      dueCustomBtn.textContent = 'تاریخ…';
    }
  };
  dueRow.addEventListener('click', e => {
    const b = e.target.closest('button[data-due]'); if (!b) return;
    fromText.due = false;
    if (b.dataset.due === 'custom') {
      openDuePicker({
        current: /^\d{4}-\d{2}-\d{2}$/.test(state.selDue) ? state.selDue : null,
        onPick: key => { state.selDue = key; renderDueRow(); },
      });
      return;
    }
    state.selDue = b.dataset.due;
    renderDueRow();
  });
  renderDueRow();

  /* Duration row: presets, plus a custom minute input with validation */
  const durInput = $('#durCustom');
  const durHint = $('#durHint');
  const showDurHint = show => {
    if (durHint) {
      durHint.textContent = 'زمان باید عددی صحیح بین ۱ تا ۴۸۰ دقیقه باشه';
      durHint.hidden = !show;
    }
  };
  $('#durRow').addEventListener('click', e => {
    const b = e.target.closest('button[data-dur]'); if (!b) return;
    fromText.dur = false;
    $('#durRow .sel')?.classList.remove('sel');
    b.classList.add('sel');
    const v = b.dataset.dur;
    if (v === 'custom') {
      if (durInput) { durInput.hidden = false; durInput.focus(); }
      state.selDur = parseDurationMin(durInput ? durInput.value : null);
    } else {
      if (durInput) { durInput.hidden = true; durInput.value = ''; }
      state.selDur = v === 'none' ? null : Number(v);
    }
    showDurHint(false);
  });
  if (durInput) {
    durInput.addEventListener('input', () => {
      state.selDur = parseDurationMin(durInput.value);
      showDurHint(durInput.value !== '' && state.selDur === null);
    });
    durInput.addEventListener('blur', () => { if (durInput.value === '') showDurHint(false); });
  }

  const taskInput = $('#taskInput');
  const taskPreview = $('#taskQuickAddPreview');
  let quickAddTimer = null;
  if (taskInput && taskPreview) {
    /* A token the parser set aside has no raw span in `parsed.tokens` yet, so
       the × used to be a dead button: the chip vanished, then the next
       keystroke parsed the same text and brought it straight back. The
       dismissed spellings are remembered and filtered out of every preview
       until the input changes under them. */
    const dismissed = new Set();
    const withoutDismissed = parsed => {
      if (!dismissed.size || !parsed.ignored) return parsed;
      const ignored = parsed.ignored.filter(t => !dismissed.has(t));
      return ignored.length === parsed.ignored.length ? parsed : { ...parsed, ignored };
    };

    const processQuickAdd = () => {
      const raw = taskInput.value;
      const parsed = withoutDismissed(parseQuickAdd(raw));
      /* A dismissed spelling is forgotten as soon as it is really gone from the
         field: retyping «ساعت ۲۵» afterwards is a fresh, deliberate act. */
      for (const token of dismissed) if (!raw.includes(token)) dismissed.delete(token);
      renderQuickAddPreview(taskPreview, parsed, key => {
        if (key === 'due') state.selDue = 'none';
        if (key === 'dur') state.selDur = null;
        if (key === 'ignored') {
          (parsed.ignored || []).forEach(t => {
            dismissed.add(t);
            taskInput.value = stripQuickAddToken(taskInput.value, t);
          });
          processQuickAdd();
          return;
        }
        renderDueRow();
        const token = parsed.tokens?.[key];
        if (token) {
          taskInput.value = stripQuickAddToken(taskInput.value, token);
          processQuickAdd();
        } else {
          taskPreview.querySelector(`[data-key="${key}"]`)?.remove();
          if (!taskPreview.children.length) taskPreview.hidden = true;
        }
      });
      if (parsed.dueDate) {
        state.selDue = parsed.dueDate; fromText.due = true;
        renderDueRow();
      } else if (fromText.due) resetDetail('due');
      if (parsed.durationMin) {
        state.selDur = parsed.durationMin; fromText.dur = true;
        $('#durRow .sel')?.classList.remove('sel');
        $(`#durRow button[data-dur="${parsed.durationMin}"]`)?.classList.add('sel');
      } else if (fromText.dur) resetDetail('dur');
    };

    taskInput.addEventListener('input', () => {
      clearTimeout(quickAddTimer);
      quickAddTimer = setTimeout(processQuickAdd, 120);
    });
  }

  /* Every chip, picker and parsed token ends up in `state`; one listener per kind
     of event on the form keeps the toggle's dot and the empty-submit message in
     step with it, instead of a call in each of those handlers. */
  $('#addForm').addEventListener('click', syncMoreBtn);
  $('#addForm').addEventListener('input', () => {
    syncMoreBtn();
    if (addErr) addErr.hidden = true;
    $('#taskInput')?.removeAttribute('aria-invalid');
  });

  $('#addForm').addEventListener('submit', e => {
    e.preventDefault();
    clearTimeout(quickAddTimer);
    /* `e.currentTarget` is null once the handler has returned, so the timeout
       below must hold the form itself — reading it there threw, and the red
       shake border was never taken off again. */
    const form = e.currentTarget;
    const input = $('#taskInput'), raw = input ? input.value.trim() : '';
    if (!raw) {
      form.classList.add('shake'); setTimeout(() => form.classList.remove('shake'), 350);
      /* A shake alone says «no» without saying why. */
      if (addErr) addErr.hidden = false;
      if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
      return;
    }
    if (addErr) addErr.hidden = true;
    if (input) input.removeAttribute('aria-invalid');
    const parsed = parseQuickAdd(raw);
    const text = parsed.text || raw;
    const dueVal = parsed.dueDate || (state.selDue === 'none' ? undefined
      : /^\d{4}-\d{2}-\d{2}$/.test(state.selDue) ? state.selDue : dueKeyFromOffset(Number(state.selDue)));
    const catVal = parsed.cat || (state.catFilter !== 'all' ? state.catFilter : 'misc');
    const durVal = parsed.durationMin !== null ? parsed.durationMin : state.selDur;
    const timeSpan = (parsed.timeFrom !== null && parsed.timeTo !== null) ? { from: parsed.timeFrom, to: parsed.timeTo } : null;
    const isNewGoal = state.selKind === 'goal';
    const task = addTask(text, state.selPri, catVal, dueVal, durVal, timeSpan, isNewGoal ? { kind: 'goal', autoComplete: true } : {});
    if (isNewGoal) {
      state.selKind = 'task';
      syncKindUI();
    }
    const addBtn = e.currentTarget.querySelector('.add-btn');
    if (addBtn) {
      addBtn.classList.remove('add-pop');
      void addBtn.offsetWidth;
      addBtn.classList.add('add-pop');
      setTimeout(() => addBtn.classList.remove('add-pop'), 340);
    }
    if (visible().includes(task)) {
      const el = createTaskEl(task);
      const lEl = getListEl();
      if (lEl) lEl.prepend(el);
      renderedCount++;
      // Glow highlight on the newly added task
      el.classList.add('just-added');
      setTimeout(() => el.classList.remove('just-added'), 1500);
    }
    updateEmpty();
    updateCountersAndProgress();
    if (taskPreview) { taskPreview.hidden = true; taskPreview.innerHTML = ''; }
    input.value = ''; input.focus();
    for (const key of ['due', 'dur']) if (fromText[key]) resetDetail(key);
    // Hide the clear-search button
    const sc = $('#searchClear'); if (sc) sc.hidden = true;
    if (isNewGoal && task?.id) {
      setTimeout(() => openGoalSheet(task.id), 40);
    }
  });
}
