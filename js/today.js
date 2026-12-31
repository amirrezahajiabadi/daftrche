/* ═══ Today Dashboard: Greeting, Quick Add, Frog Hero, Today's Tasks, Progress, Mood ═══
   Reuses existing task state, task actions, frog selection and mood/week modules. */

import { state, getTask } from './state.js';
import { $, faNum, faDigits, dayKey, startOfToday, formatDuration } from './utils.js';
import { P_LABEL, ICONS } from './constants.js';
import { subscribe } from './bus.js';
import { addTask, dueLabel, collapse, setTaskDone, timeRangeLabel } from './tasks.js';
import { frogScore } from './progress.js';
import { readingGoalsToday } from './library.js';
import { openRoll, setRollScope } from './roll.js';
import { LIB_ICONS } from './constants.js';
import { openFocus } from './focus.js';
import { qorqoriMarkup } from './qorqori.js';
import { getHistory } from './focushistory.js';
import { buildDecisionContext } from './decisioncontext.js';
import { getRecommendation, reasonForTask, energyFromMood, ALL_DONE_REASON } from './decision.js';
import { parseQuickAdd, renderQuickAddPreview, stripQuickAddToken } from './quickadd.js';
import { dateToJalali } from './jalali.js';
import { loadBirthday, loadName } from './store.js';
import { updateTask } from './taskrepo.js';
import { flattenTreeLeaves, toggleTreeNode, subtaskTreeSignature, normalizeSubtaskTree } from './subtask-tree.js';
import { openGoalSheet, showGoalToast } from './goal-sheet.js';
import { confetti } from './confetti.js';
import { recordDay } from './week.js';
import { rememberDone } from './ledger.js';

let occasionsOfFn = null;
let occasionsPromise = null;
let occasionSeq = 0;
function loadOccasionsOf() {
  if (occasionsOfFn) return Promise.resolve(occasionsOfFn);
  if (!occasionsPromise) {
    occasionsPromise = import('./calendarmodel.js')
      .then(mod => {
        occasionsOfFn = mod.occasionsOf;
        return occasionsOfFn;
      })
      .catch(() => null);
  }
  return occasionsPromise;
}
import { birthdayKey, birthdayAge, showBirthdayCard } from './birthday.js';
import { initJournal, renderJournal } from './journal.js';
import { markFieldError, clearFieldError } from './formui.js';
import { openInspector, openTaskView } from './taskviews-ui.js';

const DAY = 864e5;
/* Priority is meaning, not decoration: the three dots read from the palette's
   own success/warning/danger tokens, so a priority dot can never be a colour the
   active theme does not have. */
const PRI_COLORS = { high: 'var(--color-danger)', mid: 'var(--color-warning)', low: 'var(--color-success)' };
const LIST_CAP = 6;

const dueDiffAt = (due, todayStart) => Math.round((new Date(due + 'T00:00:00') - todayStart) / DAY);
const dueDiff = due => dueDiffAt(due, startOfToday());

/* ── Recommendation («الان چی کار کنیم؟») ──
   The Decision Engine picks the primary task; users can skip it, which
   applies a temporary session-only penalty so it isn't repeated right away. */
let skippedRecs = new Map(); // taskId → skip count, session memory only
let shownRecId = null;       // currently displayed recommendation (alternatives switch)

/* True when a task belongs to "today": completed today, due today/late, or
   freshly added today.

   High priority used to be a free pass into Today — `t.p === 'high'` returned
   true before the due date was ever read — so an important task filed for three
   months out sat in «کارهای امروز» every single day until it was done, and the
   list slowly filled with things that were explicitly *not* for today. Importance
   still earns a place in Today, but only while the work is actually near: no
   deadline at all (nothing has been scheduled, so the desk is where it lives), or
   a deadline that has arrived, is today, or is tomorrow. */
const TODAY_HORIZON = 1;
const isTodayPendingAt = (t, todayStart, todayK) => {
  if (!t || t.done || t.deletedAt) return false;
  const diff = t.dueDate ? dueDiffAt(t.dueDate, todayStart) : null;
  if (t.p === 'high') return diff === null || diff <= TODAY_HORIZON;
  if (t.dueDate) return diff <= 0;
  return !!t.created && dayKey(new Date(t.created)) === todayK;
};
const isDoneTodayAt = (t, todayK) => !!t && !t.deletedAt && !!t.done && !!t.doneAt && dayKey(new Date(t.doneAt)) === todayK;
export const todayPending = () => {
  const todayStart = startOfToday();
  const todayK = dayKey(todayStart);
  return state.tasks.filter(t => isTodayPendingAt(t, todayStart, todayK));
};
export const todayDone = () => {
  const todayK = dayKey(new Date());
  return state.tasks.filter(t => isDoneTodayAt(t, todayK));
};

