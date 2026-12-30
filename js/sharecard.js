/* ═══ Share card — dialog, picker and delivery ═══
   The sheet that shows the picture: choosing a template, repainting the preview
   in place, and handing the PNG to the share sheet or a download. The drawing
   itself is js/sharecard-paint.js; the lists and palette js/sharecard-config.js;
   the sheet markup js/sharecard-markup.js. */
import { state } from './state.js';
import { $, faDigits, dayKey } from './utils.js';
import { computeStats, currentRangeKey } from './stats.js';
import { saveCardStyle } from './store.js';
import { currentMode } from './theme.js';
import { isNative, saveAndShareBlob } from './native.js';
import { pickerRow, toggleRow } from './chipgroup.js';
import { SHARE_HTML } from './sharecard-markup.js';
import { ensurePageCss } from './lazyload.js';
import { THEMES, ACCENTS, LAYOUTS, METRICS, MAX_METRICS, DEFAULT_STYLE, metricByKey, readStyle, paletteKey, palette, accentFor } from './sharecard-config.js';
import { fontsReady, paintCard, paintBirthdayCard } from './sharecard-paint.js';


let styleState = { ...DEFAULT_STYLE, metrics: [...DEFAULT_STYLE.metrics] };
let sheetMode = 'stats';

/* ═══ Preview and delivery ═══ */

let previewUrl = '';
let cardBlob = null;

const fileName = () => sheetMode === 'birthday'
  ? `daftarche-birthday-${dayKey(new Date())}.png`
  : `daftarche-${dayKey(new Date())}.png`;

const shareTitle = () => sheetMode === 'birthday'
  ? 'کارت تولد من در دفتَرچه'
  : 'آمار من در دفتَرچه';
const fileFor = blob => new File([blob], fileName(), { type: 'image/png' });

function releasePreview() {
  const img = $('#shareImg');
  if (img) { img.removeAttribute('src'); img.hidden = true; }
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
}

function canShareFiles(blob) {
  if (isNative()) return true;
  if (!navigator.canShare) return false;
  try { return navigator.canShare({ files: [fileFor(blob)] }); }
  catch { return false; }
}

function downloadCard() {
  if (!cardBlob) return;
  saveAndShareBlob(cardBlob, fileName(), { title: shareTitle() });
}

async function shareCard() {
  if (!cardBlob) return;
  if (isNative()) {
    saveAndShareBlob(cardBlob, fileName(), { title: shareTitle() });
    return;
  }
  try {
    await navigator.share({ files: [fileFor(cardBlob)], title: shareTitle() });
  } catch (e) {
    /* A cancelled share is not a failure; anything else falls back to the file
       the reader can still keep. */
    if (!e || e.name !== 'AbortError') downloadCard();
  }
}

/* ── The picker ──
   The rows are the shared picker (js/chipgroup.js), filled with the same lists
   the painter reads — so a template cannot exist in the dialog and be missing
   from the card. What belongs to the card is what a choice *means*: the panel
   wears the chosen palette (which is also where the canvas reads its colours
   from), the accent chip wears the hue it would print with, and every choice
   repaints the preview in place. */

let themeRow = { mark() {}, setMode() {} };
let layoutRow = { mark() {} };
let accentRow = { mark() {} };
let metricRow = { mark() {} };

/* The accent chips show the hue itself. «خودکار» shows the colour the card is
   wearing right now, so it has to be re-painted whenever the palette changes —
   which is why it is refreshed from markPicker rather than built once. */
const accentChipPaint = (key, hex) => {
  const dot = $(`#shareAccentChips [data-key="${key}"] .pick-dot`);
  if (dot) {
    dot.style.background = hex;
    dot.style.boxShadow = `inset 0 0 0 3px ${hex}`;
  }
};

