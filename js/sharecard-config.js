/* ═══ Share card studio configuration, presets & palette resolver ═══
   Single source of truth for templates, aspect ratios, backdrops, paper modes,
   section toggles, accents, hero metric options, secondary metrics, and safe
   backward-compatible reading from localStorage (js/store.js). */
import { $ } from './utils.js';
import { loadCardStyle } from './store.js';
import { THEMES as APP_THEMES } from './constants.js';
import { parseColor, cssColor, luminance, flatten, alpha, readable, mixColor } from './sharecard-canvas.js';

const THEMES = [
  { key: 'app', label: 'هماهنگ با اپ', palette: '', group: 'core' },
  ...APP_THEMES.filter(t => !t.hidden).map(t => ({
    key: t.key,
    label: t.label,
    palette: t.palette,
    mode: t.mode,
    group: t.family === 'world' ? 'world' : 'core',
  })),
];

const paletteKey = theme => (THEMES.find(t => t.key === theme) || {}).palette || '';

const ACCENTS = [
  { key: 'auto', label: 'خودکار', tint: null },
  { key: 'sky', label: 'آسمانی', tint: { light: '#2563eb', dark: '#7cb4ff' } },
  { key: 'leaf', label: 'سبز', tint: { light: '#2b7a4b', dark: '#80d39b' } },
  { key: 'sun', label: 'کهربایی', tint: { light: '#c2551a', dark: '#ffb074' } },
  { key: 'rose', label: 'رز', tint: { light: '#be3455', dark: '#ff8fab' } },
  { key: 'violet', label: 'یاسی', tint: { light: '#6d28d9', dark: '#b794f4' } },
];

const TEMPLATES = [
  { key: 'editorial', label: 'مجله‌ای', desc: 'چیدمان تمیز و مدرن' },
  { key: 'poster', label: 'پوستر', desc: 'عدد درشت و مینیمال' },
  { key: 'analytics', label: 'داده‌محور', desc: 'نمودار و آمار کامل' },
  { key: 'companion', label: 'قوقوری', desc: 'گرم و دوستانه' },
];

const ASPECTS = [
  { key: '4:5', label: 'پرتره ۴:۵', short: '۴:۵', size: '1080 × 1350' },
  { key: '1:1', label: 'مربعی ۱:۱', short: '۱:۱', size: '1080 × 1080' },
  { key: '9:16', label: 'استوری ۹:۱۶', short: '۹:۱۶', size: '1080 × 1920' },
];

const BACKDROPS = [
  { key: 'glow', label: 'هالهٔ نرم' },
  { key: 'plain', label: 'ساده' },
  { key: 'dots', label: 'نقطه‌ای' },
  { key: 'bold', label: 'پوستر پررنگ' },
];

const PAPER_MODES = [
  { key: 'app', label: 'هم‌رنگ اپ' },
  { key: 'light', label: 'روشن' },
  { key: 'dark', label: 'تیره' },
];

/* Legacy alias map so saved styles from older builds migrate gracefully. */
const LEGACY_LAYOUT_MAP = {
  classic: { template: 'editorial', aspect: '1:1' },
  hero: { template: 'poster', aspect: '1:1' },
  dense: { template: 'analytics', aspect: '9:16' },
};

const METRICS = [
  { key: 'done', icon: 'check', label: 'کار انجام‌شده', short: 'کار', value: m => m.headline?.done || 0 },
  { key: 'streak', icon: 'flame', label: 'روز پیاپی', short: 'پیاپی', value: m => m.headline?.streak || 0 },
  { key: 'active', icon: 'grid', label: 'روز فعال', short: 'روز فعال', value: m => m.headline?.activeDays || 0 },
  { key: 'focus', icon: 'clock', label: 'دقیقه تمرکز', short: 'تمرکز', value: m => m.headline?.focusMinutes || 0 },
  { key: 'read', icon: 'book', label: 'دقیقه مطالعه', short: 'مطالعه', value: m => m.reading?.minutes || 0 },
  { key: 'pages', icon: 'book', label: 'صفحه خوانده‌شده', short: 'صفحه', value: m => m.reading?.pages || 0 },
  { key: 'rate', icon: 'target', label: 'نرخ تکمیل', short: 'تکمیل', value: m => m.headline?.rate || 0, suffix: '٪' },
  { key: 'cats', icon: 'bars', label: 'دستهٔ فعال', short: 'دسته', value: m => (m.cats || []).length },
];

const HERO_OPTIONS = [
  { key: 'auto', label: 'پیشنهاد هوشمند' },
  { key: 'done', label: 'کار انجام‌شده' },
  { key: 'focus', label: 'دقیقه تمرکز' },
  { key: 'read', label: 'دقیقه مطالعه' },
  { key: 'streak', label: 'روز پیاپی' },
  { key: 'active', label: 'روز فعال' },
  { key: 'rate', label: 'نرخ تکمیل' },
];