/* ── Header: greeting, date, summary ── */
function renderHeader(cachedPending, cachedDone) {
  const bday = loadBirthday();
  const isBday = Boolean(bday && birthdayKey(new Date(), bday));
  const greet = $('#todayGreet');
  if (greet) {
    if (isBday) {
      const name = (state.userName || loadName() || '').trim();
      const age = birthdayAge(new Date(), bday);
      if (age !== null && age >= 1) {
        greet.textContent = name
          ? `تولدت مبارک ${name}! (${faDigits(age)} سالگی)`
          : `تولدت مبارک! (${faDigits(age)} سالگی)`;
      } else {
        greet.textContent = name ? `تولدت مبارک ${name}!` : 'تولدت مبارک!';
      }
      greet.classList?.add('is-birthday');
      greet.setAttribute?.('role', 'button');
      greet.setAttribute?.('tabindex', '0');
      greet.setAttribute?.('aria-label', 'تبریک روز تولد — برای مشاهده کارت تبریک کلیک کنید');
    } else {
      greet.textContent = state.userName ? `سلام ${state.userName}` : 'سلام';
      greet.classList?.remove('is-birthday');
      greet.removeAttribute?.('role');
      greet.removeAttribute?.('tabindex');
      greet.removeAttribute?.('aria-label');
    }
  }
  const date = $('#todayDate');
  const strip = $('#headerWeek');
  const now = new Date();
  const key = dayKey(now);
  if (strip && strip.dataset.day !== key) {
    const currentIndex = (now.getDay() + 1) % 7;
    const names = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
    const cells = names.map((name, index) => {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + index - currentIndex, 12);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.dataset.date = dayKey(day);
      const label = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' }).format(day);
      cell.setAttribute('aria-label', 'باز کردن برنامهٔ ' + label);
      cell.title = 'برنامهٔ ' + label;
      if (index === currentIndex) cell.setAttribute('aria-current', 'date');
      const number = document.createElement('strong');
      number.textContent = faNum(dateToJalali(day).jd);
      cell.textContent = name;
      cell.appendChild(number);
      return cell;
    });
    strip.textContent = '';
    cells.forEach(cell => strip.appendChild(cell));
    strip.dataset.day = key;
  }
  if (date) date.textContent = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  /* What today holds in the calendar, said in one line under the date. It is
     the month page's own table — no second list of occasions lives here — and
     it disappears on a day with nothing recorded rather than printing a
     placeholder the reader would have to read every morning. */
  const occasion = $('#todayOccasion');
  if (occasion) {
    const paintOccasion = fn => {
      const j = dateToJalali(new Date());
      const list = fn ? fn(j.jy, j.jm, j.jd) : [];
      const first = list[0];
      if (isBday) {
        occasion.hidden = false;
        occasion.textContent = first
          ? `امروز: تولد شما مبارک! · ${first.title}`
          : 'امروز: تولد شما مبارک!';
        occasion.classList?.add('is-birthday');
        occasion.setAttribute?.('role', 'button');
        occasion.setAttribute?.('tabindex', '0');
        occasion.setAttribute?.('aria-label', 'مناسبت روز تولد — برای مشاهده کارت تبریک کلیک کنید');
      } else {
        occasion.hidden = !first;
        occasion.textContent = first
          ? (list.length > 1
              ? `امروز: ${first.title} و ${faNum(list.length - 1)} مناسبت دیگه`
              : `امروز: ${first.title}`)
          : '';
        occasion.classList?.remove('is-birthday');
        occasion.removeAttribute?.('role');
        occasion.removeAttribute?.('tabindex');
        occasion.removeAttribute?.('aria-label');
      }
    };
    const seq = ++occasionSeq;
    if (occasionsOfFn) {
      paintOccasion(occasionsOfFn);
    } else {
      paintOccasion(null);
      loadOccasionsOf().then(fn => { if (fn && seq === occasionSeq) paintOccasion(fn); });
    }
  }

  const summary = $('#todaySummary');
  if (!summary) return;
  const pending = cachedPending ?? todayPending(), done = cachedDone ?? todayDone();
  const n = pending.length, m = done.length;
  if (!n && !m) {
    summary.textContent = 'برنامه‌ات برای امروز خالیه';
    return;
  }
  const todayStart = startOfToday();
  const parts = [];
  if (n) {
    const casual = pending.some(t => t.p !== 'high' && !(t.dueDate && dueDiffAt(t.dueDate, todayStart) < 0));
    parts.push(`${faNum(n)} ${casual ? 'کار باز' : 'کار مهم'}`);
  }
  if (m) parts.push(`${faNum(m)} انجام شده`);
  if (typeof summary.replaceChildren === 'function' && typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const nodes = [];
    parts.forEach((txt, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'ts-sep';
        sep.setAttribute('aria-hidden', 'true');
        nodes.push(sep);
      }
      const sp = document.createElement('span');
      sp.textContent = txt;
      nodes.push(sp);
    });
    summary.replaceChildren(...nodes);
  } else {
    summary.textContent = parts.join(' — ');
  }
}

/* ── Recommendation card (Qorqori companion) ── */
let heroFrog = null; // task object currently shown

/* Simple state → expression mapping for Qorqori.
   High priority = determined, progress today = happy,
   all done = celebrating, nothing to do = thinking. */
function frogExpr(doneCount) {
  const hasDone = (doneCount ?? todayDone().length) > 0;
  if (heroFrog) {
    if (heroFrog.p === 'high') return 'determined';
    return hasDone ? 'happy' : 'default';
  }
  return hasDone ? 'celebrating' : 'thinking';
}

