import { state } from './state.js';
import { PRIMARY_PAGES, MORE_PAGES, THEMES } from './constants.js';
import { $ } from './utils.js';
import { initMotion, prefersReducedMotion } from './motion.js';
import { applyTextSize } from './textsize.js';
import { applyFont } from './font.js';
import { initBackupNudge } from './backup-nudge.js';
import { ensureCss, ensurePageCss } from './lazyload.js';
import { saveName, safeSet, readString, loadTourDone } from './store.js';
import { initTheme } from './theme.js';
import { notify } from './bus.js';
import { initTasks, initAddForm, renderList, updateEmpty } from './tasks.js';
import { initProgress } from './progress.js';
import { initFocusPage, syncFocusPage } from './focus.js';
import { initRoll } from './roll.js';
import { initLibrary, renderShelf, openGoal } from './library.js';
import { initToday, renderToday } from './today.js';
import { initNotifications, notificationsSupported } from './notifications.js';
import { initDuePicker } from './duepicker.js';
import { initBirthday } from './birthday.js';
import { initChangelogCheck } from './changelog.js';
import { initModalContainment } from './modal.js';
import { initPWA } from './pwa.js';
import { initStorageWarning } from './storagewarn.js';
import { initShortcuts } from './shortcuts.js';
import { isNative, initNativeBackHandler, syncSystemBars, checkMinWebViewVersion } from './native.js';
import { initDiagnostics } from './diagnostics.js';
import { initProjectsUI } from './projects-ui.js';
import { initTaskViewsUI } from './taskviews-ui.js';
import { initPagesUI } from './pages-ui.js';

/* Each section is initialized separately; an error in one section doesn't break the rest of the app */
const safe = (name, fn) => {
  try { fn(); }
  catch (err) { console.error(`[دفتَرچه] خطا در راه‌اندازی «${name}»:`, err); }
};

/* ═══ Navigation + Glass Glider ═══
   Primary tabs: Today, Tasks, Focus, Library, Week.
   Profile & Stats stay as regular pages: Profile opens from the header avatar,
   Stats opens from the Profile page.

   Every switch is a step and every step can be taken back. The trail of pages
   the reader has walked is kept in the history entry itself, so the on-screen
   back control, the browser's back button and an Android back gesture are one
   and the same movement — one entry back through the trail, wherever it leads.
   A reader on the very first page has nowhere to go back to and is offered no
   control for it. */
/* ═══ Route-Aware Lazy Pages ═══
   Only Today, Tasks and Focus — the screens a first load can land on — are part
   of the initial module graph. Every other page is a dynamic import that starts
   when the reader opens it for the first time, and its stylesheet arrives with
   it (js/lazyload.js). Each page renders after its module is ready, so a slow
   network shows an empty page for a moment instead of a blank or broken one. */
const readyPages = new Map();
const pageRenderers = {
  today: renderToday,
  tasks: renderList,
  focus: syncFocusPage,
  library: renderShelf,
};
const pageInit = {
  tasks: () => { safe('تسک‌ها', initTasks); safe('فرم افزودن', initAddForm); safe('پیشرفت', initProgress); },
  today: () => { safe('امروز', initToday); },
  focus: () => { safe('تمرکز', initFocusPage); },
  library: () => { safe('کتابخانه', initLibrary); },
};
const lazyInit = {
  calendar: async () => {
    const [cal, pl] = await Promise.all([import('./calendar.js'), import('./planner.js')]);
    safe('تقویم', cal.initCalendar);
    safe('برنامه‌ریزی هفتگی', pl.initPlanner);
    pageRenderers.calendar = () => cal.renderCalendar();
  },
  stats: async () => {
    const [st, ins] = await Promise.all([import('./stats.js'), import('./insights.js')]);
    safe('آمار', st.initStats);
    safe('بینش‌ها', ins.initInsights);
    pageRenderers.stats = () => { st.renderStats(); ins.renderInsights(); };
  },
  profile: async () => {
    const [pf, ac] = await Promise.all([import('./profile.js'), import('./achievementsview.js')]);
    safe('پروفایل', pf.initProfile);
    safe('نشان‌ها', ac.initAchievements);
    /* The badges are a section of this page: both paint together so a return to
       the profile after a change elsewhere never shows the old list. */
    pageRenderers.profile = () => { pf.renderProfile(); ac.renderAchievements(); };
  },
  settings: async () => {
    const mod = await import('./settings.js');
    safe('تنظیمات', mod.initSettings);
    pageRenderers.settings = () => mod.renderSettings();
  },
  journal: async () => {
    const mod = await import('./journal.js');
    safe('ژورنال', mod.initJournalPage);
    pageRenderers.journal = () => mod.renderJournalPage();
  },
  study: async () => {
    /* The study modals leave index.html with the page's own markup: the first
       visit injects it once, before the page module starts. */
    const [markup, mod] = await Promise.all([import('./study-markup.js'), import('./study.js')]);
    const host = $('#studyHost');
    if (host && !$('#studyCourseFormOverlay')) host.innerHTML = markup.STUDY_HTML;
    safe('درس و برنامه', mod.initStudyPage);
    pageRenderers.study = () => mod.renderStudyPage();
  },
};

/* Load one page once. Core pages initialize on the spot; the rest import on
   first visit. The returned promise settles when styles and module are ready,
   and a failed load is forgotten so a later visit can try again. */
export function ensurePageReady(page) {
  if (page === 'week') page = 'calendar';
  if (page === 'achv') page = 'profile';
  if (readyPages.has(page)) return readyPages.get(page);
  const run = (async () => {
    try {
      if (pageInit[page]) pageInit[page]();
      else if (lazyInit[page]) await lazyInit[page]();
      /* Wait for the page's stylesheet too, so the page never paints unstyled. */
      await ensurePageCss(page);
    } catch (err) {
      readyPages.delete(page);
      console.error(`[دفتَرچه] خطا در بارگذاری صفحهٔ «${page}»:`, err);
    }
  })();
  readyPages.set(page, run);
  return run;
}

/* Paint an active page from its registered renderer. */
function renderPage(page) {
  pageRenderers[page]?.();
}

