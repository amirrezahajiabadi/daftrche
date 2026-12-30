/* ═══ Profile: Photo, Character, Stats, Badges, Settings ═══
   The page holds two separate identities (see below) and rebuilds nothing that
   has not changed: every render used to replace the character sprite, the four
   stat chips and the six badges with identical markup, which is visible as a
   blink on a theme flip or a rename. */
import { safeSet, safeRemove, scheduleSave, readString, readJSON } from './store.js';
import { $, dayKey, faNum } from './utils.js';
import { state } from './state.js';
import { showNotice } from './dialog.js';
import { QORQORI_AVATAR, qorqoriMarkup } from './qorqori.js';
import { refreshAchievements } from './achievementsview.js';
import { getHistory } from './focushistory.js';
import { collectTotals } from './ledger.js';
import { scoreOf, rankOf } from './achievements.js';

const AV_KEY = 'daftarche-avatar';
const PHOTO_KEY = 'daftarche-photo';
const SEEN_KEY = 'daftarche-firstseen';

/* ═══ Two identities, deliberately kept apart ═══
   · «کاراکتر» — the companion the user picks, and the app's own voice: it is
     the one that greets on the Today hero, waits in Focus and reacts to a
     finished list. Choosing one never touches the photo.
   · «عکس پروفایل» — an optional picture of the person themselves. It never
     replaces the companion; it is the face the interface greets them with (the
     header button and the profile circle), and it stays on this device only.
   Both live in localStorage under their own key, so clearing one leaves the
   other exactly where it was. */

/* ═══ Single Mascot: Qorqori ═══
   Daftarche v4 streamlines the companion system to one cohesive mascot
   (Qorqori). Any older stored character id resolves smoothly to Qorqori. */
const AVATARS = [
  {
    id: 'qorqori', name: 'قورقوری',
    svg: QORQORI_AVATAR
  },
];

let charCache = null;

export function getAvatar() {
  if (charCache) return charCache;
  const stored = readJSON(AV_KEY, null);
  if (stored && typeof stored === 'object' && stored.type === 'char' && stored.id === 'qorqori') {
    charCache = stored;
  } else {
    charCache = { type: 'char', id: 'qorqori' };
    scheduleSave(AV_KEY, charCache);
  }
  return charCache;
}

const charOf = () => AVATARS[0];

/* The chosen companion, as a self-contained bust. Surfaces that cannot resolve
   the sprite file — the share card paints it onto a canvas — need the SVG
   itself rather than a <use> reference into an external file. */
export const currentChar = () => charOf(getAvatar());

/* ── Profile photo (downscaled once, on the way in) ──
   A phone photo is megabytes; localStorage holds a few. So the file is decoded,
   centre-cropped to a square and re-encoded once at upload time, and only the
   small square is ever stored or painted. The data URL is kept in memory too,
   so rendering the profile never re-reads (or re-decodes) it. */
const PHOTO_EDGE = 256;      // stored square edge — plenty for 104px at 2x
const PHOTO_QUALITY = 0.82;  // JPEG: universally encodable, and this is a photo
const PHOTO_MAX_BYTES = 20e6;

let photoCache;

export function getPhoto() {
  if (photoCache === undefined) {
    photoCache = readString(PHOTO_KEY, '');
  }
  return photoCache;
}

/* Returns false when the picture could not be persisted (storage full or
   unavailable) — it is still shown for this session, and the page says so
   rather than pretending it was saved. */
function setPhoto(url) {
  photoCache = url || '';
  const saved = photoCache ? safeSet(PHOTO_KEY, photoCache) : safeRemove(PHOTO_KEY);
  renderProfile();
  return saved;
}

/* EXIF orientation is honoured where the browser can do it directly: a photo
   taken sideways must not arrive on its side. createImageBitmap is the fast and
   orientation-aware path; the <img> path is the fallback. */
