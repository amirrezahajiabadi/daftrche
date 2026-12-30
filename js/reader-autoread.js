/* ═══ Reader auto-read timer ═══
   A page that stays open for a minute is marked as read, unless the tab is
   hidden or the reader left the page. */
import { $ } from './utils.js';
import { bookDone } from './library.js';

export function createAutoRead({ getBook, getPage, getEngine, togglePageRead }) {
  const AUTO_READ_MS = 60000;
const autoRead = { t: null, left: 0, since: 0, bookId: null, page: 0 };

function cancelAutoRead() {
  clearTimeout(autoRead.t);
  autoRead.t = null;
  autoRead.left = 0;
}
function pauseAutoRead() {
  if (autoRead.t === null) return;
  clearTimeout(autoRead.t);
  autoRead.t = null;
  autoRead.left = Math.max(0, autoRead.left - (Date.now() - autoRead.since));
}
function runAutoRead() {
  clearTimeout(autoRead.t);
  autoRead.t = null;
  const curBook = getBook();
  const curPage = getPage();
  if (!curBook || getEngine() !== 'internal' || autoRead.left <= 0) return;
  if (document.hidden || $('#readerView').hidden) return;
  if (bookDone(curBook).has(curPage)) return;
  autoRead.since = Date.now();
  autoRead.t = setTimeout(autoMarkRead, autoRead.left);
}
function startAutoRead() {
  const curBook = getBook();
  autoRead.bookId = curBook ? curBook.id : null;
  autoRead.page = getPage();
  autoRead.left = AUTO_READ_MS;
  runAutoRead();
}
function autoMarkRead() {
  autoRead.t = null;
  autoRead.left = 0;
  const curBook = getBook();
  if (!curBook || curBook.id !== autoRead.bookId || getPage() !== autoRead.page) return;
  if (getEngine() !== 'internal' || document.hidden || $('#readerView').hidden) return;
  if (bookDone(curBook).has(getPage())) return;
  togglePageRead(true);
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseAutoRead();
    else { const curBook = getBook(); if (curBook && autoRead.bookId === curBook.id && autoRead.page === getPage()) runAutoRead(); }
  });
}

  return { cancelAutoRead, pauseAutoRead, startAutoRead };
}