function initNavigation() {
  const nav = $('#bottomNav');
  if (!nav) return;

  /* Sliding capsule for the active tab */
  /* The sliding capsule rides the four primary tabs only: the more button is a
     doorway, not a page, and a capsule parked under it would say otherwise. */
  const glider = document.createElement('span');
  glider.className = 'nav-glider';
  nav.prepend(glider);
  const glideTabs = () => [...nav.querySelectorAll('.nav-tab:not(.nav-tab-more)')];

  const moveGlider = () => {
    /* While a dock drag holds the capsule it is the pointer, not the active
       tab, that decides where it sits — a resize or a per-page sync landing
       mid-gesture must not yank it out from under the finger. The drag ends
       by taking the class off and calling this itself. */
    if (nav.classList.contains('nav-dragging')) return;
    const act = glideTabs().find(t => t.classList.contains('active'));
    if (!act) { glider.style.opacity = 0; return; }
    glider.style.opacity = 1;
    glider.style.width = act.offsetWidth + 'px';
    glider.style.transform = `translateX(${act.offsetLeft}px)`;
  };

  /* Measuring the active tab forces layout, and a resize can fire dozens of
     times per second (a rotating phone, a dragged window). Coalescing the
     measurement into one frame keeps the glider following the tab smoothly
     instead of making every intermediate size pay for a forced reflow. */
  let glideFrame = 0;
  const scheduleGlider = () => {
    if (glideFrame) return;
    glideFrame = requestAnimationFrame(() => { glideFrame = 0; moveGlider(); });
  };
  window.addEventListener('resize', scheduleGlider, { passive: true });
  window.addEventListener('orientationchange', scheduleGlider, { passive: true });

  /* ── The trail ──
     One array, mirrored into every history entry, is the whole back story: the
     page the reader is on is its last element and the page behind is the one
     before. Because each entry carries its own trail, a forward jump replays a
     trail that is already correct, and nothing has to be reconstructed. */
  let trail = [startPage()];

  /* Workspace overlay panels (Inbox/Upcoming, Project Hub, Page Editor) sit
     over the active page without pushing a history page. Keep one single
     source of truth for closing them and keeping nav highlights exclusive. */
  const isWorkspacePanelOpen = () => {
    const b = document.body?.classList;
    return Boolean(b && (b.contains('task-view-open') || b.contains('project-hub-open') || b.contains('page-editor-open')));
  };
  const closeWorkspaceOverlays = () => {
    const wasOpen = isWorkspacePanelOpen() || document.body?.classList.contains('task-inspector-open');
    window.dispatchEvent(new CustomEvent('close-workspace-panels'));
    return wasOpen;
  };
  const syncNavActive = page => {
    const panelOpen = isWorkspacePanelOpen();
    document.querySelectorAll('.bottom-nav .nav-tab, .side-rail .nav-tab').forEach(t => {
      if (t.dataset.page === 'more') { t.classList.remove('active'); t.removeAttribute('aria-current'); return; }
      const active = !panelOpen && t.dataset.page === page;
      t.classList.toggle('active', active);
      if (active) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    document.querySelectorAll('#moreList .more-item').forEach(t => {
      const active = !panelOpen && t.dataset.page === page;
      if (active) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    const isMore = !panelOpen && MORE_PAGES.includes(page);
    const moreBox = $('#sideRailMoreBox');
    const moreToggle = $('#sideRailMoreToggle');
    if (moreBox && moreToggle) {
      if (isMore && !moreBox.classList.contains('is-expanded')) {
        moreBox.classList.add('is-expanded');
        moreToggle.setAttribute('aria-expanded', 'true');
      }
      moreToggle.classList.toggle('active', isMore && !moreBox.classList.contains('is-expanded'));
    }
    scheduleGlider();
  };
  window.addEventListener('workspace-panel-state', () => {
    syncNavActive(trail[trail.length - 1]);
  });

  /* Painting one page — no history, no bookkeeping, just the screen. */
  const reflect = page => {
    if (page === 'week') page = 'calendar';
    closeWorkspaceOverlays();
    /* The page arrives from the side the move points to. Between the four bar
       homes the bar has an order, so a step toward the next tab brings the page
       in from that direction and a step back reverses it — the screen answers
       the tap in the same spatial language as the bar's glider. Every other
       move (a page behind «more», the first paint) keeps the plain settle-in. */
    const from = document.querySelector('.page.active')?.id.replace(/^page-/, '');
    const a = PRIMARY_PAGES.indexOf(from), b = PRIMARY_PAGES.indexOf(page);
    const enter = a >= 0 && b >= 0 && a !== b ? (b > a ? 'fwd' : 'back') : '';
    document.querySelectorAll('.page').forEach(p => { p.classList.remove('active'); delete p.dataset.enter; });
    const pg = $(`#page-${page}`);
    if (pg) { if (enter) pg.dataset.enter = enter; pg.classList.add('active'); }
    syncNavActive(page);
    /* A page switch lands at the top of the new page immediately.
       Scrolling there smoothly fought the incoming page's own entrance
       animation, and on a long list it turned one tap into a second of travel.
       In-list jumps still scroll smoothly — there the movement is the point. */
    window.scrollTo({ top: 0, behavior: 'instant' });
    scheduleGlider();
    ensurePageReady(page).then(() => {
      const active = document.querySelector('.page.active');
      if (active && active.id === `page-${page}`) renderPage(page);
    });

    if (page !== 'library') {
      const rv = document.getElementById('readerView');
      if (rv && !rv.hidden) {
        document.body.classList.remove('reader-immersive');
        window.dispatchEvent(new CustomEvent('close-reader'));
      }
    }
    /* The way back exists exactly while there is a step behind. */
    backBtns.forEach(b => { b.hidden = trail.length < 2; });
  };

  /* A step the reader took: one more entry on the trail. */
  const go = page => {
    const target = PAGE_ALIASES[page] || page;
    if (!target || !$(`#page-${target}`)) return;
    const closedPanel = closeWorkspaceOverlays();
    if (target === trail[trail.length - 1]) {
      if (closedPanel) {
        syncNavActive(target);
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      return;
    }
    trail = [...trail, target];
    history.pushState({ page: target, trail }, '', '#' + target);
    reflect(target);
  };

  const back = () => { if (trail.length > 1) history.back(); };

  /* The control itself, above the header so it never competes with the title
     for the same corner — but only on the pages the bottom bar cannot reach.
     Today, Tasks, Focus and Library are one tap apart in the bar, so a second
     way back there was noise; Profile and Stats are not on it, and they are
     where a way back is actually wanted. */
  const backBtns = [];
  document.querySelectorAll('.page').forEach(page => {
    /* Only the four bar homes are one tap from anywhere; every page behind the
       «more» sheet (and the rail's second group) wants a way back, because the
       sheet closes on the way in and its own button does not stay lit. */
    if (PRIMARY_PAGES.includes(page.id.replace(/^page-/, ''))) return;
    const main = page.querySelector('main.app');
    if (!main) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'page-back';
    btn.hidden = true;
    btn.setAttribute('aria-label', 'بازگشت به صفحهٔ قبل');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" '
      + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg><span>بازگشت</span>';
    btn.addEventListener('click', back);
    main.prepend(btn);
    backBtns.push(btn);
  });

  /* The hash survives a reload, so a refresh comes back to the page the reader
     was on instead of always to the first tab. */
  history.replaceState({ page: trail[0], trail }, '', '#' + trail[0]);
  reflect(trail[0]);

  /* Any module can request a page change (avatar, frog start, stats entry).
     «achv» is no longer a page: it is the badge section of Profile, so the
     same move lands on Profile and brings that section into view. */
  const showBadgeSection = () => {
    ensurePageReady('profile').then(() => {
      const sec = $('#profileAchv');
      if (sec) sec.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    });
  };
  window.addEventListener('navigate', e => {
    const target = String(e.detail || '');
    go(target);
    if (target === 'achv') showBadgeSection();
  });

  /* Delegated avatar navigation so profile works immediately even before
     lazy js/profile.js finishes loading (which binds ha.onclick itself). */
  document.addEventListener('click', e => {
    const ha = e.target.closest?.('.header-avatar');
    if (!ha || ha.onclick) return;
    go('profile');
  });

  /* A press that turns into a dock drag lands through the drag itself; the
     click the browser still fires afterwards is the very same step again and
     is dropped. The mark is deliberately short-lived — the pointerdown of the
     next press clears it and a timer keeps it from outliving the drag — so it
     can never grow into a tap that is silently ignored. A plain tap never
     sets it, so a tap is untouched. */
  let swallowClick = false;

  nav.addEventListener('click', e => {
    if (swallowClick) { swallowClick = false; return; }
    const tab = e.target.closest('.nav-tab');
    if (!tab) return;
    if (tab.dataset.page === 'more') { openMore(); return; }
    if (tab.classList.contains('active') && !isWorkspacePanelOpen()) return;
    go(tab.dataset.page);
  });

  /* ═══ The «more» sheet ═══
     The bar's second layer. It opens on the more button, closes on its own
     button, a tap on the scrim or Escape (the contract every .sheet in the app
     carries, js/modal.js), and each row dispatches the app's own navigate event
     so the trail and the back control behave exactly as the rail does. */
  const moreSheet = $('#moreSheet');
  const moreBtn = nav.querySelector('.nav-tab-more');
  const openMore = () => {
    if (!moreSheet) return;
    moreSheet.hidden = false;
    moreBtn?.setAttribute('aria-expanded', 'true');
  };
  const closeMore = (restoreFocus = true) => {
    if (!moreSheet || moreSheet.hidden) return;
    moreSheet.hidden = true;
    moreBtn?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) moreBtn?.focus({ preventScroll: true });
  };
  window.addEventListener('close-more-sheet', () => closeMore(false));
  if (moreSheet) {
    $('#moreClose')?.addEventListener('click', closeMore);
    $('#moreSearchBtn')?.addEventListener('click', () => {
      closeMore();
      window.dispatchEvent(new CustomEvent('open-global-search'));
    });
    moreSheet.addEventListener('click', e => { if (e.target === moreSheet) closeMore(); });
    moreSheet.addEventListener('keydown', e => { if (e.key === 'Escape') closeMore(); });
    /* Drag-to-dismiss handle (hdshy.com-inspired mobile bottom sheet) */
    const grab = $('#moreGrab');
    if (grab) {
      let startY = 0, dy = 0, dragging = false;
      grab.addEventListener('pointerdown', e => {
        dragging = true;
        startY = e.clientY;
        dy = 0;
        moreSheet.classList.add('dragging');
        grab.setPointerCapture?.(e.pointerId);
      });
      grab.addEventListener('pointermove', e => {
        if (!dragging) return;
        dy = Math.max(0, e.clientY - startY);
        moreSheet.style.transform = `translateY(${dy}px)`;
      });
      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        moreSheet.classList.remove('dragging');
        moreSheet.style.transform = '';
        if (dy > 90) closeMore();
      };
      grab.addEventListener('pointerup', endDrag);
      grab.addEventListener('pointercancel', endDrag);
    }
    $('#moreList')?.addEventListener('click', e => {
      const item = e.target.closest('.more-item');
      if (!item) return;
      const page = item.dataset.page;
      closeMore();
      go(page);
    });
    moreSheet.hidden = true;
    moreBtn?.setAttribute('aria-expanded', 'false');
    const desktopMql = window.matchMedia('(min-width: 1024px)');
    desktopMql.addEventListener('change', e => { if (e.matches) closeMore(); });
    if (desktopMql.matches) closeMore();
  }

  const sideRail = $('#sideRail');
  if (sideRail) {
    sideRail.addEventListener('click', e => {
      const tab = e.target.closest('.nav-tab');
      if (!tab) return;
      if (tab.classList.contains('active') && !isWorkspacePanelOpen()) return;
      go(tab.dataset.page);
    });
    const moreToggle = $('#sideRailMoreToggle');
    const moreBox = $('#sideRailMoreBox');
    if (moreToggle && moreBox) {
      moreToggle.addEventListener('click', () => {
        const next = !moreBox.classList.contains('is-expanded');
        moreBox.classList.toggle('is-expanded', next);
        moreToggle.setAttribute('aria-expanded', String(next));
        const activeInMore = MORE_PAGES.includes(trail[trail.length - 1]);
        moreToggle.classList.toggle('active', activeInMore && !next);
      });
    }
  }

  /* ── The dock answers the pointer, not just the press ──
     A tap is the click above. A press that then *moves* down the bar is a
     drag: the capsule leaves the active tab and rides with the pointer, and
     the tab it is over reads as chosen for as long as it is there. Nothing is
     navigated until the pointer is let go — one press, one step, one history
     entry, exactly like a tap — so the trail never learns about the tabs a
     finger merely passed over.

     The capsule is measured in the dock's own coordinates and blended between
     the two tab centres the pointer sits between, so it tracks the pointer
     continuously instead of hopping from tab to tab. The geometry is sorted by
     position before it is read: the bar is RTL, so the first button in the
     markup is the rightmost tab on screen and "which is on the left" is a
     question about x, not about the DOM. */
  const tabs = glideTabs();
  const localX = clientX => clientX - nav.getBoundingClientRect().left - nav.clientLeft;
  let ndrag = null;

  const paintDrag = x => {
    const g = tabs.map(t => ({ el: t, left: t.offsetLeft, w: t.offsetWidth }));
    if (!g.length) return;
    g.sort((a, b) => a.left - b.left);
    const mid = g.map(m => m.left + m.w / 2);
    let left, w;
    if (x <= mid[0]) ({ left, w } = g[0]);
    else if (x >= mid[mid.length - 1]) ({ left, w } = g[g.length - 1]);
    else {
      let i = 0;
      while (i < mid.length - 1 && x > mid[i + 1]) i++;
      const t = (x - mid[i]) / ((mid[i + 1] - mid[i]) || 1);
      left = g[i].left + (g[i + 1].left - g[i].left) * t;
      w = g[i].w + (g[i + 1].w - g[i].w) * t;
    }
    /* The tab the pointer is over is the one whose centre is nearest — read
       from the pointer directly rather than from the blend, so at the very
       ends of the bar the far tab is still chosen. */
    let over = g[0].el, best = Infinity;
    for (const m of g) {
      const d = Math.abs(x - (m.left + m.w / 2));
      if (d < best) { best = d; over = m.el; }
    }
    glider.style.opacity = 1;
    glider.style.width = w + 'px';
    glider.style.transform = `translateX(${left}px)`;
    tabs.forEach(t => t.classList.toggle('nav-preview', t === over));
    if (ndrag) ndrag.page = over.dataset.page;
  };

  const endDrag = commit => {
    const d = ndrag;
    if (!d) return;
    ndrag = null;
    nav.classList.remove('nav-dragging');
    tabs.forEach(t => t.classList.remove('nav-preview'));
    if (d.started) {
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 350);
    }
    /* Only a real drag reaches the page; a press that never moved is left to
       the click above. The capsule goes back to the tab that is now active
       either way, and with the dragging class gone that return glides. */
    const act = glideTabs().find(t => t.classList.contains('active'))?.dataset.page;
    if (d.started && commit && d.page && d.page !== act) go(d.page);
    else moveGlider();
  };

  /* A drag belongs to the dock until the pointer is released, so the press is
     captured once it is unmistakably a drag — a tap keeps its own target and
     its click, a drag keeps the pointer even when it leaves the bar. */
  const onDockDown = e => {
    swallowClick = false;                 // a new press owns the next click
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t || !t.closest('.nav-tab')) return;
    const rv = document.getElementById('readerView');
    if (rv && !rv.hidden) return;                   // inside a book: not our bar
    if (document.querySelector('.overlay:not([hidden]), .sheet:not([hidden])')) return;
    ndrag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, started: false, page: null };
  };

  const onDockMove = e => {
    if (!ndrag || e.pointerId !== ndrag.id) return;
    const dx = e.clientX - ndrag.x0;
    const dy = e.clientY - ndrag.y0;
    if (!ndrag.started) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      /* A press that is really going up or down is not a walk along the bar:
         it is dropped outright, so a thumb on the dock never slides the
         capsule sideways on its way somewhere else. */
      if (Math.abs(dy) > Math.abs(dx)) { ndrag = null; return; }
      ndrag.started = true;
      nav.classList.add('nav-dragging');
      /* A mouse drag that began on a label has already started the browser's
         own selection; the gesture owns the pointer from here. Touch never
         selects by dragging. */
      if (e.pointerType === 'mouse') getSelection()?.removeAllRanges();
      try { nav.setPointerCapture(e.pointerId); } catch (err) {}
    }
    if (e.cancelable) e.preventDefault();
    paintDrag(localX(e.clientX));
  };

  const onDockUp = e => { if (ndrag && e.pointerId === ndrag.id) endDrag(true); };
  const onDockCancel = e => { if (ndrag && e.pointerId === ndrag.id) endDrag(false); };

  /* The one touch event that can still beat the dock: with touch-action:none
     on the bar the browser is not scrolling it, and this keeps a move off the
     page underneath even where that declaration is not honoured. A move with
     no drag behind it is left completely alone. */
  nav.addEventListener('touchmove', e => { if (ndrag) e.preventDefault(); }, { passive: false });
  nav.addEventListener('pointerdown', onDockDown);
  document.addEventListener('pointermove', onDockMove);
  document.addEventListener('pointerup', onDockUp);
  document.addEventListener('pointercancel', onDockCancel);
  addEventListener('blur', () => { if (ndrag) endDrag(false); });

  /* And the third way in: a horizontal drag — a thumb on a phone or the mouse
     on a desktop — that carries the pages sideways like a chat app. It lands
     on the neighbour through the very same go(), so everything above (the
     trail, the history entries, the glider) reacts exactly as it does to a
     tap. */
  initSwipeNavigation(() => trail[trail.length - 1], go);

  /* Back, in the way the system sends it. A gesture made over an open dialog
     belongs to the dialog: it closes, and the page entry is put straight back,
     so a reader is never carried away from what they were answering. */
  addEventListener('popstate', e => {
    if (closeTopDialog()) {
      const cur = trail[trail.length - 1];
      history.pushState({ page: cur, trail }, '', '#' + cur);
      return;
    }
    if (isWorkspacePanelOpen()) {
      closeWorkspaceOverlays();
      const cur = trail[trail.length - 1];
      syncNavActive(cur);
      history.pushState({ page: cur, trail }, '', '#' + cur);
      return;
    }
    const st = e.state;
    if (st && st.page && $(`#page-${st.page}`)) {
      trail = Array.isArray(st.trail) && st.trail.length ? st.trail : [st.page];
      reflect(trail[trail.length - 1]);
      return;
    }
    /* An entry this app did not write: the reader has stepped off its trail
       (they opened the tab from somewhere else, or a system gesture carried
       them past it). While there is still a trail to hold, stay pinned to it,
       so the pages behind cannot be lost under the reader's feet. On the first
       page there is nothing to hold, and the step is allowed to stand — that
       is how the system takes them out of the app. */
    if (trail.length > 1) {
      const cur = trail[trail.length - 1];
      history.pushState({ page: cur, trail }, '', '#' + cur);
    }
  });

  addEventListener('resize', scheduleGlider);
  addEventListener('load', scheduleGlider);
  if (document.fonts?.ready) document.fonts.ready.then(scheduleGlider);
  moveGlider();
}

