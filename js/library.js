/* ═══ Library: Reading Workspace — Shelf, Reading State, Goal, Storage ═══ */
import { $, faNum, dayKey, esc, nextId, normalizeFa } from './utils.js';
import { readJSON, safeSet, scheduleSave, STORAGE_ERROR_EVENT, requestPersistentStorage, loadStudy, loadLibraryView, saveLibraryView } from './store.js';
import { normalizeStudyData } from './study-logic.js';
import { showNotice } from './dialog.js';
import { LIB_ICONS } from './constants.js';
import { openChipPicker } from './taskedit.js';
import { looksLikePdf } from './pdfpack.js';
import { notify } from './bus.js';
import { mountSelectMenu, SORT_ICON } from './pickmenu.js';

const META_KEY = 'daftarche-books-meta';
/* Read through the storage layer's guarded reader: a corrupt value falls back
   to an empty shelf instead of throwing while this module is being evaluated,
   which would otherwise stop the whole app from booting. A value that parses
   but is not a list is treated the same way. */
const storedBooks = readJSON(META_KEY, null);
let books = Array.isArray(storedBooks) ? storedBooks : [];
const saveMeta = () => {
  const ok = scheduleSave(META_KEY, books);
  /* The Today page shows the reading goals; it hears about a change here instead of
     having every writer (the reader, the goal sheet, import) call it. */
  try { window.dispatchEvent(new Event('daftarche:books-changed')); } catch { /* no window */ }
  notify();
  return ok;
};

export function reloadBooks() {
  const stored = readJSON(META_KEY, null);
  books = Array.isArray(stored) ? stored : [];
  renderShelf();
  try { window.dispatchEvent(new Event('daftarche:books-changed')); } catch { /* no window */ }
}

/* Books with a daily page goal that is still running, for the Today page. */
export function readingGoalsToday() {
  const k = dayKey(new Date());
  return books
    .filter(b => Number(b.goal?.pagesPerDay) > 0 && !bookComplete(b))
    .map(b => {
      const goal = Number(b.goal.pagesPerDay);
      const pages = b.stats?.[k]?.pages || 0;
      return { id: b.id, title: b.title || 'کتاب', goal, pages, pct: Math.min(100, Math.round(pages / goal * 100)), met: pages >= goal };
    });
}

export const getBooks = () => books;
export const getBook = id => books.find(b => b.id === id);
export function updateBook(id, patch) {
  const b = getBook(id); if (!b) return;
  Object.assign(b, patch); saveMeta();
}

/* ── Reading progress (deterministic: completed pages / total pages) ── */
export const bookDone = b => new Set(b?.completedPages || []);
export const bookPct = b => (b?.numPages ? Math.round((bookDone(b).size / b.numPages) * 100) : 0);
export const bookComplete = b => !!b?.numPages && bookDone(b).size >= b.numPages;

/* ── IndexedDB for the PDF file ── */
const DB_NAME = 'daftarche-books';
let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('books', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbP;
}
export async function getBookBlob(id) {
  const d = await db();
  return new Promise(res => {
    const q = d.transaction('books').objectStore('books').get(id);
    q.onsuccess = () => res(q.result ? q.result.blob : null);
    q.onerror = () => res(null);
  });
}
/* ── Book files for the full backup (js/fullbackup.js) ──
   The page hands every stored PDF to the zip builder, and puts the zip's PDFs
   back here. A file goes back only to a book the list already knows (the JSON
   inside the zip restores that list first) and only when that book has no file
   yet — nothing here overwrites a PDF that is present. */
export async function listBookFiles() {
  const files = [];
  for (const b of books) {
    const blob = await getBookBlob(b.id);
    if (blob) files.push({ id: b.id, blob });
  }
  return files;
}
/* Returns the number of PDFs written. A file with no book on the list, or one
   the book already has, is skipped. */
export async function restoreBookFiles(files) {
  let restored = 0;
  for (const f of Array.isArray(files) ? files : []) {
    const book = f && f.id ? getBook(f.id) : null;
    if (!book || !f.blob || (await getBookBlob(book.id)) || !(await looksLikePdf(f.blob))) continue;
    await putBook({ id: book.id, blob: f.blob });
    restored++;
  }
  return restored;
}

/* A put that fails (a full quota, a storage layer refusing to write) used to
   leave this promise pending forever: the import hung with no book, no error
   and the file picker stuck. Every way the transaction can end is wired up
   now, so the caller can say what went wrong and let go of the input. */
async function putBook(rec) {
  const d = await db();
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = d.transaction('books', 'readwrite'); } catch (err) { reject(err); return; }
    const req = tx.objectStore('books').put(rec);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    req.onerror = () => reject(req.error || new Error('IndexedDB write failed'));
  });
}
async function delBookBlob(id) {
  const d = await db();
  return new Promise(res => { const tx = d.transaction('books', 'readwrite'); tx.objectStore('books').delete(id); tx.oncomplete = res; });
}

/* Clear All: the whole library database goes, PDF files included, because that
   store is the user's own reading material and no part of it is recoverable
   once the metadata is gone. The connection this page is holding is closed
   first — an open handle of our own makes the delete request blocked, and a
   blocked request would leave the files on disk while the app reports a clean
   wipe. Resolves true only when the database is really gone; a failed or
   blocked delete resolves false so the caller can say so instead of reloading
   as if everything had been removed. */