function markPicker() {
  /* The palette row shows the half the app is in, so it is told which half that
     is before it is marked — otherwise the chosen chip could be a hidden one. */
  themeRow.setMode(currentMode());
  themeRow.mark(styleState.theme);
  layoutRow.mark(styleState.layout);
  accentRow.mark(styleState.accent);
  metricRow.mark(styleState.metrics);

  /* How full the numbers row is, said in the row's own label: the third pick
     fills it, and a fourth swaps with the oldest rather than being refused —
     so the count is the cheapest way to tell the reader where they stand
     without a disabled chip or an error message. Each chip carries its place
     (۱، ۲، ۳) at the same time, which is what the card will print. */
  const count = $('#shareMetricsCount');
  if (count) count.textContent = `${faDigits(styleState.metrics.length)} از ${faDigits(MAX_METRICS)}`;

  const panel = $('.share-panel');
  if (!panel) return;
  const pal = paletteKey(styleState.theme);
  /* «برنامه» has no palette of its own, so the attribute is taken off rather
     than set to a name nothing defines; palette() then falls back to the
     interface's own tokens, which is exactly what the template asks for. */
  if (pal) panel.dataset.palette = pal;
  else delete panel.dataset.palette;
  panel.dataset.cardLayout = styleState.layout;

  /* Read after the attribute is written, so the dot shows the palette the card
     is about to be painted with rather than the one it had. */
  const live = accentFor(palette(), 'auto');
  ACCENTS.forEach(a => accentChipPaint(a.key, a.tint ? (live.dark ? a.tint.dark : a.tint.light) : live.accent));
}

function save() {
  saveCardStyle({
    theme: styleState.theme,
    layout: styleState.layout,
    accent: styleState.accent,
    metrics: [...styleState.metrics],
  });
}

function pick(group, key) {
  const lists = {
    theme: THEMES,
    layout: LAYOUTS,
    accent: ACCENTS,
  };
  const field = group;
  const list = lists[group];
  if (!list || !key || !list.some(t => t.key === key) || styleState[field] === key) return;
  styleState = { ...styleState, [field]: key };
  save();
  /* Marked before the paint: the palette is read off the panel, so the new chip
     has to be the marked one by the time the canvas asks for it. */
  markPicker();
  renderCard();
}

/* The metrics row is a queue rather than a radio group: a fourth pick takes the
   place of the oldest one instead of being refused, so the row never becomes a
   dead end the reader has to undo their way out of. */
function toggleMetric(key) {
  if (!metricByKey(key)) return;
  const on = styleState.metrics.includes(key);
  const next = on
    ? styleState.metrics.filter(k => k !== key)
    : [...styleState.metrics, key].slice(-MAX_METRICS);
  if (!next.length) return;   // a card with no numbers at all is not a choice
  styleState = { ...styleState, metrics: next };
  save();
  markPicker();
  renderCard();
}

/* ── The preview ──
   One paint at a time: a reader can tap three chips faster than a canvas can be
   drawn, so every call takes a ticket and only the newest one may reach the
   preview. A slower paint that lands late — or after the dialog was closed — is
   dropped. */
let renderToken = 0;

async function renderCard() {
  const img = $('#shareImg');
  const spinner = $('#shareSpinner');
  const note = $('#shareNote');
  const go = $('#shareGo');
  const panel = $('.share-panel');
  const token = ++renderToken;

  panel?.classList.add('is-busy');
  /* The spinner belongs to a first paint. Once a card is on screen the preview
     dims instead — a ring turning over a dimmed card would be two loading
     signals for one wait. */
  if (spinner && !img?.src) spinner.hidden = false;
  cardBlob = null;

  try {
    await fontsReady();
    const canvas = sheetMode === 'birthday'
      ? paintBirthdayCard(styleState)
      : await paintCard(computeStats(currentRangeKey()), styleState);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('card not painted');
    if (token !== renderToken) return;   // a newer choice is already being painted
    const url = URL.createObjectURL(blob);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = url;
    cardBlob = blob;
    if (img) {
      img.src = url;
      img.hidden = false;
      /* The new card rises into place: a layout change is a different picture,
         and letting it appear under the old one's size makes the swap read as a
         change rather than a glitch. */
      img.classList.remove('is-new');
      void img.offsetWidth;
      img.classList.add('is-new');
    }
  } catch (e) {
    if (token === renderToken && note) note.textContent = 'این کارت ساخته نشد؛ یه بار دیگه امتحان کن.';
  } finally {
    if (token === renderToken) {
      if (spinner) spinner.hidden = true;
      panel?.classList.remove('is-busy');
    }
  }

  if (!cardBlob || token !== renderToken) return;
  /* The delivery offered is the one the browser actually supports, not a guess
     from the platform string. */
  const canShare = canShareFiles(cardBlob);
  if (go) go.hidden = !canShare;
  if (note) {
    note.textContent = canShare
      ? ''
      : 'اگه اشتراک‌گذاری در دسترس نبود، عکس رو ذخیره کن — یا روی گوشی نگهش دار.';
  }
}

