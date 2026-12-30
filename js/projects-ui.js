/* ═══ Projects, Sections & Labels UI ═══
   Mounts the Apple-minimalist `پروژه‌های من` tree inside both the desktop
   sidebar (#sideRail) and mobile bottom sheet (#moreList), and manages the
   full-canvas Project Hub panel (List / Board views, inline Section rename,
   label filtering, smart Quick Add, Inspector integration, Create/Edit modal).

   Security: all user-authored text is rendered through textContent only. */

import { $, faNum, dayKey, formatDuration, isOverdueTask } from './utils.js';
import { state } from './state.js';
import { readJSON, readString, scheduleSave } from './store.js';
import { subscribe } from './bus.js';
import { createTask, updateTask, softDeleteTask, restoreTask } from './taskrepo.js';
import { parseQuickAdd, dueLabel } from './quickadd.js';
import { confirmDialog, showNotice } from './dialog.js';
import { getHistory } from './focushistory.js';
import { projectFocusMinutes } from './ecosystem.js';
import { getPages, createPage } from './pages-repo.js';
import { openPageEditor } from './pages-ui.js';
import { openInspector, closeInspector } from './taskviews-ui.js';
import {
  PROJECT_COLORS,
  projectColorVar,
  tasksForProject,
  calcProjectProgress,
  resolveTaskProjectId,
  archivedProjects,
  sortProjectsFavoritesFirst,
  filterProjectTasks,
} from './projects-data.js';
import {
  loadProjectsState,
  getProjectTree,
  getProjectById,
  createProject,
  updateProject,
  deleteProject,
  getSections,
  createSection,
  updateSection,
  deleteSection,
  getLabels,
  createLabel,
  deleteLabel,
} from './projects-repo.js';

const NAV_COLLAPSED_KEY = 'daftarche-proj-nav-collapsed';
const COLLAPSED_PARENTS_KEY = 'daftarche-proj-parents-collapsed';
const SHOW_DONE_KEY = 'daftarche-proj-show-done';
const SVG_NS = 'http://www.w3.org/2000/svg';

let activeProjectId = null;
let initialized = false;
let editingProjectId = null;
let selectedColor = 'accent';

let navCollapsed = false;
let showArchivedNav = false;
let collapsedParents = new Set();
let showDone = true;
let activeLabelId = null;
let addingSection = false;
let addingLabel = false;
let editingSectionId = null;