/* The five homes the bottom bar already moves between, in bar order — the
   order a swipe walks through, one neighbour at a time. A page in here needs
   no back control of its own: the bar is its way in and out. */
const TAB_ORDER = [...PRIMARY_PAGES];

/* ═══ Swipe / drag between tab pages ═══
   A horizontal drag — touch or mouse, no dependency and no library — carries
   the current page under the pointer while the neighbour slides in behind it
   with a parallax delay, Telegram-style. Release past a quarter of the screen
   (or a quick flick) lands on that neighbour; anything less springs back.

   What the gesture deliberately does not do: it never starts on an interactive
   surface (forms, buttons, the PDF reader's canvas, the week's draggable rows),
   never fights vertical scrolling — the pages declare touch-action:pan-y, so a
   vertical thumb is answered by the browser's own scroll and a pointercancel —
   and never runs while a dialog or the book reader is open. At the first and
   last tab the drag meets resistance, the way a drawer meets its frame.

   The landing itself is a plain go(): the trail, the history entry, the glider
   and every per-page sync behave exactly as they do for a tap on the bar.
   Readers who ask the system for reduced motion skip the live follow and get
   the same threshold landing without the theatre. */
function initSwipeNavigation(curPage, go) {
  const reduced = () => prefersReducedMotion();
  const rtl = () => document.documentElement.dir === 'rtl';
  const IGNORE = 'input, textarea, select, button, a, label, iframe, canvas, '
    + '[contenteditable], [data-no-swipe], .task, .tasks, .wk-row, [draggable="true"]';
  let drag = null;

  const overlayOpen = () => {
    const b = document.body?.classList;
    return !!document.querySelector('.overlay:not([hidden]), .sheet:not([hidden])') ||
      Boolean(b && (b.contains('task-view-open') || b.contains('project-hub-open') || b.contains('page-editor-open') || b.contains('task-inspector-open')));
  };

  /* Which neighbour a drag toward dx leads to, or -1 at either end of the bar.
     In RTL the next page lives to the left, so there the drag runs the other
     way: pulling rightward is what pulls the next page into view. */
  const neighbor = dx => {
    const idx = TAB_ORDER.indexOf(curPage());
    if (idx < 0) return -1;
    const forward = rtl() === (dx > 0);
    const j = forward ? idx + 1 : idx - 1;
    return j >= 0 && j < TAB_ORDER.length ? j : -1;
  };

  /* Stage both pages out of the document flow for the length of the drag:
     fixed to the viewport, each with its own scrollbar, so the live follow
     never reflows the page behind. The outgoing page keeps its scroll
     position; the incoming one starts at its top, like any page switch. */
  const enter = () => {
    const fromEl = document.getElementById('page-' + curPage());
    /* At either end of the bar there is no neighbour to bring in — the drag
       still stages, so paint() can show the drawer-meets-frame resistance
       instead of nothing at all. */
    const toEl = drag.j >= 0
      ? document.getElementById('page-' + TAB_ORDER[drag.j]) : null;
    if (!fromEl) { drag = null; return; }
    drag.fromEl = fromEl;
    drag.toEl = toEl;
    drag.w = window.innerWidth;
    document.body.classList.add('page-swiping');
    for (const el of [fromEl, toEl]) {
      if (!el) continue;
      el.style.transition = 'none';        // a re-drag during a spring-back
      el.style.position = 'fixed';
      el.style.inset = '0';
      el.style.overflowY = 'auto';
      el.style.display = 'block';
    }
    fromEl.scrollTop = window.scrollY;
    if (toEl) { toEl.scrollTop = 0; toEl.style.zIndex = '1'; }
  };

  /* The follow itself. The outgoing page rides the pointer one to one; the
     incoming one trails at a third of that, the parallax that makes the pair
     read as two sheets of paper rather than one sliding pane. */
  const paint = () => {
    const { fromEl, toEl, dx, w, j } = drag;
    const d = j < 0 ? dx * 0.3 : dx;       // resistance past the first/last tab
    const side = rtl() ? -1 : 1;           // the side the neighbour parks on
    fromEl.style.transform = `translateX(${d}px)`;
    if (toEl) toEl.style.transform = `translateX(${side * w + d / 3}px)`;
  };

  const cleanup = d => {
    /* A drag released moments ago may still have its spring-back timer pending
       while a new drag takes the pages over — the new drag owns the styles,
       and its own cleanup will return them. */
    if (drag) return;
    for (const el of [d.fromEl, d.toEl]) {
      if (!el) continue;
      for (const prop of ['position', 'inset', 'overflowY', 'display',
        'transform', 'transition', 'zIndex']) el.style[prop] = '';
    }
    document.body.classList.remove('page-swiping');
  };

  const settle = commit => {
    const d = drag;
    if (!d) return;
    /* The gesture ends here, whatever follows: an abort must never leave the
       pointer armed, or the same release could land the very swipe it was
       meant to cancel. */
    drag = null;
    if (reduced()) {                        // no staging happened; just land
      if (commit && d.j >= 0) go(TAB_ORDER[d.j]);
      return;
    }
    if (!d.fromEl) { cleanup(d); return; }
    const { fromEl, toEl, w } = d;
    if (!(commit && d.j >= 0)) {           // spring back to where it started
      const side = rtl() ? -1 : 1;
      fromEl.style.transition = 'transform .22s cubic-bezier(.2,.7,.3,1)';
      fromEl.style.transform = 'translateX(0)';
      if (toEl) {
        toEl.style.transition = 'transform .22s cubic-bezier(.2,.7,.3,1)';
        toEl.style.transform = `translateX(${side * w}px)`;
      }
      setTimeout(() => cleanup(d), 240);
      return;
    }
    go(TAB_ORDER[d.j]);
    const side = rtl() ? 1 : -1;           // exit the way it was dragged
    fromEl.style.transition = 'transform .26s cubic-bezier(.2,.7,.3,1)';
    fromEl.style.transform = `translateX(${side * w}px)`;
    if (toEl) {
      toEl.style.transition = 'transform .26s cubic-bezier(.2,.7,.3,1)';
      toEl.style.transform = 'translateX(0)';
    }
    setTimeout(() => cleanup(d), 290);
  };

  const onDown = e => {
    if (drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest(IGNORE) || overlayOpen()) return;
    const rv = document.getElementById('readerView');
    if (rv && !rv.hidden) return;          // inside a book: the pages are its own
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0,
      t0: e.timeStamp, tLast: e.timeStamp, decided: false, j: -2,
      fromEl: null, toEl: null };
  };

  const onMove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.decided) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      drag.decided = true;
      if (Math.abs(dx) < Math.abs(dy) * 1.2) { drag = null; return; } // a scroll
      /* A mouse drag that began on text has already begun the browser's own
         selection — a few pixels of highlight that would otherwise smear
         across the staged pages and survive the swipe. The gesture owns the
         pointer from here: clear what the first pixels caught; the swiping
         class's user-select:none keeps the rest off. Touch never selects by
         dragging, so its path is untouched. */
      if (e.pointerType === 'mouse') getSelection()?.removeAllRanges();
      drag.j = neighbor(dx);
      if (reduced()) return;               // threshold landing, no live follow
      enter();
      if (!drag) return;
      try { document.documentElement.setPointerCapture(e.pointerId); } catch (err) {}
    }
    drag.dx = dx;
    drag.tLast = e.timeStamp;
    if (drag && drag.fromEl) paint();
  };

  const onUp = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const { dx, t0, tLast } = drag;
    const j = Math.abs(dx) >= 45 ? neighbor(dx) : -1;
    /* A quarter of the screen is a thumb's reach on a phone — and an absurd
       arm's length on a desktop window, where it would make a normal mouse
       drag spring back every time. The cap keeps the landing within a wrist's
       movement there; on phones the cap never wins and nothing changes. */
    const far = Math.abs(dx) > Math.min(window.innerWidth * 0.25, 150);
    const flick = Math.abs(dx) > 60 && tLast - t0 < 240;
    settle(j >= 0 && j === drag.j && (far || flick));
  };

  const onCancel = e => {
    if (drag && e.pointerId === drag.id) settle(false);
  };

  /* A native drag-and-drop — an image, a highlighted run of text — would
     answer the pointer with a pointercancel and kill the swipe mid-air, and
     it has no business inside the notebook pages anyway. While a swipe holds
     the pointer the native drag is refused and the swipe springs back
     cleanly; everywhere else the browser's drag stays untouched. */
  document.addEventListener('dragstart', e => {
    if (drag) { e.preventDefault(); settle(false); }
  });

  /* And a drag that loses the window — alt-tab, a system gesture — must never
     hang the module with a drag that has no end: the spring-back runs and the
     next drag starts from nothing. */
  addEventListener('blur', () => { if (drag) settle(false); });

  document.addEventListener('pointerdown', onDown);
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onCancel);
}