async function decodeImage(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { /* fall through to the <img> path */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

/* File → small square data URL. Throws when the file cannot be decoded; the
   caller turns that into a plain sentence for the user. */
async function photoFromFile(file) {
  const bmp = await decodeImage(file);
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  if (!w || !h) throw new Error('no pixels');
  const crop = Math.min(w, h);
  const size = Math.min(PHOTO_EDGE, crop);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Centre square crop, then cover — a portrait photo keeps its middle.
  ctx.drawImage(bmp, (w - crop) / 2, (h - crop) / 2, crop, crop, 0, 0, size, size);
  if (bmp.close) bmp.close();
  return canvas.toDataURL('image/jpeg', PHOTO_QUALITY);
}

/* The invitation the empty circle shows. The circle itself is the action, so
   it carries no pen badge in this state. */
const PHOTO_PLACEHOLDER = '<svg class="ph-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 016.5 6h1.1l1-1.6h6.8l1 1.6h1.1A2.5 2.5 0 0120 8.5v8A2.5 2.5 0 0117.5 19h-11A2.5 2.5 0 014 16.5z"/><circle cx="12" cy="12.6" r="3.2"/></svg><span class="ph-txt">عکس پروفایل</span>';

/* ═══ Identity: painted only when it changes ═══
   The companion sprite and the photo are the two heaviest things on this page,
   and neither changes between renders. Writing them out again on every render
   also made the avatar blink whenever something unrelated updated the page
   (a theme flip, a rename). One signature covers both: the chosen character id
   and whether a photo is set. */
const CHAR_INFO = {
  qorqori: { mark: qorqoriMarkup('default'), name: 'قورقوری', sub: 'همدم دفتَرچه' },
};

export const CHAR_QUOTES = {
  qorqori: [
    'قورباغه‌ات رو اول صبح قورت بده، بقیه‌ش آسونه!',
    'هر قدم کوچیک تو، یک پرش بزرگ به سمت هدفه.',
    'نترس از کارهای سخت؛ با هم انجامش می‌دیم!',
  ],
};

export function randomCharQuote(charId) {
  const list = CHAR_QUOTES[charId] || CHAR_QUOTES.qorqori;
  return list[Math.floor(Math.random() * list.length)];
}

let lastIdentity = null;

function renderIdentity() {
  const photo = getPhoto();
  const av = charOf(getAvatar());
  const sig = (photo ? 'photo' : 'char') + ':' + av.id;
  if (sig === lastIdentity) return;
  lastIdentity = sig;

  /* A picture is painted from a real <img> element rather than interpolated
     into markup: it is the only user content that reaches this DOM, and an
     element never has to be escaped. */
  const paintFace = el => {
    el.classList.toggle('has-photo', !!photo);
    if (!photo) { el.innerHTML = av.svg; return; }
    const img = document.createElement('img');
    img.src = photo;
    img.alt = '';
    el.replaceChildren(img);
  };

  /* Header: the person's own face when they have one, the companion otherwise.
     The companion is not lost by this — it greets from every page it lives on
     (the Today hero, Focus, the insights). */
  document.querySelectorAll('.header-avatar').forEach(paintFace);

  const big = $('#avatarBig');
  if (big) {
    if (photo) paintFace(big); else big.innerHTML = PHOTO_PLACEHOLDER;
    big.classList.toggle('has-photo', !!photo);
    big.classList.toggle('empty', !photo);
    big.setAttribute('aria-label', photo ? 'تغییر عکس پروفایل' : 'افزودن عکس پروفایل');
  }
  const rm = $('#photoRemove');
  if (rm) rm.hidden = !photo;

  /* The character card answers to the character alone. */
  const info = CHAR_INFO[av.id] || CHAR_INFO.qorqori;
  const ct = $('#charThumb');
  if (ct) ct.innerHTML = info.mark;
  const idName = $('#charName'); if (idName) idName.textContent = info.name;
  const idSub = $('#charSub'); if (idSub) idSub.textContent = info.sub;
  const idQuote = $('#charQuote');
  if (idQuote) idQuote.textContent = `«${randomCharQuote(av.id)}»`;
}

export function renderProfile() {
  renderIdentity();
  const name = $('#profileName'); if (name) name.textContent = state.userName || 'بدون اسم';
  const editNameBtn = $('#profileEditName');
  if (editNameBtn) editNameBtn.textContent = state.userName ? 'تغییر اسم' : 'اسم بذار';

  let firstSeen = readString(SEEN_KEY, '');
  if (!firstSeen) { firstSeen = dayKey(new Date()); safeSet(SEEN_KEY, firstSeen); }
  const sub = $('#profileSub');
  if (sub) {
    const d = new Date(firstSeen + 'T00:00:00');
    sub.textContent = 'عضو دفترچه از ' + d.toLocaleDateString('fa-IR', { month: 'long', year: 'numeric' });
  }

  const rankEl = $('#profileStatRank');
  const doneEl = $('#profileStatDone');
  const focusEl = $('#profileStatFocus');
  if (rankEl || doneEl || focusEl) {
    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    const doneCount = tasks.filter(t => t && !t.deletedAt && t.done).length;
    const focusMin = getHistory().reduce((sum, s) => sum + (Number(s?.actualDurationMin) || 0), 0);
    if (rankEl) {
      try {
        const totals = collectTotals();
        rankEl.textContent = rankOf(scoreOf(totals)).name;
      } catch {
        rankEl.textContent = 'تازه‌کار';
      }
    }
    if (doneEl) doneEl.textContent = faNum(doneCount);
    if (focusEl) focusEl.textContent = faNum(focusMin);
  }

  /* The shelf. The six badges this page used to paint itself are gone: they now
     live in the catalogue (js/achievements.js) as the first rungs of real
     ladders, and js/achievementsview.js paints the card, the page and the
     celebration from one evaluation. Called here because this page is where the
     reader looks at it, and because it is cheap: the evaluation is guarded by a
     fingerprint, so a re-render costs a string compare. */
  refreshAchievements();

  /* The settings this page used to end with are not rendered here any more:
     they live on their own page now (js/settings.js), and this one only offers
     the door — so a theme flip or a rename has nothing left to repaint here. */
}

export function initProfile() {
  document.querySelectorAll('.header-avatar').forEach(ha => {
    ha.onclick = () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'profile' }));
  });

  $('#openStatsBtn')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'stats' })));

  /* Same door, other room: Settings is a page the bottom bar does not reach, so
     it is entered from here and left with the shell's own back control. */
  $('#openSettingsBtn')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('navigate', { detail: 'settings' })));

  /* ═══ Profile photo ═══
     The circle opens the file picker; the input itself stays hidden and out of
     the tab order, so the control is met once and as a button. */
  const big = $('#avatarBig');
  const photoInput = $('#photoInput');
  const hint = $('#photoHint');
  let hintTimer = null;

  const say = msg => {
    if (!hint) return;
    hint.textContent = msg;
    hint.hidden = !msg;
    clearTimeout(hintTimer);
    if (msg) hintTimer = setTimeout(() => { hint.hidden = true; }, 4000);
  };

  if (big && photoInput) big.onclick = () => photoInput.click();
  photoInput?.addEventListener('change', async () => {
    const file = photoInput.files && photoInput.files[0];
    // Reset so picking the same file twice still fires a change
    photoInput.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) { say('این فایل عکسی نیست.'); return; }
    if (file.size > PHOTO_MAX_BYTES) { say('این عکس خیلی حجیمه؛ یه عکس کوچیک‌تر انتخاب کن.'); return; }
    try {
      const saved = setPhoto(await photoFromFile(file));
      say(saved ? '' : 'عکس ذخیره نشد — حافظهٔ مرورگر پر است.');
    } catch {
      say('این عکس خونده نشد؛ یه عکس دیگه امتحان کن.');
    }
  });
  $('#photoRemove')?.addEventListener('click', () => {
    const previous = photoCache;
    setPhoto(''); say('');
    if (previous) showNotice('عکس پروفایل حذف شد.', {
      actionLabel: 'برگردون',
      onAction: () => { setPhoto(previous); say(''); },
    });
  });

  /* ═══ Qorqori quote cycling ═══ */
  $('#charQuote')?.addEventListener('click', e => {
    e.stopPropagation();
    const q = $('#charQuote');
    if (!q) return;
    let next = randomCharQuote('qorqori');
    if (q.textContent === `«${next}»`) next = randomCharQuote('qorqori');
    q.textContent = `«${next}»`;
  });
  $('#profileEditName')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('edit-name')));
}