function recChips(task) {
  const dl = task.dueDate ? dueLabel(task.dueDate) : null;
  const chips = [`<span class="frog-chip" style="--fc:${PRI_COLORS[task.p || 'mid']}">اولویت ${P_LABEL[task.p || 'mid']}</span>`];
  if (dl) {
    const fc = dl.cls === 'late' ? 'var(--color-danger)' : dl.cls === 'today' ? 'var(--color-accent)' : 'var(--color-success)';
    const txt = dl.ltr ? `<span dir="ltr">${dl.text}</span>` : dl.text;
    chips.push(`<span class="frog-chip" style="--fc:${fc}">${txt}</span>`);
  }
  const dlbl = formatDuration(task.durationMin);
  if (dlbl) chips.push(`<span class="frog-chip" style="--fc:var(--color-accent)">${dlbl}</span>`);
  return chips.join('');
}

function currentRec() {
  const energy = energyFromMood(state.moods[dayKey(new Date())]);
  /* History → Evidence → Context → Decision: the context is rebuilt from
     the current Focus History on every request, so it can never go stale */
  const now = new Date();
  const context = buildDecisionContext(getHistory(), now);
  const rec = getRecommendation({
    tasks: (Array.isArray(state.tasks) ? state.tasks : []).filter(t => t && !t.deletedAt),
    today: now,
    now,
    energy,
    skipCounts: skippedRecs,
    context,
  });
  // Alternative click: show that task instead, without touching any data
  if (shownRecId) {
    const alt = [rec.primary, ...rec.alternatives].find(t => t && t.id === shownRecId);
    if (alt) {
      const live = getTask(alt.id);
      return { ...rec, primary: alt, reason: live ? reasonForTask(live, { today: now, now, energy }) : rec.reason };
    }
  }
  return rec;
}/* Three visually and emotionally distinct empty states (Priority 8.4):
   no tasks → calm/welcoming with an add CTA · all done → celebrating,
   acknowledged completion · no recommendation → thinking, non-pressuring. */
/* What the hero is currently showing, so an unchanged recommendation can be
   left exactly as it is. Every change that reaches the bus used to tear the
   card down and build it again, which restarted the companion's idle motion and
   the chip pop-in even when the suggestion, its reason and its alternatives were
   all identical — the card twitched for nothing on every check-off. */
let lastFrogSig = '';

/* `force` is for the moves the user asked for directly (skip, picking an
   alternative): those must redraw even when the suggestion comes out the same,
   because a tap with no visible response reads as a broken button. */
/* A finished task gets a small answer from the companion: one hop, no more.
   The hop is tied to the number of tasks done today going up — not to a
   re-render — so a redraw for any other reason stays still, and the first paint
   never hops at someone who only opened the page. */
let seenDone = null;
function hopOnProgress(doneCount) {
  const wrap = $('#todayFrog');
  const n = doneCount ?? todayDone().length;
  const rose = seenDone !== null && n > seenDone;
  seenDone = n;
  const el = rose && wrap?.querySelector('.frog-emoji');
  if (!el) return;
  el.classList.remove('hop');
  requestAnimationFrame(() => el.classList.add('hop'));
}

function renderFrog(force, doneCount) {
  renderFrogInner(force, doneCount);
  hopOnProgress(doneCount);
}