const PRI_COLORS = {
  high: 'var(--color-danger)',
  mid: 'var(--color-warning)',
  low: 'var(--color-success)',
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

/* Unified crisp inline SVG icons (stroke-width="2", RTL-safe) */
function makeSvg(paths, { size = 16, strokeWidth = 2, fill = 'none', className = '' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', fill);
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
  plus: (s = 15) => makeSvg(['M12 5v14', 'M5 12h14'], { size: s, strokeWidth: 2.2 }),
  close: (s = 14) => makeSvg(['M18 6 6 18', 'M6 6l12 12'], { size: s, strokeWidth: 2.1 }),
  check: (s = 13) => makeSvg(['M5 12.5l4.5 4.5L19 7'], { size: s, strokeWidth: 2.8 }),
  checkCircle: (s = 18) => makeSvg(['M21 12a9 9 0 1 1-9-9', 'M9 12l2 2 4-4'], { size: s }),
  chevronDown: (s = 13) => makeSvg(['M6 9l6 6 6-6'], { size: s, strokeWidth: 2.2 }),
  backRtl: (s = 16) => makeSvg(['M9 6l6 6-6 6'], { size: s, strokeWidth: 2.1 }),
  star: (s = 15, filled = false) => makeSvg(
    ['M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z'],
    { size: s, strokeWidth: filled ? 1.6 : 1.9, fill: filled ? 'currentColor' : 'none' },
  ),
  pencil: (s = 13) => makeSvg(['M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z'], { size: s }),
  trash: (s = 15) => makeSvg(['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6', 'M10 11v6', 'M14 11v6'], { size: s }),
  archive: (s = 14) => makeSvg(['M3 4h18v4H3z', 'M5 8v12h14V8', 'M10 12h4'], { size: s }),
  restore: (s = 14) => makeSvg(['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5'], { size: s }),
  doc: (s = 14) => makeSvg(['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5'], { size: s }),
  tag: (s = 14) => makeSvg(['M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z', 'M7 7h.01'], { size: s }),
  cal: (s = 11) => makeSvg(['M4 7h16v13H4z', 'M8 3v4', 'M16 3v4', 'M4 11h16'], { size: s, strokeWidth: 2 }),
  clock: (s = 11) => makeSvg(['M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', 'M12 7v5l3 2'], { size: s, strokeWidth: 2 }),
  eye: (s = 14) => makeSvg(['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'], { size: s }),
  eyeOff: (s = 14) => makeSvg(['M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.4 18.4 0 0 1 5.06-5.94', 'M9.9 4.24A10.9 10.9 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19', 'M2 2l20 20'], { size: s }),
};

function makeDot(colorKey) {
  const dot = el('span', { className: 'proj-dot', 'aria-hidden': 'true' });
  dot.style.setProperty('--proj-dot-color', projectColorVar(colorKey));
  return dot;
}

function saveNavPrefs() {
  scheduleSave(NAV_COLLAPSED_KEY, navCollapsed ? '1' : '0');
  scheduleSave(COLLAPSED_PARENTS_KEY, [...collapsedParents]);
  scheduleSave(SHOW_DONE_KEY, showDone ? '1' : '0');
}

function loadNavPrefs() {
  navCollapsed = readString(NAV_COLLAPSED_KEY, '0') === '1';
  const savedParents = readJSON(COLLAPSED_PARENTS_KEY, []);
  collapsedParents = new Set(Array.isArray(savedParents) ? savedParents.filter(x => typeof x === 'string') : []);
  showDone = readString(SHOW_DONE_KEY, '1') !== '0';
}

/* ── Sidebar & Mobile Sheet Project Tree ── */
function buildNavBox(idSuffix) {
  const listId = `projNavList-${idSuffix}`;
  const toggleBtn = el('button', {
    type: 'button',
    className: 'proj-nav-toggle',
    id: `projNavToggle-${idSuffix}`,
    'aria-expanded': String(!navCollapsed),
    'aria-controls': listId,
    onclick: () => {
      navCollapsed = !navCollapsed;
      saveNavPrefs();
      renderProjectTrees();
    },
  },
    ICONS.chevronDown(12),
    el('span', { className: 'proj-nav-title', text: 'پروژه‌های من' }),
  );

  const head = el('div', { className: 'proj-nav-head' },
    toggleBtn,
    el('button', {
      type: 'button',
      className: 'proj-add-mini',
      'aria-label': 'ساخت پروژهٔ جدید',
      title: 'پروژهٔ جدید',
      onclick: () => openProjectModal(null),
    }, ICONS.plus(14)),
  );
  const list = el('ul', { className: 'proj-nav-list', id: listId });
  return el('div', { className: `proj-nav-box${navCollapsed ? ' is-collapsed' : ''}`, id: `projNavBox-${idSuffix}` }, head, list);
}

function makeNavItemButton(proj, { isChild = false, isArchived = false } = {}) {
  const prog = calcProjectProgress(proj.id, state.tasks);
  const isActive = activeProjectId === proj.id;
  return el('button', {
    type: 'button',
    className: `proj-nav-item${isChild ? ' is-child' : ''}${isArchived ? ' is-archived' : ''}${isActive ? ' active' : ''}`,
    'data-project-id': proj.id,
    'aria-current': isActive ? 'page' : null,
    onclick: () => {
      window.dispatchEvent(new CustomEvent('close-more-sheet'));
      openProjectHub(proj.id);
    },
  },
    makeDot(proj.color),
    el('span', { className: 'proj-nav-label' },
      el('span', { className: 'proj-nav-name', text: proj.name }),
      proj.favorite && !isArchived
        ? el('span', { className: 'proj-nav-star', 'aria-hidden': 'true', title: 'پروژهٔ ویژه' }, ICONS.star(11, true))
        : null,
    ),
    prog.open > 0 && !isArchived
      ? el('span', { className: 'proj-nav-count', text: faNum(prog.open) })
      : null,
  );
}

function renderNavList(suffix) {
  const box = $(`#projNavBox-${suffix}`);
  const listEl = $(`#projNavList-${suffix}`);
  const toggleBtn = $(`#projNavToggle-${suffix}`);
  if (!box || !listEl) return;

  box.classList.toggle('is-collapsed', navCollapsed);
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(!navCollapsed));
  listEl.hidden = navCollapsed;
  if (navCollapsed) return;

  const tree = sortProjectsFavoritesFirst(getProjectTree());
  const archived = archivedProjects(loadProjectsState().projects);
  const frag = document.createDocumentFragment();

  for (const root of tree) {
    const kids = root.children || [];
    const hasKids = kids.length > 0;
    const isParentClosed = hasKids && collapsedParents.has(root.id);
    const li = el('li', { className: `proj-nav-node${hasKids ? ' has-children' : ''}${isParentClosed ? ' is-sub-collapsed' : ''}` });

    if (hasKids) {
      const subToggle = el('button', {
        type: 'button',
        className: 'proj-nav-subtoggle',
        'aria-label': isParentClosed ? `باز کردن زیرپروژه‌های ${root.name}` : `بستن زیرپروژه‌های ${root.name}`,
        'aria-expanded': String(!isParentClosed),
        onclick: () => {
          if (collapsedParents.has(root.id)) collapsedParents.delete(root.id);
          else collapsedParents.add(root.id);
          saveNavPrefs();
          renderProjectTrees();
        },
      }, ICONS.chevronDown(12));
      li.appendChild(el('div', { className: 'proj-nav-row' },
        makeNavItemButton(root),
        subToggle,
      ));
      const childUl = el('ul', { className: 'proj-nav-children', hidden: isParentClosed });
      for (const child of kids) childUl.appendChild(el('li', {}, makeNavItemButton(child, { isChild: true })));
      li.appendChild(childUl);
    } else {
      li.appendChild(makeNavItemButton(root));
    }
    frag.appendChild(li);
  }

  if (!tree.length) {
    frag.appendChild(el('li', { className: 'proj-nav-empty', text: 'هنوز پروژه‌ای نساختی.' }));
  }

  if (archived.length > 0) {
    const archBtn = el('button', {
      type: 'button',
      className: `proj-nav-archive-toggle${showArchivedNav ? ' is-open' : ''}`,
      'aria-expanded': String(showArchivedNav),
      onclick: () => {
        showArchivedNav = !showArchivedNav;
        renderProjectTrees();
      },
    },
      ICONS.archive(13),
      el('span', { className: 'proj-nav-name', text: 'بایگانی‌شده‌ها' }),
      el('span', { className: 'proj-nav-count', text: faNum(archived.length) }),
    );
    const archWrap = el('li', { className: 'proj-nav-archive-wrap' }, archBtn);
    if (showArchivedNav) {
      const archUl = el('ul', { className: 'proj-nav-archive-list' });
      for (const a of archived) archUl.appendChild(el('li', {}, makeNavItemButton(a, { isArchived: true })));
      archWrap.appendChild(archUl);
    }
    frag.appendChild(archWrap);
  }

  listEl.replaceChildren(frag);
}

export function renderProjectTrees() {
  renderNavList('rail');
  renderNavList('more');
}

/* ── Project Hub Panel ── */
function ensureHubShell() {
  let hub = $('#projectHubPanel');
  if (hub) return hub;
  hub = el('section', {
    className: 'project-hub',
    id: 'projectHubPanel',
    role: 'region',
    'aria-label': 'صفحهٔ پروژه',
    hidden: true,
  });
  document.body.appendChild(hub);
  return hub;
}

export function openProjectHub(projectId) {
  const proj = getProjectById(projectId);
  if (!proj) return;

  /* Close sibling workspace overlays cleanly so panels and active states never stack */
  window.dispatchEvent(new CustomEvent('close-workspace-panels', { detail: { except: 'project' } }));
  if (activeProjectId !== proj.id) {
    closeInspector();
    activeLabelId = null;
    addingSection = false;
    addingLabel = false;
    editingSectionId = null;
  }

  activeProjectId = proj.id;
  ensureHubShell().hidden = false;
  document.body?.classList.add('project-hub-open');
  renderProjectTrees();
  renderProjectHub();
  window.dispatchEvent(new CustomEvent('workspace-panel-state'));
}

export function closeProjectHub() {
  const hub = $('#projectHubPanel');
  const hadState = activeProjectId !== null || document.body?.classList.contains('project-hub-open');
  if ((!hub || hub.hidden) && !hadState) return;
  closeInspector();
  activeProjectId = null;
  activeLabelId = null;
  addingSection = false;
  addingLabel = false;
  editingSectionId = null;
  if (hub) hub.hidden = true;
  document.body?.classList.remove('project-hub-open');
  renderProjectTrees();
  window.dispatchEvent(new CustomEvent('workspace-panel-state'));
}

function makeTaskRow(task, sections, projId, labelsMap) {
  const chk = el('button', {
    type: 'button',
    className: 't-check',
    'aria-label': task.done ? 'برگرداندن کار به حالت باز' : 'انجام شد',
    style: { '--pr': PRI_COLORS[task.p || 'mid'] },
    onclick: () => {
      updateTask(task.id, { done: !task.done });
      renderProjectHub();
    },
  }, ICONS.check(12));

  const today = dayKey(new Date());
  const overdue = isOverdueTask(task, today);
  const metaItems = [];
  if (task.dueDate) {
    metaItems.push(el('span', { className: `proj-meta-chip${overdue ? ' is-overdue' : ''}` },
      ICONS.cal(11),
      el('span', { text: dueLabel(task.dueDate) }),
    ));
  }
  const durText = formatDuration(task.durationMin);
  if (durText) {
    metaItems.push(el('span', { className: 'proj-meta-chip' },
      ICONS.clock(11),
      el('span', { text: durText }),
    ));
  }
  if (Array.isArray(task.labels) && task.labels.length > 0) {
    for (const lid of task.labels) {
      const lbl = labelsMap.get(lid);
      if (!lbl) continue;
      metaItems.push(el('span', { className: 'proj-meta-chip is-label', text: `#${lbl.name}` }));
    }
  }

  const mainBtn = el('button', {
    type: 'button',
    className: 'proj-task-main',
    'aria-label': `جزئیات کار: ${task.text}`,
    onclick: () => openInspector(task.id),
  },
    el('span', { className: 'proj-task-title', text: task.text }),
    metaItems.length > 0 ? el('span', { className: 'proj-task-meta' }, ...metaItems) : null,
  );

  const row = el('li', { className: `proj-task-row${task.done ? ' done' : ''}` }, chk, mainBtn);

  const actions = el('div', { className: 'proj-task-row-actions' });
  if (sections.length > 0) {
    const sel = el('select', {
      className: 'proj-sec-move',
      'aria-label': 'انتقال کار به بخش دیگر',
      onchange: e => {
        const nextSec = e.target.value || null;
        updateTask(task.id, { projectId: projId, sectionId: nextSec });
        renderProjectHub();
      },
    },
      el('option', { value: '', text: 'بدون بخش' }),
      ...sections.map(s => el('option', { value: s.id, text: s.name })),
    );
    sel.value = task.sectionId && sections.some(s => s.id === task.sectionId) ? task.sectionId : '';
    actions.appendChild(sel);
  }

  actions.appendChild(el('button', {
    type: 'button',
    className: 'proj-row-del',
    'aria-label': `حذف کار ${task.text}`,
    title: 'حذف کار',
    onclick: () => {
      softDeleteTask(task.id);
      renderProjectHub();
      showNotice('کار حذف شد.', {
        actionLabel: 'برگردون',
        onAction: () => { restoreTask(task.id); renderProjectHub(); },
      });
    },
  }, ICONS.trash(14)));

  row.appendChild(actions);
  return row;
}

function renderTaskBucket(proj, bucketTasks, sections, sectionObj, labelsMap) {
  const isBoard = proj.viewMode === 'board';
  const wrap = el('div', { className: isBoard ? 'proj-board-col' : 'proj-section' });

  const isRenaming = sectionObj && editingSectionId === sectionObj.id;
  const head = el('div', { className: 'proj-sec-head' });

  if (isRenaming) {
    const renameIn = el('input', {
      type: 'text',
      className: 'proj-sec-rename-input',
      maxlength: '60',
      'aria-label': 'نام جدید بخش',
    });
    renameIn.value = sectionObj.name;
    const commitRename = () => {
      const next = renameIn.value.trim();
      editingSectionId = null;
      if (next && next !== sectionObj.name) updateSection(sectionObj.id, { name: next });
      renderProjectHub();
    };
    const renameForm = el('form', {
      className: 'proj-sec-rename-form',
      autocomplete: 'off',
      onsubmit: e => { e.preventDefault(); commitRename(); },
    },
      renameIn,
      el('button', { type: 'submit', className: 'proj-icon-btn is-accent', 'aria-label': 'ذخیرهٔ نام بخش' }, ICONS.check(13)),
      el('button', {
        type: 'button',
        className: 'proj-icon-btn',
        'aria-label': 'انصراف از تغییر نام',
        onclick: () => { editingSectionId = null; renderProjectHub(); },
      }, ICONS.close(13)),
    );
    head.appendChild(renameForm);
    setTimeout(() => { renameIn.focus(); renameIn.select(); }, 0);
  } else {
    head.appendChild(el('span', { className: 'proj-sec-title' },
      el('span', { text: sectionObj ? sectionObj.name : 'بدون بخش' }),
      el('span', { className: 'proj-sec-count', text: faNum(bucketTasks.length) }),
    ));
    if (sectionObj) {
      head.appendChild(el('div', { className: 'proj-sec-actions' },
        el('button', {
          type: 'button',
          className: 'proj-icon-btn',
          'aria-label': `تغییر نام بخش ${sectionObj.name}`,
          title: 'تغییر نام بخش',
          onclick: () => { editingSectionId = sectionObj.id; renderProjectHub(); },
        }, ICONS.pencil(13)),
        el('button', {
          type: 'button',
          className: 'proj-icon-btn is-danger',
          'aria-label': `حذف بخش ${sectionObj.name}`,
          title: 'حذف بخش',
          onclick: async () => {
            const ok = await confirmDialog({
              title: 'حذف بخش',
              message: `بخش «${sectionObj.name}» حذف شود؟ کارهایش حذف نمی‌شوند و به «بدون بخش» منتقل می‌شوند.`,
              confirmLabel: 'حذف',
            });
            if (!ok) return;
            for (const t of tasksForProject(proj.id, state.tasks, { includeDone: true })) {
              if (t.sectionId === sectionObj.id) updateTask(t.id, { sectionId: null });
            }
            deleteSection(sectionObj.id);
            renderProjectHub();
          },
        }, ICONS.trash(13)),
      ));
    }
  }
  wrap.appendChild(head);

  const list = el('ul', { className: 'proj-task-list' });
  const ordered = bucketTasks.slice().sort((a, b) => Number(a.done) - Number(b.done));
  if (!ordered.length) {
    const emptyMsg = activeLabelId
      ? 'کاری با این برچسب در این بخش نیست.'
      : (!showDone ? 'همهٔ کارهای این بخش انجام شده‌اند.' : 'هنوز کاری در این بخش نیست.');
    list.appendChild(el('li', { className: 'proj-empty', text: emptyMsg }));
  } else {
    for (const t of ordered) list.appendChild(makeTaskRow(t, sections, proj.id, labelsMap));
  }
  wrap.appendChild(list);

  /* Smart Quick Add directly into this section */
  if (!proj.archived) {
    const input = el('input', {
      type: 'text',
      maxlength: '140',
      placeholder: sectionObj ? `کار جدید در «${sectionObj.name}»…` : 'کار جدید (مثلاً: تماس فردا ۲۰ دقیقه)…',
      'aria-label': 'عنوان کار جدید',
    });
    const form = el('form', {
      className: 'proj-add-form',
      autocomplete: 'off',
      onsubmit: e => {
        e.preventDefault();
        const raw = input.value.trim();
        if (!raw) return;
        const parsed = parseQuickAdd(raw);
        const res = createTask({
          text: parsed.text || raw,
          cat: parsed.cat || proj.legacyCat || 'project',
          dueDate: parsed.dueDate || null,
          timeFrom: parsed.timeFrom ?? null,
          timeTo: parsed.timeTo ?? null,
          durationMin: parsed.durationMin || null,
          projectId: proj.id,
          sectionId: sectionObj ? sectionObj.id : null,
          labels: activeLabelId ? [activeLabelId] : [],
        });
        input.value = '';
        renderProjectHub();
        if (res.ok && (parsed.dueDate || parsed.durationMin)) {
          const hints = [];
          if (parsed.dueDate) hints.push(dueLabel(parsed.dueDate));
          if (parsed.durationMin) hints.push(formatDuration(parsed.durationMin));
          showNotice(`ثبت شد · ${hints.join(' · ')}`);
        }
      },
    },
      input,
      el('button', { type: 'submit', className: 'proj-add-submit', 'aria-label': 'افزودن کار' }, ICONS.plus(15)),
    );
    wrap.appendChild(form);
  }
  return wrap;
}

export function renderProjectHub() {
  const hub = $('#projectHubPanel');
  if (!hub || hub.hidden || !activeProjectId) return;
  const proj = getProjectById(activeProjectId);
  if (!proj) { closeProjectHub(); return; }

  const sections = getSections(proj.id);
  const labels = getLabels();
  const labelsMap = new Map(labels.map(l => [l.id, l]));
  if (activeLabelId && !labelsMap.has(activeLabelId)) activeLabelId = null;

  const allTasks = tasksForProject(proj.id, state.tasks, { includeDone: true });
  const visibleTasks = filterProjectTasks(allTasks, { showDone, labelId: activeLabelId });
  const prog = calcProjectProgress(proj.id, state.tasks);
  const isBoard = proj.viewMode === 'board';

  const inner = el('div', { className: 'proj-hub-inner' });

  /* Top bar: quiet navigation on start, favorite + edit + separated danger delete on end */
  inner.appendChild(el('div', { className: 'proj-hub-top' },
    el('div', { className: 'proj-hub-crumb' },
      el('button', {
        type: 'button',
        className: 'proj-hub-back',
        onclick: closeProjectHub,
      }, ICONS.backRtl(15), el('span', { text: 'بازگشت' })),
    ),
    el('div', { className: 'proj-hub-actions' },
      el('button', {
        type: 'button',
        className: `proj-icon-action${proj.favorite ? ' is-fav' : ''}`,
        'aria-pressed': String(Boolean(proj.favorite)),
        'aria-label': proj.favorite ? 'حذف از پروژه‌های ویژه' : 'افزودن به پروژه‌های ویژه',
        title: proj.favorite ? 'حذف از ویژه' : 'ویژه کردن',
        onclick: () => {
          updateProject(proj.id, { favorite: !proj.favorite });
          renderProjectTrees();
          renderProjectHub();
        },
      }, ICONS.star(16, Boolean(proj.favorite))),
      el('button', {
        type: 'button',
        className: 'proj-action-btn',
        text: 'ویرایش',
        onclick: () => openProjectModal(proj.id),
      }),
      el('span', { className: 'proj-action-sep', 'aria-hidden': 'true' }),
      el('button', {
        type: 'button',
        className: 'proj-icon-action is-danger',
        'aria-label': 'حذف پروژه',
        title: 'حذف پروژه',
        onclick: async () => {
          const ok = await confirmDialog({
            title: 'حذف پروژه',
            message: `پروژهٔ «${proj.name}» حذف شود؟ کارهایش باقی می‌مانند.`,
            confirmLabel: 'حذف',
          });
          if (!ok) return;
          deleteProject(proj.id);
          closeProjectHub();
          showNotice(`پروژهٔ «${proj.name}» حذف شد.`);
        },
      }, ICONS.trash(16)),
    ),
  ));

  /* Heading & progress */
  const progFill = el('i');
  progFill.style.width = `${prog.pct}%`;
  progFill.style.setProperty('--proj-dot-color', projectColorVar(proj.color));

  const focusMin = projectFocusMinutes(proj.id, state.tasks, getHistory());
  const progMeta = el('span', { className: 'proj-prog-text' },
    el('span', { text: `${faNum(prog.done)} از ${faNum(prog.total)} کار` }),
    el('span', { className: 'proj-prog-sep', 'aria-hidden': 'true' }),
    el('span', { className: 'proj-prog-pct', text: `${faNum(prog.pct)}٪` }),
    focusMin > 0 ? el('span', { className: 'proj-prog-sep', 'aria-hidden': 'true' }) : null,
    focusMin > 0 ? el('span', { text: `${faNum(focusMin)} دقیقه تمرکز` }) : null,
  );

  inner.appendChild(el('div', { className: 'proj-hub-head' },
    el('div', { className: 'proj-hub-title-row' },
      makeDot(proj.color),
      el('h1', { className: 'proj-hub-title', text: proj.name }),
      proj.archived ? el('span', { className: 'proj-archived-badge', text: 'بایگانی‌شده' }) : null,
    ),
    proj.description ? el('p', { className: 'proj-hub-desc', text: proj.description }) : null,
    el('div', { className: 'proj-progress' },
      el('div', { className: 'proj-prog-track' }, progFill),
      progMeta,
    ),
  ));

  /* Contextual status banners (Archived / Peak-End All Done) */
  if (proj.archived) {
    inner.appendChild(el('div', { className: 'proj-status-banner' },
      el('div', { className: 'proj-status-copy' },
        ICONS.archive(16),
        el('span', { text: 'این پروژه بایگانی شده و فقط جهت مشاهده باز است.' }),
      ),
      el('button', {
        type: 'button',
        className: 'proj-banner-btn',
        onclick: () => {
          updateProject(proj.id, { archived: false });
          renderProjectTrees();
          renderProjectHub();
          showNotice(`پروژهٔ «${proj.name}» از بایگانی خارج شد.`);
        },
      }, ICONS.restore(13), el('span', { text: 'بازگردانی' })),
    ));
  } else if (prog.total > 0 && prog.open === 0) {
    inner.appendChild(el('div', { className: 'proj-status-banner is-done' },
      el('div', { className: 'proj-status-copy' },
        ICONS.checkCircle(17),
        el('span', { text: 'همهٔ کارهای این پروژه تمام شد. خسته نباشی!' }),
      ),
      el('button', {
        type: 'button',
        className: 'proj-banner-btn',
        onclick: () => {
          updateProject(proj.id, { archived: true });
          showArchivedNav = true;
          renderProjectTrees();
          renderProjectHub();
          showNotice(`پروژهٔ «${proj.name}» بایگانی شد.`);
        },
      }, ICONS.archive(13), el('span', { text: 'بایگانی' })),
    ));
  }

  /* Calm Toolbar with progressive disclosure */
  const toolbarControls = el('div', { className: 'proj-toolbar-controls' });

  toolbarControls.appendChild(el('button', {
    type: 'button',
    className: `proj-pill-btn${showDone ? ' is-active' : ''}`,
    'aria-pressed': String(showDone),
    onclick: () => {
      showDone = !showDone;
      saveNavPrefs();
      renderProjectHub();
    },
  },
    showDone ? ICONS.eye(13) : ICONS.eyeOff(13),
    el('span', { text: prog.done > 0 ? `انجام‌شده‌ها (${faNum(prog.done)})` : 'انجام‌شده‌ها' }),
  ));

  if (!proj.archived) {
    if (addingSection) {
      const secInput = el('input', {
        type: 'text',
        className: 'proj-inline-input',
        maxlength: '60',
        placeholder: 'نام بخش جدید…',
        'aria-label': 'نام بخش جدید',
      });
      toolbarControls.appendChild(el('form', {
        className: 'proj-inline-form',
        autocomplete: 'off',
        onsubmit: e => {
          e.preventDefault();
          const name = secInput.value.trim();
          if (!name) return;
          createSection(proj.id, name);
          addingSection = false;
          renderProjectHub();
        },
      },
        secInput,
        el('button', { type: 'submit', className: 'proj-icon-btn is-accent', 'aria-label': 'ثبت بخش' }, ICONS.check(13)),
        el('button', {
          type: 'button',
          className: 'proj-icon-btn',
          'aria-label': 'انصراف',
          onclick: () => { addingSection = false; renderProjectHub(); },
        }, ICONS.close(13)),
      ));
      setTimeout(() => secInput.focus(), 0);
    } else {
      toolbarControls.appendChild(el('button', {
        type: 'button',
        className: 'proj-pill-btn',
        onclick: () => { addingSection = true; renderProjectHub(); },
      }, ICONS.plus(13), el('span', { text: 'بخش' })));
    }
  }

  inner.appendChild(el('div', { className: 'proj-toolbar' },
    el('div', { className: 'proj-view-tabs', role: 'tablist', 'aria-label': 'نمای پروژه' },
      el('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(!isBoard),
        className: `proj-view-tab${!isBoard ? ' active' : ''}`,
        text: 'لیست',
        onclick: () => { updateProject(proj.id, { viewMode: 'list' }); renderProjectHub(); },
      }),
      el('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(isBoard),
        className: `proj-view-tab${isBoard ? ' active' : ''}`,
        text: 'برد کانبان',
        onclick: () => { updateProject(proj.id, { viewMode: 'board' }); renderProjectHub(); },
      }),
    ),
    toolbarControls,
  ));

  /* Visible active label filter bar (prevents hidden modes) */
  if (activeLabelId && labelsMap.has(activeLabelId)) {
    const lbl = labelsMap.get(activeLabelId);
    inner.appendChild(el('div', { className: 'proj-filter-bar', role: 'status' },
      el('span', { text: `فیلتر برچسب: #${lbl.name}` }),
      el('button', {
        type: 'button',
        className: 'proj-filter-clear',
        onclick: () => { activeLabelId = null; renderProjectHub(); },
      }, ICONS.close(12), el('span', { text: 'حذف فیلتر' })),
    ));
  }

  /* Buckets (unsectioned + sections) */
  const validSecIds = new Set(sections.map(s => s.id));
  const unsectioned = visibleTasks.filter(t => !t.sectionId || !validSecIds.has(t.sectionId));
  const container = el('div', { className: isBoard ? 'proj-board' : 'proj-sections' });

  if (unsectioned.length > 0 || sections.length === 0) {
    container.appendChild(renderTaskBucket(proj, unsectioned, sections, null, labelsMap));
  }
  for (const sec of sections) {
    const bucket = visibleTasks.filter(t => t.sectionId === sec.id);
    container.appendChild(renderTaskBucket(proj, bucket, sections, sec, labelsMap));
  }
  inner.appendChild(container);

  /* Bento Metadata Footer: Linked Block Pages + Interactive Label Filter */
  const linkedPages = getPages().filter(pg => pg.projectId === proj.id);
  const pagesCard = el('div', { className: 'proj-meta-card' },
    el('div', { className: 'proj-meta-card-head' },
      el('span', { className: 'proj-meta-card-title' }, ICONS.doc(14), el('span', { text: 'صفحات مرتبط' })),
      !proj.archived
        ? el('button', {
            type: 'button',
            className: 'proj-pill-mini',
            onclick: () => {
              const res = createPage({ title: `یادداشت‌های ${proj.name}`, projectId: proj.id });
              if (res.ok) { closeProjectHub(); openPageEditor(res.record.id); }
            },
          }, ICONS.plus(12), el('span', { text: 'صفحهٔ جدید' }))
        : null,
    ),
    linkedPages.length > 0
      ? el('div', { className: 'proj-chip-wrap' },
          ...linkedPages.map(pg => el('button', {
            type: 'button',
            className: 'proj-page-chip',
            onclick: () => { closeProjectHub(); openPageEditor(pg.id); },
          }, ICONS.doc(12), el('span', { text: pg.title }))),
        )
      : el('p', { className: 'proj-meta-empty', text: 'هنوز صفحه‌ای به این پروژه وصل نشده است.' }),
  );

  const labelCardHead = el('div', { className: 'proj-meta-card-head' },
    el('span', { className: 'proj-meta-card-title' }, ICONS.tag(14), el('span', { text: 'برچسب‌ها' })),
    !addingLabel
      ? el('button', {
          type: 'button',
          className: 'proj-pill-mini',
          onclick: () => { addingLabel = true; renderProjectHub(); },
        }, ICONS.plus(12), el('span', { text: 'برچسب' }))
      : null,
  );

  const labelsCard = el('div', { className: 'proj-meta-card' }, labelCardHead);
  if (addingLabel) {
    const lblInput = el('input', {
      type: 'text',
      className: 'proj-inline-input',
      maxlength: '32',
      placeholder: 'نام برچسب (مثلاً فوری)…',
      'aria-label': 'نام برچسب جدید',
    });
    labelsCard.appendChild(el('form', {
      className: 'proj-inline-form is-full',
      autocomplete: 'off',
      onsubmit: e => {
        e.preventDefault();
        const name = lblInput.value.trim();
        if (!name) return;
        createLabel(name);
        addingLabel = false;
        renderProjectHub();
      },
    },
      lblInput,
      el('button', { type: 'submit', className: 'proj-icon-btn is-accent', 'aria-label': 'ثبت برچسب' }, ICONS.check(13)),
      el('button', {
        type: 'button',
        className: 'proj-icon-btn',
        'aria-label': 'انصراف',
        onclick: () => { addingLabel = false; renderProjectHub(); },
      }, ICONS.close(13)),
    ));
    setTimeout(() => lblInput.focus(), 0);
  }

  if (labels.length > 0) {
    labelsCard.appendChild(el('div', { className: 'proj-chip-wrap' },
      ...labels.map(lbl => {
        const isOn = activeLabelId === lbl.id;
        return el('span', { className: `proj-label-chip${isOn ? ' is-selected' : ''}` },
          el('button', {
            type: 'button',
            className: 'proj-label-filter',
            'aria-pressed': String(isOn),
            text: `#${lbl.name}`,
            onclick: () => {
              activeLabelId = isOn ? null : lbl.id;
              renderProjectHub();
            },
          }),
          el('button', {
            type: 'button',
            className: 'proj-label-del',
            'aria-label': `حذف برچسب ${lbl.name}`,
            onclick: () => {
              if (activeLabelId === lbl.id) activeLabelId = null;
              deleteLabel(lbl.id);
              renderProjectHub();
            },
          }, ICONS.close(11)),
        );
      }),
    ));
  } else if (!addingLabel) {
    labelsCard.appendChild(el('p', { className: 'proj-meta-empty', text: 'با افزودن برچسب می‌توانی کارها را سریع‌تر فیلتر کنی.' }));
  }

  inner.appendChild(el('div', { className: 'proj-bento-footer' }, pagesCard, labelsCard));

  hub.replaceChildren(inner);
}