/* Old addresses that still have to work. «هفته» was a page of its own before it
   became the calendar's week zoom, so a saved link lands on that week instead of
   falling back to the first tab. «نشان‌ها» moved into the profile; an old link
   opens the profile where the badges now live. */
const PAGE_ALIASES = { week: 'calendar', achv: 'profile' };

/* The page named by the URL hash, if it names a real one — or an alias of one;
   otherwise the first tab. Used both at boot and when a history entry carries
   no state at all. */
function startPage() {
  const h = (location.hash || '').replace(/^#/, '');
  const resolved = PAGE_ALIASES[h] || h;
  return document.getElementById(`page-${resolved}`) ? resolved : 'today';
}

/* The dialog on top, if one is open — seen the same way the containment layer
   sees them. A back gesture made over a dialog is handed to it as Escape, which
   every dialog in the app already answers; nothing is force-closed here, so a
   card that insists on an answer keeps it. */
function closeTopDialog() {
  const open = [...document.querySelectorAll('.overlay, .sheet')]
    .filter(el => !el.hidden && el.getClientRects().length > 0);
  const top = open[open.length - 1];
  if (!top) return false;
  top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}
if (typeof window !== 'undefined') {
  window.__daftarcheCloseTopDialog = closeTopDialog;
}

/* ═══ Lazy reader, goal and share card ═══
   The app is the one listener for these events, so lazy loading never relies on
   replaying an event to a listener that may not exist yet: each handler loads
   what it needs, waits for it, then calls the real function. */
let readerLoading = null;
function ensureReader() {
  ensurePageCss('library');
  if (!readerLoading) {
    readerLoading = import('./reader-markup.js')
      .then(markup => {
        const host = $('#readerHost');
        if (host && !$('#readerView')) host.innerHTML = markup.READER_HTML;
        return import('./reader.js');
      })
      .then(mod => {
        safe('ریدر', mod.initReader);
        return mod;
      })
      .catch(err => {
        readerLoading = null;
        console.error('[دفتَرچه] خطا در بارگذاری خواننده:', err);
        return null;
      });
  }
  return readerLoading;
}
window.addEventListener('open-book', e => {
  const id = e.detail;
  ensureReader()
    .then(mod => mod?.openReader(id))
    .catch(err => console.error('[دفتَرچه] خطا در باز کردن کتاب:', err));
});
window.addEventListener('open-goal', e => {
  /* The goal sheet lives in the library module; make sure that page is
     initialized before opening it from Today or the reader. */
  ensurePageReady('library')
    .then(() => openGoal(e.detail))
    .catch(err => console.error('[دفتَرچه] خطا در باز کردن هدف مطالعه:', err));
});

function initShareCardTrigger() {
  $('#shareStatsBtn')?.addEventListener('click', () => {
    import('./sharecard.js')
      .then(mod => {
        mod.initShareCard();
        return mod.openShareCard();
      })
      .catch(err => console.error('[دفتَرچه] خطا در بارگذاری کارت آمار:', err));
  });
}

/* ═══ Lazy world card ═══
   The world module costs nothing until a world theme is on screen — at boot or
   after the reader picks one in settings. */
const themeIsWorld = () =>
  THEMES.some(t => t.family === 'world' && t.key === document.documentElement.dataset.theme);
let worldsLoading = null;
function ensureWorlds() {
  if (!worldsLoading) {
    worldsLoading = Promise.all([
      ensureCss('css/worlds.css'),
      import('./worlds.js'),
    ])
      .then(([, mod]) => { safe('دنیای تم', mod.initWorlds); })
      .catch(err => {
        worldsLoading = null;
        console.error('[دفتَرچه] خطا در بارگذاری دنیای تم:', err);
      });
  }
  return worldsLoading;
}
if (themeIsWorld()) ensureCss('css/worlds.css');
window.addEventListener('theme-applied', () => { if (themeIsWorld()) ensureWorlds(); });

const lazyOfferTour = () => {
  if (loadTourDone()) return;
  Promise.all([ensureCss('css/tour.css'), import('./tour.js')])
    .then(([, mod]) => mod.offerTour())
    .catch(err => console.error('[دفتَرچه] خطا در بارگذاری تور راهنما:', err));
};
const lazyStartOnboarding = onDone => {
  Promise.all([ensureCss('css/onboarding.css'), import('./onboarding.js')])
    .then(([, mod]) => mod.startOnboarding(onDone))
    .catch(err => {
      console.error('[دفتَرچه] خطا در بارگذاری ورود:', err);
      if (typeof onDone === 'function') onDone();
    });
};

/* ═══ Visibility ═══
   Marks the root while the app is not on screen so every ambient loop can be
   paused (base.css). The theme itself is applied by the inline script in
   index.html, before the first paint; from here on this module only reads it. */
function initVisibility() {
  const sync = () => document.documentElement.classList.toggle('tab-hidden', document.hidden);
  document.addEventListener('visibilitychange', sync);
  sync();
}

/* ═══ Theme ═══
   The colours, the picker and the one-tap switch all live in js/theme.js now —
   including the theme-color meta, which is read from the same token the CSS
   paints with. This page only starts it (safe('تم', initTheme) below); every
   rule after that reads the tokens it sets. */

/* ═══ Name ═══ */
const greetBase = () => {
  const h = new Date().getHours();
  return h < 5 ? 'شب بخیر' : h < 12 ? 'صبح بخیر' : h < 17 ? 'ظهر بخیر' : h < 21 ? 'عصر بخیر' : 'شب بخیر';
};

function applyName() {
  const gt = $('#greetText');
  if (gt) gt.textContent = greetBase() + (state.userName ? `، ${state.userName}` : '');
  const ti = $('#taskInput');
  if (ti) ti.placeholder = state.userName ? `${state.userName}، یه کار جدید بنویس…` : 'یه کار جدید بنویس…';
  /* Profile is lazy: a name change only matters there when that page is shown,
     and renderPage('profile') reads state.userName fresh at that point. */
}

/* What to run once the name card has been answered — set only for the first
   visit, so the release notes can follow the name card instead of landing on
   top of it (see Startup). Editing the name later passes nothing. */
let nameFlowDone = null;

function openNameModal(edit = false, done = null) {
  const t = $('#nameTitle'), i = $('#nameInput'), o = $('#nameOverlay');
  if (!t || !i || !o) return;
  t.textContent = edit ? 'اسمت رو عوض کن' : 'سلام! اسمت چیه؟';
  i.value = edit ? state.userName : '';
  nameFlowDone = done;
  const stepsEl = $('#nameSteps');
  if (stepsEl) stepsEl.hidden = !done;   // «۱ از ۳» only while the first visit is under way
  o.hidden = false;
  setTimeout(() => i.focus(), 350);
}

/* Ends the first-visit flow. It runs whichever way the card is left — with a
   name or with "بعداً می‌گم" — because both mean the welcome is over. */
function finishNameFlow() {
  const done = nameFlowDone;
  nameFlowDone = null;
  if (done) done();
}

function initName() {
  $('#nameForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#nameInput').value.trim();
    if (!v) {
      $('#nameCard')?.classList.add('shake');
      setTimeout(() => $('#nameCard')?.classList.remove('shake'), 350);
      return;
    }
    state.userName = v; saveName(v);
    $('#nameOverlay').hidden = true;
    applyName(); updateEmpty();
    notify(); // Refresh the Today greeting with the new name
    finishNameFlow();
  });
  const skip = $('#skipName');
  if (skip) skip.onclick = () => { $('#nameOverlay').hidden = true; finishNameFlow(); };
  $('#nameOverlay')?.addEventListener('click', e => {
    if (e.target === e.currentTarget && state.userName) e.currentTarget.hidden = true;
  });
  window.addEventListener('edit-name', () => openNameModal(true));
  const nameInput = $('#nameInput');
  if (nameInput) {
    nameInput.addEventListener('pointerdown', () => {
      nameInput.classList.remove('name-craft-pop');
      void nameInput.offsetWidth;
      nameInput.classList.add('name-craft-pop');
    });
    nameInput.addEventListener('animationend', () => {
      nameInput.classList.remove('name-craft-pop');
    });
  }
}

