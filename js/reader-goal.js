/* ═══ Reader goal, today's pages and completion notice ═══
   The goal bar under the page, the once-a-day completion celebration, and the
   page-count accounting kept on the book for today. Everything works on the book
   it is given; the reader passes its current book in. */
import { $, faNum, esc, dayKey } from './utils.js';
import { LIB_ICONS } from './constants.js';
import { updateBook } from './library.js';
import { qorqoriMarkup } from './qorqori.js';

export function updateGoalBar(curBook) {
  const bar = $('#goalBar');
  const chipText = $('#goalChipText');
  const chip = $('#goalChip');
  if (!curBook) return;
  const st = curBook.stats?.[dayKey(new Date())] || { pages: 0, minutes: 0 };
  const rawG = Number(curBook.goal?.pagesPerDay);
  const g = Number.isFinite(rawG) && rawG > 0 ? rawG : null;
  const pct = g ? Math.min(100, Math.round((st.pages / g) * 100)) : 0;
  const goalName = curBook.goal?.text ? `<span class="goal-name">${LIB_ICONS.target} ${esc(curBook.goal.text)}</span>` : '';

  if (chipText) {
    if (g) {
      chipText.innerHTML = `${LIB_ICONS.target}<span class="goal-chip-label">${faNum(st.pages)} از ${faNum(g)}</span>`;
    } else if (curBook.goal?.text) {
      chipText.innerHTML = `${LIB_ICONS.target}<span class="goal-chip-label">${esc(curBook.goal.text)}</span>`;
    } else {
      chipText.innerHTML = `${LIB_ICONS.target}<span class="goal-chip-label">هدف</span>`;
    }
  }
  if (chip) {
    const met = Boolean(g && st.pages >= g);
    chip.classList.toggle('has-goal', Boolean(g || curBook.goal?.text));
    chip.classList.toggle('is-met', met);
    chip.style.setProperty('--goal-pct', `${g ? pct : 0}%`);
    chip.title = g ? `هدف امروز: ${faNum(st.pages)} از ${faNum(g)} صفحه (${faNum(pct)}٪)` : 'تنظیم هدف مطالعه';
    chip.setAttribute('aria-label', chip.title);
  }
  if (bar) {
    bar.setAttribute('aria-valuenow', String(pct));
    bar.innerHTML = (g || goalName)
      ? `<div class="goal-track"><i style="width:${pct}%"></i></div>`
      : '';
  }
  const editBtn = $('#goalEdit');
  if (editBtn) editBtn.onclick = () => window.dispatchEvent(new CustomEvent('open-goal', { detail: curBook.id }));
}

let donePopTimer = null;
export function celebrateCompletion() {
  $('#donePopChar').innerHTML = qorqoriMarkup('celebrating');
  $('#donePop').hidden = false;
  clearTimeout(donePopTimer);
  donePopTimer = setTimeout(() => { $('#donePop').hidden = true; }, 3200);
}

export function withTodayPages(stats, delta) {
  const k = dayKey(new Date());
  const next = Object.assign({}, stats || {});
  const day = Object.assign({ pages: 0, minutes: 0 }, next[k]);
  day.pages = Math.max(0, (Number(day.pages) || 0) + delta);
  next[k] = day;
  return next;
}

export function addToday(curBook, kind, v) {
  const k = dayKey(new Date());
  curBook.stats = curBook.stats || {};
  curBook.stats[k] = curBook.stats[k] || { pages: 0, minutes: 0 };
  curBook.stats[k][kind] += v;
  updateBook(curBook.id, { stats: curBook.stats });
}
