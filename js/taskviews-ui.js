/* ═══ Todoist-Grade Task Views & Shared Task Inspector UI ═══
   Apple-minimalist Inbox & Upcoming workspace:
     · Separate per-view Display preferences with click-outside & reset
     · Fixed Persian NLP Quick Add (`parsed.text` + time span + confirmation hint)
     · Chip-based metadata (zero bidi dot collisions) + keyboard-accessible rows
     · Expandable Overdue triage accordion with exact-date Undo
     · 14-day Jalali horizon with standard single-letter weekdays & inline day add
     · Bulk bar with Select All, Project move, and Undo delete
     · Shared Task Inspector with Label toggles, custom date input & focus restore

   Security: all user-authored text is rendered through textContent only. */

import { $, faNum, dayKey, shiftKey, formatDuration } from './utils.js';
import { state } from './state.js';
import { readJSON, scheduleSave } from './store.js';
import { subscribe } from './bus.js';
import { createTask, updateTask, softDeleteTask, restoreTask, getTaskById } from './taskrepo.js';
import { REPEAT_LABELS } from './task-recurrence.js';
import { calcTreeProgress, addTreeNode, toggleTreeNode, removeTreeNode, isGoalTask } from './subtask-tree.js';
import { openGoalSheet } from './goal-sheet.js';
import { parseQuickAdd, dueLabel } from './quickadd.js';
import { dateToJalali, JALALI_MONTHS } from './jalali.js';
import { showNotice } from './dialog.js';
import { openFocus } from './focus.js';
import { resolveTaskProjectId, projectColorVar } from './projects-data.js';
import { getProjects, getProjectById, getSections, getLabels } from './projects-repo.js';
import {
  DISPLAY_OPTS_KEY,
  defaultDisplayOptsFor,
  normalizeViewDisplayPrefs,
  isDefaultDisplayOpts,
  isInboxTask,
  isOverdueTask,
  isUpcomingTask,
  applyDisplayOptions,
  buildUpcomingView,
} from './taskviews-data.js';

let initialized = false;
let activeView = null; // 'inbox' | 'upcoming' | null
let displayOpen = false;
let viewPrefs = null;
let bulkMode = false;
const selectedIds = new Set();
let inspectedId = null;
let lastInspectorOpener = null;
let overdueExpanded = false;
let inlineAddDay = null;
let pinnedDayKey = null;

const SVG_NS = 'http://www.w3.org/2000/svg';

const PRI_COLORS = {
  high: 'var(--color-danger)',
  mid: 'var(--color-warning)',
  low: 'var(--color-success)',
};

const WEEK_NAMES = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
const WEEK_LETTERS = ['ی', 'د', 'س', 'چ', 'پ', 'ج', 'ش'];

