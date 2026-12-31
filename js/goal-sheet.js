/* ═══ Goal & Course Studio Sheet (#goalSheetOverlay) ═══
   In-context 2-level editor for Goal/Course tasks inside #page-tasks.
   Zero new navigation tabs. All user text rendered via textContent only. */

import { $, faNum, formatDuration, dayKey } from './utils.js';
import { getTask } from './state.js';
import { updateTask, toggleTaskDone } from './taskrepo.js';
import { P_LABEL, DUR_PRESETS } from './constants.js';
import { formatJalaliDate } from './jalali.js';
import { parseQuickAdd, stripQuickAddToken } from './quickadd.js';
import { openDuePicker } from './duepicker.js';
import { openChipPicker } from './taskedit.js';
import { confetti } from './confetti.js';
import { recordDay } from './week.js';
import { rememberDone } from './ledger.js';
import { openFocus } from './focus.js';
import { confirmDialog } from './dialog.js';
import {
  MAX_GOAL_LESSONS,
  MAX_CHILD_SUBTASKS,
  normalizeSubtaskTree,
  calcTreeProgress,
  calcLessonChildProgress,
  addTreeNode,
  toggleTreeNode,
  updateTreeNode,
  removeTreeNode,
  moveTreeNode,
  parseBulkSyllabus,
} from './subtask-tree.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PRI_RANK = { high: 3, mid: 2, low: 1 };

let activeTaskId = null;
let highlightNodeId = null;
let filterMode = 'all'; // 'all' | 'open' | 'done'
let sortMode = 'manual'; // 'manual' | 'priority' | 'due' | 'duration'
let bulkOpen = false;
let lastOpener = null;
const collapsedLessons = new Set();
const openNoteEditors = new Set();
const openChildComposers = new Set();
let editingNodeId = null;

let toastTimer = null;
let toastUndoFn = null;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function svgIcon(paths, size = 14, strokeWidth = 2) {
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
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

const ICONS = {
  close: () => svgIcon(['M18 6 6 18', 'M6 6l12 12'], 16, 2.2),
  check: (s = 12) => svgIcon(['M5 12.5l4.5 4.5L19 7'], s, 2.8),
  plus: (s = 14) => svgIcon(['M12 5v14', 'M5 12h14'], s, 2.2),
  chevron: () => svgIcon(['M6 9l6 6 6-6'], 14, 2.2),
  up: () => svgIcon(['M18 15l-6-6-6 6'], 13, 2.2),
  down: () => svgIcon(['M6 9l6 6 6-6'], 13, 2.2),
  play: () => svgIcon(['M7 4l13 8-13 8V4z'], 12, 2),
  note: () => svgIcon(['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5'], 13, 1.9),
  trash: () => svgIcon(['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'], 13, 1.9),
  list: () => svgIcon(['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'], 13, 2),
  target: () => svgIcon(['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z', 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'], 13, 2),
  more: () => svgIcon(['M12 5h.01', 'M12 12h.01', 'M12 19h.01'], 16, 2.8),
  layers: () => svgIcon(['M12 2l9 5-9 5-9-5 9-5z', 'M3 12l9 5 9-5', 'M3 17l9 5 9-5'], 13, 1.9),
  spark: () => svgIcon(['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z'], 13, 1.9),
};

const SORT_LABELS = {
  manual: 'ترتیب دستی',
  priority: 'اولویت',
  due: 'مهلت',
  duration: 'مدت‌زمان',
};

const STARTER_COURSE_TEMPLATE = [
  { text: 'فصل ۱: آشنایی و پایه‌ها', durationMin: 30, children: [{ text: 'مطالعه درس اول', durationMin: 15 }, { text: 'یادداشت‌برداری نکات کلیدی', durationMin: 15 }] },
  { text: 'فصل ۲: تمرین و تثبیت', durationMin: 45, children: [{ text: 'حل تمرین‌های عملی', durationMin: 30 }, { text: 'مرور خطاها', durationMin: 15 }] },
  { text: 'فصل ۳: جمع‌بندی و ارزیابی', durationMin: 30, children: [] },
];

/* Parse Persian NLP + inline priority token (`!بالا`, `!زیاد`, `!متوسط`, `!کم`). */
export function parseLessonInput(raw) {
  const original = String(raw || '').trim();
  if (!original) return { text: '', p: null, dueDate: null, durationMin: null, timeFrom: null, timeTo: null };
  let p = null;
  let working = original;
  const pMatch = working.match(/(?:^|\s)!(بالا|زیاد|متوسط|کم|high|mid|low)(?=\s|$)/i);
  if (pMatch) {
    const tok = pMatch[1].toLowerCase();
    if (tok === 'بالا' || tok === 'زیاد' || tok === 'high') p = 'high';
    else if (tok === 'متوسط' || tok === 'mid') p = 'mid';
    else if (tok === 'کم' || tok === 'low') p = 'low';
    working = stripQuickAddToken(working, pMatch[0].trim()).trim();
  }
  const parsed = parseQuickAdd(working);
  return {
    text: (parsed.text || working).trim(),
    p,
    dueDate: parsed.dueDate || null,
    durationMin: parsed.durationMin ?? null,
    timeFrom: parsed.timeFrom ?? null,
    timeTo: parsed.timeTo ?? null,
  };
}

function formatDueChip(dateKey) {
  if (!dateKey) return null;
  const today = dayKey(new Date());
  if (dateKey === today) return { label: 'امروز', late: false };
  const d = new Date(dateKey + 'T00:00:00');
  const label = formatJalaliDate(d);
  return { label, late: dateKey < today };
}

function ensureToast() {
  let toast = $('#glsToast');
  if (toast) return toast;
  toast = el('div', { className: 'gls-toast', id: 'glsToast', role: 'status', 'aria-live': 'polite', hidden: true });
  document.body.appendChild(toast);
  return toast;
}

export function showGoalToast(message, onUndo = null) {
  if (typeof document === 'undefined') return;
  const toast = ensureToast();
  clearTimeout(toastTimer);
  toastUndoFn = typeof onUndo === 'function' ? onUndo : null;
  toast.replaceChildren(
    el('span', { text: message }),
    toastUndoFn
      ? el('button', {
          type: 'button',
          className: 'gls-toast-undo',
          text: 'بازگردانی',
          onclick: () => {
            const fn = toastUndoFn;
            hideGoalToast();
            if (fn) fn();
          },
        })
      : null,
  );
  toast.hidden = false;
  toastTimer = setTimeout(hideGoalToast, 5500);
}

function hideGoalToast() {
  clearTimeout(toastTimer);
  toastUndoFn = null;
  const toast = $('#glsToast');
  if (toast) toast.hidden = true;
}

function ensureOverlay() {
  let ov = $('#goalSheetOverlay');
  if (ov) return ov;
  ov = el('div', {
    className: 'gls-overlay',
    id: 'goalSheetOverlay',
    hidden: true,
    onclick: e => { if (e.target === ov) closeGoalSheet(); },
  },
    el('div', {
      className: 'gls-sheet',
      id: 'goalSheetDialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'مدیریت هدف و دوره',
    }),
  );
  ov.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#dueOverlay')?.hidden !== false && !document.querySelector('.chip-pop')) {
      e.stopPropagation();
      closeGoalSheet();
    }
  });
  document.body.appendChild(ov);
  return ov;
}