function renderFrogInner(force, doneCount) {
  const wrap = $('#todayFrog');
  if (!wrap) return;
  const rec = currentRec();
  const frog = rec.primary ? getTask(rec.primary.id) : null;
  heroFrog = frog;
  const alts = frog ? rec.alternatives.filter(a => a.id !== frog.id) : [];
  const expr = frogExpr(doneCount);
  const sig = frog
    ? ['task', frog.id, frog.text, frog.p || 'mid', frog.dueDate || '', frog.durationMin || '', rec.reason || '', alts.map(a => a.id).join(','), expr].join('~')
    : ['none', rec.state, rec.reason || ''].join('~');
  if (!force && sig === lastFrogSig) return;
  lastFrogSig = sig;
  if (!frog) {
    shownRecId = null;
    const allDone = rec.state === 'all-done';
    const nothing = rec.state === 'empty';
    const kind = allDone ? 'done' : nothing ? 'none' : 'stuck';
    const expr = allDone ? 'celebrating' : 'thinking';
    const title = allDone ? 'همهٔ کارهای امروز تمام شد!' : 'امروز هنوز برنامه‌ای نچیدی.';
    const msg = allDone
      ? (rec.reason || ALL_DONE_REASON)
      : nothing
        ? 'وقتی اولین کار را اضافه کنی، پیشنهاد هوشمندش همین‌جا نمایش داده می‌شود.'
        : (rec.reason || ALL_DONE_REASON);
    const actionsHtml = allDone
      ? '<div class="frog-empty-actions"><button class="frog-add is-primary" type="button" id="frogWindDownBtn">مرور پایان روز</button></div>'
      : nothing
        ? '<div class="frog-empty-actions"><button class="frog-add is-primary" type="button" id="frogAddBtn">افزودن اولین کار</button><button class="frog-add" type="button" id="frogInboxBtn">صندوق ورودی</button></div>'
        : '';
    wrap.innerHTML = `
      <div class="frog-hero sheet-paper frog-empty frog-empty-${kind}">
        <div class="frog-empty-head">
          <span class="frog-emoji frog-avatar" aria-hidden="true">${qorqoriMarkup(expr)}</span>
          <div class="frog-empty-copy">
            <span class="frog-kicker">الان چی کار کنیم؟</span>
            <h2 class="frog-empty-title"></h2>
            <p class="frog-none"></p>
          </div>
        </div>
        ${actionsHtml}
      </div>`;
    wrap.querySelector('.frog-empty-title').textContent = title;
    wrap.querySelector('.frog-none').textContent = msg;
    return;
  }

  /* Redesigned Apple Focus Suggestion Card — keeps class tokens required by
     tests/birthday.test.mjs while eliminating dead whitespace, raw middle-dots
     and buried skip controls. */
  const dl = frog.dueDate ? dueLabel(frog.dueDate) : null;
  const playSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
  const skipSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
  const clockSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

  const chips = [
    `<span class="frog-chip-v4 is-pri" style="--fc:${PRI_COLORS[frog.p || 'mid']}"><i aria-hidden="true"></i><span>اولویت ${P_LABEL[frog.p || 'mid']}</span></span>`,
  ];
  if (dl?.text) {
    chips.push(`<span class="frog-chip-v4${dl.cls === 'late' ? ' is-late' : ''}">${dl.text}</span>`);
  }
  const dlbl = formatDuration(frog.durationMin);
  if (dlbl) chips.push(`<span class="frog-chip-v4">${clockSvg}<span>${dlbl}</span></span>`);

  wrap.innerHTML = `
    <div class="frog-hero sheet-paper frog-strip-paper">
      <div class="frog-strip-row">
        <span class="frog-strip-mascot frog-emoji frog-avatar" aria-hidden="true">${qorqoriMarkup(expr)}</span>
        <div class="frog-strip-body">
          <span class="frog-strip-label">الان چی کار کنیم؟</span>
          <h2 class="frog-strip-title frog-name"></h2>
          <div class="frog-strip-meta">${chips.join('')}</div>
          ${rec.reason ? '<p class="rec-reason"></p>' : ''}
        </div>
        <div class="frog-strip-actions">
          <button class="frog-start" type="button">${playSvg}<span>شروع تمرکز</span></button>
          <button class="frog-next" type="button" title="پیشنهاد دیگری بده" aria-label="پیشنهاد دیگری بده">${skipSvg}<span>یکی دیگه</span></button>
          ${alts.length ? `<button class="frog-toggle" type="button" aria-controls="todaySuggestionDetails" aria-expanded="false" aria-label="نمایش گزینه‌های جایگزین" title="گزینه‌های جایگزین">${LIB_ICONS.chevDown}</button>` : ''}
        </div>
      </div>
      ${alts.length ? `
      <div class="frog-details" id="todaySuggestionDetails" hidden>
        <div class="rec-alts">
          <span class="rec-alts-label">گزینه‌های جایگزین</span>
          <ul>${alts.map(a => `<li><button type="button" class="rec-alt" data-id="${a.id}"></button></li>`).join('')}</ul>
        </div>
      </div>` : ''}
    </div>`;
  wrap.querySelector('.frog-name').textContent = frog.text;
  const startBtn = wrap.querySelector('.frog-start');
  if (startBtn) startBtn.setAttribute('aria-label', `شروع تمرکز روی: ${frog.text}`);
  const reasonEl = wrap.querySelector('.rec-reason');
  if (reasonEl) reasonEl.textContent = rec.reason;
  wrap.querySelectorAll('.rec-alt').forEach(b => {
    b.textContent = getTask(b.dataset.id)?.text || '';
  });
  const toggleBtn = wrap.querySelector('.frog-toggle');
  const detailsEl = wrap.querySelector('.frog-details');
  if (toggleBtn && detailsEl) {
    toggleBtn.addEventListener('click', () => {
      const isHidden = detailsEl.hidden;
      detailsEl.hidden = !isHidden;
      toggleBtn.setAttribute('aria-expanded', String(isHidden));
      toggleBtn.innerHTML = isHidden ? LIB_ICONS.chevUp : LIB_ICONS.chevDown;
    });
  }
}

/* Skip: temporary session penalty so the same task isn't re-suggested at once.
   The card is rebuilt from scratch, which drops the focus the keyboard was
   holding on the button that was just pressed — so it is handed back to the
   same button in the new card. */
function skipCurrentFrog(fromKeyboard) {
  if (!heroFrog) return;
  skippedRecs.set(heroFrog.id, (skippedRecs.get(heroFrog.id) || 0) + 1);
  shownRecId = null;
  renderFrog(true);
  if (fromKeyboard) focusFrogControl('.frog-next');
}

/* Hand the focus to a control of the freshly rebuilt card. Called only for an
   interaction that had no pointer (a key press or a screen reader), where the
   rebuild would otherwise leave the focus on the document body. */
function focusFrogControl(selector) {
  $('#todayFrog')?.querySelector(selector)?.focus();
}