const FILTER_LABELS = {
  overdue: 'عقب‌افتاده',
  nodue: 'بدون مهلت',
  recurring: 'تکراردار',
  subtasks: 'دارای زیرکار',
};
const SORT_LABELS = {
  priority: 'اولویت',
  due: 'مهلت',
  duration: 'مدت',
  created: 'جدیدترین',
};

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) node.style.setProperty(sk, sv);
    } else node.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function makeSvg(paths, { size = 16, strokeWidth = 2, className = '' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

const ICONS = {
  inbox: (s = 17) => makeSvg([
    'M22 12h-6l-2 3h-4l-2-3H2',
    'M5.45 5.11L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.45-6.89A2 2 0 0016.76 4H7.24a2 2 0 00-1.79 1.11z',
  ], { size: s, strokeWidth: 1.9 }),
  upcoming: (s = 17) => makeSvg([
    'M6 5h12a2.5 2.5 0 0 1 2.5 2.5v10.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V7.5A2.5 2.5 0 0 1 6 5z',
    'M3.5 10h17', 'M8 3v4', 'M16 3v4', 'M8 14h3', 'M13 14h3',
  ], { size: s, strokeWidth: 1.9 }),
  backRtl: (s = 15) => makeSvg(['M9 6l6 6-6 6'], { size: s, strokeWidth: 2.1 }),
  arrowLeft: (s = 13) => makeSvg(['M19 12H5', 'M11 6l-6 6 6 6'], { size: s, strokeWidth: 2.1 }),
  sliders: (s = 14) => makeSvg([
    'M4 6h9', 'M17 6h3', 'M15 4v4',
    'M4 12h3', 'M11 12h9', 'M9 10v4',
    'M4 18h11', 'M19 18h1', 'M17 16v4',
  ], { size: s, strokeWidth: 2 }),
  check: (s = 12) => makeSvg(['M5 12.5l4.5 4.5L19 7'], { size: s, strokeWidth: 2.8 }),
  checkCircle: (s = 22) => makeSvg(['M21 12a9 9 0 1 1-9-9', 'M9 12l2 2 4-4'], { size: s, strokeWidth: 1.8 }),
  plus: (s = 15) => makeSvg(['M12 5v14', 'M5 12h14'], { size: s, strokeWidth: 2.2 }),
  close: (s = 13) => makeSvg(['M18 6 6 18', 'M6 6l12 12'], { size: s, strokeWidth: 2.1 }),
  chevronDown: (s = 13) => makeSvg(['M6 9l6 6 6-6'], { size: s, strokeWidth: 2.1 }),
  trash: (s = 14) => makeSvg(['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'], { size: s }),
  clock: (s = 11) => makeSvg(['M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', 'M12 7v5l3 2'], { size: s }),
  repeat: (s = 11) => makeSvg(['M17 2l4 4-4 4', 'M3 11V9a4 4 0 0 1 4-4h14', 'M7 22l-4-4 4-4', 'M21 13v2a4 4 0 0 1-4 4H3'], { size: s }),
  subtask: (s = 11) => makeSvg(['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'], { size: s }),
  cal: (s = 11) => makeSvg(['M4 7h16v13H4z', 'M8 3v4', 'M16 3v4', 'M4 11h16'], { size: s }),
  sun: (s = 12) => makeSvg(['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2v2', 'M12 20v2', 'M4.93 4.93l1.41 1.41', 'M17.66 17.66l1.41 1.41', 'M2 12h2', 'M20 12h2'], { size: s }),
  alert: (s = 14) => makeSvg(['M12 9v4', 'M12 17h.01', 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z'], { size: s }),
  tag: (s = 11) => makeSvg(['M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z', 'M7 7h.01'], { size: s }),
};

function getAllPrefs() {
  if (!viewPrefs) viewPrefs = normalizeViewDisplayPrefs(readJSON(DISPLAY_OPTS_KEY, null));
  return viewPrefs;
}

function getDisplayOpts(view = activeView || 'inbox') {
  const all = getAllPrefs();
  return all[view] || all.inbox;
}

function setDisplayOpts(patch, view = activeView || 'inbox') {
  const all = getAllPrefs();
  viewPrefs = normalizeViewDisplayPrefs({ ...all, [view]: { ...all[view], ...patch } });
  scheduleSave(DISPLAY_OPTS_KEY, viewPrefs);
  renderTaskView();
}

function resetDisplayOpts(view = activeView || 'inbox') {
  const all = getAllPrefs();
  viewPrefs = normalizeViewDisplayPrefs({ ...all, [view]: defaultDisplayOptsFor(view) });
  scheduleSave(DISPLAY_OPTS_KEY, viewPrefs);
  renderTaskView();
}

function jalaliShort(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return key || '';
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12);
  const j = dateToJalali(dt);
  return `${WEEK_NAMES[dt.getDay()]} ${faNum(j.jd)} ${JALALI_MONTHS[j.jm - 1]}`;
}

function projectOf(id) {
  return id ? getProjectById(id) : null;
}
function projectNameOf(id) {
  return projectOf(id)?.name || 'بدون پروژه';
}

function goToTodayPage() {
  closeTaskView();
  window.dispatchEvent(new CustomEvent('navigate', { detail: 'today' }));
}

/* ── Sidebar & More Sheet Triggers ── */
function buildNavBox(suffix) {
  const makeBtn = (view, label, iconFn) => el('button', {
    type: 'button',
    className: 'tv-nav-btn',
    'data-tv-view': view,
    onclick: () => {
      window.dispatchEvent(new CustomEvent('close-more-sheet'));
      openTaskView(view);
    },
  },
    iconFn(17),
    el('span', { className: 'tv-nav-name', text: label }),
    view === 'upcoming'
      ? el('span', { className: 'tv-nav-late', id: `tvLate-${suffix}`, hidden: true, 'aria-label': 'کارهای عقب‌افتاده' })
      : null,
    el('span', { className: 'tv-nav-count', id: `tvCount-${view}-${suffix}` }),
  );
  return el('div', { className: 'tv-nav-box', id: `tvNavBox-${suffix}` },
    makeBtn('inbox', 'صندوق ورودی', ICONS.inbox),
    makeBtn('upcoming', 'پیش‌رو', ICONS.upcoming),
  );
}

export function renderTaskViewBadges() {
  const today = dayKey(new Date());
  const tasks = Array.isArray(state.tasks) ? state.tasks : [];
  const inCount = tasks.filter(isInboxTask).length;
  const upCount = tasks.filter(t => isUpcomingTask(t, today)).length;
  const lateCount = tasks.filter(t => isOverdueTask(t, today)).length;
  for (const suffix of ['rail', 'more']) {
    const ic = $(`#tvCount-inbox-${suffix}`);
    if (ic) ic.textContent = inCount > 0 ? faNum(inCount) : '';
    const uc = $(`#tvCount-upcoming-${suffix}`);
    if (uc) uc.textContent = upCount > 0 ? faNum(upCount) : '';
    const lateEl = $(`#tvLate-${suffix}`);
    if (lateEl) {
      lateEl.hidden = lateCount === 0;
      lateEl.textContent = lateCount > 0 ? faNum(lateCount) : '';
      lateEl.setAttribute('aria-label', `${faNum(lateCount)} کار عقب‌افتاده`);
      lateEl.title = `${faNum(lateCount)} کار عقب‌افتاده`;
    }
  }
  document.querySelectorAll('.tv-nav-btn').forEach(b => {
    const isAct = activeView === b.dataset.tvView;
    b.classList.toggle('active', isAct);
    if (isAct) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}

/* ── Panel Shell ── */
function ensurePanel() {
  let panel = $('#taskViewPanel');
  if (panel) return panel;
  panel = el('section', {
    className: 'task-view-panel',
    id: 'taskViewPanel',
    role: 'region',
    'aria-label': 'نمای کارها',
    hidden: true,
  });
  document.body.appendChild(panel);
  return panel;
}

export function openTaskView(view, { expandOverdue = false } = {}) {
  if (!['inbox', 'upcoming'].includes(view)) return;
  window.dispatchEvent(new CustomEvent('close-workspace-panels', { detail: { except: 'taskview' } }));
  if (activeView !== view) closeInspector();
  activeView = view;
  displayOpen = false;
  bulkMode = false;
  inlineAddDay = null;
  pinnedDayKey = null;
  if (expandOverdue) overdueExpanded = true;
  selectedIds.clear();
  ensurePanel().hidden = false;
  document.body?.classList.add('task-view-open');
  renderTaskViewBadges();
  renderTaskView();
  window.dispatchEvent(new CustomEvent('workspace-panel-state'));
}

export function closeTaskView() {
  const panel = $('#taskViewPanel');
  const hadState = activeView !== null || document.body?.classList.contains('task-view-open');
  if ((!panel || panel.hidden) && !hadState) return;
  activeView = null;
  displayOpen = false;
  bulkMode = false;
  inlineAddDay = null;
  pinnedDayKey = null;
  selectedIds.clear();
  closeInspector();
  if (panel) panel.hidden = true;
  document.body?.classList.remove('task-view-open');
  renderTaskViewBadges();
  window.dispatchEvent(new CustomEvent('workspace-panel-state'));
}

/* ── Display Popover ── */
function buildDisplayPopover(view) {
  const opts = getDisplayOpts(view);
  const isInbox = view === 'inbox';
  const groupItems = isInbox
    ? [['none', 'بدون گروه'], ['priority', 'اولویت'], ['project', 'پروژه']]
    : [['due', 'روزانه'], ['priority', 'اولویت'], ['project', 'پروژه']];
  const filterItems = isInbox
    ? [['all', 'همه'], ['nodue', 'بی‌مهلت'], ['recurring', 'تکرار'], ['subtasks', 'زیرکار']]
    : [['all', 'همه'], ['overdue', 'عقب‌افتاده'], ['recurring', 'تکرار'], ['subtasks', 'زیرکار']];

  const makeSeg = (label, key, items) => el('div', { className: 'tv-pop-section' },
    el('span', { className: 'tv-pop-label', text: label }),
    el('div', { className: 'tv-pop-seg', role: 'group', 'aria-label': label },
      ...items.map(([val, txt]) => el('button', {
        type: 'button',
        className: `tv-pop-seg-btn${opts[key] === val ? ' active' : ''}`,
        'aria-pressed': String(opts[key] === val),
        text: txt,
        onclick: () => setDisplayOpts({ [key]: val }, view),
      })),
    ),
  );

  const makeChips = (label, key, items) => el('div', { className: 'tv-pop-section' },
    el('span', { className: 'tv-pop-label', text: label }),
    el('div', { className: 'tv-pop-chips', role: 'group', 'aria-label': label },
      ...items.map(([val, txt]) => el('button', {
        type: 'button',
        className: `tv-pop-chip${opts[key] === val ? ' active' : ''}`,
        'aria-pressed': String(opts[key] === val),
        text: txt,
        onclick: () => setDisplayOpts({ [key]: val }, view),
      })),
    ),
  );

  const doneChk = el('input', {
    type: 'checkbox',
    className: 'tv-switch-input',
    onchange: e => setDisplayOpts({ showDone: e.target.checked }, view),
  });
  doneChk.checked = opts.showDone;

  const isDirty = !isDefaultDisplayOpts(opts, view);
  return el('div', {
    className: 'tv-display-pop',
    id: 'tvDisplayPop',
    role: 'dialog',
    'aria-label': 'تنظیمات نمایش',
    hidden: !displayOpen,
  },
    makeSeg('چیدمان', 'layout', [['list', 'لیست'], ['board', 'برد']]),
    makeSeg('تراکم', 'density', [['default', 'معمولی'], ['compact', 'فشرده']]),
    makeChips('گروه‌بندی', 'groupBy', groupItems),
    makeChips('مرتب‌سازی', 'sortBy', [['manual', 'دستی'], ['priority', 'اولویت'], ['due', 'مهلت'], ['duration', 'مدت'], ['created', 'جدیدترین']]),
    makeChips('فیلتر', 'filter', filterItems),
    el('label', { className: 'tv-switch-row' },
      el('span', { text: 'نمایش انجام‌شده‌ها' }),
      doneChk,
      el('span', { className: 'tv-switch-track', 'aria-hidden': 'true' }),
    ),
    isDirty
      ? el('button', {
          type: 'button',
          className: 'tv-pop-reset',
          text: 'بازنشانی به حالت پیش‌فرض',
          onclick: () => resetDisplayOpts(view),
        })
      : null,
  );
}

/* ── Task Row (Keyboard Accessible + Clean Metadata Chips) ── */
function makeRow(task, labelsMap, { hideDate = false, quickToday = false } = {}) {
  const today = dayKey(new Date());
  const overdue = isOverdueTask(task, today);

  const chk = el('button', {
    type: 'button',
    className: 't-check',
    'aria-label': task.done ? 'برگرداندن کار به حالت باز' : 'انجام شد',
    style: { '--pr': PRI_COLORS[task.p || 'mid'] },
    onclick: () => {
      updateTask(task.id, { done: !task.done });
      renderTaskView();
    },
  }, ICONS.check(12));

  const metaChips = [];
  const pid = resolveTaskProjectId(task);
  const proj = projectOf(pid);
  if (proj) {
    const dot = el('span', { className: 'tv-meta-dot', 'aria-hidden': 'true' });
    dot.style.setProperty('--proj-dot-color', projectColorVar(proj.color));
    metaChips.push(el('span', { className: 'tv-meta-chip' }, dot, el('span', { text: proj.name })));
  }
  if (!hideDate && task.dueDate) {
    metaChips.push(el('span', { className: `tv-meta-chip${overdue ? ' is-overdue' : ''}` },
      ICONS.cal(11),
      el('span', { text: dueLabel(task.dueDate) }),
    ));
  }
  const dur = formatDuration(task.durationMin);
  if (dur) {
    metaChips.push(el('span', { className: 'tv-meta-chip' }, ICONS.clock(11), el('span', { text: dur })));
  }
  if (task.repeat && REPEAT_LABELS[task.repeat]) {
    metaChips.push(el('span', { className: 'tv-meta-chip' }, ICONS.repeat(11), el('span', { text: REPEAT_LABELS[task.repeat] })));
  }
  if (Array.isArray(task.subtasks) && task.subtasks.length) {
    const d = task.subtasks.filter(s => s.done).length;
    metaChips.push(el('span', { className: 'tv-meta-chip' },
      ICONS.subtask(11),
      el('span', { text: `${faNum(d)} از ${faNum(task.subtasks.length)}` }),
    ));
  }
  if (Array.isArray(task.labels) && task.labels.length) {
    for (const lid of task.labels) {
      const lbl = labelsMap.get(lid);
      if (!lbl) continue;
      metaChips.push(el('span', { className: 'tv-meta-chip is-label', text: `#${lbl.name}` }));
    }
  }

  let selChk = null;
  if (bulkMode) {
    selChk = el('input', {
      type: 'checkbox',
      className: 'tv-row-select',
      'aria-label': `انتخاب ${task.text}`,
      onchange: e => {
        if (e.target.checked) selectedIds.add(task.id);
        else selectedIds.delete(task.id);
        renderTaskView();
      },
    });
    selChk.checked = selectedIds.has(task.id);
  }

  const mainBtn = el('button', {
    type: 'button',
    className: 'tv-row-main',
    'aria-label': `جزئیات کار: ${task.text}`,
    onclick: e => {
      if (bulkMode) {
        if (selectedIds.has(task.id)) selectedIds.delete(task.id);
        else selectedIds.add(task.id);
        renderTaskView();
        return;
      }
      openInspector(task.id, e.currentTarget);
    },
  },
    el('span', { className: 'tv-row-title', text: task.text }),
    metaChips.length ? el('span', { className: 'tv-row-meta' }, ...metaChips) : null,
  );

  const quickBtn = quickToday && !bulkMode && !task.done
    ? el('button', {
        type: 'button',
        className: 'tv-row-quick',
        'aria-label': `انتقال ${task.text} به امروز`,
        title: 'انتقال به امروز',
        onclick: () => {
          const prevDue = task.dueDate || null;
          updateTask(task.id, { dueDate: today });
          renderTaskView();
          showNotice('به امروز منتقل شد.', {
            actionLabel: 'برگردون',
            onAction: () => { updateTask(task.id, { dueDate: prevDue }); renderTaskView(); },
          });
        },
      }, ICONS.sun(13), el('span', { text: 'امروز' }))
    : null;

  return el('li', {
    className: `tv-row${task.done ? ' done' : ''}${bulkMode && selectedIds.has(task.id) ? ' is-selected' : ''}`,
    draggable: bulkMode ? 'false' : 'true',
    'data-task-id': task.id,
    ondragstart: e => {
      try { e.dataTransfer.setData('text/plain', task.id); } catch { /* ignore */ }
    },
  }, selChk, chk, mainBtn, quickBtn);
}

/* ── Smart Quick Add Helper ── */
function handleSmartAdd(raw, defaultDueDate, { announceIfMoved = false } = {}) {
  const cleanRaw = raw.trim();
  if (!cleanRaw) return false;
  let parsed = {};
  try { parsed = parseQuickAdd(cleanRaw) || {}; } catch { parsed = {}; }
  const title = (parsed.text || cleanRaw).trim();
  if (!title) return false;
  const targetDue = parsed.dueDate || defaultDueDate || null;
  const res = createTask({
    text: title,
    cat: parsed.cat || 'misc',
    dueDate: targetDue,
    timeFrom: parsed.timeFrom ?? null,
    timeTo: parsed.timeTo ?? null,
    durationMin: parsed.durationMin || null,
  });
  if (!res.ok) return false;

  const hints = [];
  if (parsed.dueDate) hints.push(dueLabel(parsed.dueDate));
  if (parsed.durationMin) hints.push(formatDuration(parsed.durationMin));
  if (announceIfMoved && parsed.dueDate) {
    showNotice(`در پیش‌رو ثبت شد · ${hints.join(' · ')}`, {
      actionLabel: 'مشاهده',
      onAction: () => openTaskView('upcoming'),
    });
  } else if (hints.length) {
    showNotice(`ثبت شد · ${hints.join(' · ')}`);
  }
  return true;
}

/* ── Main Render ── */
export function renderTaskView() {
  const panel = $('#taskViewPanel');
  if (!panel || panel.hidden || !activeView) return;

  const today = dayKey(new Date());
  const isInbox = activeView === 'inbox';
  const opts = getDisplayOpts(activeView);
  const tasks = Array.isArray(state.tasks) ? state.tasks : [];
  const labelsMap = new Map(getLabels().map(l => [l.id, l]));
  const isDirty = !isDefaultDisplayOpts(opts, activeView);
  const inner = el('div', { className: 'tv-inner' });

  /* Top bar */
  inner.appendChild(el('div', { className: 'tv-top' },
    el('div', { className: 'tv-top-right' },
      el('button', { type: 'button', className: 'tv-back-btn', onclick: closeTaskView },
        ICONS.backRtl(15),
        el('span', { text: 'بازگشت' }),
      ),
    ),
    el('div', { className: 'tv-top-actions' },
      el('button', {
        type: 'button',
        className: `tv-top-btn${bulkMode ? ' is-active' : ''}`,
        'aria-pressed': String(bulkMode),
        text: bulkMode ? 'لغو انتخاب' : 'انتخاب',
        onclick: () => { bulkMode = !bulkMode; selectedIds.clear(); renderTaskView(); },
      }),
      el('button', {
        type: 'button',
        className: `tv-top-btn tv-display-trigger${isDirty ? ' has-active' : ''}`,
        id: 'tvDisplayBtn',
        'aria-haspopup': 'dialog',
        'aria-expanded': String(displayOpen),
        'aria-controls': 'tvDisplayPop',
        onclick: () => { displayOpen = !displayOpen; renderTaskView(); },
      },
        ICONS.sliders(14),
        el('span', { text: 'نمایش' }),
        isDirty ? el('span', { className: 'tv-dirty-dot', 'aria-hidden': 'true' }) : null,
      ),
      buildDisplayPopover(activeView),
    ),
  ));

  /* Heading */
  const inboxBase = tasks.filter(t => t && !t.deletedAt && (opts.showDone ? !t.dueDate : isInboxTask(t)));
  const overdueTasks = tasks.filter(t => isOverdueTask(t, today));

  inner.appendChild(el('div', { className: 'tv-head' },
    el('h1', { text: isInbox ? 'صندوق ورودی' : 'پیش‌رو' }),
    el('p', {
      className: 'tv-sub',
      text: isInbox
        ? 'هر کاری به ذهنت رسید ثبت کن؛ بعداً زمان یا پروژه‌اش را مشخص کن.'
        : 'افق ۱۴ روز آینده با امکان جابه‌جایی سریع بین روزها.',
    }),
  ));

  /* Active Filter / Sort Status Bar (no hidden modes!) */
  if (opts.filter !== 'all' || opts.sortBy !== 'manual') {
    const parts = [];
    if (opts.filter !== 'all') parts.push(`فیلتر: ${FILTER_LABELS[opts.filter] || opts.filter}`);
    if (opts.sortBy !== 'manual') parts.push(`مرتب‌سازی: ${SORT_LABELS[opts.sortBy] || opts.sortBy}`);
    inner.appendChild(el('div', { className: 'tv-filter-bar', role: 'status' },
      el('span', { text: parts.join(' — ') }),
      el('button', {
        type: 'button',
        className: 'tv-filter-clear',
        onclick: () => setDisplayOpts({ filter: 'all', sortBy: 'manual' }, activeView),
      }, ICONS.close(12), el('span', { text: 'پاک‌کردن' })),
    ));
  }

  /* Overdue: quiet jump pill in Inbox vs full expandable Accordion in Upcoming */
  if (overdueTasks.length > 0) {
    if (isInbox) {
      inner.appendChild(el('div', { className: 'tv-overdue-pill' },
        el('span', { className: 'tv-overdue-copy' },
          ICONS.alert(14),
          el('span', { text: `${faNum(overdueTasks.length)} کار عقب‌افتاده در پیش‌رو` }),
        ),
        el('button', {
          type: 'button',
          className: 'tv-overdue-link',
          onclick: () => openTaskView('upcoming', { expandOverdue: true }),
        }, el('span', { text: 'بررسی' }), ICONS.arrowLeft(12)),
      ));
    } else {
      const box = el('div', { className: 'tv-overdue-box' });
      box.appendChild(el('div', { className: 'tv-overdue-head' },
        el('button', {
          type: 'button',
          className: 'tv-overdue-toggle',
          'aria-expanded': String(overdueExpanded),
          onclick: () => { overdueExpanded = !overdueExpanded; renderTaskView(); },
        },
          ICONS.chevronDown(13),
          ICONS.alert(14),
          el('span', { text: `${faNum(overdueTasks.length)} کار عقب‌افتاده` }),
        ),
        el('button', {
          type: 'button',
          className: 'tv-overdue-moveall',
          text: 'انتقال همه به امروز',
          onclick: () => {
            const snapshot = overdueTasks.map(t => ({ id: t.id, prevDue: t.dueDate }));
            for (const s of snapshot) updateTask(s.id, { dueDate: today });
            overdueExpanded = false;
            renderTaskView();
            showNotice(`${faNum(snapshot.length)} کار به امروز منتقل شد.`, {
              actionLabel: 'برگردون',
              onAction: () => {
                for (const s of snapshot) updateTask(s.id, { dueDate: s.prevDue });
                renderTaskView();
              },
            });
          },
        }),
      ));
      if (overdueExpanded) {
        const list = el('ul', { className: 'tv-overdue-list' });
        for (const t of overdueTasks) list.appendChild(makeRow(t, labelsMap, { quickToday: true }));
        box.appendChild(list);
      }
      inner.appendChild(box);
    }
  }

  /* Quick Add Bar (Persian NLP fixed!) */
  const addInput = el('input', {
    type: 'text',
    maxlength: '160',
    placeholder: isInbox
      ? 'کار جدید… (مثلاً: تماس فردا ۳۰ دقیقه)'
      : 'کار جدید برای امروز یا تاریخ دلخواه…',
    'aria-label': 'افزودن سریع کار',
  });
  inner.appendChild(el('form', {
    className: 'tv-add-form',
    autocomplete: 'off',
    onsubmit: e => {
      e.preventDefault();
      if (handleSmartAdd(addInput.value, isInbox ? null : today, { announceIfMoved: isInbox })) {
        addInput.value = '';
        renderTaskView();
      }
    },
  },
    addInput,
    el('button', { type: 'submit', className: 'tv-add-submit', 'aria-label': 'افزودن کار' }, ICONS.plus(16)),
  ));

  /* Gather visible task IDs for Select All in Bulk mode */
  let visibleIds = [];

  /* Content */
  if (isInbox) {
    const groups = applyDisplayOptions(inboxBase, opts, { todayStr: today, projectNameOf });
    visibleIds = groups.flatMap(g => g.items.map(t => t.id));
    const wrap = el('div', { className: `tv-groups${opts.layout === 'board' ? ' is-board' : ''}${opts.density === 'compact' ? ' is-compact' : ''}` });
    for (const g of groups) {
      const list = el('ul', { className: 'tv-list' });
      if (!g.items.length) {
        list.appendChild(el('li', { className: 'tv-empty' },
          ICONS.checkCircle(26),
          el('strong', { text: opts.filter !== 'all' ? 'کاری با این فیلتر پیدا نشد.' : 'صندوق ورودی خالی است.' }),
          el('span', { text: opts.filter !== 'all' ? 'فیلتر را پاک کن تا همهٔ کارها دیده شوند.' : 'همه‌چیز سر جای خودش است.' }),
          opts.filter === 'all'
            ? el('button', { type: 'button', className: 'tv-empty-cta', text: 'رفتن به امروز', onclick: goToTodayPage })
            : null,
        ));
      } else {
        for (const t of g.items) list.appendChild(makeRow(t, labelsMap, { quickToday: true }));
      }
      wrap.appendChild(el('div', { className: 'tv-group' },
        groups.length > 1 || opts.layout === 'board'
          ? el('div', { className: 'tv-group-head' },
              el('span', { text: g.label }),
              el('span', { className: 'tv-group-count', text: faNum(g.items.length) }),
            )
          : null,
        list,
      ));
    }
    inner.appendChild(wrap);
  } else {
    const { buckets, later, groups: nonDayGroups } = buildUpcomingView(tasks, opts, { todayStr: today, days: 14, projectNameOf });

    /* 14-day Horizon Strip (Apple Calendar iOS standard single-letter Persian weekdays) */
    const strip = el('div', { className: 'tv-horizon', role: 'list', 'aria-label': '۱۴ روز آینده' });
    for (const b of buckets) {
      const [y, m, d] = b.dateKey.split('-').map(Number);
      const dt = new Date(y, m - 1, d, 12);
      const j = dateToJalali(dt);
      const fullLabel = jalaliShort(b.dateKey);
      const dots = el('span', { className: 'tv-day-dots', 'aria-hidden': 'true' });
      for (let i = 0; i < Math.min(3, b.count); i++) dots.appendChild(el('i'));

      const pill = el('button', {
        type: 'button',
        className: `tv-day-pill${b.offset === 0 ? ' today' : ''}${pinnedDayKey === b.dateKey ? ' is-pinned' : ''}`,
        'aria-label': `${fullLabel}${b.count ? `، ${faNum(b.count)} کار` : ''}`,
        title: fullLabel,
        onclick: () => {
          pinnedDayKey = b.dateKey;
          if (opts.groupBy !== 'due') {
            setDisplayOpts({ groupBy: 'due' }, 'upcoming');
          } else if (b.items.length === 0) {
            inlineAddDay = b.dateKey;
          }
          renderTaskView();
          setTimeout(() => {
            panel.querySelector(`[data-day-bucket="${b.dateKey}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 20);
        },
        ondragover: e => { e.preventDefault(); pill.classList.add('drag-over'); },
        ondragleave: () => pill.classList.remove('drag-over'),
        ondrop: e => {
          e.preventDefault();
          pill.classList.remove('drag-over');
          const taskId = e.dataTransfer?.getData('text/plain');
          if (taskId) {
            const prev = getTaskById(taskId)?.dueDate || null;
            updateTask(taskId, { dueDate: b.dateKey });
            renderTaskView();
            showNotice(`کار به ${fullLabel} منتقل شد.`, {
              actionLabel: 'برگردون',
              onAction: () => { updateTask(taskId, { dueDate: prev }); renderTaskView(); },
            });
          }
        },
      },
        el('span', { className: 'tv-day-ltr', text: WEEK_LETTERS[dt.getDay()] }),
        el('strong', { text: faNum(j.jd) }),
        dots,
      );
      strip.appendChild(pill);
    }
    inner.appendChild(strip);

    const groupsWrap = el('div', { className: `tv-groups${opts.layout === 'board' ? ' is-board' : ''}${opts.density === 'compact' ? ' is-compact' : ''}` });

    if (nonDayGroups) {
      visibleIds = nonDayGroups.flatMap(g => g.items.map(t => t.id));
      if (!nonDayGroups.length) {
        groupsWrap.appendChild(el('div', { className: 'tv-empty' },
          ICONS.checkCircle(26),
          el('strong', { text: 'کاری با این فیلتر در روزهای پیش‌رو نیست.' }),
        ));
      } else {
        for (const g of nonDayGroups) {
          const list = el('ul', { className: 'tv-list' });
          for (const t of g.items) list.appendChild(makeRow(t, labelsMap));
          groupsWrap.appendChild(el('div', { className: 'tv-group' },
            el('div', { className: 'tv-group-head' },
              el('span', { text: g.label }),
              el('span', { className: 'tv-group-count', text: faNum(g.items.length) }),
            ),
            list,
          ));
        }
      }
    } else {
      for (const b of buckets) {
        const forceShow = pinnedDayKey === b.dateKey || inlineAddDay === b.dateKey;
        const hideEmptyFar = b.offset > 6 && b.items.length === 0 && !forceShow;
        if (hideEmptyFar) continue;
        if (opts.filter !== 'all' && b.items.length === 0 && !forceShow) continue;

        visibleIds.push(...b.items.map(t => t.id));
        const dayPrefix = b.offset === 0 ? 'امروز · ' : b.offset === 1 ? 'فردا · ' : '';
        const gEl = el('div', {
          className: `tv-group${b.items.length === 0 && opts.layout !== 'board' ? ' is-empty-day' : ''}`,
          'data-day-bucket': b.dateKey,
          ondragover: e => { e.preventDefault(); gEl.classList.add('drag-over'); },
          ondragleave: () => gEl.classList.remove('drag-over'),
          ondrop: e => {
            e.preventDefault();
            gEl.classList.remove('drag-over');
            const taskId = e.dataTransfer?.getData('text/plain');
            if (taskId) {
              updateTask(taskId, { dueDate: b.dateKey });
              renderTaskView();
            }
          },
        });

        gEl.appendChild(el('div', { className: 'tv-group-head' },
          el('span', { text: `${dayPrefix}${jalaliShort(b.dateKey)}` }),
          b.items.length > 0 ? el('span', { className: 'tv-group-count', text: faNum(b.items.length) }) : null,
        ));

        if (b.items.length > 0) {
          const list = el('ul', { className: 'tv-list' });
          for (const t of b.items) list.appendChild(makeRow(t, labelsMap, { hideDate: true }));
          gEl.appendChild(list);
        }

        if (inlineAddDay === b.dateKey) {
          const dIn = el('input', {
            type: 'text',
            className: 'tv-inline-day-input',
            maxlength: '140',
            placeholder: `کار جدید برای ${jalaliShort(b.dateKey)}…`,
            'aria-label': `افزودن کار در ${jalaliShort(b.dateKey)}`,
          });
          gEl.appendChild(el('form', {
            className: 'tv-inline-day-form',
            autocomplete: 'off',
            onsubmit: e => {
              e.preventDefault();
              if (handleSmartAdd(dIn.value, b.dateKey)) {
                inlineAddDay = null;
                renderTaskView();
              }
            },
          },
            dIn,
            el('button', { type: 'submit', className: 'tv-inline-icon is-accent', 'aria-label': 'ثبت' }, ICONS.check(13)),
            el('button', {
              type: 'button',
              className: 'tv-inline-icon',
              'aria-label': 'انصراف',
              onclick: () => { inlineAddDay = null; renderTaskView(); },
            }, ICONS.close(13)),
          ));
          setTimeout(() => dIn.focus(), 0);
        } else if (b.items.length === 0) {
          gEl.appendChild(el('button', {
            type: 'button',
            className: 'tv-empty-day-btn',
            onclick: () => { inlineAddDay = b.dateKey; renderTaskView(); },
          }, ICONS.plus(13), el('span', { text: `افزودن کار در ${dayPrefix || ''}${jalaliShort(b.dateKey)}` })));
        }

        groupsWrap.appendChild(gEl);
      }

      if (later.length > 0) {
        visibleIds.push(...later.map(t => t.id));
        const list = el('ul', { className: 'tv-list' });
        for (const t of later) list.appendChild(makeRow(t, labelsMap));
        groupsWrap.appendChild(el('div', { className: 'tv-group' },
          el('div', { className: 'tv-group-head' },
            el('span', { text: 'بعداً' }),
            el('span', { className: 'tv-group-count', text: faNum(later.length) }),
          ),
          list,
        ));
      }

      if (!groupsWrap.childNodes.length) {
        groupsWrap.appendChild(el('div', { className: 'tv-empty' },
          ICONS.checkCircle(26),
          el('strong', { text: 'همهٔ روزهای پیش‌رو خالی است.' }),
        ));
      }
    }
    inner.appendChild(groupsWrap);
  }

  /* Bulk Action Bar (placed cleanly below Quick Add when active) */
  if (bulkMode) {
    const allSel = visibleIds.length > 0 && visibleIds.every(id => selectedIds.has(id));
    const projList = getProjects();
    const projMoveSel = projList.length > 0
      ? el('select', {
          className: 'tv-bulk-select',
          'aria-label': 'انتقال گروهی به پروژه',
          onchange: e => {
            const pid = e.target.value;
            if (!pid) return;
            for (const id of selectedIds) updateTask(id, { projectId: pid === '__none__' ? null : pid });
            showNotice(`${faNum(selectedIds.size)} کار منتقل شد.`);
            selectedIds.clear(); bulkMode = false; renderTaskView();
          },
        },
          el('option', { value: '', text: 'پروژه…' }),
          el('option', { value: '__none__', text: 'بدون پروژه' }),
          ...projList.map(p => el('option', { value: p.id, text: p.name })),
        )
      : null;

    const bulkBar = el('div', { className: 'tv-bulk-bar' },
      el('div', { className: 'tv-bulk-meta' },
        el('button', {
          type: 'button',
          className: 'tv-bulk-btn',
          text: allSel ? 'لغو همه' : 'انتخاب همه',
          onclick: () => {
            if (allSel) selectedIds.clear();
            else for (const id of visibleIds) selectedIds.add(id);
            renderTaskView();
          },
        }),
        el('span', { text: `${faNum(selectedIds.size)} انتخاب شده` }),
      ),
      selectedIds.size > 0
        ? el('div', { className: 'tv-bulk-actions' },
            el('button', {
              type: 'button', className: 'tv-bulk-btn', text: 'انجام شد',
              onclick: () => {
                for (const id of selectedIds) updateTask(id, { done: true });
                selectedIds.clear(); bulkMode = false; renderTaskView();
              },
            }),
            el('button', {
              type: 'button', className: 'tv-bulk-btn', text: 'امروز',
              onclick: () => {
                for (const id of selectedIds) updateTask(id, { dueDate: today });
                selectedIds.clear(); bulkMode = false; renderTaskView();
              },
            }),
            projMoveSel,
            el('button', {
              type: 'button', className: 'tv-bulk-btn', text: 'اولویت زیاد',
              onclick: () => {
                for (const id of selectedIds) updateTask(id, { p: 'high' });
                selectedIds.clear(); bulkMode = false; renderTaskView();
              },
            }),
            el('button', {
              type: 'button', className: 'tv-bulk-btn is-danger', text: 'حذف',
              onclick: () => {
                const deleted = [...selectedIds];
                for (const id of deleted) softDeleteTask(id);
                selectedIds.clear(); bulkMode = false; renderTaskView();
                showNotice(`${faNum(deleted.length)} کار حذف شد.`, {
                  actionLabel: 'برگردون',
                  onAction: () => {
                    for (const id of deleted) restoreTask(id);
                    renderTaskView();
                  },
                });
              },
            }),
          )
        : null,
    );
    const addForm = inner.querySelector('.tv-add-form');
    if (addForm) inner.insertBefore(bulkBar, addForm.nextSibling);
    else inner.appendChild(bulkBar);
  }

  panel.replaceChildren(inner);
}

/* ── Shared Task Inspector Side-Panel ── */
function ensureInspector() {
  let ins = $('#taskInspector');
  if (ins) return ins;
  ins = el('aside', {
    className: 'task-inspector',
    id: 'taskInspector',
    role: 'dialog',
    'aria-modal': 'false',
    'aria-label': 'جزئیات کار',
    hidden: true,
  });
  document.body.appendChild(ins);
  return ins;
}

export function openInspector(taskId, opener = null) {
  const t = getTaskById(taskId);
  if (!t) return;
  lastInspectorOpener = opener || document.activeElement || null;
  inspectedId = t.id;
  ensureInspector().hidden = false;
  document.body?.classList.add('task-inspector-open');
  renderInspector();
  setTimeout(() => $('#taskInspector .ti-close-btn')?.focus(), 20);
}

export function closeInspector() {
  const ins = $('#taskInspector');
  if (!ins || ins.hidden) return;
  inspectedId = null;
  ins.hidden = true;
  document.body?.classList.remove('task-inspector-open');
  if (lastInspectorOpener && typeof lastInspectorOpener.focus === 'function' && document.contains(lastInspectorOpener)) {
    lastInspectorOpener.focus();
  }
  lastInspectorOpener = null;
}

function renderInspector() {
  const ins = $('#taskInspector');
  if (!ins || ins.hidden || !inspectedId) return;
  const t = getTaskById(inspectedId);
  if (!t) { closeInspector(); return; }

  const titleIn = el('input', {
    className: 'ti-input',
    type: 'text',
    maxlength: '160',
    'aria-label': 'عنوان کار',
    onchange: () => { if (titleIn.value.trim()) updateTask(t.id, { text: titleIn.value.trim() }); },
  });
  titleIn.value = t.text;

  const notesIn = el('textarea', {
    className: 'ti-textarea',
    maxlength: '2000',
    placeholder: 'توضیح یا یادداشت مربوط به این کار…',
    'aria-label': 'توضیح کار',
    onchange: () => updateTask(t.id, { notes: notesIn.value }),
  });
  notesIn.value = t.notes || '';

  const today = dayKey(new Date());
  const tomorrow = shiftKey(today, 1);
  const afterTomorrow = shiftKey(today, 2);
  const nextWeek = shiftKey(today, 7);

  const dateIn = el('input', {
    className: 'ti-input ti-date-in',
    type: 'date',
    'aria-label': 'انتخاب تاریخ دلخواه',
    onchange: () => { updateTask(t.id, { dueDate: dateIn.value || null }); renderInspector(); },
  });
  dateIn.value = t.dueDate || '';

  const priSel = el('select', {
    className: 'ti-select',
    'aria-label': 'اولویت',
    onchange: () => updateTask(t.id, { p: priSel.value }),
  },
    el('option', { value: 'high', text: 'اولویت زیاد' }),
    el('option', { value: 'mid', text: 'اولویت متوسط' }),
    el('option', { value: 'low', text: 'اولویت کم' }),
  );
  priSel.value = t.p || 'mid';

  const projects = getProjects();
  const projSel = el('select', {
    className: 'ti-select',
    'aria-label': 'پروژه',
    onchange: () => {
      updateTask(t.id, { projectId: projSel.value || null, sectionId: null });
      renderInspector();
    },
  },
    el('option', { value: '', text: 'بدون پروژه' }),
    ...projects.map(p => el('option', { value: p.id, text: p.name })),
  );
  const curPid = resolveTaskProjectId(t) || '';
  projSel.value = projects.some(p => p.id === curPid) ? curPid : '';

  const sections = projSel.value ? getSections(projSel.value) : [];
  const secSel = sections.length > 0 ? el('select', {
    className: 'ti-select',
    'aria-label': 'بخش',
    onchange: () => updateTask(t.id, { sectionId: secSel.value || null }),
  },
    el('option', { value: '', text: 'بدون بخش' }),
    ...sections.map(s => el('option', { value: s.id, text: s.name })),
  ) : null;
  if (secSel) secSel.value = t.sectionId || '';

  const durSel = el('select', {
    className: 'ti-select',
    'aria-label': 'مدت زمان',
    onchange: () => updateTask(t.id, { durationMin: durSel.value ? Number(durSel.value) : null }),
  },
    el('option', { value: '', text: 'بدون زمان' }),
    ...[5, 15, 25, 30, 45, 60, 90, 120].map(m => el('option', { value: String(m), text: formatDuration(m) })),
  );
  durSel.value = t.durationMin ? String(t.durationMin) : '';

  const repSel = el('select', {
    className: 'ti-select',
    'aria-label': 'تکرار',
    onchange: () => updateTask(t.id, { repeat: repSel.value || null }),
  },
    el('option', { value: '', text: 'بدون تکرار' }),
    el('option', { value: 'daily', text: 'روزانه' }),
    el('option', { value: 'weekly', text: 'هفتگی' }),
    el('option', { value: 'monthly', text: 'ماهانه' }),
  );
  repSel.value = t.repeat || '';

  /* Labels toggle chips (syncs cleanly with Projects!) */
  const allLabels = getLabels();
  const taskLabelSet = new Set(Array.isArray(t.labels) ? t.labels : []);
  const labelsSection = allLabels.length > 0
    ? el('div', {},
        el('span', { className: 'ti-label', text: 'برچسب‌ها' }),
        el('div', { className: 'tv-pop-chips' },
          ...allLabels.map(lbl => {
            const on = taskLabelSet.has(lbl.id);
            return el('button', {
              type: 'button',
              className: `tv-pop-chip${on ? ' active' : ''}`,
              'aria-pressed': String(on),
              onclick: () => {
                const next = new Set(taskLabelSet);
                if (on) next.delete(lbl.id);
                else next.add(lbl.id);
                updateTask(t.id, { labels: [...next] });
                renderInspector();
              },
            }, ICONS.tag(11), el('span', { text: lbl.name }));
          }),
        ),
      )
    : null;

  /* Subtasks / Goal lessons */
  const subList = el('ul', { className: 'ti-subs' });
  const treeProg = calcTreeProgress(t.subtasks || []);
  for (const s of (t.subtasks || [])) {
    const childCount = Array.isArray(s.children) ? s.children.length : 0;
    const cb = el('input', {
      type: 'checkbox',
      onchange: () => {
        updateTask(t.id, { subtasks: toggleTreeNode(t.subtasks, s.id) });
        renderInspector();
      },
    });
    cb.checked = Boolean(s.done);
    subList.appendChild(el('li', { className: `ti-sub-row${s.done ? ' done' : ''}` },
      cb,
      el('span', { className: 'ti-sub-text', text: childCount ? `${s.text} (${faNum(s.children.filter(c => c.done).length)}/${faNum(childCount)})` : s.text }),
      el('button', {
        type: 'button',
        className: 'ti-sub-del',
        'aria-label': `حذف زیرکار ${s.text}`,
        onclick: () => {
          updateTask(t.id, { subtasks: removeTreeNode(t.subtasks, s.id) });
          renderInspector();
        },
      }, ICONS.close(12)),
    ));
  }
  const subIn = el('input', { className: 'ti-input', type: 'text', maxlength: '120', placeholder: 'افزودن زیرکار جدید…', 'aria-label': 'افزودن زیرکار' });

  ins.replaceChildren(...[
    el('div', { className: 'ti-head' },
      el('strong', { text: 'جزئیات کار' }),
      el('button', {
        type: 'button',
        className: 'ti-close-btn',
        'aria-label': 'بستن جزئیات کار',
        onclick: closeInspector,
      }, ICONS.close(15)),
    ),
    el('div', {}, el('label', { className: 'ti-label', text: 'عنوان' }), titleIn),
    el('div', {}, el('label', { className: 'ti-label', text: 'توضیح' }), notesIn),
    el('div', {},
      el('span', { className: 'ti-label', text: 'مهلت' }),
      el('div', { className: 'tv-pop-chips' },
        ...[
          [today, 'امروز'],
          [tomorrow, 'فردا'],
          [afterTomorrow, 'پس‌فردا'],
          [nextWeek, 'هفتهٔ بعد'],
          ['', 'بی‌مهلت'],
        ].map(([val, lbl]) => {
          const isAct = val ? t.dueDate === val : !t.dueDate;
          return el('button', {
            type: 'button',
            className: `tv-pop-chip${isAct ? ' active' : ''}`,
            'aria-pressed': String(isAct),
            text: lbl,
            onclick: () => { updateTask(t.id, { dueDate: val || null }); renderInspector(); },
          });
        }),
      ),
      el('div', { className: 'ti-date-row' },
        dateIn,
        t.dueDate ? el('span', { className: 'ti-date-fa', text: jalaliShort(t.dueDate) }) : null,
      ),
    ),
    el('div', { className: 'ti-grid' },
      el('div', {}, el('label', { className: 'ti-label', text: 'اولویت' }), priSel),
      el('div', {}, el('label', { className: 'ti-label', text: 'پروژه' }), projSel),
      secSel ? el('div', {}, el('label', { className: 'ti-label', text: 'بخش' }), secSel) : null,
      el('div', {}, el('label', { className: 'ti-label', text: 'مدت' }), durSel),
      el('div', {}, el('label', { className: 'ti-label', text: 'تکرار' }), repSel),
    ),
    labelsSection,
    el('div', {},
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px' },
        el('span', { className: 'ti-label', style: 'margin:0', text: isGoalTask(t) ? `درس‌ها و مراحل (${faNum(treeProg.done)}/${faNum(treeProg.total)})` : 'زیرکارها' }),
        el('button', {
          type: 'button',
          className: 'tv-pop-chip',
          text: isGoalTask(t) ? 'مدیریت کامل درس‌ها' : 'تبدیل به هدف / دوره',
          onclick: () => {
            const id = t.id;
            closeInspector();
            openGoalSheet(id, { promoteToGoal: true });
          },
        }),
      ),
      subList,
      el('form', {
        className: 'ti-sub-form',
        autocomplete: 'off',
        onsubmit: e => {
          e.preventDefault();
          const txt = subIn.value.trim();
          if (!txt) return;
          updateTask(t.id, { subtasks: addTreeNode(t.subtasks, txt) });
          subIn.value = '';
          renderInspector();
        },
      },
        subIn,
        el('button', { type: 'submit', className: 'ti-sub-add', 'aria-label': 'افزودن زیرکار' }, ICONS.plus(14)),
      ),
    ),
    el('div', { className: 'ti-actions' },
      el('button', {
        type: 'button',
        className: 'ti-cta-btn',
        text: 'شروع تمرکز',
        onclick: () => { closeInspector(); closeTaskView(); openFocus(t.id); },
      }),
      el('button', {
        type: 'button',
        className: 'ti-danger-btn',
        'aria-label': 'حذف کار',
        title: 'حذف کار',
        onclick: () => {
          const id = t.id;
          softDeleteTask(id);
          closeInspector();
          renderTaskView();
          showNotice('کار حذف شد.', { actionLabel: 'برگردون', onAction: () => { restoreTask(id); renderTaskView(); } });
        },
      }, ICONS.trash(16)),
    ),
  ].filter(Boolean));
}

export function initTaskViewsUI() {
  if (initialized) return;
  initialized = true;

  const railGroup = $('.side-rail-group');
  if (railGroup && !$('#tvNavBox-rail')) {
    railGroup.parentNode.insertBefore(buildNavBox('rail'), railGroup);
  }
  const moreList = $('#moreList');
  if (moreList && !$('#tvNavBox-more')) {
    moreList.appendChild(buildNavBox('more'));
  }

  /* Click-outside dismiss for Display popover */
  document.addEventListener('pointerdown', e => {
    if (!displayOpen) return;
    const pop = $('#tvDisplayPop');
    const btn = $('#tvDisplayBtn');
    if (pop && !pop.contains(e.target) && (!btn || !btn.contains(e.target))) {
      displayOpen = false;
      renderTaskView();
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (displayOpen) { displayOpen = false; renderTaskView(); return; }
    if (inlineAddDay) { inlineAddDay = null; renderTaskView(); return; }
    if (!$('#taskInspector')?.hidden) { closeInspector(); return; }
    if (!$('#taskViewPanel')?.hidden) closeTaskView();
  });

  window.addEventListener('close-workspace-panels', e => {
    if (e.detail?.except !== 'taskview') {
      closeTaskView();
      closeInspector();
    }
  });
  window.addEventListener('navigate', () => closeTaskView());
  renderTaskViewBadges();
  subscribe(() => {
    renderTaskViewBadges();
    if (!$('#taskViewPanel')?.hidden) renderTaskView();
    if (!$('#taskInspector')?.hidden) renderInspector();
  });
}