/* ═══ Search ═══ */
function initSearch() {
  let sT;
  const si = $('#searchInput');
  if (!si) return;
  si.addEventListener('input', e => {
    clearTimeout(sT);
    sT = setTimeout(() => { state.query = e.target.value.trim(); renderList(); }, 120);
  });
}

/* ═══ Global search entry points ═══
   The search module is loaded on first use, so the people who never search pay
   nothing for it on the first load. Every page header gets the same search
   button, and the rail and the «more» sheet carry their own doors. */
function openGlobalSearchFromUi() {
  import('./globalsearch.js')
    .then(mod => mod.openGlobalSearch())
    .catch(err => console.error('[دفتَرچه] خطا در باز کردن جستجو:', err));
}

function initGlobalSearchTriggers() {
  window.addEventListener('open-global-search', e => {
    const initial = typeof e.detail === 'string' ? e.detail : '';
    const overlay = $('#searchOverlay');
    if (overlay) {
      import('./globalsearch.js').then(mod => mod.openGlobalSearch(initial));
      return;
    }
    openGlobalSearchFromUi();
  });
  document.querySelectorAll('.page').forEach(page => {
    if (page.id === 'page-library') return;
    const header = page.querySelector('header');
    if (!header) return;
    let actions = header.querySelector('.header-actions, .journal-header-actions, .study-header-actions');
    if (!actions) {
      actions = document.createElement('div');
      actions.className = 'header-actions';
      header.appendChild(actions);
    }
    if (actions.querySelector('.header-search-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'header-search-btn';
    btn.setAttribute('aria-label', 'جستجوی سراسری');
    btn.title = 'جستجو (Ctrl+K)';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>';
    btn.addEventListener('click', openGlobalSearchFromUi);
    actions.prepend(btn);
  });
  $('#railSearchBtn')?.addEventListener('click', openGlobalSearchFromUi);
}

/* ═══ Keyboard ═══ */
function initKeyboard() {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const ro = $('#rollOverlay'); if (ro && !ro.hidden) ro.hidden = true;
      const no = $('#nameOverlay'); if (no && !no.hidden && state.userName) no.hidden = true;
    }
  });
}