const SECTIONS = [
  { key: 'identity', label: 'نام و تصویر پروفایل', group: 'signature', desc: 'برای انتشار عمومی می‌تونی مخفی کنی' },
  { key: 'dates', label: 'تاریخ شمسی بازه', group: 'signature' },
  { key: 'brand', label: 'نشان دفتَرچه', group: 'signature' },
  { key: 'closing', label: 'جملهٔ پایانی', group: 'signature' },
  { key: 'delta', label: 'مقایسه با بازهٔ قبل', group: 'content' },
  { key: 'chart', label: 'نمودار روند بازه', group: 'content' },
  { key: 'cats', label: 'دسته‌های پرتکرار', group: 'content' },
  { key: 'mascot', label: 'شخصیت قوقوری', group: 'content' },
];

const DEFAULT_SECTIONS = {
  identity: true,
  dates: true,
  brand: true,
  closing: true,
  delta: true,
  chart: true,
  cats: true,
  mascot: true,
};

const MAX_METRICS = 3;
const MAX_CLOSING_LEN = 90;

const DEFAULT_STYLE = {
  theme: 'app',
  template: 'editorial',
  aspect: '4:5',
  backdrop: 'glow',
  paperMode: 'app',
  accent: 'auto',
  heroMetric: 'auto',
  metrics: ['streak', 'active', 'focus'],
  sections: { ...DEFAULT_SECTIONS },
  customClosing: '',
};

const metricByKey = key => METRICS.find(m => m.key === key);
const aspectByKey = key => ASPECTS.find(a => a.key === key) || ASPECTS[0];
const templateByKey = key => TEMPLATES.find(t => t.key === key) || TEMPLATES[0];

function readStyle() {
  const saved = loadCardStyle() || {};
  const legacy = LEGACY_LAYOUT_MAP[saved.layout] || null;
  const themeValid = THEMES.some(t => t.key === saved.theme);
  const template = TEMPLATES.some(t => t.key === saved.template)
    ? saved.template
    : (legacy ? legacy.template : DEFAULT_STYLE.template);
  const aspect = ASPECTS.some(a => a.key === saved.aspect)
    ? saved.aspect
    : (legacy ? legacy.aspect : DEFAULT_STYLE.aspect);
  const backdrop = BACKDROPS.some(b => b.key === saved.backdrop) ? saved.backdrop : DEFAULT_STYLE.backdrop;
  const paperMode = PAPER_MODES.some(p => p.key === saved.paperMode) ? saved.paperMode : DEFAULT_STYLE.paperMode;
  const accent = ACCENTS.some(a => a.key === saved.accent) ? saved.accent : DEFAULT_STYLE.accent;
  const heroMetric = HERO_OPTIONS.some(h => h.key === saved.heroMetric) ? saved.heroMetric : DEFAULT_STYLE.heroMetric;
  const metrics = Array.isArray(saved.metrics)
    ? saved.metrics.filter(k => metricByKey(k)).slice(0, MAX_METRICS)
    : null;
  const sections = { ...DEFAULT_SECTIONS };
  if (saved.sections && typeof saved.sections === 'object') {
    SECTIONS.forEach(s => {
      if (typeof saved.sections[s.key] === 'boolean') sections[s.key] = saved.sections[s.key];
    });
  }
  const customClosing = typeof saved.customClosing === 'string'
    ? saved.customClosing.trim().slice(0, MAX_CLOSING_LEN)
    : '';
  return {
    theme: themeValid ? saved.theme : DEFAULT_STYLE.theme,
    template,
    aspect,
    backdrop,
    paperMode,
    accent,
    heroMetric,
    metrics: metrics && metrics.length ? metrics : [...DEFAULT_STYLE.metrics],
    sections,
    customClosing,
  };
}

const tok = (name, fallback) => {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  } catch { return fallback; }
};

const appPalette = () => ({
  bg: tok('--color-bg', '#f4f6fa'),
  surface: tok('--color-surface', '#ffffff'),
  text: tok('--color-text-primary', '#162032'),
  muted: tok('--color-text-muted', '#64748b'),
  accent: tok('--color-accent', '#2563eb'),
  accentSoft: tok('--accent-soft', 'rgba(37,99,235,.12)'),
  border: tok('--color-border-strong', 'rgba(15,23,42,.16)'),
  grid: tok('--color-border', 'rgba(15,23,42,.08)'),
});

