/* ═══ Keyboard Shortcuts ═══
   Power navigation:
     · N / د: New task in the active page's quickadd box
     · / or Ctrl/Cmd+K : Global search
     · J / ت: Move selection down to next task
     · K / ن: Move selection up to previous task
     · Alt + ↑ / ↓: Move the focused task one place up / down
     · ?: Open shortcuts cheat-sheet modal
*/

import { $ } from './utils.js';
import { moveTask } from './tasks.js';
import { cycleThemeRing } from './theme.js';
import { openTaskView, closeTaskView } from './taskviews-ui.js';
import { closeProjectHub } from './projects-ui.js';
import { closePageEditor } from './pages-ui.js';

export function openShortcuts() {
  const overlay = $('#shortcutsOverlay');
  if (overlay) {
    overlay.hidden = false;
    $('#shortcutsClose')?.focus();
  }
}

export function closeShortcuts() {
  const overlay = $('#shortcutsOverlay');
  if (overlay) overlay.hidden = true;
}

function isInputActive(e) {
  const tag = e.target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
}

function isAnyModalOpen() {
  return document.querySelector('.overlay:not([hidden])') !== null;
}

function focusNewTask() {
  const activePage = document.querySelector('.page.active')?.id;
  if (activePage === 'page-today') {
    $('#todayInput')?.focus();
  } else if (activePage === 'page-calendar') {
    /* The calendar's quick add is the field this shortcut means. */
    $('#wkInput')?.focus();
  } else {
    if (activePage !== 'page-tasks') {
      window.dispatchEvent(new CustomEvent('navigate', { detail: 'tasks' }));
    }
    setTimeout(() => $('#taskInput')?.focus(), 50);
  }
}

function focusSearch() {
  window.dispatchEvent(new CustomEvent('open-global-search'));
}

function stepTaskRow(step) {
  const scope = document.querySelector('#taskViewPanel:not([hidden])')
    || document.querySelector('#projectHubPanel:not([hidden])')
    || document.querySelector('.page.active');
  if (!scope) return;
  const rows = [...scope.querySelectorAll('.task:not([hidden]), .t-row, .wk-row, .tv-row, .proj-task-row')];
  if (!rows.length) return;

  const currentIdx = rows.findIndex(r => r === document.activeElement || r.contains(document.activeElement));
  let nextIdx;
  if (currentIdx === -1) {
    nextIdx = step > 0 ? 0 : rows.length - 1;
  } else {
    nextIdx = Math.max(0, Math.min(rows.length - 1, currentIdx + step));
  }
  const target = rows[nextIdx];
  if (target) {
    target.setAttribute('tabindex', '-1');
    target.focus();
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function closePanelsAndNavigate(page) {
  closeTaskView();
  closeProjectHub();
  closePageEditor();
  window.dispatchEvent(new CustomEvent('navigate', { detail: page }));
}

let goChordTimer = 0;
let goChordArmed = false;

export function initShortcuts() {
  document.addEventListener('keydown', e => {
    // If a modal is open, Escape closes it
    const shortcutsModal = $('#shortcutsOverlay');
    if (shortcutsModal && !shortcutsModal.hidden) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeShortcuts();
      }
      return;
    }

    const globalSearchOpen = Boolean(document.querySelector('#searchOverlay:not([hidden])'));
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
      if (isAnyModalOpen() && !globalSearchOpen) return;
      e.preventDefault();
      if (!globalSearchOpen) focusSearch();
      return;
    }

    if (isInputActive(e)) return;
    if (isAnyModalOpen()) return;

    if (e.key === '?' || e.key === '؟' || (e.shiftKey && e.key === '/')) {
      e.preventDefault();
      openShortcuts();
      return;
    }

    if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'KeyT') {
      e.preventDefault();
      cycleThemeRing();
      return;
    }

    /* Alt+↑/↓ on a task row (or anything inside it) moves that task one place. */
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const row = document.activeElement && document.activeElement.closest && document.activeElement.closest('#taskList .task');
      if (row) { e.preventDefault(); moveTask(row.dataset.id, e.key === 'ArrowUp' ? -1 : 1); }
      return;
    }

    if (e.altKey || e.ctrlKey || e.metaKey) return;

    const key = e.key.toLowerCase();

    /* Two-key `G` navigation chord (Todoist/Linear style) */
    if (goChordArmed) {
      goChordArmed = false;
      clearTimeout(goChordTimer);
      if (e.code === 'KeyI' || key === 'i') { e.preventDefault(); openTaskView('inbox'); return; }
      if (e.code === 'KeyU' || key === 'u') { e.preventDefault(); openTaskView('upcoming'); return; }
      if (e.code === 'KeyT' || key === 't') { e.preventDefault(); closePanelsAndNavigate('today'); return; }
      if (e.code === 'KeyC' || key === 'c') { e.preventDefault(); closePanelsAndNavigate('calendar'); return; }
      if (e.code === 'KeyF' || key === 'f') { e.preventDefault(); closePanelsAndNavigate('focus'); return; }
      if (e.code === 'KeyL' || key === 'l') { e.preventDefault(); closePanelsAndNavigate('library'); return; }
      if (e.code === 'KeyS' || key === 's') { e.preventDefault(); closePanelsAndNavigate('settings'); return; }
    }

    if (e.code === 'KeyG' || key === 'g') {
      goChordArmed = true;
      clearTimeout(goChordTimer);
      goChordTimer = setTimeout(() => { goChordArmed = false; }, 1200);
      return;
    }

    if (key === 'n' || key === 'q' || e.code === 'KeyN' || e.code === 'KeyQ') {
      e.preventDefault();
      focusNewTask();
    } else if (key === 'x' || e.code === 'KeyX') {
      const row = document.activeElement?.closest?.('.t-row, .task, .tv-row, .proj-task-row');
      const chk = row?.querySelector?.('.t-check, .check');
      if (chk) { e.preventDefault(); chk.click(); }
    } else if (key === '/' || e.code === 'Slash') {
      e.preventDefault();
      focusSearch();
    } else if (key === 'j' || e.code === 'KeyJ') {
      e.preventDefault();
      stepTaskRow(1);
    } else if (key === 'k' || e.code === 'KeyK') {
      e.preventDefault();
      stepTaskRow(-1);
    }
  });

  $('#shortcutsClose')?.addEventListener('click', closeShortcuts);
  $('#shortcutsOverlay')?.addEventListener('click', e => {
    if (e.target.id === 'shortcutsOverlay') closeShortcuts();
  });
}
