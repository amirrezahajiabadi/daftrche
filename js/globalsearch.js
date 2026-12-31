/* ═══ Global Search & Spotlight Command Palette ═══
   One quiet place to search everything on this device (tasks, notes, subtasks,
   labels, projects, sections, books, journal notes, study courses, block pages)
   and run quick commands.

   Security: zero innerHTML with user text — even `<mark>` match highlights are
   constructed strictly with DOM text nodes. */

import { state } from './state.js';
import { $, normalizeFa, faNum, dayKey, formatDuration, isOverdueTask } from './utils.js';
import { readJSON, scheduleSave } from './store.js';
import { P_LABEL, CATS } from './constants.js';
import { flashTask } from './tasks.js';
import { createTask } from './taskrepo.js';
import { parseQuickAdd, dueLabel } from './quickadd.js';
import { showNotice } from './dialog.js';
import { normalizeStudyData } from './study-logic.js';
import { formatJalaliDate } from './jalali.js';
import { getProjects, getLabels, getSections } from './projects-repo.js';
import { projectColorVar, sortProjectsFavoritesFirst, buildProjectTree } from './projects-data.js';
import { openProjectHub, openProjectModal } from './projects-ui.js';
import { getPages, createPage } from './pages-repo.js';
import { openPageEditor } from './pages-ui.js';
import { openTaskView } from './taskviews-ui.js';
import { openGoalSheet } from './goal-sheet.js';
import { collectTreeSearchText, isGoalTask } from './subtask-tree.js';
import { cycleThemeRing } from './theme.js';

const BOOKS_KEY = 'daftarche-books-meta';
const RECENT_KEY = 'daftarche-recent-searches-v1';
const MAX_RECENT = 5;
const MAX_PER_GROUP = 5;
const MAX_RESULTS = 28;
const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvg(paths, { size = 16, strokeWidth = 2 } = {}) {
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
  search: (s = 19) => makeSvg(['M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M20 20l-4.2-4.2'], { size: s }),
  close: (s = 15) => makeSvg(['M18 6 6 18', 'M6 6l12 12'], { size: s, strokeWidth: 2.2 }),
  enter: (s = 14) => makeSvg(['M9 10l-5 5 5 5', 'M20 4v7a4 4 0 0 1-4 4H4'], { size: s, strokeWidth: 2 }),
  task: (s = 16) => makeSvg(['M9 11l3 3L22 4', 'M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11'], { size: s }),
  book: (s = 16) => makeSvg(['M4 19.5A2.5 2.5 0 016.5 17H20', 'M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z'], { size: s }),
  journal: (s = 16) => makeSvg(['M4 5.5A2.5 2.5 0 016.5 3H19a2 2 0 012 2v14a2 2 0 01-2 2H6.5A2.5 2.5 0 014 18.5z', 'M8 7h8', 'M8 11h8', 'M8 15h5'], { size: s }),
  study: (s = 16) => makeSvg(['M2 7l10-4 10 4-10 4-10-4z', 'M6 10v5c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5v-5'], { size: s }),
  page: (s = 16) => makeSvg(['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5'], { size: s }),
  arrow: (s = 15) => makeSvg(['M19 12H5', 'M11 6l-6 6 6 6'], { size: s }),
  plus: (s = 15) => makeSvg(['M12 5v14', 'M5 12h14'], { size: s, strokeWidth: 2.3 }),
  inbox: (s = 14) => makeSvg(['M22 12h-6l-2 3h-4l-2-3H2', 'M5.45 5.11L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.45-6.89A2 2 0 0016.76 4H7.24a2 2 0 00-1.79 1.11z'], { size: s }),
  upcoming: (s = 14) => makeSvg(['M6 5h12a2.5 2.5 0 0 1 2.5 2.5v10.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V7.5A2.5 2.5 0 0 1 6 5z', 'M3.5 10h17', 'M8 3v4', 'M16 3v4'], { size: s }),
  clock: (s = 13) => makeSvg(['M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', 'M12 7v5l3 2'], { size: s }),
  focus: (s = 15) => makeSvg(['M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z', 'M12 7v5l3 2'], { size: s }),
  theme: (s = 15) => makeSvg(['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'], { size: s }),
  folder: (s = 15) => makeSvg(['M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'], { size: s }),
};