function sortNodes(list) {
  if (sortMode === 'manual') return list;
  const copy = list.slice();
  copy.sort((a, b) => {
    if (sortMode === 'priority') return (PRI_RANK[b.p] || 0) - (PRI_RANK[a.p] || 0);
    if (sortMode === 'due') return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    if (sortMode === 'duration') return (Number(b.durationMin) || 0) - (Number(a.durationMin) || 0);
    return 0;
  });
  return copy;
}

function matchesFilter(node) {
  if (filterMode === 'open') return !node.done;
  if (filterMode === 'done') return Boolean(node.done);
  return true;
}

function mutateSubtasks(task, nextSubtasks, { undoMessage = null } = {}) {
  const prevSubs = normalizeSubtaskTree(task.subtasks);
  const prevDone = Boolean(task.done);
  const res = updateTask(task.id, { subtasks: nextSubtasks });
  if (!res.ok) return;

  if (res.autoCompletedParent) {
    recordDay();
    rememberDone();
    confetti();
    showGoalToast(`آفرین! «${task.text}» کامل شد`, () => {
      updateTask(task.id, { subtasks: prevSubs, done: prevDone, _skipAutoComplete: true, _skipRecurSpawn: true });
      renderGoalSheet();
    });
  } else if (undoMessage) {
    showGoalToast(undoMessage, () => {
      updateTask(task.id, { subtasks: prevSubs, done: prevDone, _skipAutoComplete: true, _skipRecurSpawn: true });
      renderGoalSheet();
    });
  }
  renderGoalSheet();
}