/* ── Create / Edit Project Modal ── */
function ensureProjectModal() {
  let ov = $('#projectModalOverlay');
  if (ov) return ov;
  ov = el('div', {
    className: 'overlay',
    id: 'projectModalOverlay',
    hidden: true,
    onclick: e => { if (e.target === ov) closeProjectModal(); },
  });
  const card = el('div', {
    className: 'name-card',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'projModalTitle',
  });
  const dotPreview = el('span', { className: 'proj-dot proj-modal-dot', id: 'projModalDot', 'aria-hidden': 'true' });
  const nameIn = el('input', { className: 'proj-field', id: 'projModalName', type: 'text', maxlength: '80', placeholder: 'مثلاً: پایان‌نامه، ورزش، بازطراحی سایت' });
  const descIn = el('input', { className: 'proj-field', id: 'projModalDesc', type: 'text', maxlength: '280', placeholder: 'توضیح کوتاه (اختیاری)' });
  const parentSel = el('select', { className: 'proj-field', id: 'projModalParent' });
  const favCheck = el('input', { type: 'checkbox', id: 'projModalFav', className: 'proj-switch-input' });

  const colorRow = el('div', { className: 'proj-color-row', id: 'projModalColors' });
  for (const c of PROJECT_COLORS) {
    const sw = el('button', {
      type: 'button',
      className: 'proj-color-opt',
      'data-color': c.key,
      'aria-label': `رنگ ${c.label}`,
      'aria-pressed': 'false',
      onclick: () => {
        selectedColor = c.key;
        dotPreview.style.setProperty('--proj-dot-color', projectColorVar(selectedColor));
        colorRow.querySelectorAll('.proj-color-opt').forEach(b => {
          const isSel = b.dataset.color === selectedColor;
          b.classList.toggle('sel', isSel);
          b.setAttribute('aria-pressed', String(isSel));
        });
      },
    }, ICONS.check(13));
    sw.style.setProperty('--proj-dot-color', projectColorVar(c.key));
    colorRow.appendChild(sw);
  }
  const errEl = el('p', { className: 'form-error', id: 'projModalErr', role: 'alert', hidden: true });
  const archiveBtn = el('button', {
    type: 'button',
    className: 'proj-modal-archive',
    id: 'projModalArchive',
    hidden: true,
    onclick: () => {
      if (!editingProjectId) return;
      const existing = getProjectById(editingProjectId);
      if (!existing) return;
      const nextArch = !existing.archived;
      updateProject(existing.id, { archived: nextArch });
      if (nextArch) showArchivedNav = true;
      closeProjectModal();
      renderProjectTrees();
      if (activeProjectId === existing.id) renderProjectHub();
      showNotice(nextArch ? `پروژهٔ «${existing.name}» بایگانی شد.` : `پروژهٔ «${existing.name}» از بایگانی خارج شد.`);
    },
  });

  const form = el('form', {
    className: 'proj-form',
    autocomplete: 'off',
    onsubmit: e => {
      e.preventDefault();
      const name = nameIn.value.trim();
      if (!name) { errEl.hidden = false; errEl.textContent = 'نام پروژه نمی‌تونه خالی باشه.'; return; }
      errEl.hidden = true;
      const payload = {
        name,
        description: descIn.value.trim(),
        color: selectedColor,
        parentId: parentSel.value || null,
        favorite: favCheck.checked,
      };
      const res = editingProjectId ? updateProject(editingProjectId, payload) : createProject(payload);
      if (!res.ok) { errEl.hidden = false; errEl.textContent = res.error; return; }
      closeProjectModal();
      renderProjectTrees();
      openProjectHub(res.record.id);
    },
  },
    el('div', { className: 'proj-modal-head' },
      dotPreview,
      el('h2', { id: 'projModalTitle', text: 'پروژهٔ جدید' }),
    ),
    el('label', { for: 'projModalName', text: 'نام پروژه' }),
    nameIn,
    el('label', { for: 'projModalDesc', text: 'توضیح' }),
    descIn,
    el('label', { for: 'projModalParent', text: 'زیرمجموعهٔ' }),
    parentSel,
    el('label', { text: 'رنگ' }),
    colorRow,
    el('label', { className: 'proj-switch-row', for: 'projModalFav' },
      el('span', { text: 'پروژهٔ ویژه (نمایش در بالای لیست)' }),
      favCheck,
      el('span', { className: 'proj-switch-track', 'aria-hidden': 'true' }),
    ),
    errEl,
    el('button', { type: 'submit', className: 'go', text: 'ذخیره' }),
    archiveBtn,
    el('button', { type: 'button', className: 'skip', text: 'انصراف', onclick: closeProjectModal }),
  );
  card.appendChild(form);
  ov.appendChild(card);
  document.body.appendChild(ov);
  return ov;
}