const PAGES = [
  { page: 'today', label: 'امروز', meta: 'صفحه', words: 'امروز خانه dashboard home' },
  { page: 'tasks', label: 'کارها', meta: 'صفحه', words: 'کارها تسک task tasks لیست' },
  { page: 'focus', label: 'تمرکز', meta: 'صفحه', words: 'تمرکز تایمر پومودورو focus timer' },
  { page: 'library', label: 'کتابخانه', meta: 'صفحه', words: 'کتابخانه کتاب خواننده pdf library reader' },
  { page: 'calendar', label: 'تقویم', meta: 'صفحه', words: 'تقویم ماه هفته calendar' },
  { page: 'study', label: 'درس و برنامه', meta: 'صفحه', words: 'درس برنامه کلاس امتحان study school' },
  { page: 'journal', label: 'ژورنال', meta: 'صفحه', words: 'ژورنال خاطره یادداشت note journal' },
  { page: 'stats', label: 'آمار من', meta: 'صفحه', words: 'آمار نمودار پیشرفت stats' },
  { page: 'profile', label: 'پروفایل', meta: 'صفحه', words: 'پروفایل حساب نشان‌ها badge achievement profile' },
  { page: 'settings', label: 'تنظیمات', meta: 'صفحه', words: 'تنظیمات تم فونت پشتیبان settings theme backup' },
];

const QUICK_COMMANDS = [
  { title: 'ساخت پروژهٔ جدید', meta: 'فرمان سریع', icon: 'folder', words: 'پروژه جدید ساخت project new', run: () => openProjectModal(null) },
  { title: 'ساخت صفحهٔ جدید', meta: 'فرمان سریع', icon: 'page', words: 'صفحه یادداشت جدید note page new', run: () => { const r = createPage({ title: 'صفحهٔ جدید' }); if (r.ok) openPageEditor(r.record.id); } },
  { title: 'شروع تمرکز', meta: 'فرمان سریع', icon: 'focus', words: 'تمرکز تایمر پومودورو focus start', run: () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'focus' })) },
  { title: 'تغییر تم (روشن / گرم / تیره)', meta: 'فرمان سریع', icon: 'theme', words: 'تم رنگ تاریک روشن theme dark light warm', run: () => cycleThemeRing() },
  { title: 'رفتن به صندوق ورودی', meta: 'نمای سریع', icon: 'inbox', words: 'صندوق ورودی inbox', run: () => openTaskView('inbox') },
  { title: 'رفتن به پیش‌رو', meta: 'نمای سریع', icon: 'upcoming', words: 'پیش‌رو آینده upcoming', run: () => openTaskView('upcoming') },
];

const catLabel = key => CATS.find(c => c.key === key)?.label || '';
const hit = (haystack, needle) => normalizeFa(haystack || '').includes(needle);

function dateLabel(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return '';
  const [y, m, d] = key.split('-').map(Number);
  try { return formatJalaliDate(new Date(y, m - 1, d)); } catch { return ''; }
}

function getRecentSearches() {
  const raw = readJSON(RECENT_KEY, []);
  return Array.isArray(raw) ? raw.filter(x => typeof x === 'string' && x.trim()).slice(0, MAX_RECENT) : [];
}

function pushRecentSearch(q) {
  const clean = String(q || '').trim().slice(0, 80);
  if (clean.length < 2) return;
  const next = [clean, ...getRecentSearches().filter(x => normalizeFa(x) !== normalizeFa(clean))].slice(0, MAX_RECENT);
  scheduleSave(RECENT_KEY, next);
}

function clearRecentSearches() {
  scheduleSave(RECENT_KEY, []);
}

/* Safe DOM highlight with Persian/Arabic normalization (never uses innerHTML) */
function appendHighlighted(parent, rawText, rawQuery) {
  const text = String(rawText || '');
  const q = normalizeFa((rawQuery || '').trim());
  if (!q) { parent.appendChild(document.createTextNode(text)); return; }
  const normText = normalizeFa(text);
  const idx = normText.indexOf(q);
  if (idx === -1) { parent.appendChild(document.createTextNode(text)); return; }
  if (idx > 0) parent.appendChild(document.createTextNode(text.slice(0, idx)));
  const mark = document.createElement('mark');
  mark.className = 'gs-mark';
  mark.textContent = text.slice(idx, idx + q.length);
  parent.appendChild(mark);
  const tail = text.slice(idx + q.length);
  if (tail) parent.appendChild(document.createTextNode(tail));
}

