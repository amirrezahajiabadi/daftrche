import { state, getTask } from './state.js';
import { savePomo, loadSession, saveSession, clearSession, safeSet, readString } from './store.js';
import { addSessionToHistory, getHistory } from './focushistory.js';
import { $, faNum, faDigits, formatDuration, normalizeFa, startOfToday, esc } from './utils.js';
import { APP_TITLE, LIB_ICONS } from './constants.js';
import { confetti, beep } from './confetti.js';
import { setTaskDone, dueLabel } from './tasks.js';
import { notify, subscribe } from './bus.js';
import { getBooks } from './library.js';
import { notifyFocusEnd, scheduleFocusEnd, cancelFocusEnd, ensureFocusReminderPermission } from './notifications.js';
import { rememberFocus } from './ledger.js';
import { qorqoriMarkup } from './qorqori.js';
import * as audio from './audio.js';

/* ═══ Focus Session Model ═══
   One active/paused session at a time, persisted so it survives reload
   and navigation. The timestamp fields are the single source of truth;
   setInterval only refreshes the display.
   {
     id, taskId,
     startedAt,           // epoch ms when the session started
     endedAt,             // set when the session finishes
     plannedDurationMin,
     activeMs,            // focused time accumulated before the current run
     runStartedAt,        // epoch ms of the current active run (null when paused)
     status,              // 'active' | 'paused' | 'completed' | 'cancelled'
     taskCompleted,       // null until the reflection answers
     rating               // 'good' | 'okay' | 'hard' | null
   } */

const SESSION_PRESETS = [5, 15, 30, 60, 90];
const RATINGS = { good: 'خوب بود', okay: 'معمولی بود', hard: 'سخت بود' };
const END_MESSAGE = 'وقتت تموم شد.';

/* Read through the store, not straight from localStorage: these three run
   while this module is being evaluated, so a browser that refuses storage on
   read (partitioned or locked-down) would take the whole boot down here. */
let scene = readString('daftarche-scene', 'none');
/* Ambience is optional (product-scope-v4): it stays off until the reader turns it on. */
let ambOn = readString('daftarche-ambsound', '0') === '1';
let musicSel = readString('daftarche-music', 'none');
let userList = [];
let tracksLoaded = false;

/* ═══ Session core (no DOM) ═══ */

/* Focused milliseconds so far, excluding paused time */
function elapsedMs(session, at = Date.now()) {
  if (!session) return 0;
  const base = Number(session.activeMs) || 0;
  const raw = session.runStartedAt ? base + Math.max(0, at - session.runStartedAt) : base;
  /* A run whose clock was left ticking in a background tab (or a locked phone)
     is capped at the time that was actually planned: a 25-minute session that
     sat hidden overnight is 25 minutes of focus, not nine hours of it. */
  const cap = (Number(session.plannedDurationMin) || 0) * 60000;
  return cap > 0 ? Math.min(raw, cap) : raw;
}

function remainingSec(session, at = Date.now()) {
  const totalMs = session.plannedDurationMin * 60000;
  return Math.max(0, Math.floor((totalMs - elapsedMs(session, at)) / 1000));
}

function newId() {
  return Date.now() + '' + Math.random().toString(16).slice(2);
}

/* Defensive load: a malformed stored session falls back to no session */
function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.id || !raw.taskId) return null;
  if (!['active', 'paused', 'completed', 'cancelled'].includes(raw.status)) return null;
  const s = { ...raw };
  s.plannedDurationMin = Number(s.plannedDurationMin) > 0 ? Math.floor(Number(s.plannedDurationMin)) : 25;
  s.activeMs = Number(s.activeMs) >= 0 ? Number(s.activeMs) : 0;
  if (s.status === 'active') s.runStartedAt = Number(s.runStartedAt) || Date.now();
  else s.runStartedAt = null;
  s.taskCompleted = typeof s.taskCompleted === 'boolean' ? s.taskCompleted : null;
  s.rating = s.rating in RATINGS ? s.rating : null;
  s.bookId = typeof s.bookId === 'string' && s.bookId ? s.bookId : null;
  s.bookTitle = typeof s.bookTitle === 'string' && s.bookTitle.trim() ? s.bookTitle.trim() : null;
  return s;
}

/* The live session (active or paused); finished ones are history only.
   Returns the live state.session object (already normalized at start/restore)
   so mutations by the session actions reach state and storage. */
export function getActiveSession() {
  const s = state.session;
  return s && (s.status === 'active' || s.status === 'paused') ? s : null;
}

function persist() {
  saveSession(state.session);
}

/* Start a session. Refuses (returns false) when one is already
   active/paused — the caller shows the existing session instead.
   A book is optional: the session carries it only as a companion note. */
export function startSession(taskId, plannedMin, bookId = null) {
  if (getActiveSession()) return false;
  const task = getTask(taskId);
  if (!task || task.done) return false;
  const min = Number(plannedMin) > 0 ? Math.floor(Number(plannedMin)) : (task.durationMin || 25);
  const book = bookId ? getBooks().find(b => b.id === bookId) : null;
  state.session = {
    id: newId(),
    taskId,
    taskTitle: task.text, // snapshot for history
    bookId: book ? book.id : null,
    bookTitle: book ? (book.title || 'کتاب') : null,
    startedAt: Date.now(),
    endedAt: null,
    plannedDurationMin: min,
    activeMs: 0,
    runStartedAt: Date.now(),
    status: 'active',
    taskCompleted: null,
    rating: null,
  };
  persist();
  scheduleFocusEnd(state.session, Date.now() + min * 60000).catch(() => {});
  return true;
}

export function pauseSession() {
  const s = getActiveSession();
  if (!s || s.status !== 'active') return;
  s.activeMs = elapsedMs(s);
  s.runStartedAt = null;
  s.status = 'paused';
  persist();
  cancelFocusEnd(s).catch(() => {});
}