/* ── Today's tasks ── */
function todayRow(t) {
  const li = document.createElement('li');
  li.className = 't-row' + (t.done ? ' done' : '');
  li.dataset.id = t.id;
  let dueChip = '';
  /* Hide the redundant «امروز» chip on the Today page itself; keep only
     overdue and urgent tomorrow hints. */
  if (t.dueDate) {
    const dl = dueLabel(t.dueDate);
    if (dl.cls === 'late' || dl.cls === 'soon') dueChip = `<span class="t-due ${dl.cls}">${dl.text}</span>`;
  }
  const durLabel = formatDuration(t.durationMin);
  const durChip = durLabel ? `<span class="t-dur">${durLabel}</span>` : '';
  const spanLabel = timeRangeLabel(t);
  const spanChip = spanLabel ? `<span class="t-span span-chip">${spanLabel}</span>` : '';
  li.innerHTML = `
    <button class="t-check" type="button" style="--pr:${PRI_COLORS[t.p || 'mid']}" aria-label="تغییر وضعیت تکمیل">${ICONS.check}</button>
    <span class="t-dot" style="--pr:${PRI_COLORS[t.p || 'mid']}"></span>
    <button class="t-title" type="button" aria-label="باز کردن جزئیات کار"></button>
    ${spanChip}
    ${dueChip}
    ${durChip}
    <button class="t-del" type="button" aria-label="حذف">${ICONS.trash}</button>`;
  const titleBtn = li.querySelector('.t-title');
  titleBtn.textContent = t.text;
  titleBtn.setAttribute('aria-label', `جزئیات کار: ${t.text}`);
  return li;
}

/* The rows are keyed by task id and reconciled in place.
   Rebuilding the list on every change (the previous behaviour) replaced the row
   the user had just tapped, so one check-off replayed the entrance animation of
   the whole list and the tapped row never finished its own tick. Now a change
   updates the rows it actually affects: a check-off only toggles that row, and
   only genuinely new rows animate in. Order changes reuse the same elements, so
   nothing flickers when a finished task moves down a group. */
const liveRows = new Map(); // taskId → { el, sig }
const rowSig = t => [t.text, t.p || 'mid', t.dueDate || '', t.durationMin || '', t.timeFrom || '', t.timeTo || ''].join('|');

/* The one wording of the way into the full list, so the label is written down
   once and the count is merely appended to it. */
const ALL_TASKS_LABEL = `مشاهده همه کارها ${LIB_ICONS.arrowFwd}`;
function updateAllBtn(hiddenCount) {
  const btn = $('#todayAllBtn');
  if (!btn) return;
  btn.innerHTML = hiddenCount > 0
    ? `مشاهده همه کارها (و ${faNum(hiddenCount)} مورد دیگر) ${LIB_ICONS.arrowFwd}`
    : ALL_TASKS_LABEL;
}

function renderTodayList(cachedPending, cachedDone) {
  const list = $('#todayList');
  if (!list) return;
  const pending = cachedPending ?? todayPending();
  const done = cachedDone ?? todayDone();
  const undone = pending.slice().sort((a, b) => frogScore(b) - frogScore(a));
  const rows = [...undone, ...done].slice(0, LIST_CAP);
  /* The list is capped at six, and until now the rest simply were not there: the
     «مشاهده همه کارها ←» link said the same thing whether it led to two more
     tasks or twenty. It now carries the count it is hiding. The button keeps its
     default wording when nothing is left over, so a short day reads as it always
     did. */
  const totalToday = undone.length + done.length;
  updateAllBtn(totalToday - rows.length);
  const countEl = $('#todayTaskCount');
  if (countEl) {
    countEl.hidden = !totalToday;
    countEl.textContent = faNum(totalToday);
  }

  if (!rows.length) {
    liveRows.forEach(entry => { if (!entry.el.dataset.exiting) entry.el.remove(); });
    liveRows.clear();
    let emptyEl = list.querySelector('.t-empty');
    if (!emptyEl) {
      emptyEl = document.createElement('li');
      emptyEl.className = 't-empty';
      list.appendChild(emptyEl);
    }
    const hasTasks = (Array.isArray(state.tasks) ? state.tasks : []).some(t => t && !t.deletedAt);
    emptyEl.textContent = hasTasks
      ? 'چیزی برای امروز برنامه‌ریزی نشده؛ هر کاری خواستی از بالا اضافه کن.'
      : 'هنوز کاری نساختی — اولین کار امروزت رو از بالا اضافه کن.';
    return;
  }
  list.querySelector('.t-empty')?.remove();

  const wanted = new Set(rows.map(t => t.id));
  liveRows.forEach((entry, id) => {
    if (wanted.has(id)) return;
    liveRows.delete(id);
    /* A row already on its way out (just deleted) owns its own removal —
       animateOut takes it off the document when the exit has played. */
    if (!entry.el.dataset.exiting) entry.el.remove();
  });

  let next = list.firstElementChild;
  rows.forEach(t => {
    const sig = rowSig(t);
    let entry = liveRows.get(t.id);

    // Reuse the row, or build a fresh element for changed/new/vanished markup
    if (!entry || !entry.el.isConnected || entry.sig !== sig) {
      /* The element being replaced is kept: a swap stays in the row's own place,
         so a cursor already standing on the old element is standing in front of
         the new one. Comparing the cursor against `entry.el` *after* the swap
         would miss that — it is the new element now — and hand insertBefore a
         node that has just left the list, which is what changing a due date (or
         a title, or a priority) on an important task used to do. */
      const old = entry ? entry.el : null;
      const el = todayRow(t);
      if (old && old.isConnected) old.replaceWith(el);
      entry = { el, sig };
      liveRows.set(t.id, entry);
      if (next === old) next = el.nextElementSibling;
      else list.insertBefore(el, next);
      return;
    }

    entry.el.classList.toggle('done', !!t.done);
    if (next === entry.el) next = entry.el.nextElementSibling;
    else list.insertBefore(entry.el, next);
  });
}