function taskMetaChips(t, today, projMap, labelsMap) {
  const chips = [];
  if (t.done) chips.push({ text: 'انجام‌شده' });
  else if (t.p && P_LABEL[t.p]) chips.push({ text: `اولویت ${P_LABEL[t.p]}` });
  const proj = t.projectId ? projMap.get(t.projectId) : null;
  if (proj) chips.push({ text: proj.name });
  else if (catLabel(t.cat)) chips.push({ text: catLabel(t.cat) });
  if (t.dueDate && !t.done) {
    chips.push({ text: dueLabel(t.dueDate), overdue: isOverdueTask(t, today) });
  }
  const dur = formatDuration(t.durationMin);
  if (dur) chips.push({ text: dur });
  if (Array.isArray(t.labels)) {
    for (const lid of t.labels.slice(0, 2)) {
      const lbl = labelsMap.get(lid);
      if (lbl) chips.push({ text: `#${lbl.name}` });
    }
  }
  return chips;
}

function collect(query) {
  const qRaw = query.trim();
  const q = normalizeFa(qRaw);
  const qNoHash = q.replace(/^[@#]+/, '');
  if (!q) return [];
  const today = dayKey(new Date());
  const groups = [];

  const allProjects = getProjects();
  const projMap = new Map(allProjects.map(p => [p.id, p]));
  const allLabels = getLabels();
  const labelsMap = new Map(allLabels.map(l => [l.id, l]));

  /* Tasks (searches text, notes, subtasks, project, section, labels, category, priority) */
  const tasks = (Array.isArray(state.tasks) ? state.tasks : [])
    .filter(t => {
      if (!t || t.deletedAt) return false;
      const proj = t.projectId ? projMap.get(t.projectId) : null;
      const secName = (t.projectId && t.sectionId)
        ? (getSections(t.projectId).find(s => s.id === t.sectionId)?.name || '')
        : '';
      const lblNames = Array.isArray(t.labels)
        ? t.labels.map(id => { const l = labelsMap.get(id); return l ? `${l.name} #${l.name}` : ''; }).join(' ')
        : '';
      const subText = collectTreeSearchText(t.subtasks);
      const hay = `${t.text || ''} ${t.notes || ''} ${subText} ${proj?.name || ''} ${secName} ${lblNames} ${catLabel(t.cat)} ${P_LABEL[t.p] || ''}`;
      return hit(hay, q) || (qNoHash && hit(lblNames, qNoHash));
    })
    .sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)))
    .slice(0, MAX_PER_GROUP);
  if (tasks.length) {
    groups.push({
      key: 'tasks',
      label: 'کارها',
      icon: () => ICONS.task(16),
      items: tasks.map(t => {
        let matchedNodeId = null;
        if (!hit(t.text || '', q) && Array.isArray(t.subtasks)) {
          for (const l of t.subtasks) {
            if (hit(`${l?.text || ''} ${l?.notes || ''}`, q)) { matchedNodeId = l.id; break; }
            for (const c of (l?.children || [])) {
              if (hit(`${c?.text || ''} ${c?.notes || ''}`, q)) { matchedNodeId = c.id; break; }
            }
            if (matchedNodeId) break;
          }
        }
        return {
          title: t.text || 'کار بدون عنوان',
          chips: taskMetaChips(t, today, projMap, labelsMap),
          run: () => {
            window.dispatchEvent(new CustomEvent('navigate', { detail: 'tasks' }));
            if (matchedNodeId || isGoalTask(t)) {
              setTimeout(() => openGoalSheet(t.id, { focusNodeId: matchedNodeId }), 90);
            } else {
              setTimeout(() => flashTask(t.id), 90);
            }
          },
        };
      }),
    });
  }

  /* Projects */
  const projs = allProjects
    .filter(p => hit(`${p.name || ''} ${p.description || ''}`, q))
    .slice(0, MAX_PER_GROUP);
  if (projs.length) {
    groups.push({
      key: 'projects',
      label: 'پروژه‌ها',
      icon: item => {
        const dot = document.createElement('span');
        dot.className = 'gs-result-dot';
        dot.style.setProperty('--proj-dot-color', projectColorVar(item.color));
        return dot;
      },
      items: projs.map(p => ({
        title: p.name,
        color: p.color,
        chips: [
          { text: p.favorite ? 'پروژهٔ ویژه' : 'پروژه' },
          ...(p.description ? [{ text: p.description.slice(0, 42) }] : []),
        ],
        run: () => openProjectHub(p.id),
      })),
    });
  }

  /* Block Pages */
  const blockPages = getPages()
    .filter(pg => hit(`${pg.title || ''} ${(pg.blocks || []).map(b => b.text).join(' ')}`, q))
    .slice(0, MAX_PER_GROUP);
  if (blockPages.length) {
    groups.push({
      key: 'block-pages',
      label: 'یادداشت‌های بلوکی',
      icon: () => ICONS.page(16),
      items: blockPages.map(pg => ({
        title: pg.title,
        chips: [{ text: 'صفحهٔ بلوکی' }],
        run: () => openPageEditor(pg.id),
      })),
    });
  }

  /* Books */
  const booksRaw = readJSON(BOOKS_KEY, []);
  const books = (Array.isArray(booksRaw) ? booksRaw : [])
    .filter(b => b && hit(`${b.title || ''} ${b.author || ''}`, q))
    .slice(0, MAX_PER_GROUP);
  if (books.length) {
    groups.push({
      key: 'books',
      label: 'کتاب‌ها',
      icon: () => ICONS.book(16),
      items: books.map(b => ({
        title: b.title || 'کتاب بدون عنوان',
        chips: [
          { text: 'کتاب' },
          ...(b.author ? [{ text: b.author }] : []),
          ...(b.numPages ? [{ text: `${faNum(b.numPages)} صفحه` }] : []),
        ],
        run: () => {
          window.dispatchEvent(new CustomEvent('navigate', { detail: 'library' }));
          setTimeout(() => window.dispatchEvent(new CustomEvent('open-book', { detail: b.id })), 160);
        },
      })),
    });
  }

  /* Journal notes */
  const journal = state.journal && typeof state.journal === 'object' ? state.journal : {};
  const notes = Object.entries(journal)
    .filter(([key, e]) => e && hit(`${e.title || ''} ${e.text || ''} ${dateLabel(key)}`, q))
    .sort((a, b) => String(b[0]).localeCompare(String(a[0])))
    .slice(0, MAX_PER_GROUP);
  if (notes.length) {
    groups.push({
      key: 'journal',
      label: 'ژورنال',
      icon: () => ICONS.journal(16),
      items: notes.map(([key, e]) => ({
        title: e.title || (e.text || '').slice(0, 60) || 'یادداشت',
        chips: [{ text: 'ژورنال' }, ...(dateLabel(key) ? [{ text: dateLabel(key) }] : [])],
        run: () => {
          window.dispatchEvent(new CustomEvent('navigate', { detail: 'journal' }));
          setTimeout(() => {
            const inp = $('#journalSearchInput');
            if (!inp) return;
            inp.value = qRaw;
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }, 90);
        },
      })),
    });
  }

  /* Study courses and exams */
  const study = normalizeStudyData(state.study);
  const courses = (study.courses || [])
    .filter(c => !c.deletedAt && hit(`${c.name || ''} ${c.code || ''} ${c.instructor || ''} ${c.examKind || ''} ${c.examScope || ''}`, q))
    .slice(0, MAX_PER_GROUP);
  if (courses.length) {
    groups.push({
      key: 'study',
      label: 'درس‌ها',
      icon: () => ICONS.study(16),
      items: courses.map(c => ({
        title: c.name,
        chips: [
          { text: 'درس' },
          ...(c.code ? [{ text: c.code }] : []),
          ...(c.instructor ? [{ text: c.instructor }] : []),
          ...(c.examDate ? [{ text: `امتحان ${dateLabel(c.examDate)}` }] : []),
        ],
        run: () => {
          window.dispatchEvent(new CustomEvent('navigate', { detail: 'study' }));
          setTimeout(() => {
            const card = document.querySelector(`.study-course-card[data-course-id="${CSS.escape(c.id)}"]`);
            if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.click(); }
          }, 140);
        },
      })),
    });
  }

  /* Quick Commands */
  const cmds = QUICK_COMMANDS.filter(c => hit(`${c.title} ${c.words}`, q));
  if (cmds.length) {
    groups.push({
      key: 'commands',
      label: 'فرمان‌ها',
      icon: item => (ICONS[item.icon] || ICONS.plus)(15),
      items: cmds.map(c => ({ title: c.title, icon: c.icon, chips: [{ text: c.meta }], run: c.run })),
    });
  }

  /* Pages */
  const pages = PAGES.filter(p => hit(`${p.label} ${p.words}`, q)).slice(0, MAX_PER_GROUP);
  if (pages.length) {
    groups.push({
      key: 'pages',
      label: 'صفحه‌ها',
      icon: () => ICONS.arrow(15),
      items: pages.map(p => ({
        title: p.label,
        chips: [{ text: p.meta }],
        run: () => window.dispatchEvent(new CustomEvent('navigate', { detail: p.page })),
      })),
    });
  }

  return groups;
}