let cardInitialized = false;

/* The dialog serves two cards. Only the birthday one has no layouts and no
   choice of numbers — its blocks are the day's, not a window's — so those rows
   are taken out rather than shown dead. */
function setSheetMode(mode) {
  sheetMode = mode;
  const sheet = $('#shareSheet');
  if (!sheet) return;
  sheet.dataset.kind = mode;
  const title = $('#shareTitle');
  if (title) title.textContent = mode === 'birthday' ? 'کارت تولد' : 'کارت آمار';
  const img = $('#shareImg');
  if (img) img.alt = mode === 'birthday' ? 'کارت تولد دفتَرچه' : 'کارت آمار دفتَرچه';
  ['#shareLayoutChips', '#shareMetricsChips'].forEach(sel => {
    const field = $(sel)?.closest('.pick-field');
    if (field) field.hidden = mode === 'birthday';
  });
}

export async function openShareCard() {
  await ensurePageCss('stats');
  const sheet = $('#shareSheet');
  if (!sheet) return;
  const note = $('#shareNote');
  const go = $('#shareGo');
  setSheetMode('stats');

  /* The stored template is read on every open, and the chips are marked before
     the first paint: the palette is read off the panel. */
  styleState = readStyle();
  markPicker();
  releasePreview();
  cardBlob = null;
  if (note) note.textContent = '';
  if (go) go.hidden = true;
  sheet.hidden = false;
  await renderCard();
}

/* Opened from the birthday world card, which only exists on the day itself. The
   template is the one the stats card already uses, so the card a reader shares
   looks like the card they made. */
export async function openBirthdayShare() {
  await ensurePageCss('stats');
  const sheet = $('#shareSheet');
  if (!sheet) return;
  const note = $('#shareNote');
  const go = $('#shareGo');
  setSheetMode('birthday');

  styleState = readStyle();
  markPicker();
  releasePreview();
  cardBlob = null;
  if (note) note.textContent = '';
  if (go) go.hidden = true;
  sheet.hidden = false;
  await renderCard();
}

export function initShareCard() {
  if (cardInitialized) return;
  /* The sheet's markup is not in index.html; it arrives with this module. */
  if (!$('#shareSheet')) document.body.insertAdjacentHTML('beforeend', SHARE_HTML);
  const sheet = $('#shareSheet');
  if (!sheet) return;
  cardInitialized = true;
  /* The groups are the card's own, not the settings picker's, so a selector can
     never reach across the rows that both choose a colour. */
  themeRow = pickerRow($('#shareThemeChips'), THEMES, { group: 'card-theme', onPick: k => pick('theme', k) });
  layoutRow = pickerRow($('#shareLayoutChips'), LAYOUTS, { group: 'card-layout', onPick: k => pick('layout', k) });
  accentRow = pickerRow($('#shareAccentChips'), ACCENTS, { group: 'card-accent', onPick: k => pick('accent', k) });
  metricRow = toggleRow($('#shareMetricsChips'), METRICS, { group: 'card-metrics', onToggle: toggleMetric });
  styleState = readStyle();
  markPicker();

  const close = () => {
    sheet.hidden = true;
    setSheetMode('stats');
    releasePreview();
    cardBlob = null;
    /* A paint that lands after the dialog closed must not touch the preview. */
    renderToken++;
  };
  /* The stats page's share button is wired by js/app.js, which loads this module. */
  $('#shareClose')?.addEventListener('click', close);
  /* Clicking the scrim — and only the scrim — closes, the way every other
     overlay in the app behaves. */
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  /* The overlay owns its own Escape, the way the character picker does: the
     global handler in app.js only knows the overlays it was born with. */
  sheet.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  $('#shareGo')?.addEventListener('click', shareCard);
  $('#shareDownload')?.addEventListener('click', downloadCard);
}