export function openProjectModal(projectId = null) {
  const ov = ensureProjectModal();
  const existing = projectId ? getProjectById(projectId) : null;
  editingProjectId = existing ? existing.id : null;
  selectedColor = existing ? existing.color : 'accent';

  $('#projModalTitle').textContent = existing ? 'ویرایش پروژه' : 'پروژهٔ جدید';
  $('#projModalDot').style.setProperty('--proj-dot-color', projectColorVar(selectedColor));
  $('#projModalName').value = existing ? existing.name : '';
  $('#projModalDesc').value = existing ? existing.description : '';
  $('#projModalFav').checked = Boolean(existing?.favorite);
  $('#projModalErr').hidden = true;

  const archBtn = $('#projModalArchive');
  if (existing) {
    archBtn.hidden = false;
    archBtn.textContent = existing.archived ? 'بازگردانی از بایگانی' : 'بایگانی پروژه';
  } else {
    archBtn.hidden = true;
  }

  const parentSel = $('#projModalParent');
  const roots = getProjectTree().filter(p => !existing || p.id !== existing.id);
  parentSel.replaceChildren(
    el('option', { value: '', text: 'پروژهٔ اصلی (بدون والد)' }),
    ...roots.map(r => el('option', { value: r.id, text: r.name })),
  );
  parentSel.value = existing?.parentId || '';

  $('#projModalColors').querySelectorAll('.proj-color-opt').forEach(b => {
    const isSel = b.dataset.color === selectedColor;
    b.classList.toggle('sel', isSel);
    b.setAttribute('aria-pressed', String(isSel));
  });

  ov.hidden = false;
  setTimeout(() => $('#projModalName')?.focus(), 20);
}