let overlay = null;
let input = null;
let scopeBarEl = null;
let resultsEl = null;
let emptyEl = null;
let statusEl = null;
let activeButtons = [];
let activeIndex = -1;
let activeScope = 'all';
let searchTimer = 0;
let lastQuery = '';
let lastOpener = null;

function isApplePlatform() {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

function resultButton(item, iconFn, rawQuery, saveQueryOnRun = true) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'gs-result';
  btn.setAttribute('role', 'option');
  btn.setAttribute('aria-selected', 'false');

  const ico = document.createElement('span');
  ico.className = 'gs-result-ico';
  ico.appendChild(iconFn(item));

  const text = document.createElement('span');
  text.className = 'gs-result-text';
  const strong = document.createElement('strong');
  strong.className = 'gs-result-title';
  appendHighlighted(strong, item.title, rawQuery);
  text.appendChild(strong);

  if (Array.isArray(item.chips) && item.chips.length) {
    const metaRow = document.createElement('span');
    metaRow.className = 'gs-meta-chips';
    for (const c of item.chips) {
      const chip = document.createElement('span');
      chip.className = `gs-meta-chip${c.overdue ? ' is-overdue' : ''}`;
      chip.textContent = c.text;
      metaRow.appendChild(chip);
    }
    text.appendChild(metaRow);
  }

  const go = document.createElement('span');
  go.className = 'gs-result-go';
  go.setAttribute('aria-hidden', 'true');
  go.appendChild(ICONS.enter(14));

  btn.append(ico, text, go);
  btn.addEventListener('click', () => {
    if (saveQueryOnRun && rawQuery.trim()) pushRecentSearch(rawQuery);
    closeGlobalSearch({ restoreFocus: false });
    item.run();
  });
  btn.addEventListener('pointermove', () => setActive(activeButtons.indexOf(btn)));
  return btn;
}