function palette(paperMode = 'app') {
  const panel = $('.share-panel');
  const cs = panel ? getComputedStyle(panel) : null;
  const read = (name, fallback) => (cs ? cs.getPropertyValue(name).trim() : '') || fallback;
  const app = appPalette();
  let raw = {
    bg: read('--card-bg', app.bg),
    surface: read('--card-surface', app.surface),
    text: read('--card-text', app.text),
    muted: read('--card-muted', app.muted),
    accent: read('--card-accent', app.accent),
    accentSoft: read('--card-accent-soft', app.accentSoft),
    border: read('--card-border', app.border),
    grid: read('--card-grid', app.grid),
  };

  const basePaper = parseColor(raw.surface) || [255, 255, 255, 1];
  const baseDark = luminance(basePaper) < 0.32;
  const wantDark = paperMode === 'dark' ? true : (paperMode === 'light' ? false : baseDark);

  /* Independent light/dark card paper override keeps the chosen accent hue. */
  if (wantDark !== baseDark) {
    const accRgb = parseColor(raw.accent) || [37, 99, 235, 1];
    if (wantDark) {
      raw = {
        ...raw,
        bg: cssColor(mixColor([11, 15, 23, 1], accRgb, 0.08)),
        surface: cssColor(mixColor([19, 25, 36, 1], accRgb, 0.05)),
        text: '#f1f5f9',
        muted: '#94a3b8',
        accentSoft: cssColor(alpha(accRgb, 0.22)),
        border: 'rgba(241,245,249,.16)',
        grid: 'rgba(241,245,249,.09)',
      };
    } else {
      raw = {
        ...raw,
        bg: cssColor(mixColor([244, 246, 250, 1], accRgb, 0.06)),
        surface: '#ffffff',
        text: '#111827',
        muted: '#64748b',
        accentSoft: cssColor(alpha(accRgb, 0.12)),
        border: 'rgba(17,24,39,.13)',
        grid: 'rgba(17,24,39,.07)',
      };
    }
  }

  const paper = parseColor(raw.surface) || [255, 255, 255, 1];
  const softFill = flatten(raw.accentSoft, raw.surface);
  return {
    ...raw,
    text: readable(raw.text, raw.surface, 7, wantDark ? '#f8fafc' : '#111827'),
    soft: readable(raw.muted, raw.surface, 3.6, wantDark ? '#94a3b8' : '#64748b'),
    softFill,
    onSoft: readable(raw.accent, softFill, 4.2, raw.text),
    dark: luminance(paper) < 0.32,
  };
}

function accentFor(c, key) {
  const a = ACCENTS.find(x => x.key === key);
  if (!a || !a.tint) return c;
  const accent = c.dark ? a.tint.dark : a.tint.light;
  const accentSoft = cssColor(alpha(parseColor(accent) || [0, 0, 0, 1], c.dark ? 0.22 : 0.12));
  const softFill = flatten(accentSoft, c.surface);
  return {
    ...c,
    accent,
    accentSoft,
    softFill,
    onSoft: readable(accent, softFill, 4.2, c.text),
  };
}

/* On the "bold" poster backdrop, ink is computed against the deep accent stage
   so contrast stays crisp regardless of palette. */
function boldColors(c) {
  const accRgb = parseColor(c.accent) || [37, 99, 235, 1];
  const bgA = cssColor(mixColor(accRgb, [10, 14, 24, 1], c.dark ? 0.58 : 0.22));
  const bgB = cssColor(mixColor(accRgb, [10, 14, 24, 1], c.dark ? 0.78 : 0.48));
  const surface = bgA;
  const text = readable('#ffffff', surface, 7, '#ffffff');
  const soft = cssColor(alpha([255, 255, 255, 1], 0.76));
  const tile = cssColor(alpha([255, 255, 255, 1], 0.12));
  const border = cssColor(alpha([255, 255, 255, 1], 0.22));
  const grid = cssColor(alpha([255, 255, 255, 1], 0.14));
  const softFill = cssColor(alpha([255, 255, 255, 1], 0.18));
  return {
    ...c,
    bg: bgB,
    bgGradEnd: bgB,
    surface,
    tile,
    text,
    soft,
    accent: '#ffffff',
    accentRaw: c.accent,
    accentSoft: tile,
    softFill,
    onSoft: '#ffffff',
    border,
    grid,
    dark: true,
    isBold: true,
  };
}

export {
  THEMES, ACCENTS, TEMPLATES, ASPECTS, BACKDROPS, PAPER_MODES,
  METRICS, HERO_OPTIONS, SECTIONS, DEFAULT_SECTIONS,
  MAX_METRICS, MAX_CLOSING_LEN, DEFAULT_STYLE,
  metricByKey, aspectByKey, templateByKey,
  readStyle, paletteKey, palette, accentFor, boldColors,
};