function collectDueGoalLessons(todayK = dayKey(new Date())) {
  const tasks = Array.isArray(state.tasks) ? state.tasks : [];
  const due = [];
  for (const t of tasks) {
    if (!t || t.deletedAt || t.done || !Array.isArray(t.subtasks) || !t.subtasks.length) continue;
    for (const leaf of flattenTreeLeaves(t)) {
      if (!leaf.done && leaf.dueDate && leaf.dueDate <= todayK) {
        due.push(leaf);
      }
    }
  }
  return due.slice(0, 8);
}

function renderTodayGoalLessons() {
  const listEl = $('#todayList');
  if (!listEl || !listEl.parentElement) return;
  const todayK = dayKey(new Date());
  const due = collectDueGoalLessons(todayK);
  let wrap = $('#todayGoalLessons');
  if (!due.length) {
    if (wrap) {
      wrap.hidden = true;
      wrap.replaceChildren();
    }
    return;
  }
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'todayGoalLessons';
    wrap.className = 'today-goal-lessons';
    listEl.insertAdjacentElement('afterend', wrap);
  }
  wrap.hidden = false;

  const head = document.createElement('p');
  head.className = 'today-gl-head';
  head.textContent = 'درس‌ها و گام‌های امروز اهداف';

  const ul = document.createElement('ul');
  ul.className = 'today-gl-list';

  for (const item of due) {
    const li = document.createElement('li');
    li.className = 'today-gl-row';

    const cb = document.createElement('button');
    cb.type = 'button';
    cb.className = 'today-gl-check';
    cb.setAttribute('aria-label', `تکمیل درس: ${item.text}`);
    cb.addEventListener('click', () => {
      const task = getTask(item.taskId);
      if (!task) return;
      const prevSubs = normalizeSubtaskTree(task.subtasks);
      const prevDone = Boolean(task.done);
      const res = updateTask(task.id, { subtasks: toggleTreeNode(task.subtasks, item.nodeId) });
      if (res.autoCompletedParent) {
        recordDay();
        rememberDone();
        confetti();
        showGoalToast(`آفرین! «${task.text}» کامل شد`, () => {
          updateTask(task.id, { subtasks: prevSubs, done: prevDone, _skipAutoComplete: true, _skipRecurSpawn: true });
        });
      }
    });

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'today-gl-main';
    main.addEventListener('click', () => openGoalSheet(item.taskId, { focusNodeId: item.nodeId }));

    const titleSpan = document.createElement('span');
    titleSpan.className = 'today-gl-title';
    titleSpan.textContent = item.text;

    const subSpan = document.createElement('span');
    subSpan.className = 'today-gl-sub';
    subSpan.textContent = item.parentText
      ? `از: ${item.taskTitle} | ${item.parentText}`
      : `از: ${item.taskTitle}`;
    main.append(titleSpan, subSpan);

    li.append(cb, main);

    if (item.durationMin) {
      const dur = document.createElement('span');
      dur.className = 'today-gl-dur';
      dur.textContent = formatDuration(item.durationMin);
      li.appendChild(dur);
    }

    const focusBtn = document.createElement('button');
    focusBtn.type = 'button';
    focusBtn.className = 'today-gl-focus';
    focusBtn.setAttribute('aria-label', `شروع تمرکز روی ${item.text}`);
    focusBtn.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8V4z"/></svg>';
    focusBtn.addEventListener('click', () => openFocus(item.taskId, { nodeId: item.nodeId, label: item.text, durationMin: item.durationMin || null }));
    li.appendChild(focusBtn);

    ul.appendChild(li);
  }

  wrap.replaceChildren(head, ul);
}

/* ── Daily progress ── */
function renderProgress(cachedPending, cachedDone) {
  const bar = $('#todayProgBar');
  if (!bar) return;
  /* The track carries the progressbar role, so the number the bar is drawn at is
     also the number assistive tech reads. It is written on every path out of
     this function — including the empty one, which is 0% and not «unchanged». */
  const track = $('#todayProgTrack');
  const pending = cachedPending ?? todayPending(), done = cachedDone ?? todayDone();
  const total = pending.length + done.length;
  const text = $('#todayProgText');
  const pct = total ? Math.round(done.length / total * 100) : 0;
  $('#activityArc')?.setAttribute('stroke-dasharray', pct + ' 100');
  const dialLabel = $('#activityPercent');
  if (dialLabel) dialLabel.textContent = faNum(pct) + '٪';
  const stamp = $('#todayStamp');
  if (stamp) stamp.hidden = !(total > 0 && pct === 100);
  if (!total) {
    bar.style.width = '0%';
    track?.setAttribute('aria-valuenow', '0');
    if (text) text.textContent = 'هنوز کاری برای امروز ثبت نشده';
    return;
  }
  bar.style.width = pct + '%';
  track?.setAttribute('aria-valuenow', String(pct));
  bar.classList.toggle('full', pct === 100);
  text.innerHTML = pct === 100
    ? `آفرین! هر <b>${faNum(total)}</b> کار امروز انجام شد ${LIB_ICONS.spark}`
    : `<b>${faNum(done.length)}</b> از <b>${faNum(total)}</b> کار انجام شده`;
}