function setActive(index) {
  if (!activeButtons.length) {
    activeIndex = -1;
    if (input) input.removeAttribute('aria-activedescendant');
    return;
  }
  activeIndex = (index + activeButtons.length) % activeButtons.length;
  activeButtons.forEach((b, i) => {
    const on = i === activeIndex;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on) b.scrollIntoView({ block: 'nearest' });
  });
  if (input && activeButtons[activeIndex].id) {
    input.setAttribute('aria-activedescendant', activeButtons[activeIndex].id);
  }
}

function makeGroupSection(titleText, { count = null, action = null } = {}) {
  const sec = document.createElement('section');
  sec.className = 'gs-group';
  const head = document.createElement('div');
  head.className = 'gs-group-head';
  const h = document.createElement('h3');
  h.className = 'gs-group-title';
  h.textContent = titleText;
  if (count !== null) {
    const badge = document.createElement('span');
    badge.className = 'gs-group-count';
    badge.textContent = faNum(count);
    h.appendChild(badge);
  }
  head.appendChild(h);
  if (action) head.appendChild(action);
  sec.appendChild(head);
  return sec;
}

function buildEmptyStateView() {
  const frag = document.createDocumentFragment();

  /* 1. Recent Searches */
  const recents = getRecentSearches();
  if (recents.length) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'gs-history-clear';
    clearBtn.textContent = 'پاک کردن';
    clearBtn.addEventListener('click', () => {
      clearRecentSearches();
      renderResults('');
      input?.focus();
    });
    const recSec = makeGroupSection('جستجوهای اخیر', { action: clearBtn });
    const row = document.createElement('div');
    row.className = 'gs-chips';
    for (const term of recents) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'gs-chip';
      chip.append(ICONS.clock(13), document.createTextNode(term));
      chip.addEventListener('click', () => {
        if (!input) return;
        input.value = term;
        overlay.querySelector('#globalSearchClear').hidden = false;
        activeScope = 'all';
        renderResults(term);
        input.focus();
      });
      row.appendChild(chip);
    }
    recSec.appendChild(row);
    frag.appendChild(recSec);
  }

  /* 2. Quick Destinations (Smart Views + Core Pages + Favorite Projects) */
  const destSec = makeGroupSection('دسترسی سریع');
  const destRow = document.createElement('div');
  destRow.className = 'gs-chips';

  const makeNavChip = (label, iconEl, onClick) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'gs-chip';
    if (iconEl) chip.appendChild(iconEl);
    chip.appendChild(document.createTextNode(label));
    chip.addEventListener('click', () => {
      closeGlobalSearch({ restoreFocus: false });
      onClick();
    });
    return chip;
  };

  destRow.appendChild(makeNavChip('صندوق ورودی', ICONS.inbox(14), () => openTaskView('inbox')));
  destRow.appendChild(makeNavChip('پیش‌رو', ICONS.upcoming(14), () => openTaskView('upcoming')));
  for (const p of PAGES.slice(0, 5)) {
    destRow.appendChild(makeNavChip(p.label, null, () => window.dispatchEvent(new CustomEvent('navigate', { detail: p.page }))));
  }

  const favProjects = sortProjectsFavoritesFirst(buildProjectTree(getProjects())).slice(0, 3);
  for (const proj of favProjects) {
    const dot = document.createElement('span');
    dot.className = 'gs-chip-dot';
    dot.style.setProperty('--proj-dot-color', projectColorVar(proj.color));
    destRow.appendChild(makeNavChip(proj.name, dot, () => openProjectHub(proj.id)));
  }
  destSec.appendChild(destRow);
  frag.appendChild(destSec);

  /* 3. Discoverable Quick Commands (keyboard navigable!) */
  const cmdSec = makeGroupSection('فرمان‌های سریع');
  const list = document.createElement('div');
  list.className = 'gs-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'فرمان‌های سریع');
  let rid = 0;
  for (const cmd of QUICK_COMMANDS.slice(0, 4)) {
    const btn = resultButton(
      { title: cmd.title, icon: cmd.icon, chips: [{ text: cmd.meta }], run: cmd.run },
      item => (ICONS[item.icon] || ICONS.plus)(15),
      '',
      false,
    );
    btn.id = `gs-cmd-${rid++}`;
    activeButtons.push(btn);
    list.appendChild(btn);
  }
  cmdSec.appendChild(list);
  frag.appendChild(cmdSec);

  return frag;
}