export function clearLibraryData() {
  return new Promise(resolve => {
    const remove = () => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
      req.onblocked = () => resolve(false);
    };
    /* A connection may still be opening; it is awaited so it is closed before
       the delete request is issued, and dropped so a later use reopens fresh. */
    db().then(
      d => { try { d.close(); } catch (e) {} dbP = null; remove(); },
      () => { dbP = null; remove(); }
    );
  });
}


/* ── Soft delete ──
   One book, one undo. The PDF file is the slow half of a delete and the half
   that cannot be rebuilt, so it is only unlinked when the offer expires;
   putting the record back inside that window restores the book with its file,
   its highlights and its notes untouched.

   There is a single pending slot, because the notice is a single notice: a
   second delete has to settle the first, or the row the reader still believes is
   recoverable would quietly lose its file. */
let pendingDelete = null; // { book, index, commit }
function softDeleteBook(id) {
  const idx = books.findIndex(b => b.id === id);
  if (idx < 0) return;
  const book = books[idx];
  const title = book.title || 'کتاب';
  settlePendingDelete();
  const commit = () => { delBookBlob(id); pendingDelete = null; };
  pendingDelete = { book, index: idx, commit };
  books = books.filter(b => b.id !== id);
  saveMeta();
  renderShelf();
  showNotice(`«${title}» حذف شد.`, { actionLabel: 'برگردون', onAction: restorePendingDelete });
  /* The notice's own timer is not exported, so the same 5s is armed here: whether
     the offer was taken or simply ran out, the file follows the metadata. */
  setTimeout(() => { if (pendingDelete?.commit === commit) commit(); }, 5000);
}
function restorePendingDelete() {
  if (!pendingDelete) return;
  const { book, index } = pendingDelete;
  pendingDelete = null;
  books.splice(Math.min(index, books.length), 0, book);
  saveMeta();
  renderShelf();
}
/* The offer is over — a second delete, or the whole library being cleared. */
function settlePendingDelete() {
  if (!pendingDelete) return;
  const { commit } = pendingDelete;
  pendingDelete = null;
  commit();
}

/* The import failed and no toast is on screen for it: say so, then let the
   shared storage warning speak too (it owns its own rate limiting). */
function showImportError(message) {
  const toast = document.getElementById('storageToast');
  if (!toast) return;
  const label = toast.querySelector('.toast-text');
  if (label && message) label.textContent = message;
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add('show'));
  /* The storage listener also fires on a failed write; this makes sure the
     message is not swallowed when the failure was the IndexedDB put alone. */
  window.dispatchEvent(new CustomEvent(STORAGE_ERROR_EVENT, { detail: { key: META_KEY } }));
}

const BOOK_ICON = `<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 016.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 016.5 2z"/></svg>`;

/* ── Book totals (new notes + old highlights) ── */
function bookTotals(b) {
  let minutes = 0;
  Object.values(b.stats || {}).forEach(s => { minutes += s.minutes || 0; });
  return { minutes, notes: (b.highlights || []).length + (b.notes || []).length };
}
const bookStatus = b => bookComplete(b) ? 'done' : ((bookDone(b).size > 0 || (b.lastPage || 1) > 1) ? 'reading' : 'new');

/* ── Lightweight key-presence check (never reads PDF bytes into memory) ── */
const missingBlobIds = new Set();
let blobCheckSeq = 0;
async function listStoredBookIds() {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const d = await db();
    return await new Promise(res => {
      const q = d.transaction('books').objectStore('books').getAllKeys();
      q.onsuccess = () => res(new Set(q.result || []));
      q.onerror = () => res(null);
    });
  } catch {
    return null;
  }
}
async function refreshBlobPresence() {
  const seq = ++blobCheckSeq;
  if (!books.length) {
    missingBlobIds.clear();
    return;
  }
  const stored = await listStoredBookIds();
  if (!stored || seq !== blobCheckSeq) return;
  let changed = false;
  books.forEach(b => {
    const missing = !stored.has(b.id);
    if (missing !== missingBlobIds.has(b.id)) {
      changed = true;
      if (missing) missingBlobIds.add(b.id);
      else missingBlobIds.delete(b.id);
    }
  });
  for (const id of [...missingBlobIds]) {
    if (!books.some(b => b.id === id)) {
      missingBlobIds.delete(id);
      changed = true;
    }
  }
  if (changed) renderShelf(true);
}