/* A book with a daily page goal is part of the day, so it is on the day's page: how
   far today's reading has got and a way straight back into the book. */
function renderReading() {
  const sec = $('#todayReading'), list = $('#todayReadingList');
  if (!sec || !list) return;
  const goals = readingGoalsToday().slice(0, 2);
  sec.hidden = !goals.length;
  list.replaceChildren(...goals.map(g => {
    const li = document.createElement('li');
    li.className = 'tr-row' + (g.met ? ' met' : '');
    li.innerHTML = `<span class="tr-ico">${g.met ? LIB_ICONS.check : LIB_ICONS.target}</span>
      <div class="tr-body"><strong class="tr-title"></strong>
        <span class="tr-sub">${g.met ? 'هدف امروز تموم شد' : `${faNum(g.pages)} از ${faNum(g.goal)} صفحه`}</span>
        <i class="tr-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${g.pct}" aria-label="پیشرفت هدف مطالعه"><b style="width:${g.pct}%"></b></i></div>
      <button type="button" class="tr-go">${g.met ? 'ادامه بخون' : 'برو بخون'}</button>`;
    li.querySelector('.tr-title').textContent = g.title;
    /* The reader lives on the library page, so go there first, then open the book. */
    const openGoalBook = () => {
      window.dispatchEvent(new CustomEvent('navigate', { detail: 'library' }));
      window.dispatchEvent(new CustomEvent('open-book', { detail: g.id }));
    };
    li.addEventListener('click', openGoalBook);
    return li;
  }));
}

let lastTodaySig = '';

function buildTodaySig(pending, done) {
  const todayK = dayKey(new Date());
  const bday = loadBirthday() || '';
  const mood = state.moods?.[todayK] || '';
  const jEntry = state.journal?.[todayK];
  const jSig = jEntry
    ? `${jEntry.updatedAt || ''}:${(jEntry.text || '').length}:${(jEntry.photos || []).length}:${jEntry.mood || ''}:${jEntry.starred ? 1 : 0}`
    : '';
  const goalsSig = readingGoalsToday()
    .map(g => `${g.id}:${g.pages}:${g.goal}:${g.pct}:${g.met ? 1 : 0}:${g.title || ''}`)
    .join(',');
  const hasAnyActiveTasks = (Array.isArray(state.tasks) ? state.tasks : []).some(t => t && !t.deletedAt) ? 1 : 0;
  const history = getHistory();
  const historyMin = history.reduce((sum, s) => sum + (Number(s?.actualDurationMin) || 0), 0);
  const pendingSig = pending.map(t => [
    t.id,
    t.text,
    t.p || 'mid',
    t.cat || 'misc',
    t.dueDate || '',
    t.durationMin || '',
    t.timeFrom ?? '',
    t.timeTo ?? '',
    t.notify ? 1 : 0,
    t.repeat ? `${t.repeat.type || ''}:${t.repeat.interval || ''}:${Array.isArray(t.repeat.days) ? t.repeat.days.join('.') : ''}` : '',
    subtaskTreeSignature(t.subtasks),
  ].join(':')).join(',');
  const goalLeavesDue = collectDueGoalLessons(todayK);
  const goalLessonsSig = goalLeavesDue.map(x => `${x.taskId}:${x.nodeId}:${x.text}:${x.dueDate || ''}:${x.durationMin || ''}`).join(',');
  const doneSig = done.map(t => `${t.id}:${t.text}:${t.p || 'mid'}:${t.cat || 'misc'}:${t.dueDate || ''}:${t.durationMin || ''}:${t.doneAt || ''}`).join(',');
  return [
    todayK,
    state.userName || '',
    bday,
    mood,
    jSig,
    goalsSig,
    hasAnyActiveTasks,
    history.length,
    historyMin,
    pending.length,
    done.length,
    pendingSig,
    doneSig,
    goalLessonsSig,
  ].join('|');
}

export function renderToday(force = false) {
  const pending = todayPending();
  const done = todayDone();
  const sig = buildTodaySig(pending, done);

  if (!force && sig === lastTodaySig && $('#todayList')?.children?.length > 0) {
    return;
  }
  lastTodaySig = sig;

  renderHeader(pending, done);
  renderFrog(false, done.length);
  renderTodayList(pending, done);
  renderTodayGoalLessons();
  renderProgress(pending, done);
  renderReading();
  renderJournal();
  const dice = $('#todayDiceBtn');
  if (dice) dice.hidden = pending.length < 2;
}

const initializedTodayRoots = new WeakSet();