function buildQuickAddEmpty(query) {
  const box = document.createElement('div');
  box.className = 'gs-empty';
  const title = document.createElement('p');
  title.className = 'gs-empty-title';
  title.textContent = 'نتیجه‌ای پیدا نشد.';

  let parsed = {};
  try { parsed = parseQuickAdd(query) || {}; } catch { parsed = {}; }
  const cleanTitle = (parsed.text || query).trim();
  const hints = [];
  if (parsed.dueDate) hints.push(dueLabel(parsed.dueDate));
  if (parsed.durationMin) hints.push(formatDuration(parsed.durationMin));

  const sub = document.createElement('p');
  sub.className = 'gs-empty-sub';
  sub.textContent = hints.length
    ? `می‌توانی «${cleanTitle}» را با زمان‌بندی شناسایی‌شده (${hints.join('، ')}) ثبت کنی.`
    : `می‌توانی «${cleanTitle}» را همین‌جا به عنوان کار تازه ثبت کنی.`;

  const actions = document.createElement('div');
  actions.className = 'gs-empty-actions';

  const today = dayKey(new Date());
  const addPrimary = document.createElement('button');
  addPrimary.type = 'button';
  addPrimary.className = 'gs-quick-add';
  addPrimary.append(ICONS.plus(15));
  const sp1 = document.createElement('span');
  sp1.textContent = parsed.dueDate ? `ثبت برای ${dueLabel(parsed.dueDate)}` : 'افزودن به امروز';
  addPrimary.appendChild(sp1);
  addPrimary.addEventListener('click', () => {
    const res = createTask({
      text: cleanTitle,
      cat: parsed.cat || 'misc',
      dueDate: parsed.dueDate || today,
      timeFrom: parsed.timeFrom ?? null,
      timeTo: parsed.timeTo ?? null,
      durationMin: parsed.durationMin || null,
    });
    if (res.ok) {
      pushRecentSearch(query);
      closeGlobalSearch({ restoreFocus: false });
      showNotice(`«${cleanTitle}» ثبت شد.`);
      window.dispatchEvent(new CustomEvent('navigate', { detail: 'today' }));
    }
  });

  const addInbox = document.createElement('button');
  addInbox.type = 'button';
  addInbox.className = 'gs-quick-add is-soft';
  addInbox.append(ICONS.inbox(14));
  const sp2 = document.createElement('span');
  sp2.textContent = 'افزودن به صندوق ورودی';
  addInbox.appendChild(sp2);
  addInbox.addEventListener('click', () => {
    const res = createTask({
      text: cleanTitle,
      cat: parsed.cat || 'misc',
      dueDate: null,
      durationMin: parsed.durationMin || null,
    });
    if (res.ok) {
      pushRecentSearch(query);
      closeGlobalSearch({ restoreFocus: false });
      showNotice(`«${cleanTitle}» به صندوق ورودی اضافه شد.`);
      openTaskView('inbox');
    }
  });

  actions.append(addPrimary, addInbox);
  box.append(title, sub, actions);
  return box;
}