/* ── Re-attach a missing PDF directly to its existing book record ── */
let reattachBookId = null;
export function promptReattachBook(id) {
  const b = getBook(id);
  if (!b || typeof document === 'undefined') return;
  reattachBookId = id;
  const body = $('#reattachBody');
  if (body) {
    body.textContent = `فایل PDF کتاب «${b.title || 'کتاب'}» روی این دستگاه نیست، اما پیشرفت مطالعه، هایلایت‌ها و یادداشت‌هایش محفوظ است. با انتخاب دوبارهٔ فایل، دقیقاً به همین کتاب وصل می‌شود.`;
  }
  const overlay = $('#reattachOverlay');
  if (overlay) overlay.hidden = false;
}
function initReattach() {
  const overlay = $('#reattachOverlay');
  const pickBtn = $('#reattachPickBtn');
  const closeBtn = $('#reattachCloseBtn');
  const input = $('#reattachFile');
  const close = () => {
    if (overlay) overlay.hidden = true;
  };
  pickBtn?.addEventListener('click', () => {
    if (!reattachBookId || !input) return;
    input.click();
  });
  closeBtn?.addEventListener('click', () => { close(); reattachBookId = null; });
  overlay?.addEventListener('click', e => {
    if (e.target === overlay) { close(); reattachBookId = null; }
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && overlay && !overlay.hidden) { close(); reattachBookId = null; }
  });
  input?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    const targetId = reattachBookId;
    e.target.value = '';
    if (!file || !targetId) return;
    const book = getBook(targetId);
    if (!book) { close(); reattachBookId = null; return; }
    if (!(await looksLikePdf(file))) {
      showNotice('فایل انتخاب‌شده PDF معتبر نیست.');
      return;
    }
    try {
      await putBook({ id: targetId, blob: file });
      missingBlobIds.delete(targetId);
      close();
      reattachBookId = null;
      renderShelf(true);
      showNotice(`فایل «${book.title || 'کتاب'}» با موفقیت وصل شد.`);
      window.dispatchEvent(new CustomEvent('open-book', { detail: targetId }));
    } catch (err) {
      console.warn('اتصال دوبارهٔ PDF انجام نشد:', err);
      showImportError('ذخیرهٔ فایل انجام نشد؛ حافظهٔ مرورگر را بررسی کن.');
    }
  });
}