export function resumeSession() {
  const s = getActiveSession();
  if (!s || s.status !== 'paused') return;
  s.runStartedAt = Date.now();
  s.status = 'active';
  persist();
  scheduleFocusEnd(s, Date.now() + remainingSec(s) * 1000).catch(() => {});
}

/* Cancelled sessions keep their record but count as finished */
export function cancelSession() {
  const s = getActiveSession();
  if (!s) return;
  s.endedAt = Date.now();
  s.status = 'cancelled';
  s.runStartedAt = null;
  persist();
  cancelFocusEnd(s).catch(() => {});
  document.title = APP_TITLE;
}

/* Fill the final fields (taskCompleted/rating set by the reflection) */
function finalizeSession(status) {
  const s = getActiveSession();
  if (!s) return null;
  s.activeMs = elapsedMs(s);
  s.runStartedAt = null;
  s.endedAt = Date.now();
  s.status = status;
  s.actualDurationMin = Math.round(s.activeMs / 60000);
  persist();
  /* The countdown in the tab title belongs to a running timer only. */
  document.title = APP_TITLE;
  return s;
}

/* ═══ Scene & Music ═══ */

function buildSceneVisuals() {
  const rd = $('#rainDrops');
  if (rd && !rd.children.length) {
    for (let i = 0; i < 16; i++) {
      const d = document.createElement('i');
      d.style.left = Math.random() * 100 + '%';
      d.style.animationDuration = (0.9 + Math.random() * 0.8) + 's';
      d.style.animationDelay = (-Math.random() * 2) + 's';
      rd.appendChild(d);
    }
  }
  const fl = $('#flies');
  if (fl && !fl.children.length) {
    for (let i = 0; i < 8; i++) {
      const s = document.createElement('i');
      s.style.left = 10 + Math.random() * 80 + '%';
      s.style.top = 15 + Math.random() * 60 + '%';
      s.style.animationDelay = (-Math.random() * 4) + 's';
      s.style.animationDuration = (3 + Math.random() * 3) + 's';
      fl.appendChild(s);
    }
  }
}

