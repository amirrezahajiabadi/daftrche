/* ═══ Share card templates and palette ═══
   The lists the card and its picker share (themes, accents, layouts, numbers),
   the stored style's safe reader, and the palette resolution that reads colours
   from the interface's own tokens. */
import { $ } from './utils.js';
import { loadCardStyle } from './store.js';
import { THEMES as APP_THEMES, themesOfMode } from './constants.js';
import { currentMode } from './theme.js';
import { parseColor, cssColor, luminance, flatten, alpha, readable } from './sharecard-canvas.js';

/* ── The templates ──
   A card is a palette, an accent and a stack of layouts; all three are the
   reader's to choose and all three are stored in one object.

   The palette is a named one, «برنامه» being the template every card used to
   have: it is not a palette of its own but a pointer at the interface's own
   tokens, so a card made at night still comes out dark. The other three are
   written once, in css/base.css, next to the interface's own themes — the two
   are cut from the same values, so a card can never drift from the app it came
   from. A chip that wears a palette (data-palette in the picker) shows it in its
   dot, and one set of names covers the canvas, the panel and the picker. */

/* «برنامه» — follow whatever theme is on screen — plus the palettes of the half
   the app is currently in. Nine themes do not mean nine chips: a card is made
   while looking at the app, so the colours offered are the ones the app is
   wearing. The chips of the other half are built too and hidden by CSS (they
   carry data-mode), which is what lets the row follow the app's theme without
   being rebuilt. */
const THEMES = [
  { key: 'app', label: 'برنامه', palette: '' },
  ...APP_THEMES.map(t => ({ key: t.key, label: t.label, palette: t.palette, mode: t.mode })),
];

/* The keys a card may wear right now. A template saved while the app was in the
   other half is not among them, so it is not offered — and readStyle falls back
   to «برنامه» rather than marking a chip nobody can see. */
const cardThemeKeys = () => ['app', ...themesOfMode(currentMode()).map(t => t.key)];

const paletteKey = theme => (THEMES.find(t => t.key === theme) || {}).palette || '';

/* An accent is a pair: the same hue drawn for a light card and for a dark one.
   Which of the two gets used is not a setting — it is decided by the card's own
   paper at paint time, so «شب» never wears a shade that was mixed for «کاغذ». */
const ACCENTS = [
  { key: 'auto', label: 'خودکار', tint: null },
  { key: 'sun', label: 'آفتاب', tint: { light: '#c2551a', dark: '#ffa870' } },
  { key: 'leaf', label: 'برگ', tint: { light: '#37704a', dark: '#93c980' } },
  { key: 'sky', label: 'آسمون', tint: { light: '#2a63a8', dark: '#82b4ee' } },
  { key: 'rose', label: 'گلاب', tint: { light: '#ab3d6c', dark: '#f09bbb' } },
];

const LAYOUTS = [
  { key: 'classic', label: 'کلاسیک' },
  { key: 'hero', label: 'شاخص' },
  { key: 'dense', label: 'فشرده' },
];

/* The numbers the reader may put beside the hero. The hero itself is chosen from
   the window — the biggest thing it can say — and the rest are picked here. */
const METRICS = [
  { key: 'done', icon: 'check', label: 'کار انجام‌شده', value: m => m.headline.done },
  { key: 'streak', icon: 'flame', label: 'روز پیاپی', value: m => m.headline.streak },
  { key: 'active', icon: 'grid', label: 'روز فعال', value: m => m.headline.activeDays },
  { key: 'focus', icon: 'clock', label: 'دقیقه تمرکز', value: m => m.headline.focusMinutes },
  { key: 'read', icon: 'book', label: 'دقیقه مطالعه', value: m => m.reading.minutes },
  { key: 'rate', icon: 'target', label: 'نرخ تکمیل', value: m => m.headline.rate || 0, suffix: '٪' },
  { key: 'cats', icon: 'bars', label: 'دستهٔ فعال', value: m => m.cats.length },
];

const MAX_METRICS = 3;

const DEFAULT_STYLE = {
  theme: 'app',
  layout: 'classic',
  accent: 'auto',
  metrics: ['done', 'streak', 'active'],
};

const metricByKey = key => METRICS.find(m => m.key === key);