/* Tactile Apple Books–style typographic cover fallback when PDF has no thumbnail */
function coverTone(seed) {
  const str = String(seed || '');
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h) % 5;
}
function coverMonogram(title) {
  const cleaned = String(title || '').trim().replace(/^[\s«\u0022\u0027(\[]+/, '');
  return cleaned ? [...cleaned][0] : 'ک';
}
function notebookCoverMarkup(b) {
  const title = b?.title || 'کتاب';
  const tone = coverTone(b?.id || title);
  const mono = coverMonogram(title);
  return `
    <div class="book-cover-notebook" data-cover-tone="${tone}">
      <span class="nb-monogram" aria-hidden="true">${esc(mono)}</span>
      <div class="nb-title">${esc(title)}</div>
      <div class="nb-footer"><span>PDF</span>${BOOK_ICON}</div>
    </div>`;
}

const META_DOT = '<span class="meta-dot" aria-hidden="true"></span>';
function formatMinutes(mins) {
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${faNum(h)} ساعت و ${faNum(m)} د` : `${faNum(h)} ساعت`;
  }
  return `${faNum(mins)} د`;
}
function openBookById(id) {
  if (missingBlobIds.has(id)) {
    promptReattachBook(id);
    return;
  }
  window.dispatchEvent(new CustomEvent('open-book', { detail: id }));
}

/* ── Shelf State (Search, Filter, Course Filter, Sort, View Mode) ── */
let shelfFilter = 'all';
let shelfCourseFilter = '';
let shelfSort = 'lastRead';
let shelfSearchQuery = '';
let shelfViewMode = typeof localStorage !== 'undefined' ? loadLibraryView() : 'grid';
let renameBookId = null;

/* ── Library Summary Stats ── */
function updateLibraryStats() {
  const bar = $('#libraryStatsBar');
  if (!bar) return;
  const bento = $('#libHeroBento');
  if (bento) bento.hidden = !books.length;
  if (!books.length) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const reading = books.filter(b => bookStatus(b) === 'reading').length;
  const done = books.filter(b => bookStatus(b) === 'done').length;
  let totalPages = 0;
  let totalMins = 0;
  let totalNotes = 0;

  books.forEach(b => {
    totalPages += bookDone(b).size;
    const t = bookTotals(b);
    totalMins += t.minutes;
    totalNotes += t.notes;
  });

  const bCnt = $('#statBooksCount');
  const bSub = $('#statBooksSub');
  const pCnt = $('#statPagesCount');
  const tCnt = $('#statTimeCount');
  const nCnt = $('#statNotesCount');

  if (bCnt) bCnt.textContent = faNum(books.length);
  if (bSub) {
    const parts = [];
    if (reading) parts.push(`<span>${faNum(reading)} در حال مطالعه</span>`);
    if (done) parts.push(`<span>${faNum(done)} تمام</span>`);
    bSub.innerHTML = parts.join(META_DOT);
  }
  if (pCnt) pCnt.textContent = faNum(totalPages);
  if (tCnt) {
    tCnt.textContent = totalMins >= 60
      ? `${faNum(Math.floor(totalMins / 60))} س ${faNum(totalMins % 60)} د`
      : `${faNum(totalMins)} د`;
  }
  if (nCnt) nCnt.textContent = faNum(totalNotes);
}

let lastShelfSig = '';
let lastBlobSig = '';

function syncViewToggleUI() {
  const grid = $('#shelfGrid');
  const doneGrid = $('#doneGrid');
  const isList = shelfViewMode === 'list';
  grid?.classList.toggle('is-list', isList);
  doneGrid?.classList.toggle('is-list', isList);
  $('#shelfViewToggle')?.querySelectorAll('.shelf-view-btn[data-view]').forEach(btn => {
    const on = btn.dataset.view === shelfViewMode;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

function renderFilterChips(activeCourses) {
  const wrap = $('#shelfFilter');
  if (!wrap) return;
  const usedIds = new Set(books.map(b => b.courseId).filter(Boolean));
  const linked = activeCourses.filter(c => usedIds.has(c.id));
  if (shelfCourseFilter && !linked.some(c => c.id === shelfCourseFilter)) {
    shelfCourseFilter = '';
  }
  wrap.querySelectorAll('.shelf-filter-sep, [data-course-filter]').forEach(el => el.remove());
  wrap.querySelectorAll('.s-filter-chip[data-filter]').forEach(c => {
    const active = !shelfCourseFilter && c.dataset.filter === shelfFilter;
    c.classList.toggle('on', active);
    c.setAttribute('aria-pressed', String(active));
  });
  if (!linked.length) return;
  const sep = document.createElement('span');
  sep.className = 'shelf-filter-sep';
  sep.setAttribute('aria-hidden', 'true');
  wrap.appendChild(sep);
  linked.forEach(c => {
    const chip = document.createElement('button');
    chip.type = 'button';
    const on = shelfCourseFilter === c.id;
    chip.className = 's-filter-chip' + (on ? ' on' : '');
    chip.dataset.courseFilter = c.id;
    chip.setAttribute('aria-pressed', String(on));
    chip.textContent = c.name;
    wrap.appendChild(chip);
  });
}

function openBookMenu(anchor, b, activeCourses) {
  const isMissing = missingBlobIds.has(b.id);
  const menuOpts = [
    ...(isMissing ? [{ value: 'reattach', label: 'اتصال دوبارهٔ فایل PDF', icon: LIB_ICONS.page, action: true }] : []),
    { value: 'goal', label: 'هدف مطالعه', icon: LIB_ICONS.target, action: true },
    { value: 'to-page', label: 'تبدیل یادداشت‌ها به صفحه', icon: LIB_ICONS.note, action: true },
    { value: 'rename', label: 'تغییر نام', icon: LIB_ICONS.edit, action: true },
    ...(activeCourses.length ? [{ value: 'course', label: 'اتصال به درس', icon: LIB_ICONS.book, action: true }] : []),
    { value: 'del', label: 'حذف کتاب', icon: LIB_ICONS.trash, action: true, danger: true },
  ];
  openChipPicker(anchor, {
    label: 'گزینه‌های کتاب',
    current: null,
    options: menuOpts,
    onPick: v => {
      if (v === 'reattach') promptReattachBook(b.id);
      else if (v === 'goal') openGoal(b.id);
      else if (v === 'to-page') {
        Promise.all([
          import('./ecosystem.js'),
          import('./pages-repo.js'),
          import('./pages-ui.js'),
        ]).then(([eco, repo, ui]) => {
          const blocks = eco.bookHighlightsToBlocks(b);
          const res = repo.createPage({
            title: `خلاصهٔ ${b.title || 'کتاب'}`,
            blocks,
          });
          if (res.ok) {
            ui.openPageEditor(res.record.id);
            showNotice('صفحهٔ خلاصهٔ کتاب ساخته شد.');
          }
        }).catch(() => {
          showNotice('ساخت صفحه انجام نشد؛ دوباره امتحان کن.');
        });
      } else if (v === 'rename') openRenameModal(b.id);
      else if (v === 'course') {
        openChipPicker(anchor, {
          label: 'انتخاب درس مرتبط',
          current: b.courseId || null,
          options: [
            { value: null, label: 'بدون درس مرتبط' },
            ...activeCourses.map(c => ({ value: c.id, label: c.name })),
          ],
          onPick: cid => {
            updateBook(b.id, { courseId: cid || null });
            renderShelf(true);
          },
        });
      } else if (v === 'del') softDeleteBook(b.id);
    },
  });
}

/* ── Shelf + Currently Reading ── */
export function renderShelf(force = false) {
  if (typeof document === 'undefined') return;
  updateLibraryStats();
  syncViewToggleUI();
  const ctrl = $('#shelfControls');
  if (ctrl) ctrl.hidden = books.length === 0;

  const grid = $('#shelfGrid');
  const doneGrid = $('#doneGrid');
  const doneWrap = $('#doneShelf');
  if (!grid || !doneGrid) return;

  const activeCourses = normalizeStudyData(loadStudy()).courses.filter(c => !c.deletedAt);
  const courseSig = activeCourses.map(c => `${c.id}:${c.name}`).join(',');
  const blobIdsSig = books.map(b => b.id).join(',');
  const missingSig = [...missingBlobIds].sort().join(',');
  const todayK = dayKey(new Date());
  const sig = [
    shelfFilter, shelfSort, shelfSearchQuery, shelfCourseFilter, shelfViewMode, todayK, books.length,
    courseSig, missingSig,
    books.map(b => [
      b.id,
      b.title || '',
      b.lastPage || 1,
      b.numPages || 0,
      (b.completedPages || []).length,
      b.lastReadAt || 0,
      b.cover ? 1 : 0,
      b.courseId || '',
      b.goal ? `${b.goal.type || ''}:${b.goal.text || ''}:${b.goal.pagesPerDay || ''}` : '',
      b.stats?.[todayK]?.pages || 0,
      Object.values(b.stats || {}).reduce((sum, s) => sum + (s?.minutes || 0), 0),
      (b.highlights || []).length,
      (b.notes || []).length,
      bookStatus(b),
    ].join(':')).join(',')
  ].join('|');

  if (blobIdsSig !== lastBlobSig) {
    lastBlobSig = blobIdsSig;
    refreshBlobPresence();
  }

  if (!force && sig === lastShelfSig && (grid.children.length > 0 || doneGrid.children.length > 0 || books.length === 0)) {
    return;
  }
  lastShelfSig = sig;

  renderFilterChips(activeCourses);
  grid.innerHTML = ''; doneGrid.innerHTML = '';

  let filtered = [...books];
  if (shelfSearchQuery) {
    const q = normalizeFa(shelfSearchQuery.trim()).toLowerCase();
    filtered = filtered.filter(b => normalizeFa(b.title || '').toLowerCase().includes(q));
  }
  if (shelfCourseFilter) {
    filtered = filtered.filter(b => b.courseId === shelfCourseFilter);
  } else if (shelfFilter === 'reading') {
    filtered = filtered.filter(b => bookStatus(b) === 'reading');
  } else if (shelfFilter === 'unread') {
    filtered = filtered.filter(b => bookStatus(b) === 'new');
  } else if (shelfFilter === 'done') {
    filtered = filtered.filter(b => bookStatus(b) === 'done');
  }

  if (shelfSort === 'progress') {
    filtered.sort((a, b) => bookPct(b) - bookPct(a));
  } else if (shelfSort === 'newest') {
    filtered.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  } else if (shelfSort === 'title') {
    filtered.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'fa'));
  } else {
    filtered.sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0));
  }

  const showFeatured = !shelfSearchQuery && shelfFilter === 'all' && !shelfCourseFilter;
  const featured = showFeatured
    ? [...books].filter(b => bookStatus(b) !== 'done' && b.numPages)
        .sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0))[0] || null
    : null;
  const active = filtered.filter(b => bookStatus(b) !== 'done' && b !== featured);
  const finished = filtered.filter(b => bookStatus(b) === 'done');

  $('#shelfEmpty').hidden = books.length > 0;
  const note = $('#shelfNote');
  if (note) note.hidden = books.length === 0;

  const showDoneDisclosure = showFeatured && finished.length > 0;
  doneWrap.hidden = !showDoneDisclosure;
  const doneCnt = $('#doneCount');
  if (doneCnt) doneCnt.textContent = `${faNum(finished.length)} کتاب`;
  if (showDoneDisclosure && active.length === 0 && !featured) {
    doneWrap.open = true;
  }

  const head = $('#shelfHead') || $('.shelf-head');
  const mainCount = showFeatured ? active.length : filtered.length;
  if (head) head.hidden = books.length === 0 || (showFeatured && active.length === 0 && finished.length > 0);
  const cnt = $('#shelfCount');
  if (cnt) {
    if (!showFeatured && filtered.length !== books.length) {
      cnt.textContent = `${faNum(filtered.length)} از ${faNum(books.length)} کتاب`;
    } else {
      cnt.textContent = `${faNum(mainCount)} کتاب`;
    }
  }

  /* Currently Reading Hero */
  const slot = $('#lastReadSlot');
  slot.innerHTML = '';
  if (showFeatured && featured) {
    const last = featured;
    const done = bookDone(last).size;
    const pct = bookPct(last);
    const t = bookTotals(last);
    const isMissing = missingBlobIds.has(last.id);
    const metaParts = [
      `<span class="meta-chip">${faNum(done)} از ${faNum(last.numPages)} صفحه</span>`,
      `<span class="meta-chip">ص ${faNum(last.lastPage || 1)}</span>`,
    ];
    if (t.minutes) metaParts.push(`<span class="meta-chip">${LIB_ICONS.clock} ${formatMinutes(t.minutes)}</span>`);
    if (t.notes) metaParts.push(`<span class="meta-chip">${LIB_ICONS.note} ${faNum(t.notes)} نکته</span>`);

    let goalLine = '';
    if (last.goal?.pagesPerDay) {
      const todayPages = last.stats?.[todayK]?.pages || 0;
      const goalPct = Math.min(100, Math.round((todayPages / last.goal.pagesPerDay) * 100));
      goalLine = `<span class="lr-goal">${LIB_ICONS.target} <span>امروز ${faNum(todayPages)} از ${faNum(last.goal.pagesPerDay)} صفحه</span><span class="lr-goal-bar" aria-hidden="true"><i style="width:${goalPct}%"></i></span></span>`;
    } else if (last.goal?.text) {
      goalLine = `<span class="lr-goal">${LIB_ICONS.target} <span>${esc(last.goal.text)}</span></span>`;
    }

    const card = document.createElement('div');
    card.className = 'lastread' + (isMissing ? ' is-missing' : '');
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `${isMissing ? 'اتصال فایل' : 'ادامهٔ مطالعهٔ'} ${last.title}`);
    card.innerHTML = `
      <div class="book-cover-frame">${last.cover ? `<img src="${last.cover}" alt="">` : notebookCoverMarkup(last)}</div>
      <div class="lr-info">
        <div class="lr-kicker-row">
          <span class="lr-kicker">در حال مطالعه</span>
          ${isMissing ? '<span class="lr-missing-pill">فایل روی دستگاه نیست</span>' : ''}
        </div>
        <div class="lr-top"><span class="lr-title">${esc(last.title)}</span><span class="lr-pct">${faNum(pct)}٪</span></div>
        <div class="lr-track"><i style="width:${pct}%"></i></div>
        <div class="lr-sub">${metaParts.join(META_DOT)}</div>
        ${goalLine}
      </div>
      <div class="lr-actions">
        <button type="button" class="lr-btn${isMissing ? ' is-warn' : ''}">${isMissing ? 'اتصال فایل PDF' : `ادامه مطالعه ${LIB_ICONS.arrowFwd}`}</button>
        <button type="button" class="lr-more" data-lr-more="1" aria-haspopup="menu" aria-label="گزینه‌های کتاب ${esc(last.title)}">${LIB_ICONS.more}</button>
      </div>`;
    card.addEventListener('click', e => {
      const moreBtn = e.target.closest('[data-lr-more]');
      if (moreBtn) {
        e.stopPropagation();
        openBookMenu(moreBtn, last, activeCourses);
        return;
      }
      openBookById(last.id);
    });
    card.addEventListener('keydown', e => {
      if (e.target.closest('.lr-btn, .lr-more')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openBookById(last.id);
      }
    });
    slot.appendChild(card);
  }

  const bento = $('#libHeroBento');
  if (bento) {
    bento.hidden = books.length === 0;
    bento.classList.toggle('has-featured', slot.children.length > 0);
  }

  if (books.length > 0 && filtered.length === 0) {
    const noResult = document.createElement('div');
    noResult.className = 'shelf-no-result';
    noResult.innerHTML = `
      <p class="shelf-no-result-text">کتابی با این عنوان یا فیلتر پیدا نشد.</p>
      <button type="button" class="shelf-reset-btn" id="shelfResetBtn">پاک کردن جستجو و فیلترها</button>
    `;
    grid.appendChild(noResult);
    $('#shelfResetBtn')?.addEventListener('click', () => {
      shelfSearchQuery = '';
      shelfFilter = 'all';
      shelfCourseFilter = '';
      const searchInput = $('#shelfSearch');
      if (searchInput) searchInput.value = '';
      const clearBtn = $('#shelfSearchClear');
      if (clearBtn) clearBtn.hidden = true;
      renderShelf();
    });
    return;
  }

  const courseMap = new Map(activeCourses.map(c => [c.id, c]));
  if (showFeatured) {
    active.forEach((b, i) => grid.appendChild(bookCard(b, i, false, courseMap, activeCourses)));
    finished.forEach((b, i) => doneGrid.appendChild(bookCard(b, i, true, courseMap, activeCourses)));
  } else {
    filtered.forEach((b, i) => grid.appendChild(bookCard(b, i, bookStatus(b) === 'done', courseMap, activeCourses)));
  }
}

function bookCard(b, i, isDone, courseMap, activeCourses) {
  const done = bookDone(b).size;
  const pct = bookPct(b);
  const st = bookStatus(b);
  const t = bookTotals(b);
  const isMissing = missingBlobIds.has(b.id);
  const linkedCourse = b.courseId ? courseMap.get(b.courseId) || null : null;

  const metaParts = [
    b.numPages
      ? `<span class="meta-chip">${faNum(done)} از ${faNum(b.numPages)} ص</span>`
      : '<span class="meta-chip">خوانده نشده</span>',
  ];
  if (t.minutes > 0) metaParts.push(`<span class="meta-chip">${LIB_ICONS.clock} ${formatMinutes(t.minutes)}</span>`);
  if (t.notes > 0) metaParts.push(`<span class="meta-chip">${LIB_ICONS.note} ${faNum(t.notes)}</span>`);

  let statusLabel = 'شروع مطالعه';
  let statusCls = 'is-new';
  if (isMissing) { statusLabel = 'اتصال دوبارهٔ PDF'; statusCls = 'is-missing'; }
  else if (st === 'done') { statusLabel = 'تکمیل‌شده'; statusCls = 'is-done'; }
  else if (st === 'reading') { statusLabel = `ادامه از ص ${faNum(b.lastPage || 1)}`; statusCls = ''; }

  const card = document.createElement('div');
  card.className = 'book-card' + (isDone ? ' book-done' : '') + (isMissing ? ' is-missing' : '');
  card.style.animationDelay = Math.min(i, 6) * 28 + 'ms';
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', `${isMissing ? 'اتصال فایل' : 'باز کردن کتاب'} ${b.title}`);
  card.innerHTML = `
    <div class="book-cover book-cover-frame">
      ${b.cover ? `<img src="${b.cover}" alt="">` : notebookCoverMarkup(b)}
      ${pct > 0 ? `<span class="book-prog" style="width:${pct}%"></span>` : ''}
      ${st === 'reading' ? `<span class="book-pct-badge">${faNum(pct)}٪</span>` : ''}
      ${st === 'done' ? `<span class="book-done-badge" aria-label="مطالعهٔ کامل‌شده">${LIB_ICONS.check}</span>` : ''}
      ${isMissing ? '<span class="book-missing-badge">فایل نیست</span>' : ''}
    </div>
    <div class="book-body">
      <div class="book-title">${esc(b.title)}</div>
      ${linkedCourse ? `<span class="book-course-pill">${esc(linkedCourse.name)}</span>` : ''}
      <div class="book-meta">${metaParts.join(META_DOT)}</div>
    </div>
    <div class="book-foot">
      <span class="book-status-label ${statusCls}">${statusLabel}</span>
      <button type="button" class="b-icon-btn b-more" data-act="more" aria-haspopup="menu" aria-label="گزینه‌های کتاب ${esc(b.title)}" title="گزینه‌ها">${LIB_ICONS.more}</button>
    </div>`;

  card.addEventListener('click', e => {
    const more = e.target.closest('[data-act="more"]');
    if (more) {
      e.stopPropagation();
      openBookMenu(more, b, activeCourses);
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'del') {
      e.stopPropagation();
      softDeleteBook(b.id);
      return;
    }
    openBookById(b.id);
  });
  card.addEventListener('keydown', e => {
    if (e.target.closest('[data-act="more"]')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openBookById(b.id);
    }
  });
  return card;
}

/* ── Reading Goal (metadata only) ── */
let goalBookId = null;
function syncGoalPresets() {
  const val = Number($('#goalPages')?.value);
  const b = goalBookId ? getBook(goalBookId) : null;
  const maxPages = b?.numPages > 0 ? b.numPages : Infinity;
  document.querySelectorAll('#goalPresets .goal-preset').forEach(btn => {
    const p = Number(btn.dataset.pages);
    const over = p > maxPages;
    const on = !over && p === val;
    btn.disabled = over;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}
export function openGoal(id) {
  goalBookId = id;
  const b = getBook(id);
  if (!b) return;
  const gp = $('#goalPages');
  gp.value = b.goal?.pagesPerDay > 0 ? b.goal.pagesPerDay : '';
  gp.max = String(b.numPages || 500);
  $('#goalText').value = b.goal?.text || '';
  const gtype = b.goal?.text ? 'personal' : 'full';
  document.querySelectorAll('.goal-choice').forEach(c => {
    const sel = c.dataset.gtype === gtype;
    c.classList.toggle('sel', sel);
    c.setAttribute('aria-checked', String(sel));
  });
  $('#goalText').hidden = gtype !== 'personal';
  const clearBtn = $('#goalClear');
  if (clearBtn) clearBtn.hidden = !(b.goal?.pagesPerDay || b.goal?.text);
  syncGoalPresets();
  $('#goalOverlay').hidden = false;
}

export function syncGoalPageCap(id, numPages) {
  if (!numPages || id !== goalBookId) return;
  const gp = $('#goalPages');
  if (gp) gp.max = String(numPages);
}

function initGoal() {
  document.querySelectorAll('.goal-choice').forEach(c => {
    c.onclick = () => {
      document.querySelectorAll('.goal-choice').forEach(x => {
        const sel = x === c;
        x.classList.toggle('sel', sel);
        x.setAttribute('aria-checked', String(sel));
      });
      $('#goalText').hidden = c.dataset.gtype !== 'personal';
      if (c.dataset.gtype === 'personal') $('#goalText').focus();
    };
  });
  $('#goalPages')?.addEventListener('input', syncGoalPresets);
  $('#goalPresets')?.addEventListener('click', e => {
    const btn = e.target.closest('.goal-preset[data-pages]');
    if (!btn) return;
    const b = getBook(goalBookId);
    const maxPages = b?.numPages || 500;
    const next = Math.min(Number(btn.dataset.pages), maxPages);
    const gp = $('#goalPages');
    if (gp) gp.value = String(next);
    syncGoalPresets();
  });
  $('#goalClear')?.addEventListener('click', () => {
    if (!goalBookId) return;
    updateBook(goalBookId, { goal: null });
    $('#goalOverlay').hidden = true;
    renderShelf();
    window.dispatchEvent(new CustomEvent('goal-changed'));
  });
  $('#goalSave').onclick = () => {
    const b = getBook(goalBookId); if (!b) return;
    const sel = document.querySelector('.goal-choice.sel');
    const gtype = sel?.dataset.gtype || 'full';
    const text = gtype === 'personal' ? $('#goalText').value.trim() : '';
    const entered = Number($('#goalPages').value);
    let pages = Number.isFinite(entered) && entered > 0 ? Math.floor(entered) : null;
    if (pages && b.numPages) pages = Math.min(pages, b.numPages);
    updateBook(goalBookId, { goal: (text || pages) ? { type: gtype, text: text || null, pagesPerDay: pages } : null });
    $('#goalOverlay').hidden = true;
    renderShelf();
    window.dispatchEvent(new CustomEvent('goal-changed'));
  };
  const goalOverlay = $('#goalOverlay');
  $('#goalClose').onclick = () => { goalOverlay.hidden = true; };
  goalOverlay?.addEventListener('click', e => {
    if (e.target === goalOverlay) goalOverlay.hidden = true;
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && goalOverlay && !goalOverlay.hidden) goalOverlay.hidden = true;
  });
}

/* ── Rename Book Modal ── */
function openRenameModal(id) {
  const b = getBook(id);
  if (!b) return;
  renameBookId = id;
  const input = $('#renameInput');
  if (input) input.value = b.title || '';
  const overlay = $('#renameOverlay');
  if (overlay) overlay.hidden = false;
  setTimeout(() => {
    if (input) {
      input.focus();
      input.select();
    }
  }, 120);
}

function initRename() {
  const overlay = $('#renameOverlay');
  const input = $('#renameInput');
  const saveBtn = $('#renameSave');
  const closeBtn = $('#renameClose');

  const closeRename = () => {
    overlay.hidden = true;
    renameBookId = null;
  };

  const commitRename = () => {
    if (!renameBookId) return;
    const val = input.value.trim();
    if (val) {
      updateBook(renameBookId, { title: val });
      renderShelf();
      closeRename();
    } else {
      input.focus();
    }
  };

  saveBtn?.addEventListener('click', commitRename);
  closeBtn?.addEventListener('click', closeRename);
  overlay?.addEventListener('click', e => {
    if (e.target === overlay) closeRename();
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && overlay && !overlay.hidden) closeRename();
  });
  input?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
  });
}

async function importPdfFile(f) {
  if (!f) return;
  if (!(await looksLikePdf(f))) {
    showNotice('فقط فایل‌های PDF معتبر قابل افزودن هستند.');
    return;
  }
  const id = nextId();
  requestPersistentStorage();
  try {
    await putBook({ id, blob: f });
    books.unshift({
      id, title: f.name.replace(/\.pdf$/i, ''), addedAt: Date.now(),
      numPages: 0, lastPage: 1, cover: '', goal: null, stats: {}, highlights: [], notes: [],
      completedPages: []
    });
    saveMeta();
    renderShelf(true);
    window.dispatchEvent(new CustomEvent('open-book', { detail: id }));
  } catch (err) {
    console.warn('کتاب ذخیره نشد:', err);
    showImportError('کتاب ذخیره نشد؛ شاید حافظهٔ مرورگر پر است. یک بار دیگر امتحان کن.');
  }
}

function initDropImport() {
  const page = $('#page-library');
  const overlay = $('#shelfDropOverlay');
  if (!page || !overlay) return;
  let dragDepth = 0;
  const hasFiles = e =>
    !document.body.classList.contains('reader-immersive') &&
    Array.from(e.dataTransfer?.types || []).includes('Files');
  const show = on => { overlay.hidden = !on; };
  page.addEventListener('dragenter', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    show(true);
  });
  page.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  page.addEventListener('dragleave', e => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) show(false);
  });
  page.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    show(false);
    const f = Array.from(e.dataTransfer?.files || []).find(file =>
      file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')
    );
    if (!f) {
      showNotice('لطفاً یک فایل PDF را اینجا رها کن.');
      return;
    }
    importPdfFile(f);
  });
}

/* ── Import book ── */
export function initLibrary() {
  renderShelf();
  initGoal();
  initRename();
  initReattach();
  initDropImport();

  const searchInput = $('#shelfSearch');
  const searchClear = $('#shelfSearchClear');
  searchInput?.addEventListener('input', e => {
    shelfSearchQuery = e.target.value;
    if (searchClear) searchClear.hidden = !shelfSearchQuery.trim();
    renderShelf();
  });
  searchClear?.addEventListener('click', () => {
    shelfSearchQuery = '';
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    searchClear.hidden = true;
    renderShelf();
  });

  const filterWrap = $('#shelfFilter');
  filterWrap?.addEventListener('click', e => {
    const courseBtn = e.target.closest('.s-filter-chip[data-course-filter]');
    if (courseBtn) {
      const cid = courseBtn.dataset.courseFilter || '';
      shelfCourseFilter = shelfCourseFilter === cid ? '' : cid;
      renderShelf();
      return;
    }
    const btn = e.target.closest('.s-filter-chip[data-filter]');
    if (!btn) return;
    shelfCourseFilter = '';
    shelfFilter = btn.dataset.filter || 'all';
    renderShelf();
  });

  $('#shelfViewToggle')?.addEventListener('click', e => {
    const btn = e.target.closest('.shelf-view-btn[data-view]');
    if (!btn) return;
    const next = btn.dataset.view === 'list' ? 'list' : 'grid';
    if (next === shelfViewMode) return;
    shelfViewMode = next;
    saveLibraryView(next);
    renderShelf(true);
  });

  const sortSelect = $('#shelfSortSelect');
  sortSelect?.addEventListener('change', e => {
    shelfSort = e.target.value;
    renderShelf();
  });
  mountSelectMenu(sortSelect, { icon: SORT_ICON });

  $('#importBtn').onclick = () => $('#bookFile').click();
  const emptyAdd = $('#emptyAdd');
  if (emptyAdd) emptyAdd.onclick = () => $('#bookFile').click();
  $('#bookFile').addEventListener('change', async e => {
    const fileInput = e.target;
    const f = fileInput.files?.[0];
    fileInput.value = '';
    await importPdfFile(f);
  });
}