function applyScene(visualOnly = false) {
  const pg = $('#page-focus');
  if (!pg) return;
  ['rain', 'sea', 'forest'].forEach(s => pg.classList.toggle('scene-' + s, scene === s));
  /* The chosen chip is a pressed button, and says so. `sel` alone was a colour
     the screen reader could not read: four chips, no way to tell which one was
     on. */
  document.querySelectorAll('#sceneChips button').forEach(b => {
    const on = b.dataset.scene === scene;
    b.classList.toggle('sel', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const sw = $('#ambSwitch');
  if (!sw) return;
  sw.classList.toggle('on', ambOn);
  sw.setAttribute('aria-checked', String(ambOn));
  $('#ambLabel').textContent = ambOn ? 'صدای محیط: روشن' : 'صدای محیط: خاموش';
  if (!visualOnly) audio.setAmbience(scene, ambOn);
}

/* The selected chip is a pressed button in both chip groups. Split from
   applyMusic so the page can paint the choice without playing it. */
function paintMusicChips() {
  document.querySelectorAll('#musicChips button').forEach(b => {
    const on = b.dataset.music === musicSel;
    b.classList.toggle('sel', on);
    b.setAttribute('aria-pressed', String(on));
  });
  document.querySelectorAll('.user-chip').forEach(ch => {
    const on = ('user:' + ch.dataset.id) === musicSel;
    ch.classList.toggle('sel', on);
    ch.setAttribute('aria-pressed', String(on));
  });
}

async function applyMusic() {
  paintMusicChips();
  if (musicSel === 'none') audio.stopMusicAll();
  else if (audio.TRACK_KEYS.includes(musicSel)) audio.setMusic(musicSel);
  else if (musicSel.startsWith('user:')) {
    const t = userList.find(x => 'user:' + x.id === musicSel);
    if (t) audio.playUserTrack(t);
    else if (tracksLoaded) { musicSel = 'none'; safeSet('daftarche-music', musicSel); }
  }
}

function renderUserTracks() {
  const wrap = $('#userTracks');
  if (!wrap) return;
  wrap.innerHTML = '';
  userList.forEach(t => {
    const b = document.createElement('button');
    const chosen = ('user:' + t.id) === musicSel;
    b.className = 'user-chip' + (chosen ? ' sel' : '');
    b.setAttribute('aria-pressed', String(chosen));
    b.dataset.id = t.id;
    b.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg><span></span><i class="rm" title="حذف" role="img" aria-label="حذف">${LIB_ICONS.close}</i>`;
    b.querySelector('span').textContent = t.name;
    b.onclick = async e => {
      if (e.target.closest('.rm')) {
        await audio.removeUserTrack(t.id);
        userList = userList.filter(x => x.id !== t.id);
        if (musicSel === 'user:' + t.id) { musicSel = 'none'; safeSet('daftarche-music', musicSel); }
        renderUserTracks();
        applyMusic();
        return;
      }
      musicSel = 'user:' + t.id;
      safeSet('daftarche-music', musicSel);
      renderUserTracks();
      applyMusic();
    };
    wrap.appendChild(b);
  });
}

function initVolumes() {
  const vm = $('#volMusic'), va = $('#volAmb');
  if (!vm || !va) return;
  const vols = audio.getVolumes();
  vm.value = Math.round(vols.m * 100);
  va.value = Math.round(vols.a * 100);
  const paint = el => el.style.setProperty('--v', el.value + '%');
  paint(vm); paint(va);
  vm.addEventListener('input', () => { paint(vm); audio.setMusicVolume(vm.value / 100); });
  va.addEventListener('input', () => { paint(va); audio.setAmbVolume(va.value / 100); });
}

function initVibe() {
  buildSceneVisuals();
  applyScene(true);
  paintMusicChips();
  initVolumes();

  const mixerHost = $('#ambMixer');
  const renderMixer = () => {
    if (!mixerHost) return;
    const ms = audio.getMixerState();
    mixerHost.innerHTML = audio.AMBIENT_CHANNEL_KEYS.map(key => {
      const ch = ms[key];
      const pct = Math.round(ch.vol * 100);
      const active = !ch.muted && pct > 0;
      return `
        <div class="amb-ch" data-ch="${esc(key)}">
          <button type="button" class="amb-ch-mute${active ? ' on' : ''}" aria-pressed="${active}">
            <span>${esc(audio.AMBIENT_CHANNELS[key])}</span>
          </button>
          <input type="range" class="amb-ch-vol" min="0" max="100" value="${pct}" aria-label="صدای ${esc(audio.AMBIENT_CHANNELS[key])}">
          <span class="amb-ch-pct">${faNum(pct)}٪</span>
        </div>
      `;
    }).join('');
  };

  renderMixer();
  mixerHost?.addEventListener('click', e => {
    const btn = e.target.closest('.amb-ch-mute');
    if (!btn) return;
    const row = btn.closest('.amb-ch');
    const ch = row?.dataset.ch;
    if (!ch) return;
    audio.unlockAudio();
    audio.setMixerEnabled(ambOn);
    audio.toggleChannelMute(ch);
    renderMixer();
  });
  mixerHost?.addEventListener('input', e => {
    const range = e.target.closest('.amb-ch-vol');
    if (!range) return;
    const row = range.closest('.amb-ch');
    const ch = row?.dataset.ch;
    if (!ch) return;
    audio.unlockAudio();
    const val = Number(range.value) / 100;
    const cur = audio.getMixerState()[ch];
    if (cur?.muted && val > 0) audio.toggleChannelMute(ch, false);
    audio.setChannelVolume(ch, val);
    const pctEl = row.querySelector('.amb-ch-pct');
    if (pctEl) pctEl.textContent = `${faNum(Math.round(val * 100))}٪`;
    const btn = row.querySelector('.amb-ch-mute');
    if (btn) {
      const active = val > 0;
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  });

  $('#sceneChips')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-scene]');
    if (!b) return;
    scene = b.dataset.scene;
    safeSet('daftarche-scene', scene);
    applyScene();
  });

  const sw = $('#ambSwitch');
  if (sw) sw.onclick = () => {
    ambOn = !ambOn;
    safeSet('daftarche-ambsound', ambOn ? '1' : '0');
    audio.setMixerEnabled(ambOn);
    applyScene();
  };

  $('#musicChips')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-music]');
    if (!b) return;
    musicSel = b.dataset.music;
    safeSet('daftarche-music', musicSel);
    renderUserTracks();
    applyMusic();
  });

  $('#musicFile')?.addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    const t = { id: Date.now() + '', name: f.name.replace(/\.[^.]+$/, ''), blob: f };
    await audio.addUserTrack(t);
    userList.push(t);
    musicSel = 'user:' + t.id;
    safeSet('daftarche-music', musicSel);
    renderUserTracks();
    applyMusic();
    e.target.value = '';
  });

  // Unlock audio on the first user interaction (browser policy)
  addEventListener('pointerdown', () => {
    audio.unlockAudio();
    if (musicSel !== 'none') applyMusic();
    audio.setMixerEnabled(ambOn);
    if (scene !== 'none' && ambOn) audio.setAmbience(scene, ambOn);
  }, { once: true });

  audio.loadUserTracks().then(list => {
    userList = list;
    tracksLoaded = true;
    renderUserTracks();
    if (musicSel.startsWith('user:')) applyMusic();
  });
}

/* ═══ Page UI ═══
   View modes on the focus page:
   pick    — no session: choose a task and a duration
   running — active/paused session with timer, pause and finish
   ended   — natural timer end: the task is not auto-completed
   reflect — two quick questions, then the session is saved            */

/* Task title snapshot — captured when the session starts so history
   stays correct even if the task is later renamed or deleted */
function taskTitle(id) {
  return getTask(id)?.text || 'کار حذف‌شده';
}

function fmtClock(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return faDigits(`${m}:${String(s).padStart(2, '0')}`);
}

let zenOpen = false;
let zenKeyBound = false;

function isFocusPageActive() {
  if (typeof document === 'undefined') return false;
  const page = $('#page-focus');
  return Boolean(page && page.classList.contains('active'));
}

function finishActiveSession() {
  const session = getActiveSession();
  if (!session) return;
  exitZenMode(false);
  cancelFocusEnd(session).catch(() => {});
  finalizeSession('completed');
  session._reflectDone = false;
  persist();
  renderReflection();
  updateFocusPill();
}

function renderZenSoundPanel() {
  const panel = $('#focusZenSoundPanel');
  if (!panel) return;
  const ms = audio.getMixerState();
  panel.replaceChildren();
  for (const key of audio.AMBIENT_CHANNEL_KEYS) {
    const label = audio.AMBIENT_CHANNELS[key];
    const st = ms[key] || { vol: 0.5, muted: true };
    const row = document.createElement('div');
    row.className = 'amb-ch';

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = `amb-ch-mute${st.muted ? '' : ' on'}`;
    muteBtn.setAttribute('aria-pressed', String(!st.muted));
    muteBtn.textContent = label;
    muteBtn.addEventListener('click', () => {
      audio.unlockAudio();
      audio.setMixerEnabled(true);
      audio.toggleChannelMute(key);
      renderZenSoundPanel();
    });

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'amb-ch-vol';
    slider.min = '0';
    slider.max = '100';
    slider.value = String(Math.round((st.vol ?? 0.5) * 100));
    slider.setAttribute('aria-label', `شدت صدای ${label}`);
    const pct = document.createElement('span');
    pct.className = 'amb-ch-pct';
    pct.textContent = `${faNum(Math.round((st.vol ?? 0.5) * 100))}٪`;
    slider.addEventListener('input', () => {
      audio.unlockAudio();
      const v = Number(slider.value) / 100;
      audio.setMixerEnabled(true);
      audio.setChannelVolume(key, v);
      pct.textContent = `${faNum(Number(slider.value))}٪`;
    });

    row.append(muteBtn, slider, pct);
    panel.appendChild(row);
  }
}

export function enterZenMode() {
  const session = getActiveSession();
  const ov = $('#focusZenOverlay');
  if (!session || !ov) return;
  bindZenControls();
  zenOpen = true;
  document.body?.classList.add('focus-zen');
  const charEl = $('#focusZenChar');
  if (charEl) charEl.hidden = true;
  const taskEl = $('#focusZenTask');
  if (taskEl) taskEl.textContent = taskTitle(session.taskId);
  const bookEl = $('#focusZenBook');
  if (bookEl) {
    bookEl.hidden = !session.bookTitle;
    bookEl.textContent = session.bookTitle ? `همراه «${session.bookTitle}»` : '';
  }
  const soundPanel = $('#focusZenSoundPanel');
  const soundBtn = $('#focusZenSoundBtn');
  if (soundPanel) soundPanel.hidden = true;
  if (soundBtn) soundBtn.setAttribute('aria-expanded', 'false');
  ov.hidden = false;
  syncRunningUI();
  $('#focusZenPause')?.focus({ preventScroll: true });
}

export function exitZenMode(restoreFocus = false) {
  if (!zenOpen) return;
  zenOpen = false;
  document.body?.classList.remove('focus-zen');
  const ov = $('#focusZenOverlay');
  if (ov) ov.hidden = true;
  const soundPanel = $('#focusZenSoundPanel');
  if (soundPanel) soundPanel.hidden = true;
  const soundBtn = $('#focusZenSoundBtn');
  if (soundBtn) soundBtn.setAttribute('aria-expanded', 'false');
  if (restoreFocus) $('#page-focus')?.focus?.({ preventScroll: true });
}

function minimizeZenToApp() {
  exitZenMode(false);
  document.body?.classList.remove('focus-immersive');
  window.dispatchEvent(new CustomEvent('navigate', { detail: 'today' }));
  updateFocusPill();
}

function bindZenControls() {
  if (zenKeyBound || typeof document === 'undefined') return;
  zenKeyBound = true;
  $('#focusZenMinimize')?.addEventListener('click', minimizeZenToApp);
  $('#focusZenPause')?.addEventListener('click', () => {
    const s = getActiveSession();
    if (!s) return;
    if (s.status === 'paused') resumeSession();
    else pauseSession();
    syncRunningUI();
    updateFocusPill();
  });
  $('#focusZenFinish')?.addEventListener('click', finishActiveSession);
  $('#focusZenSoundBtn')?.addEventListener('click', () => {
    const panel = $('#focusZenSoundPanel');
    const btn = $('#focusZenSoundBtn');
    if (!panel || !btn) return;
    const open = panel.hidden;
    if (open) renderZenSoundPanel();
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && zenOpen) {
      e.preventDefault();
      const panel = $('#focusZenSoundPanel');
      if (panel && !panel.hidden) {
        panel.hidden = true;
        $('#focusZenSoundBtn')?.setAttribute('aria-expanded', 'false');
        return;
      }
      minimizeZenToApp();
    }
  });
}

function renderFocusPage() {
  const card = $('.focus-page-card');
  if (!card) return;
  delete card.dataset.pick;
  renderFocusTodayStats();
  const session = getActiveSession();
  const ended = state.session && state.session.status === 'completed' && !state.session._reflectDone;
  const soundPanel = $('#soundDisclosure');
  const isDesktop = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1024px)').matches;
  if (!session || ended) document.body?.classList.remove('focus-sound-open');

  if (!session && !ended) {
    exitZenMode(false);
    document.body?.classList.remove('focus-immersive');
    if (soundPanel && isDesktop) soundPanel.open = true;
    renderPickView();
    return;
  }
  if (ended) {
    exitZenMode(false);
    document.body?.classList.remove('focus-immersive');
    if (soundPanel && isDesktop) soundPanel.open = true;
    renderEndedView();
    return;
  }

  /* Active / paused view: Zen-only mode. Always enter Zen automatically when Focus is active. */
  bindZenControls();
  document.body?.classList.add('focus-immersive');
  card.replaceChildren();
  if (isFocusPageActive()) {
    if (!zenOpen) enterZenMode();
    else syncRunningUI();
  }
}

/* Refresh ring, clock and state text in Zen mode without rebuilding controls */
function syncRunningUI() {
  const session = getActiveSession();
  if (!session) return;
  const remain = remainingSec(session);
  const total = session.plannedDurationMin * 60;
  const fpVal = total ? Math.round(((total - remain) / total) * 100) : 0;
  const clockStr = fmtClock(remain);
  const stateText = session.status === 'paused' ? 'متوقف شده' : 'در حال تمرکز…';

  if (zenOpen) {
    const zRing = $('#focusZenRing');
    if (zRing && zRing.dataset.fp !== String(fpVal)) {
      zRing.dataset.fp = String(fpVal);
      zRing.style.setProperty('--fp', fpVal);
    }
    const zTime = $('#focusZenTime');
    if (zTime && zTime.textContent !== clockStr) zTime.textContent = clockStr;
    const zState = $('#focusZenState');
    if (zState && zState.textContent !== stateText) zState.textContent = stateText;
    const zPause = $('#focusZenPause');
    if (zPause) {
      const nextLbl = session.status === 'paused' ? 'ادامه' : 'مکث';
      if (zPause.textContent !== nextLbl) zPause.textContent = nextLbl;
      zPause.className = session.status === 'paused' ? 'go' : 'ghost';
    }
    const zFinish = $('#focusZenFinish');
    if (zFinish) {
      zFinish.className = session.status === 'paused' ? 'ghost' : 'go';
    }
  }

  const titleStr = session.status === 'active' ? `${clockStr} · دفتَرچه` : APP_TITLE;
  if (document.title !== titleStr) document.title = titleStr;
}

/* ═══ Pick view — the task book ═══
   Open tasks are laid out as a page of the notebook instead of a system
   dropdown: every entry carries its own deadline and estimate, the one the user
   focused on last sits first under a small ribbon, and the chosen one gets a
   hand-drawn tick. Choosing stays deliberate — the session still starts only
   from the button, which now waits until something is actually picked. */

const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
const SEARCH_FROM = 8;   // from this many open tasks the book gets a search line

/* Days back in words, for the continuity ribbon */
function relDay(ts) {
  const then = new Date(ts); then.setHours(0, 0, 0, 0);
  const diff = Math.round((startOfToday() - then) / 864e5);
  if (diff <= 0) return 'امروز';
  if (diff === 1) return 'دیروز';
  if (diff <= 7) return `${faNum(diff)} روز پیش`;
  return '';
}

/* Open tasks, with the one from the most recent finished session moved to the
   top. Everything else keeps the order the list already has — the picker never
   ranks, it only remembers. */
function openTasksForPick() {
  const open = (Array.isArray(state.tasks) ? state.tasks : []).filter(t => t && !t.deletedAt && !t.done);
  const rec = getHistory().find(r => r.taskId && open.some(t => t.id === r.taskId));
  if (!rec) return { open, rec: null };
  return { open: [open.find(t => t.id === rec.taskId), ...open.filter(t => t.id !== rec.taskId)], rec };
}

/* One factual line about the load on the desk — counts only, never a score */
function openSummary(open) {
  const late = open.filter(t => !!t.dueDate && dueLabel(t.dueDate)?.cls === 'late').length;
  const today = open.filter(t => !!t.dueDate && dueLabel(t.dueDate)?.cls === 'today').length;
  const parts = [`${faNum(open.length)} کار روی میز`];
  if (late) parts.push(late === 1 ? '۱ کار از مهلت گذشته' : `${faNum(late)} کار از مهلت گذشته`);
  else if (today) parts.push(today === 1 ? '۱ کار با مهلت امروز' : `${faNum(today)} کار با مهلت امروز`);
  else if (open.length >= SEARCH_FROM) parts.push('هر کدوم رو خواستی بردار');
  return parts.join(' · ');
}

/* One entry of the book: title first, then its own deadline and estimate */
function pickRowHtml(task, rec) {
  const meta = [];
  if (rec) {
    const day = relDay(rec.endedAt);
    meta.push(`<span class="pick-note">آخرین تمرکزت${day ? ' · ' + day : ''}</span>`);
  }
  const dl = task.dueDate ? dueLabel(task.dueDate) : null;
  if (dl) meta.push(`<span class="due-chip ${dl.cls}">${dl.ltr ? `<span dir="ltr">${esc(dl.text)}</span>` : esc(dl.text)}</span>`);
  const dur = formatDuration(task.durationMin);
  if (dur) meta.push(`<span class="dur-chip">${esc(dur)}</span>`);
  return `
      <label class="pickrow">
        <input type="radio" name="focusTask" value="${esc(task.id)}">
        <span class="pickrow-tick" aria-hidden="true">${TICK}</span>
        <span class="pickrow-main">
          <span class="pickrow-title">${esc(task.text)}</span>
          ${meta.length ? `<span class="pickrow-meta">${meta.join('')}</span>` : ''}
        </span>
      </label>`;
}

/* Nothing to focus on yet: a warm note, never an error */
function renderPickEmpty(card) {
  const hasTasks = (Array.isArray(state.tasks) ? state.tasks : []).some(t => t && !t.deletedAt);
  card.dataset.pick = '1';
  card.innerHTML = `
    <span class="focus-char" aria-hidden="true">${qorqoriMarkup(hasTasks ? 'celebrating' : 'default')}</span>
    <p class="focus-task">${hasTasks ? 'همه کارات تموم شده.' : 'هنوز کاری روی میز نیست.'}</p>
    <p class="focus-sub">${hasTasks ? 'یه کار تازه اضافه کن تا روش تمرکز کنیم.' : 'اول یه کار اضافه کن، بعدش میایم سراغ تمرکز.'}</p>
    <div class="focus-page-actions">
      <button class="go" id="pickAdd">افزودن کار</button>
    </div>`;
  card.querySelector('#pickAdd').addEventListener('click', () =>
    window.dispatchEvent(new CustomEvent('navigate', { detail: 'tasks' })));
}

/* Pick view: the task book, with the task's estimate as the suggested length */
function renderPickView() {
  const card = $('.focus-page-card');
  if (!card) return;
  const { open, rec } = openTasksForPick();
  if (!open.length) { renderPickEmpty(card); return; }

  card.dataset.pick = '1';
  const books = Array.isArray(getBooks()) ? getBooks() : [];
  const recentBook = books.slice().sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0))[0];
  const bookPick = recentBook?.lastReadAt ? recentBook.id : '';
  const rows = open.map(t => pickRowHtml(t, t.id === rec?.taskId ? rec : null)).join('');
  card.innerHTML = `
    <span class="focus-char" aria-hidden="true">${qorqoriMarkup('default')}</span>
    <p class="focus-task">${state.userName ? esc(state.userName) + '، ' : ''}کدوم کار رو برداریم؟</p>
    <p class="focus-sub">${openSummary(open)}</p>
    <div class="pickbook">
      <button type="button" class="pickbook-head" id="pickToggle" aria-expanded="false" aria-controls="pickBookList">
        <span class="pickbook-head-label" id="pickHeadLabel">کار مورد نظرت</span>
        <span class="pickbook-count">${faNum(open.length)} کار</span>
        <svg class="pickbook-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <div class="pickbook-body" id="pickBody">
        <div class="pickbook-body-inner">
      ${open.length > SEARCH_FROM ? `<div class="pickbook-search"><input id="pickSearch" type="search" autocomplete="off" placeholder="بین کارهات بگرد…" aria-label="جست‌وجو در کارها"></div>` : ''}
      <div class="pickbook-list" id="pickBookList" role="radiogroup" aria-label="انتخاب کار">${rows}</div>
      <p class="pickbook-none" id="pickNone" hidden>چیزی با این اسم پیدا نشد.</p>
        </div>
      </div>
    </div>
    <div class="focus-presets" id="focusPresets"></div>
    ${books.length ? `<div class="focus-book">
      <label class="focus-book-label" for="focusBook">همراه کتاب</label>
      <select class="focus-book-select" id="focusBook">
        <option value="">بدون کتاب</option>
        ${books.map(b => `<option value="${esc(b.id)}"${b.id === bookPick ? ' selected' : ''}>${esc(b.title || 'کتاب')}</option>`).join('')}
      </select>
    </div>` : ''}
    <div class="focus-page-actions">
      <button class="go" id="focusStartBtn">شروع تمرکز</button>
      <span class="focus-start-hint" id="focusStartHint" hidden>برای شروع، ابتدا یک کار را انتخاب کن</span>
    </div>`;

  const startBtn = card.querySelector('#focusStartBtn');
  const startHint = card.querySelector('#focusStartHint');
  const headLabel = card.querySelector('#pickHeadLabel');
  let selId = (rec && open.some(t => t.id === rec.taskId)) ? rec.taskId : (open[0]?.id || '');

  /* The book starts closed; its head is the handle. Opening stays a
     deliberate tap, the way a real notebook stays shut until picked up. */
  const body = card.querySelector('#pickBody');
  card.querySelector('#pickToggle').addEventListener('click', () => {
    const open = body.classList.toggle('open');
    card.querySelector('#pickToggle').setAttribute('aria-expanded', String(open));
  });
  const presets = card.querySelector('#focusPresets');
  const buildPresets = suggested => {
    presets.innerHTML = '';
    const mins = suggested && !SESSION_PRESETS.includes(suggested) ? [suggested, ...SESSION_PRESETS] : SESSION_PRESETS;
    mins.forEach(m => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.min = m;
      b.textContent = `${faNum(m)} دقیقه`;
      if (m === suggested) b.classList.add('sel');
      b.addEventListener('click', () => {
        presets.querySelectorAll('button').forEach(x => x.classList.remove('sel'));
        b.classList.add('sel');
      });
      presets.appendChild(b);
    });
  };
  const syncHead = id => {
    if (!headLabel) return;
    const t = getTask(id);
    headLabel.textContent = t ? t.text : 'کار مورد نظرت';
  };
  const syncPresets = () => buildPresets(getTask(selId)?.durationMin || null);

  /* Selection: pre-select the recommended/first task for one-click start,
     while letting the reader expand the book to switch at any time */
  const list = card.querySelector('#pickBookList');
  if (selId) {
    const defRadio = [...list.querySelectorAll('input[name="focusTask"]')].find(r => r.value === selId);
    if (defRadio) defRadio.checked = true;
    startBtn.disabled = false;
    if (startHint) startHint.hidden = true;
    syncHead(selId);
    syncPresets();
  } else {
    startBtn.disabled = true;
    if (startHint) startHint.hidden = false;
  }
  list.addEventListener('change', e => {
    const input = e.target.closest('input[name="focusTask"]');
    if (!input) return;
    selId = input.value;
    startBtn.disabled = false;
    if (startHint) startHint.hidden = true;
    syncHead(selId);
    syncPresets();
  });

  /* A long book gets a search line that also matches Persian spelling variants */
  const search = card.querySelector('#pickSearch');
  if (search) {
    const rowEls = [...list.querySelectorAll('.pickrow')];
    const none = card.querySelector('#pickNone');
    search.addEventListener('input', () => {
      const q = normalizeFa(search.value.trim());
      let shown = 0;
      rowEls.forEach(row => {
        const hit = !q || normalizeFa(row.querySelector('.pickrow-title').textContent).includes(q);
        row.hidden = !hit;
        if (hit) shown++;
      });
      none.hidden = shown > 0;
    });
  }

  syncPresets();

  startBtn.addEventListener('click', async () => {
    const task = getTask(selId);
    if (!task) return;
    const chosen = presets.querySelector('button.sel');
    const min = chosen ? Number(chosen.dataset.min) : (task.durationMin || 25);
    const bookId = card.querySelector('#focusBook')?.value || null;
    await ensureFocusReminderPermission().catch(() => false);
    if (!startSession(task.id, min, bookId)) { renderFocusPage(); updateFocusPill(); return; }
    state.pomoMin = min; savePomo(min);
    renderFocusPage();
    updateFocusPill();
    beep();
  });
}

/* Natural end: the timer hit zero — the task is NOT auto-completed */
function renderEndedView() {
  const card = $('.focus-page-card');
  if (!card) return;
  const session = state.session;
  card.innerHTML = `
    <span class="focus-char" aria-hidden="true">${qorqoriMarkup('happy')}</span>
    <p class="focus-task focus-end-msg">${END_MESSAGE}</p>
    <p class="focus-sub">کارت انجام شد؟</p>
    <div class="focus-page-actions">
      <button class="go" id="endDone">${LIB_ICONS.check} کار انجام شد</button>
      <button class="ghost" id="endContinue">${LIB_ICONS.arrowBack} هنوز ادامه داره</button>
    </div>`;
  card.querySelector('#endDone').addEventListener('click', () => {
    // The ended-view choice already answers the completion question —
    // go straight to the rating to avoid asking the same thing twice
    if (!getTask(session.taskId)?.done) setTaskDone(session.taskId, true);
    session.taskCompleted = true;
    session._reflectDone = false;
    persist();
    renderRating();
  });
  card.querySelector('#endContinue').addEventListener('click', () => {
    session.taskCompleted = false;
    session._reflectDone = false;
    persist();
    renderRating();
  });
}

/* Reflection: quick completion question (early finish) then rating, then save */
function renderReflection() {
  const card = $('.focus-page-card');
  if (!card) return;
  const session = state.session;
  card.innerHTML = `
    <span class="focus-char" aria-hidden="true">${session.taskCompleted ? qorqoriMarkup('celebrating') : qorqoriMarkup('thinking')}</span>
    <p class="focus-task">کارت انجام شد؟</p>
    <div class="focus-page-actions">
      <button class="go" id="reflYes">${LIB_ICONS.check} بله</button>
      <button class="ghost" id="reflNo">${LIB_ICONS.arrowBack} هنوز ادامه داره</button>
    </div>`;
  card.querySelector('#reflYes').addEventListener('click', () => {
    // Reuse the shared completion action — no second completion path
    if (!getTask(session.taskId)?.done) setTaskDone(session.taskId, true);
    session.taskCompleted = true;
    persist();
    renderRating();
  });
  card.querySelector('#reflNo').addEventListener('click', () => {
    session.taskCompleted = false;
    persist();
    renderRating();
  });
}

/* Rating step: shared by early finish and natural end */
function renderRating() {
  const card = $('.focus-page-card');
  if (!card) return;
  const session = state.session;
  card.innerHTML = `
    <span class="focus-char" aria-hidden="true">${qorqoriMarkup('thinking')}</span>
    <p class="focus-task">این تمرکز چطور بود؟</p>
    <div class="focus-rating">
      <button type="button" data-rating="good" aria-label="خوب بود">${LIB_ICONS.smile} خوب بود</button>
      <button type="button" data-rating="okay" aria-label="معمولی بود">${LIB_ICONS.meh} معمولی بود</button>
      <button type="button" data-rating="hard" aria-label="سخت بود">${LIB_ICONS.frown} سخت بود</button>
    </div>`;
  card.querySelectorAll('[data-rating]').forEach(b => {
    b.addEventListener('click', () => {
      session.rating = b.dataset.rating;
      // A task completed from another page still counts here
      session.taskCompleted = !!getTask(session.taskId)?.done;
      finalizeSession('completed');
      // Mark reflection finished BEFORE notify so no re-render brings the
      // ended view back over the summary
      session._reflectDone = true;
      // Reflection complete → archive the historical record (validated +
      // deduped by id inside the history module)
      addSessionToHistory(session);
      /* The archive is capped at 100 sessions, so the day book is what makes the
         reader's total minutes outlive it (js/ledger.js). */
      rememberFocus();
      persist();
      renderFocusTodayStats();
      showSessionSummary();
      updateFocusPill();
      notify();
    });
  });
}

/* Small closing confirmation; the session record is already saved */
function showSessionSummary() {
  const card = $('.focus-page-card');
  if (!card) return;
  const s = state.session;
  const mins = Math.max(1, Math.round((s.activeMs || 0) / 60000));
  const done = s.taskCompleted;
  card.innerHTML = `
    <span class="focus-char" aria-hidden="true">${done ? qorqoriMarkup('celebrating') : qorqoriMarkup('default')}</span>
    <p class="focus-task">${done ? `آفرین! کارت تموم شد ${LIB_ICONS.spark}` : 'تمرکزت ثبت شد'}</p>
    <p class="focus-sub">${faNum(mins)} دقیقه تمرکز${s.rating ? ' · ' + RATINGS[s.rating] : ''}${s.bookTitle ? ` · همراه «${esc(s.bookTitle)}»` : ''}</p>
    <div class="focus-page-actions">
      <button class="go" id="summaryOk">باشه</button>
    </div>`;
  card.querySelector('#summaryOk').addEventListener('click', () => {
    if (state.session) delete state.session._reflectDone;
    state.session = null;
    clearSession();
    renderFocusPage();
  });
  if (done) { confetti(); beep(); }
}

/* Rebuild the pick view when the task list changes while it is visible.
   Never steal the card from the reflection/summary flow: only refresh
   when the card is empty or already showing the pick view. */
function refreshIfPickView() {
  const card = $('.focus-page-card');
  if (!card || state.session) return;
  const showingPick = card.dataset.pick === '1';
  if (showingPick || !card.innerHTML.trim()) renderFocusPage();
}

/* ═══ Focus indicator pill (every page except focus) ═══ */

let pillEl = null;

function updateFocusPill() {
  const session = getActiveSession();
  const onFocusPage = $('#page-focus')?.classList.contains('active');
  if (!session || onFocusPage) {
    if (pillEl) { pillEl.remove(); pillEl = null; }
    document.body?.classList.toggle('has-focus-pill', false);
    return;
  }
  if (!pillEl) {
    pillEl = document.createElement('button');
    pillEl.className = 'focus-pill';
    pillEl.type = 'button';
    pillEl.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 13V9"/><path d="M12 5V3M9 3h6"/></svg><span></span>`;
    pillEl.addEventListener('click', () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'focus' })));
    document.body.appendChild(pillEl);
  }
  document.body?.classList.toggle('has-focus-pill', true);
  pillEl.classList.toggle('running', session.status === 'active');
  const label = pillEl.querySelector('span');
  if (label) {
    const nextText = session.status === 'paused'
      ? 'تمرکز متوقف شده — بازگشت به تمرکز'
      : `در حال تمرکز: ${taskTitle(session.taskId)} · ${fmtClock(remainingSec(session))}`;
    if (label.textContent !== nextText) {
      if (label.firstChild && label.childNodes.length === 1 && label.firstChild.nodeType === 3) {
        label.firstChild.nodeValue = nextText;
      } else {
        label.textContent = nextText;
      }
    }
  }
}

/* Timer reached zero away from the focus page: end the run so the
   reflection waits there (the task is never auto-completed) */
function naturalEnd(session) {
  finalizeSession('completed');
  session._reflectDone = false;
  persist();
  updateFocusPill();
  notifyFocusEnd(session).catch(() => {});
  notify();
  beep();
}

/* The one place an expired timer is closed out. It is called both by the
   display tick and by the visibility handler below, so a run that expired
   while the tab was hidden is finished the moment the tab is looked at
   again, instead of waiting for the next (throttled) interval. */
function checkExpiry() {
  const session = getActiveSession();
  if (!session || session.status !== 'active') return;
  if (remainingSec(session) > 0) return;
  if ($('#page-focus')?.classList.contains('active')) {
    naturalEnd(session);
    renderEndedView();
  } else {
    naturalEnd(session);
  }
}

/* Display refresh only — timestamps stay the source of truth */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const syncActiveUI = () => {
    if ($('#page-focus')?.classList.contains('active')) syncRunningUI();
    else updateFocusPill();
  };
  setInterval(() => {
    const session = getActiveSession();
    if (!session || session.status !== 'active') return;
    if (remainingSec(session) <= 0) { checkExpiry(); return; }
    if (document.hidden) return;
    syncActiveUI();
  }, 1000);

  /* A hidden tab throttles its interval to about once a minute (and a sleeping
     phone stops it altogether), so the expiry check and UI sync run on return. */
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    checkExpiry();
    const session = getActiveSession();
    if (session) syncActiveUI();
  });
}