/* ═══ Startup ═══ */
/* 1. Critical Boot: Tokens, theme, containment, user name, active page, navigation */
safe('عیب‌یابی', initDiagnostics);
safe('حرکت', initMotion);
safe('اندازهٔ متن', applyTextSize);
safe('فونت', applyFont);
safe('تم', initTheme);
safe('وضعیت نمایش', initVisibility);
/* Keeps focus inside whichever dialog is open and freezes the page behind it —
   registered before any dialog can be shown, so the first one is already
   contained. */
safe('دربرگیری رویه‌ها', initModalContainment);
safe('اسم', initName);
ensurePageReady('tasks');
ensurePageReady('today');
safe('جستجو', initSearch);
safe('جستجوی سراسری', initGlobalSearchTriggers);
safe('کیبورد', initKeyboard);
safe('کارت آمار', initShareCardTrigger);

const dl = $('#dateLine');
if (dl) dl.textContent = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

safe('نام', applyName);

const sp = startPage();
ensurePageReady(sp);
safe('ناوبری', initNavigation);

/* The date on Today is the calendar's own door: the reader is already reading
   that line, and one tap from it is how a reference page stays in view without
   taking a tab in the bar. */
$('#todayDateBtn')?.addEventListener('click', () => {
  /* The date line is read as a date, so it opens the month of today with today
     selected, whichever month the page was left on. */
  import('./calendar.js').then(cal => {
    cal.openToday();
    window.dispatchEvent(new CustomEvent('navigate', { detail: 'calendar' }));
  }).catch(err => console.error('[دفتَرچه] خطا در بارگذاری تقویم:', err));
});