function buildMetaChips(task, node) {
  const chips = [];

  // Priority chip
  const priLabel = node.p ? P_LABEL[node.p] : '+ اولویت';
  const priBtn = el('button', {
    type: 'button',
    className: `gls-chip${node.p ? ` is-${node.p}` : ' is-empty'}`,
    text: priLabel,
    title: 'تغییر اولویت',
    onclick: e => {
      e.stopPropagation();
      openChipPicker(priBtn, {
        label: 'اولویت درس',
        current: node.p || 'none',
        options: [
          { value: 'none', label: 'بدون اولویت' },
          { value: 'high', label: P_LABEL.high },
          { value: 'mid', label: P_LABEL.mid },
          { value: 'low', label: P_LABEL.low },
        ],
        onPick: v => {
          mutateSubtasks(task, updateTreeNode(task.subtasks, node.id, { p: v === 'none' ? null : v }));
        },
      });
    },
  });
  chips.push(priBtn);

  // Due date chip
  const dueInfo = formatDueChip(node.dueDate);
  const dueBtn = el('button', {
    type: 'button',
    className: `gls-chip${dueInfo ? (dueInfo.late && !node.done ? ' is-late' : '') : ' is-empty'}`,
    text: dueInfo ? dueInfo.label : '+ مهلت',
    title: 'تغییر مهلت',
    onclick: e => {
      e.stopPropagation();
      openDuePicker({
        current: node.dueDate || null,
        onPick: key => {
          mutateSubtasks(task, updateTreeNode(task.subtasks, node.id, { dueDate: key || null }));
        },
      });
    },
  });
  chips.push(dueBtn);

  // Duration chip
  const durLabel = node.durationMin ? formatDuration(node.durationMin) : '+ زمان';
  const durBtn = el('button', {
    type: 'button',
    className: `gls-chip${node.durationMin ? ' is-dur' : ' is-empty'}`,
    text: durLabel,
    title: 'تغییر مدت‌زمان',
    onclick: e => {
      e.stopPropagation();
      openChipPicker(durBtn, {
        label: 'مدت‌زمان درس',
        current: node.durationMin || 0,
        options: DUR_PRESETS.map(v => ({ value: v, label: v ? formatDuration(v) : 'بدون زمان' })),
        custom: { label: 'زمان دلخواه (دقیقه)' },
        onPick: v => {
          mutateSubtasks(task, updateTreeNode(task.subtasks, node.id, { durationMin: v || null }));
        },
      });
    },
  });
  chips.push(durBtn);

  return el('div', { className: 'gls-node-chips' }, ...chips);
}