/* Read once per open. A stored value that is not in the lists above — an old
   build's, or a hand-edited one — falls back to the default for that field
   alone, so one stale key cannot cost the reader the rest of their choices. */
function readStyle() {
  const saved = loadCardStyle() || {};
  const metrics = Array.isArray(saved.metrics)
    ? saved.metrics.filter(k => metricByKey(k)).slice(0, MAX_METRICS)
    : null;
  return {
    theme: cardThemeKeys().includes(saved.theme) ? saved.theme : DEFAULT_STYLE.theme,
    layout: LAYOUTS.some(l => l.key === saved.layout) ? saved.layout : DEFAULT_STYLE.layout,
    accent: ACCENTS.some(a => a.key === saved.accent) ? saved.accent : DEFAULT_STYLE.accent,
    metrics: metrics && metrics.length ? metrics : [...DEFAULT_STYLE.metrics],
  };
}

/* The interface's own tokens, so the card cannot drift from the app. */
const tok = (name, fallback) => {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  } catch { return fallback; }
};

const appPalette = () => ({
  bg: tok('--color-bg', '#f6efe3'),
  surface: tok('--color-surface', '#fffcf5'),
  text: tok('--color-text-primary', '#2e2921'),
  muted: tok('--color-text-muted', '#a79c8a'),
  accent: tok('--color-accent', '#f4703a'),
  accentSoft: tok('--accent-soft', 'rgba(244,112,58,.15)'),
  border: tok('--color-border-strong', 'rgba(80,60,30,.22)'),
  grid: tok('--color-border', 'rgba(80,60,30,.12)'),
});

/* One palette, whatever template is chosen: the --card-* layer when there is
   one, the interface's tokens when there is not. It is read off the panel, which
   markPicker stamps with the chosen template's palette — so the colours come from
   the same attribute that tells the dialog which template it is showing, and a
   chip can never be mistaken for a different row's.

   What comes out is not the raw palette but the palette *as the card will use
   it*: the ink tones already nudged past their contrast floors, and the tone to
   print on top of the accent. */
function palette() {
  const panel = $('.share-panel');
  const cs = panel ? getComputedStyle(panel) : null;
  const read = (name, fallback) => (cs ? cs.getPropertyValue(name).trim() : '') || fallback;
  const app = appPalette();
  const raw = {
    bg: read('--card-bg', app.bg),
    surface: read('--card-surface', app.surface),
    text: read('--card-text', app.text),
    muted: read('--card-muted', app.muted),
    accent: read('--card-accent', app.accent),
    accentSoft: read('--card-accent-soft', app.accentSoft),
    border: read('--card-border', app.border),
    grid: read('--card-grid', app.grid),
  };
  const paper = parseColor(raw.surface) || [255, 255, 255, 1];
  const softFill = flatten(raw.accentSoft, raw.surface);
  return {
    ...raw,
    text: readable(raw.text, raw.surface, 7, '#2e2921'),
    soft: readable(raw.muted, raw.surface, 3.4, '#a79c8a'),
    /* A label on a soft accent fill is the one place a palette's own accent can
       come up short: that fill is lighter than the paper it sits on, and the
       accent was chosen to glow against the paper, not against its own tint. It
       is nudged the same way every other label is — keeping the hue, losing a
       little light — rather than replaced with a colour nobody chose. */
    softFill,
    onSoft: readable(raw.accent, softFill, 4.2, raw.text),
    dark: luminance(paper) < 0.32,
  };
}

/* The chosen accent, worn on this paper: the light half of the pair on a light
   card, the dark half on a dark one, and the palette's own accent under
   «خودکار». */
function accentFor(c, key) {
  const a = ACCENTS.find(x => x.key === key);
  if (!a || !a.tint) return c;
  const accent = c.dark ? a.tint.dark : a.tint.light;
  const accentSoft = cssColor(alpha(parseColor(accent) || [0, 0, 0, 1], c.dark ? 0.22 : 0.13));
  const softFill = flatten(accentSoft, c.surface);
  return {
    ...c,
    accent,
    accentSoft,
    softFill,
    onSoft: readable(accent, softFill, 4.2, c.text),
  };
}


export { THEMES, ACCENTS, LAYOUTS, METRICS, MAX_METRICS, DEFAULT_STYLE, metricByKey, readStyle, paletteKey, palette, accentFor };