function renderScopeBar(groups) {
  if (!scopeBarEl) return;
  if (groups.length < 2) {
    scopeBarEl.hidden = true;
    scopeBarEl.replaceChildren();
    return;
  }
  const frag = document.createDocumentFragment();
  const total = groups.reduce((acc, g) => acc + g.items.length, 0);
  const makeScope = (key, label, count) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `gs-scope-btn${activeScope === key ? ' active' : ''}`;
    btn.setAttribute('aria-pressed', String(activeScope === key));
    const t = document.createElement('span');
    t.textContent = label;
    const c = document.createElement('span');
    c.className = 'gs-scope-count';
    c.textContent = faNum(count);
    btn.append(t, c);
    btn.addEventListener('click', () => {
      activeScope = key;
      renderResults(lastQuery, { keepScope: true });
      input?.focus();
    });
    return btn;
  };
  frag.appendChild(makeScope('all', 'همه', total));
  for (const g of groups) frag.appendChild(makeScope(g.key, g.label, g.items.length));
  scopeBarEl.replaceChildren(frag);
  scopeBarEl.hidden = false;
}

function renderResults(query, { keepScope = false } = {}) {
  if (!resultsEl || !emptyEl) return;
  if (!keepScope && normalizeFa(query) !== normalizeFa(lastQuery)) activeScope = 'all';
  lastQuery = query;
  resultsEl.replaceChildren();
  emptyEl.hidden = true;
  emptyEl.replaceChildren();
  activeButtons = [];
  activeIndex = -1;
  if (input) input.removeAttribute('aria-activedescendant');

  const trimmed = query.trim();
  if (!trimmed) {
    if (scopeBarEl) { scopeBarEl.hidden = true; scopeBarEl.replaceChildren(); }
    if (statusEl) statusEl.textContent = 'برای جستجو تایپ کن';
    if (input) input.setAttribute('aria-expanded', 'true');
    resultsEl.appendChild(buildEmptyStateView());
    return;
  }

  const groups = collect(trimmed);
  if (activeScope !== 'all' && !groups.some(g => g.key === activeScope)) activeScope = 'all';
  renderScopeBar(groups);

  const visibleGroups = activeScope === 'all' ? groups : groups.filter(g => g.key === activeScope);
  let shown = 0;
  let resultId = 0;
  for (const group of visibleGroups) {
    if (shown >= MAX_RESULTS) break;
    const sec = makeGroupSection(group.label, { count: group.items.length });
    const list = document.createElement('div');
    list.className = 'gs-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', group.label);
    for (const item of group.items) {
      if (shown >= MAX_RESULTS) break;
      const btn = resultButton(item, group.icon, trimmed, true);
      btn.id = `gs-result-${resultId++}`;
      activeButtons.push(btn);
      list.appendChild(btn);
      shown++;
    }
    sec.appendChild(list);
    resultsEl.appendChild(sec);
  }

  if (!shown) {
    if (scopeBarEl) { scopeBarEl.hidden = true; scopeBarEl.replaceChildren(); }
    if (statusEl) statusEl.textContent = 'نتیجه‌ای پیدا نشد';
    emptyEl.appendChild(buildQuickAddEmpty(trimmed));
    emptyEl.hidden = false;
    return;
  }
  if (statusEl) statusEl.textContent = `${faNum(shown)} نتیجه پیدا شد`;
  setActive(0);
}

function scheduleRender() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => renderResults(input.value), 60);
}

function onKeydown(e) {
  if (!overlay || overlay.hidden) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeGlobalSearch();
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    setActive(activeIndex + 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setActive(activeIndex - 1);
  } else if (e.key === 'Enter' && activeIndex >= 0 && activeButtons[activeIndex]) {
    e.preventDefault();
    activeButtons[activeIndex].click();
  }
}

function makeHint(keyText, labelText) {
  const wrap = document.createElement('span');
  wrap.className = 'gs-hint-item';
  const kbd = document.createElement('kbd');
  kbd.textContent = keyText;
  wrap.append(kbd, document.createTextNode(labelText));
  return wrap;
}