function buildNodeRow(task, node, { isChild = false, index = 0, siblingCount = 1, hasChildren = false, childProg = null } = {}) {
  const isEditing = editingNodeId === node.id;
  const noteOpen = openNoteEditors.has(node.id);

  const checkBtn = el('button', {
    type: 'button',
    className: `gls-node-check${node.done ? ' is-done' : ''}`,
    'aria-label': node.done ? 'بازگردانی به انجام‌نشده' : 'تکمیل',
    'aria-pressed': String(Boolean(node.done)),
    onclick: e => {
      e.stopPropagation();
      const willCompleteLesson = !node.done && hasChildren;
      const nextSubs = toggleTreeNode(task.subtasks, node.id);
      mutateSubtasks(task, nextSubs, {
        undoMessage: willCompleteLesson ? 'درس و همهٔ زیردرس‌هایش تیک خوردند' : null,
      });
    },
  }, node.done ? ICONS.check(11) : null);

  let titleNode;
  if (isEditing) {
    const inp = el('input', {
      type: 'text',
      className: 'gls-node-edit-input',
      maxlength: '120',
      value: node.text,
    });
    const commit = () => {
      editingNodeId = null;
      const val = inp.value.trim();
      if (val && val !== node.text) {
        mutateSubtasks(task, updateTreeNode(task.subtasks, node.id, { text: val }));
      } else {
        renderGoalSheet();
      }
    };
    inp.addEventListener('blur', commit);
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      if (ev.key === 'Escape') { ev.preventDefault(); editingNodeId = null; renderGoalSheet(); }
    });
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
    titleNode = inp;
  } else {
    titleNode = el('button', {
      type: 'button',
      className: `gls-node-title${isChild ? ' is-child' : ''}${node.done ? ' is-done' : ''}`,
      text: node.text,
      title: 'برای ویرایش کلیک کنید',
      onclick: () => { editingNodeId = node.id; renderGoalSheet(); },
    });
  }

  const titleLine = el('div', { className: 'gls-node-title-line' },
    titleNode,
    hasChildren && childProg
      ? el('span', {
          className: `gls-child-prog${childProg.done === childProg.total ? ' is-done' : ''}`,
          text: `${faNum(childProg.done)} از ${faNum(childProg.total)}`,
        })
      : null,
  );

  const noteForm = noteOpen ? (() => {
    const inp = el('input', {
      type: 'text',
      maxlength: '400',
      value: node.notes || '',
      placeholder: 'توضیح کوتاه یا لینک درس…',
    });
    const saveNote = () => {
      openNoteEditors.delete(node.id);
      mutateSubtasks(task, updateTreeNode(task.subtasks, node.id, { notes: inp.value }));
    };
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); saveNote(); }
      if (ev.key === 'Escape') { ev.preventDefault(); openNoteEditors.delete(node.id); renderGoalSheet(); }
    });
    setTimeout(() => inp.focus(), 0);
    return el('div', { className: 'gls-node-note-form' },
      inp,
      el('button', { type: 'button', className: 'gls-opt-pill is-on', text: 'ثبت', onclick: saveNote }),
    );
  })() : null;

  const main = el('div', { className: 'gls-node-main' },
    titleLine,
    buildMetaChips(task, node),
    !noteOpen && node.notes ? el('p', { className: 'gls-node-note', text: node.notes }) : null,
    noteForm,
  );

  const actions = el('div', { className: 'gls-node-actions' },
    !node.done
      ? el('button', {
          type: 'button',
          className: 'gls-mini-btn',
          title: 'شروع تمرکز روی این درس',
          'aria-label': 'شروع تمرکز روی این درس',
          onclick: () => {
            closeGoalSheet();
            openFocus(task.id, { nodeId: node.id, label: node.text, durationMin: node.durationMin || null });
          },
        }, ICONS.play())
      : null,
    !isChild
      ? el('button', {
          type: 'button',
          className: 'gls-mini-btn',
          title: 'افزودن زیردرس',
          'aria-label': 'افزودن زیردرس',
          onclick: () => {
            collapsedLessons.delete(node.id);
            openChildComposers.add(node.id);
            renderGoalSheet();
            setTimeout(() => $(`#glsChildIn-${node.id}`)?.focus(), 0);
          },
        }, ICONS.plus(13))
      : null,
    el('button', {
      type: 'button',
      className: 'gls-mini-btn',
      title: 'یادداشت درس',
      'aria-label': 'یادداشت درس',
      onclick: () => {
        if (openNoteEditors.has(node.id)) openNoteEditors.delete(node.id);
        else openNoteEditors.add(node.id);
        renderGoalSheet();
      },
    }, ICONS.note()),
    sortMode === 'manual' && siblingCount > 1
      ? el('button', {
          type: 'button',
          className: 'gls-mini-btn',
          title: 'بردن بالا',
          'aria-label': 'بردن بالا',
          disabled: index === 0,
          onclick: () => mutateSubtasks(task, moveTreeNode(task.subtasks, node.id, 'up')),
        }, ICONS.up())
      : null,
    sortMode === 'manual' && siblingCount > 1
      ? el('button', {
          type: 'button',
          className: 'gls-mini-btn',
          title: 'بردن پایین',
          'aria-label': 'بردن پایین',
          disabled: index >= siblingCount - 1,
          onclick: () => mutateSubtasks(task, moveTreeNode(task.subtasks, node.id, 'down')),
        }, ICONS.down())
      : null,
    !isChild && hasChildren
      ? el('button', {
          type: 'button',
          className: `gls-mini-btn${collapsedLessons.has(node.id) ? '' : ' is-open'}`,
          title: collapsedLessons.has(node.id) ? 'باز کردن زیردرس‌ها' : 'بستن زیردرس‌ها',
          'aria-label': 'باز و بسته کردن زیردرس‌ها',
          onclick: () => {
            if (collapsedLessons.has(node.id)) collapsedLessons.delete(node.id);
            else collapsedLessons.add(node.id);
            renderGoalSheet();
          },
        }, ICONS.chevron())
      : null,
    el('button', {
      type: 'button',
      className: 'gls-mini-btn danger',
      title: 'حذف',
      'aria-label': 'حذف',
      onclick: () => {
        mutateSubtasks(task, removeTreeNode(task.subtasks, node.id), {
          undoMessage: `«${node.text.slice(0, 24)}» حذف شد`,
        });
      },
    }, ICONS.trash()),
  );

  return el('div', { className: 'gls-node-row' }, checkBtn, main, actions);
}