/* ═══ Public page API ═══ */

function renderFocusTodayStats() {
  const minEl = $('#focusTodayMin');
  const countEl = $('#focusTodayCount');
  const badgeEl = $('#focusTodayBadge');
  if (!minEl && !countEl) return;
  const todayMs = +startOfToday();
  const todayRecs = getHistory().filter(r => Number(r.endedAt) >= todayMs);
  const totalMin = todayRecs.reduce((sum, r) => sum + (Number(r.actualDurationMin) || 0), 0);
  if (minEl) minEl.textContent = faNum(totalMin);
  if (countEl) countEl.textContent = faNum(todayRecs.length);
  if (badgeEl) {
    badgeEl.textContent = todayRecs.length === 0
      ? 'آمادهٔ شروع'
      : (totalMin >= 60 ? 'روز پربازده' : `${faNum(todayRecs.length)} جلسه ثبت شد`);
  }
}

export function syncFocusPage() {
  renderFocusPage();
  renderFocusTodayStats();
  updateFocusPill();
}

export function clearFocus() {
  exitZenMode(false);
  document.body?.classList.remove('focus-immersive');
  const s = state.session;
  /* A session that already ran out is sitting on its reflection screen with
     its minutes not yet archived. Clearing it here would throw those minutes
     away, so it is kept: only the link to a task that is being deleted is
     dropped, and the reflection can still be answered. */
  const ended = s && s.status === 'completed' && !s._reflectDone;
  if (ended) {
    /* The task id is left in place on purpose: every reader of the session
       (the title, the completion question, the history record) already copes
       with a task that no longer exists, and clearing it would make
       normalizeSession() drop the whole record — and its minutes — on the next
       reload. */
    s.taskCompleted = s.taskCompleted === true;
    persist();
  } else {
    const live = getActiveSession();
    if (live) { live.status = 'cancelled'; live.endedAt = Date.now(); live.runStartedAt = null; }
    state.session = null;
    clearSession();
  }
  document.title = APP_TITLE;
  renderFocusPage();
  updateFocusPill();
}