export function closeProjectModal() {
  const ov = $('#projectModalOverlay');
  if (ov) ov.hidden = true;
  editingProjectId = null;
}

export function initProjectsUI() {
  if (initialized) return;
  initialized = true;
  loadProjectsState({ migrateTasks: true });
  loadNavPrefs();

  /* Mount into desktop sidebar before the `بیشتر` section */
  const railMore = $('#sideRailMoreBox');
  if (railMore && !$('#projNavBox-rail')) {
    railMore.parentNode.insertBefore(buildNavBox('rail'), railMore);
  }
  /* Mount into mobile moreSheet list */
  const moreList = $('#moreList');
  if (moreList && !$('#projNavBox-more')) {
    moreList.appendChild(buildNavBox('more'));
  }

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#projectModalOverlay')?.hidden) { closeProjectModal(); return; }
    if (!$('#taskInspector')?.hidden) return; // let taskviews-ui close Inspector cleanly
    if (editingSectionId || addingSection || addingLabel) {
      editingSectionId = null;
      addingSection = false;
      addingLabel = false;
      renderProjectHub();
      return;
    }
    if (!$('#projectHubPanel')?.hidden) closeProjectHub();
  });

  /* Close project hub automatically when navigating to another page or panel */
  window.addEventListener('close-workspace-panels', e => {
    if (e.detail?.except !== 'project') closeProjectHub();
  });
  window.addEventListener('navigate', () => closeProjectHub());

  renderProjectTrees();
  subscribe(() => {
    renderProjectTrees();
    if (!$('#projectHubPanel')?.hidden) renderProjectHub();
  });
}

export { resolveTaskProjectId };