$('#headerWeek')?.addEventListener('click', event => {
  const day = event.target.closest('button[data-date]');
  if (!day) return;
  import('./calendar.js').then(cal => {
    cal.openCalendarDate(new Date(day.dataset.date + 'T12:00:00'));
    window.dispatchEvent(new CustomEvent('navigate', { detail: 'calendar' }));
  }).catch(err => console.error('[دفتَرچه] خطا در بارگذاری تقویم:', err));
});

function initIOSInstallGuide() {
  const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = typeof window !== 'undefined' && (window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);
  const dismissed = readString('daftarche-ios-guide-dismissed');
  const banner = $('#iosInstallBanner');
  if (!banner) return;
  if (isIOS && !isStandalone && !dismissed) {
    banner.hidden = false;
    banner.querySelector('.ios-guide-close')?.addEventListener('click', () => {
      banner.hidden = true;
      safeSet('daftarche-ios-guide-dismissed', '1');
    });
  } else {
    banner.hidden = true;
  }
}

if (isNative()) {
  document.documentElement.classList.add('is-native');
  safe('انطباق نیتیو', () => {
    initNativeBackHandler(closeTopDialog);
    checkMinWebViewVersion();
    syncSystemBars(document.documentElement.dataset.mode);
    window.addEventListener('theme-applied', () => {
      syncSystemBars(document.documentElement.dataset.mode);
    });
  });
}