/* Entry points (Decision Engine, task rows) all land here.
   A running session is never silently overwritten: the user is taken
   back to their existing session instead. */
export async function openFocus(taskId, lessonOpt = null) {
  if (getActiveSession()) {
    window.dispatchEvent(new CustomEvent('navigate', { detail: 'focus' }));
    syncFocusPage();
    return;
  }
  const task = getTask(taskId);
  if (!task || task.done) return;
  // Suggested duration = lesson's own estimate (if started from a goal lesson) or task's estimate
  const est = Number(lessonOpt && lessonOpt.durationMin) || task.durationMin || state.pomoMin || 25;
  await ensureFocusReminderPermission().catch(() => false);
  startSession(taskId, est);
  window.dispatchEvent(new CustomEvent('navigate', { detail: 'focus' }));
  syncFocusPage();
}

const initializedFocusPages = new WeakSet();

export function initFocusPage() {
  const pageEl = typeof document !== 'undefined' ? $('#page-focus') : null;
  if (pageEl && initializedFocusPages.has(pageEl)) {
    renderFocusPage();
    updateFocusPill();
    return;
  }
  if (pageEl) initializedFocusPages.add(pageEl);
  // Restore a persisted session from a previous page life; a paused
  // session stays paused (no auto-resume after reload). A completed but
  // unanswered session (natural end while away) keeps its pending reflection.
  const stored = normalizeSession(loadSession());
  state.session = stored && (stored.status === 'active' || stored.status === 'paused'
    || (stored.status === 'completed' && !stored._reflectDone)) ? stored : null;

  window.addEventListener('navigate', e => {
    if (e.detail !== 'focus') {
      exitZenMode(false);
      document.body?.classList.remove('focus-immersive');
    }
  });

  initVibe();
  renderFocusPage();
  updateFocusPill();
  notify();
  subscribe(() => { refreshIfPickView(); renderFocusTodayStats(); updateFocusPill(); });
}