export function renderGoalSheet() {
  const ov = $('#goalSheetOverlay');
  const dialog = $('#goalSheetDialog');
  if (!ov || !dialog || ov.hidden || !activeTaskId) return;

  const task = getTask(activeTaskId);
  if (!task) {
    closeGoalSheet();
    return;
  }

  const tree = normalizeSubtaskTree(task.subtasks);
  const prog = calcTreeProgress(tree);
  const isAllDone = task.done || (prog.total > 0 && prog.done === prog.total);
  const hasLessons = tree.length > 0;

  /* Header */
  const titleInput = el('input', {
    type: 'text',
    className: `gls-title-input${task.done ? ' is-done' : ''}`,
    maxlength: '160',
    value: task.text || '',
    placeholder: 'عنوان هدف یا دوره…',
    'aria-label': 'عنوان هدف یا دوره',
  });
  const saveTitle = () => {
    const val = titleInput.value.trim();
    if (val && val !== task.text) {
      updateTask(task.id, { text: val });
      renderGoalSheet();
    } else {
      titleInput.value = task.text || '';
    }
  };
  titleInput.addEventListener('blur', saveTitle);
  titleInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); }
  });

  const statsChildren = [
    el('span', {}, el('strong', { text: faNum(prog.done) }), ` از ${faNum(prog.total)} گام انجام‌شده`),
  ];
  if (prog.remainingMin > 0) {
    statsChildren.push(el('span', { className: 'gls-sep', text: '|' }));
    statsChildren.push(el('span', { text: `${formatDuration(prog.remainingMin)} باقی‌مانده` }));
  }
  if (prog.lessonTotal > 0 && prog.total !== prog.lessonTotal) {
    statsChildren.push(el('span', { className: 'gls-sep', text: '|' }));
    statsChildren.push(el('span', { text: `${faNum(prog.lessonTotal)} درس` }));
  }

  const moreBtn = el('button', {
    type: 'button',
    className: 'gls-icon-btn',
    'aria-label': 'گزینه‌های هدف',
    title: 'گزینه‌های بیشتر',
    'aria-haspopup': 'menu',
    onclick: () => {
      const autoOn = task.autoComplete !== false;
      openChipPicker(moreBtn, {
        label: 'تنظیمات هدف',
        current: null,
        options: [
          { value: 'auto', action: true, label: autoOn ? 'خاموش کردن تکمیل خودکار هدف' : 'روشن کردن تکمیل خودکار هدف' },
          { value: 'bulk', action: true, label: bulkOpen ? 'بستن افزودن گروهی' : 'افزودن گروهی سرفصل' },
          { value: 'plain', action: true, label: 'تبدیل به کار ساده' },
        ],
        onPick: async v => {
          if (v === 'auto') {
            updateTask(task.id, { autoComplete: !autoOn });
            renderGoalSheet();
          } else if (v === 'bulk') {
            bulkOpen = !bulkOpen;
            renderGoalSheet();
            if (bulkOpen) setTimeout(() => $('#glsBulkArea')?.focus(), 0);
          } else if (v === 'plain') {
            const ok = await confirmDialog({
              title: 'تبدیل به کار ساده؟',
              message: 'درس‌ها و زیردرس‌ها حفظ می‌شوند و فقط نمایش کارتی هدف خاموش می‌شود.',
              okLabel: 'تبدیل',
              cancelLabel: 'انصراف',
            });
            if (!ok) return;
            updateTask(task.id, { kind: 'task', autoComplete: false });
            closeGoalSheet();
          }
        },
      });
    },
  }, ICONS.more());

  const head = el('div', { className: 'gls-head' },
    el('div', { className: 'gls-head-top' },
      el('div', { className: 'gls-head-meta' },
        el('span', { className: `gls-badge${isAllDone ? ' is-done' : ''}` },
          ICONS.target(),
          el('span', { text: isAllDone ? 'تکمیل‌شده' : 'هدف و دوره' }),
        ),
        task.autoComplete !== false && !isAllDone
          ? el('span', { className: 'gls-auto-indicator', text: 'تکمیل خودکار با پایان درس‌ها' })
          : null,
      ),
      el('div', { className: 'gls-head-actions' },
        moreBtn,
        el('button', {
          type: 'button',
          className: 'gls-icon-btn',
          'aria-label': 'بستن',
          title: 'بستن',
          onclick: closeGoalSheet,
        }, ICONS.close()),
      ),
    ),
    el('div', { className: 'gls-title-row' },
      el('button', {
        type: 'button',
        className: `gls-master-check${task.done ? ' is-done' : ''}`,
        'aria-label': task.done ? 'بازگردانی هدف' : 'تکمیل کامل هدف',
        onclick: () => {
          toggleTaskDone(task.id);
          if (!task.done) renderGoalSheet();
          else { recordDay(); rememberDone(); renderGoalSheet(); }
        },
      }, task.done ? ICONS.check(13) : null),
      titleInput,
    ),
    hasLessons
      ? el('div', { className: 'gls-summary' },
          el('div', { className: 'gls-summary-meta' },
            el('div', { className: 'gls-summary-stats' }, ...statsChildren),
            el('span', { className: `gls-pct${isAllDone ? ' is-done' : ''}`, text: `${faNum(prog.pct)}٪` }),
          ),
          el('div', { className: 'gls-progress-track', role: 'progressbar', 'aria-valuenow': String(prog.pct), 'aria-valuemin': '0', 'aria-valuemax': '100' },
            el('div', { className: `gls-progress-fill${isAllDone ? ' is-done' : ''}`, style: `width:${prog.pct}%` }),
          ),
        )
      : null,
  );

  /* Toolbar — hidden cleanly when there are no lessons yet (progressive disclosure) */
  const allCollapsed = tree.some(l => l.children?.length > 0)
    && tree.filter(l => l.children?.length > 0).every(l => collapsedLessons.has(l.id));

  const sortBtn = el('button', {
    type: 'button',
    className: 'gls-sort-btn',
    'aria-label': 'مرتب‌سازی درس‌ها',
    'aria-haspopup': 'menu',
    onclick: () => {
      openChipPicker(sortBtn, {
        label: 'مرتب‌سازی درس‌ها',
        current: sortMode,
        options: Object.entries(SORT_LABELS).map(([value, label]) => ({ value, label })),
        onPick: v => { sortMode = v; renderGoalSheet(); },
      });
    },
  }, el('span', { text: SORT_LABELS[sortMode] || 'ترتیب دستی' }), ICONS.chevron());

  const toolbar = hasLessons
    ? el('div', { className: 'gls-toolbar' },
        el('div', { className: 'gls-seg', role: 'tablist', 'aria-label': 'فیلتر درس‌ها' },
          ...[
            ['all', 'همه'],
            ['open', 'باقی‌مانده'],
            ['done', 'انجام‌شده'],
          ].map(([k, lbl]) => el('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(filterMode === k),
            className: filterMode === k ? 'is-active' : '',
            text: lbl,
            onclick: () => { filterMode = k; renderGoalSheet(); },
          })),
        ),
        el('div', { className: 'gls-toolbar-end' },
          sortBtn,
          el('button', {
            type: 'button',
            className: `gls-opt-pill${bulkOpen ? ' is-on' : ''}`,
            'aria-expanded': String(bulkOpen),
            onclick: () => {
              bulkOpen = !bulkOpen;
              renderGoalSheet();
              if (bulkOpen) setTimeout(() => $('#glsBulkArea')?.focus(), 0);
            },
          }, ICONS.list(), el('span', { text: 'افزودن گروهی' })),
          tree.some(l => l.children?.length > 0)
            ? el('button', {
                type: 'button',
                className: 'gls-opt-pill',
                text: allCollapsed ? 'باز کردن همه' : 'بستن همه',
                onclick: () => {
                  if (allCollapsed) collapsedLessons.clear();
                  else tree.forEach(l => { if (l.children?.length > 0) collapsedLessons.add(l.id); });
                  renderGoalSheet();
                },
              })
            : null,
        ),
      )
    : null;

  /* Bulk syllabus box */
  const bulkArea = el('textarea', {
    id: 'glsBulkArea',
    className: 'gls-bulk-textarea',
    placeholder: 'هر خط یک درس (خط‌های با فاصله یا - زیر‌درس می‌شوند):\n۱. گرامر پایه\n- حال ساده ۴۵ دقیقه\n- تمرین کتاب\n۲. شنیداری فردا ۳۰ دقیقه !بالا',
  });
  const bulkCount = el('span', { className: 'gls-bulk-count', text: 'سرفصل دوره را خط‌به‌خط وارد یا پیست کنید.' });
  const bulkSubmit = el('button', {
    type: 'button',
    className: 'gls-primary-btn',
    text: 'افزودن به دوره',
    disabled: true,
    onclick: () => {
      const drafts = parseBulkSyllabus(bulkArea.value, parseLessonInput);
      if (!drafts.length) return;
      let next = normalizeSubtaskTree(task.subtasks);
      for (const d of drafts) {
        if (next.length >= MAX_GOAL_LESSONS) break;
        next = addTreeNode(next, d);
      }
      bulkOpen = false;
      mutateSubtasks(task, next, { undoMessage: `${faNum(drafts.length)} درس اضافه شد` });
    },
  });
  bulkArea.addEventListener('input', () => {
    const drafts = parseBulkSyllabus(bulkArea.value, parseLessonInput);
    const childCount = drafts.reduce((sum, d) => sum + (d.children?.length || 0), 0);
    bulkSubmit.disabled = drafts.length === 0;
    bulkCount.textContent = drafts.length === 0
      ? 'سرفصل دوره را خط‌به‌خط وارد یا پیست کنید.'
      : `${faNum(drafts.length)} درس${childCount ? ` و ${faNum(childCount)} زیردرس` : ''} آمادهٔ افزودن`;
  });

  const bulkBox = el('div', { className: 'gls-bulk-box', hidden: !bulkOpen },
    el('p', { className: 'gls-bulk-hint', text: 'هر خط یک درس می‌سازد. اگر خطی با «-» یا دو فاصله شروع شود، زیردرسِ درس بالایی می‌شود.' }),
    bulkArea,
    el('div', { className: 'gls-bulk-foot' },
      bulkCount,
      el('div', { style: 'display:flex;gap:6px' },
        el('button', { type: 'button', className: 'gls-opt-pill', text: 'بستن', onclick: () => { bulkOpen = false; renderGoalSheet(); } }),
        bulkSubmit,
      ),
    ),
  );

  /* Tree body */
  const visibleLessons = sortNodes(tree.filter(l => {
    if (matchesFilter(l)) return true;
    return (l.children || []).some(matchesFilter);
  }));

  const treeUl = el('ul', { className: 'gls-tree' });
  visibleLessons.forEach((lesson, idx) => {
    const allChildren = Array.isArray(lesson.children) ? lesson.children : [];
    const visChildren = sortNodes(allChildren.filter(matchesFilter));
    const childProg = allChildren.length ? calcLessonChildProgress(lesson) : null;
    const isCollapsed = collapsedLessons.has(lesson.id);
    const showChildrenWrap = !isCollapsed && (visChildren.length > 0 || openChildComposers.has(lesson.id));

    const li = el('li', {
      className: `gls-lesson${lesson.done ? ' is-done' : ''}${highlightNodeId === lesson.id ? ' is-highlight' : ''}`,
      'data-node-id': lesson.id,
    },
      buildNodeRow(task, lesson, {
        isChild: false,
        index: idx,
        siblingCount: visibleLessons.length,
        hasChildren: allChildren.length > 0,
        childProg,
      }),
    );

    if (showChildrenWrap) {
      const wrap = el('div', { className: 'gls-children-wrap' });
      visChildren.forEach((ch, cIdx) => {
        wrap.appendChild(el('div', {
          className: `gls-child-row${highlightNodeId === ch.id ? ' is-highlight' : ''}`,
          'data-node-id': ch.id,
        },
          buildNodeRow(task, ch, {
            isChild: true,
            index: cIdx,
            siblingCount: visChildren.length,
          }),
        ));
      });

      if (openChildComposers.has(lesson.id) && allChildren.length < MAX_CHILD_SUBTASKS) {
        const chIn = el('input', {
          type: 'text',
          id: `glsChildIn-${lesson.id}`,
          maxlength: '120',
          placeholder: 'عنوان زیردرس (مثلاً تمرین صفحه ۱۰ ۱۵ دقیقه)…',
        });
        const submitChild = () => {
          const parsed = parseLessonInput(chIn.value);
          if (!parsed.text) return;
          openChildComposers.delete(lesson.id);
          mutateSubtasks(task, addTreeNode(task.subtasks, parsed, { parentId: lesson.id }));
        };
        chIn.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); submitChild(); }
          if (e.key === 'Escape') { e.preventDefault(); openChildComposers.delete(lesson.id); renderGoalSheet(); }
        });
        wrap.appendChild(el('div', { className: 'gls-child-add' },
          chIn,
          el('button', { type: 'button', className: 'gls-opt-pill is-on', text: 'ثبت', onclick: submitChild }),
        ));
      }
      li.appendChild(wrap);
    }

    treeUl.appendChild(li);
  });

  const body = el('div', { className: 'gls-body' },
    bulkBox,
    visibleLessons.length
      ? treeUl
      : (!bulkOpen
          ? el('div', { className: 'gls-empty' },
              el('span', { className: 'gls-empty-ico', 'aria-hidden': 'true' }, tree.length ? ICONS.list() : ICONS.layers()),
              el('strong', { text: tree.length ? 'موردی با این فیلتر نیست' : 'مسیر این هدف را بساز' }),
              el('span', {
                className: 'gls-empty-sub',
                text: tree.length
                  ? 'فیلتر را روی «همه» بگذار تا تمام درس‌ها نمایش داده شوند.'
                  : 'درس‌ها را یکی‌یکی از کادر پایین بنویس، کل سرفصل را یکجا پیست کن یا با قالب آماده شروع کن.',
              }),
              !tree.length
                ? el('div', { className: 'gls-empty-actions' },
                    el('button', {
                      type: 'button',
                      className: 'gls-opt-pill is-on',
                      onclick: () => {
                        bulkOpen = true;
                        renderGoalSheet();
                        setTimeout(() => $('#glsBulkArea')?.focus(), 0);
                      },
                    }, ICONS.list(), el('span', { text: 'افزودن گروهی سرفصل' })),
                    el('button', {
                      type: 'button',
                      className: 'gls-opt-pill is-soft',
                      onclick: () => {
                        let next = normalizeSubtaskTree(task.subtasks);
                        for (const item of STARTER_COURSE_TEMPLATE) next = addTreeNode(next, item);
                        mutateSubtasks(task, next, { undoMessage: 'قالب ۳ فصلی اضافه شد' });
                      },
                    }, ICONS.spark(), el('span', { text: 'شروع با قالب ۳ فصلی' })),
                  )
                : null,
            )
          : null),
  );

  /* Bottom composer */
  const compHint = el('span', { className: 'gls-composer-hint', text: 'مثال: درس ۳ گرامر فردا ۴۵ دقیقه !بالا' });
  const compIn = el('input', {
    type: 'text',
    id: 'glsComposerInput',
    className: 'gls-composer-input',
    maxlength: '120',
    autocomplete: 'off',
    placeholder: tree.length >= MAX_GOAL_LESSONS ? 'سقف ۵۰ درس پر شده' : 'افزودن درس یا مرحله جدید…',
    disabled: tree.length >= MAX_GOAL_LESSONS,
  });
  const submitLesson = () => {
    const parsed = parseLessonInput(compIn.value);
    if (!parsed.text) { compIn.focus(); return; }
    compIn.value = '';
    mutateSubtasks(task, addTreeNode(task.subtasks, parsed));
    setTimeout(() => $('#glsComposerInput')?.focus(), 0);
  };
  compIn.addEventListener('input', () => {
    const parsed = parseLessonInput(compIn.value);
    const bits = [];
    if (parsed.p) bits.push(`اولویت: ${P_LABEL[parsed.p]}`);
    if (parsed.dueDate) bits.push(`مهلت: ${formatDueChip(parsed.dueDate)?.label || parsed.dueDate}`);
    if (parsed.durationMin) bits.push(`زمان: ${formatDuration(parsed.durationMin)}`);
    compHint.textContent = bits.length ? `تشخیص داده شد — ${bits.join(' | ')}` : 'مثال: درس ۳ گرامر فردا ۴۵ دقیقه !بالا';
  });
  compIn.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); submitLesson(); }
  });

  const composer = el('div', { className: 'gls-composer' },
    el('div', { className: 'gls-composer-row' },
      compIn,
      el('button', {
        type: 'button',
        className: 'gls-primary-btn',
        text: 'افزودن',
        disabled: tree.length >= MAX_GOAL_LESSONS,
        onclick: submitLesson,
      }),
    ),
    compHint,
  );

  dialog.replaceChildren(...[head, toolbar, body, composer].filter(Boolean));

  if (highlightNodeId) {
    const target = dialog.querySelector(`[data-node-id="${highlightNodeId}"]`);
    if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

export function openGoalSheet(taskId, { focusNodeId = null, opener = null, promoteToGoal = false } = {}) {
  const task = getTask(taskId);
  if (!task || typeof document === 'undefined') return;
  if (promoteToGoal && task.kind !== 'goal') {
    updateTask(task.id, { kind: 'goal', autoComplete: true });
  }
  activeTaskId = task.id;
  highlightNodeId = focusNodeId || null;
  filterMode = 'all';
  bulkOpen = false;
  editingNodeId = null;
  lastOpener = opener || document.activeElement;
  const ov = ensureOverlay();
  ov.hidden = false;
  renderGoalSheet();
  setTimeout(() => {
    if (highlightNodeId) {
      const target = ov.querySelector(`[data-node-id="${highlightNodeId}"]`);
      if (target) { target.scrollIntoView({ block: 'center' }); return; }
    }
    const comp = $('#glsComposerInput');
    if (comp && !comp.disabled) comp.focus({ preventScroll: true });
  }, 40);
}

export function closeGoalSheet() {
  const ov = $('#goalSheetOverlay');
  if (!ov || ov.hidden) return;
  ov.hidden = true;
  activeTaskId = null;
  highlightNodeId = null;
  editingNodeId = null;
  openNoteEditors.clear();
  openChildComposers.clear();
  if (lastOpener && lastOpener.isConnected) {
    try { lastOpener.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  lastOpener = null;
}