function mount() {
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.className = 'overlay gs-overlay';
  overlay.id = 'searchOverlay';
  overlay.hidden = true;

  const dialog = document.createElement('div');
  dialog.className = 'gs-dialog';
  dialog.id = 'searchDialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'searchTitle');

  const head = document.createElement('div');
  head.className = 'gs-head';
  const headIco = document.createElement('span');
  headIco.className = 'gs-head-ico';
  headIco.setAttribute('aria-hidden', 'true');
  headIco.appendChild(ICONS.search(19));

  const label = document.createElement('label');
  label.className = 'gs-sr';
  label.setAttribute('for', 'globalSearchInput');
  label.id = 'searchTitle';
  label.textContent = 'جستجوی سراسری';

  input = document.createElement('input');
  input.id = 'globalSearchInput';
  input.className = 'gs-input';
  input.type = 'search';
  input.autocomplete = 'off';
  input.setAttribute('enterkeyhint', 'search');
  input.setAttribute('maxlength', '120');
  input.setAttribute('placeholder', 'جستجو در کارها، پروژه‌ها، یادداشت‌ها…');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', 'globalSearchResults');
  input.setAttribute('data-autofocus', '');

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'gs-clear';
  clearBtn.id = 'globalSearchClear';
  clearBtn.setAttribute('aria-label', 'پاک کردن جستجو');
  clearBtn.hidden = true;
  clearBtn.appendChild(ICONS.close(14));

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'gs-close';
  closeBtn.id = 'globalSearchClose';
  closeBtn.setAttribute('aria-label', 'بستن جستجو');
  closeBtn.textContent = isApplePlatform() ? 'Esc' : 'بستن';

  head.append(headIco, label, input, clearBtn, closeBtn);

  statusEl = document.createElement('p');
  statusEl.className = 'gs-status';
  statusEl.id = 'globalSearchStatus';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');

  scopeBarEl = document.createElement('div');
  scopeBarEl.className = 'gs-scope-bar';
  scopeBarEl.hidden = true;

  resultsEl = document.createElement('div');
  resultsEl.className = 'gs-results';
  resultsEl.id = 'globalSearchResults';

  emptyEl = document.createElement('div');
  emptyEl.className = 'gs-empty-host';
  emptyEl.id = 'globalSearchEmpty';
  emptyEl.hidden = true;

  const footer = document.createElement('div');
  footer.className = 'gs-footer';
  const hints = document.createElement('div');
  hints.className = 'gs-hints';
  hints.append(makeHint('↑↓', 'حرکت'), makeHint('Enter', 'باز کردن'), makeHint('Esc', 'بستن'));
  const shortcutLbl = document.createElement('span');
  shortcutLbl.textContent = isApplePlatform() ? '⌘ K جستجوی سریع' : 'Ctrl + K جستجوی سریع';
  footer.append(hints, shortcutLbl);

  dialog.append(head, statusEl, scopeBarEl, resultsEl, emptyEl, footer);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  /* Platform-aware badge on sidebar trigger */
  const railKbd = $('#railSearchBtn kbd');
  if (railKbd) railKbd.textContent = isApplePlatform() ? '⌘ K' : 'Ctrl K';

  input.addEventListener('input', () => {
    clearBtn.hidden = !input.value;
    scheduleRender();
  });
  clearBtn.addEventListener('click', () => {
    input.value = '';
    clearBtn.hidden = true;
    activeScope = 'all';
    renderResults('');
    input.focus();
  });
  closeBtn.addEventListener('click', () => closeGlobalSearch());
  overlay.addEventListener('click', e => { if (e.target === overlay) closeGlobalSearch(); });
  overlay.addEventListener('keydown', onKeydown);
}

export function openGlobalSearch(initialQuery = '') {
  lastOpener = document.activeElement || null;
  mount();
  if (!overlay) return;
  input.value = initialQuery;
  overlay.querySelector('#globalSearchClear').hidden = !initialQuery;
  activeScope = 'all';
  overlay.hidden = false;
  renderResults(initialQuery);
  requestAnimationFrame(() => {
    input.focus({ preventScroll: true });
    if (initialQuery) input.select();
  });
}

export function closeGlobalSearch({ restoreFocus = true } = {}) {
  if (!overlay || overlay.hidden) return;
  clearTimeout(searchTimer);
  overlay.hidden = true;
  if (input) input.blur();
  if (restoreFocus && lastOpener && typeof lastOpener.focus === 'function' && document.contains(lastOpener)) {
    lastOpener.focus();
  }
  lastOpener = null;
}