/* ── Init ── */
export function initToday() {
  const guardEl = (typeof document !== 'undefined' && ($('#page-today') || $('#todayList') || $('#todayGreet'))) || null;
  if (guardEl && typeof guardEl === 'object') {
    if (initializedTodayRoots.has(guardEl)) return;
    initializedTodayRoots.add(guardEl);
  }
  const form = $('#todayAddForm');
  const todayInput = $('#todayInput');
  const todayError = $('#todayAddError');
  const todayPreview = $('#todayQuickAddPreview');
  let todayTimer = null;

  if (todayInput && todayPreview) {
    /* See js/tasks.js: an ignored token has no raw span to strip, so the ×
       remembers the spelling and keeps it out of the next preview instead of
       letting it reappear on the very next keystroke. */
    const dismissed = new Set();
    const withoutDismissed = parsed => {
      if (!dismissed.size || !parsed.ignored) return parsed;
      const ignored = parsed.ignored.filter(t => !dismissed.has(t));
      return ignored.length === parsed.ignored.length ? parsed : { ...parsed, ignored };
    };
    const processTodayQuickAdd = () => {
      const raw = todayInput.value;
      const parsed = withoutDismissed(parseQuickAdd(raw));
      for (const token of dismissed) if (!raw.includes(token)) dismissed.delete(token);
      renderQuickAddPreview(todayPreview, parsed, key => {
        if (key === 'ignored') {
          (parsed.ignored || []).forEach(t => {
            dismissed.add(t);
            todayInput.value = stripQuickAddToken(todayInput.value, t);
          });
          processTodayQuickAdd();
          return;
        }
        const token = parsed.tokens?.[key];
        if (token) {
          todayInput.value = stripQuickAddToken(todayInput.value, token);
          processTodayQuickAdd();
        } else {
          todayPreview.querySelector(`[data-key="${key}"]`)?.remove();
          if (!todayPreview.children.length) todayPreview.hidden = true;
        }
      });
    };
    todayInput.addEventListener('input', () => {
      clearFieldError(todayInput, todayError);
      clearTimeout(todayTimer);
      todayTimer = setTimeout(processTodayQuickAdd, 120);
    });
  }

  if (form) {
    form.addEventListener('submit', e => {
      e.preventDefault();
      clearTimeout(todayTimer);
      const input = $('#todayInput');
      const raw = input ? input.value.trim() : '';
      if (!raw) {
        form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
        setTimeout(() => form.classList.remove('shake'), 380);
        markFieldError(input, todayError);
        input?.focus();
        return;
      }
      clearFieldError(input, todayError);
      const parsed = parseQuickAdd(raw);
      const text = parsed.text || raw;
      const dueVal = parsed.dueDate || dayKey(new Date());
      const catVal = parsed.cat || 'misc';
      const durVal = parsed.durationMin;
      const timeSpan = (parsed.timeFrom !== null && parsed.timeTo !== null) ? { from: parsed.timeFrom, to: parsed.timeTo } : null;
      addTask(text, 'mid', catVal, dueVal, durVal, timeSpan);
      const goBtn = form.querySelector('.today-go');
      if (goBtn) {
        goBtn.classList.remove('add-pop');
        void goBtn.offsetWidth;
        goBtn.classList.add('add-pop');
        setTimeout(() => goBtn.classList.remove('add-pop'), 340);
      }
      if (todayPreview) { todayPreview.hidden = true; todayPreview.innerHTML = ''; }
      if (input) { input.value = ''; input.focus(); }
    });
  }

  $('#todayAllBtn')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'tasks' })));

  const list = $('#todayList');
  if (list) {
    list.addEventListener('click', e => {
      const row = e.target.closest('.t-row');
      if (!row) return;
      const task = getTask(row.dataset.id);
      if (!task) return;
      if (e.target.closest('.t-del')) collapse(row, task.id);
      else if (e.target.closest('.t-check')) setTaskDone(task.id, !task.done);
      else openInspector(task.id, e.target.closest('.t-title') || row);
    });
  }

  const frog = $('#todayFrog');
  if (frog) {
    frog.addEventListener('click', e => {
      if (e.target.closest('.frog-start') && heroFrog) openFocus(heroFrog.id);
      else if (e.target.closest('.frog-next')) skipCurrentFrog(e.detail === 0);
      else if (e.target.closest('#frogAddBtn')) $('#todayInput')?.focus();
      else if (e.target.closest('#frogInboxBtn')) openTaskView('inbox');
      else if (e.target.closest('#frogWindDownBtn')) $('#windDownTrigger')?.click();
      else {
        const alt = e.target.closest('.rec-alt');
        if (alt) {
          shownRecId = alt.dataset.id;
          renderFrog(true);
          if (e.detail === 0) focusFrogControl(`.rec-alt[data-id="${CSS.escape(alt.dataset.id)}"]`);
        }
      }
    });
  }

  renderToday();
  initJournal({
    getCompletedToday: todayDone,
    getPendingToday: todayPending,
  });
  subscribe(renderToday);
  if (typeof window !== 'undefined') window.addEventListener('daftarche:books-changed', renderReading);
  setRollScope(() => todayPending());
  $('#todayDiceBtn')?.addEventListener('click', () => openRoll(todayPending()));

  const onBirthdayClick = () => {
    const b = loadBirthday();
    if (b && birthdayKey(new Date(), b)) showBirthdayCard();
  };
  const onBirthdayKey = e => {
    if (e.key === 'Enter' || e.key === ' ') {
      const b = loadBirthday();
      if (b && birthdayKey(new Date(), b)) {
        e.preventDefault();
        showBirthdayCard();
      }
    }
  };
  $('#todayGreet')?.addEventListener('click', onBirthdayClick);
  $('#todayGreet')?.addEventListener('keydown', onBirthdayKey);
  $('#todayOccasion')?.addEventListener('click', onBirthdayClick);
  $('#todayOccasion')?.addEventListener('keydown', onBirthdayKey);
}