/* 2. Progressive Hydration: Chunk non-critical initializations into idle/macro slices
   keeping every turn under 15ms so TBT remains 0ms even under 4X CPU Slowdown */
const onboardingKey = 'daftarche-onboarding-complete';
const needsOnboarding = !state.userName && readString(onboardingKey) !== '1';
const deferredTasks = [
  () => {
    if (themeIsWorld()) ensureWorlds();
    ensurePageReady('focus');
    safe('رولت', initRoll);
    safe('مهلت', initDuePicker);
    safe('تولد', initBirthday);
    safe('پروژه‌ها', initProjectsUI);
    safe('نماهای کار', initTaskViewsUI);
    safe('صفحات', initPagesUI);
  },
  () => {
    safe('یادآوری پشتیبان', initBackupNudge);
    safe('هشدار ذخیره‌سازی', initStorageWarning);
    safe('میانبرها', initShortcuts);
    safe('راهنمای نصب iOS', initIOSInstallGuide);
    safe('پوستهٔ آفلاین', initPWA);
    if (notificationsSupported()) safe('یادآوری‌ها', () => initNotifications(() => (Array.isArray(state.tasks) ? state.tasks : []).filter(t => t && !t.deletedAt)));
  },
  () => {
    if (!needsOnboarding) {
      safe('چی خبر', initChangelogCheck);
      safe('تور راهنما', lazyOfferTour);
    }
  }
];

let deferredIdx = 0;
function runNextDeferred() {
  if (deferredIdx >= deferredTasks.length) return;
  const task = deferredTasks[deferredIdx++];
  try { task(); } catch (err) { console.error('[دفتَرچه] خطا در اجرای تسک ناهمگام:', err); }
  if (deferredIdx < deferredTasks.length) {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(runNextDeferred, { timeout: 400 });
    } else {
      setTimeout(runNextDeferred, 40);
    }
  }
}

if (typeof requestIdleCallback === 'function') {
  requestIdleCallback(runNextDeferred, { timeout: 300 });
} else {
  setTimeout(runNextDeferred, 30);
}

window.addEventListener('daftarche:sync-updated', () => {
  renderList();
  /* A background sync merged new data from the account: repaint the pages from
     the stored state instead of asking the person to reload. */
  import('./settings.js')
    .then(mod => mod.hydrateStateAfterRestore())
    .catch(err => console.error('[دفتَرچه] خطا در تازه‌سازی پس از همگام‌سازی:', err));
});

/* First visit: stay on the Today page and ask for the name */
if (needsOnboarding) {
  ensureCss('css/onboarding.css');
  safe('اولین بازدید', () => openNameModal(false, () => {
    /* name → goal → first task → tour → release notes */
    safe('ورود', () => lazyStartOnboarding(() => {
      safeSet(onboardingKey, '1');
      safe('تور راهنما', lazyOfferTour);
      safe('چی خبر', initChangelogCheck);
    }));
  }));
}
