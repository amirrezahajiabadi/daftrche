/* ═══ Share card studio — controller, live preview & delivery ═══ */
import { $, faNum, faDigits, dayKey, esc } from './utils.js';
import { RANGES, computeStats, currentRangeKey } from './stats.js';
import { saveCardStyle } from './store.js';
import { isNative, saveAndShareBlob } from './native.js';
import { SHARE_HTML } from './sharecard-markup.js';
import { ensurePageCss } from './lazyload.js';
import {
  THEMES, ACCENTS, TEMPLATES, ASPECTS, BACKDROPS, PAPER_MODES,
  METRICS, HERO_OPTIONS, SECTIONS, MAX_METRICS, MAX_CLOSING_LEN, DEFAULT_STYLE,
  metricByKey, aspectByKey, readStyle, paletteKey, palette, accentFor,
} from './sharecard-config.js';
import { fontsReady, paintCard, paintBirthdayCard } from './sharecard-paint.js';

let styleState = { ...DEFAULT_STYLE, metrics: [...DEFAULT_STYLE.metrics], sections: { ...DEFAULT_STYLE.sections } };
let sheetMode = 'stats';
let activeRangeKey = 'week';
let activeTab = 'design';
let lastModel = null;

let previewUrl = '';
let cardBlob = null;
let renderToken = 0;
let closingTimer = null;
let cardInitialized = false;

const fileName = () => sheetMode === 'birthday'
  ? `daftarche-birthday-${dayKey(new Date())}.png`
  : `daftarche-stats-${activeRangeKey}-${styleState.aspect.replace(':', 'x')}-${dayKey(new Date())}.png`;

const shareTitle = () => sheetMode === 'birthday' ? 'کارت تولد من در دفتَرچه' : 'آمار من در دفتَرچه';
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

async function copyCard() {
  if (!cardBlob) return;
  const note = $('#shareNote');
  const btn = $('#shareCopy');
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      throw new Error('clipboard unsupported');
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardBlob })]);
    if (btn) {
      const old = btn.textContent;
      btn.textContent = 'کپی شد!';
      btn.classList.add('is-copied');
      setTimeout(() => { btn.textContent = old; btn.classList.remove('is-copied'); }, 1800);
    }
    if (note) note.textContent = 'تصویر کارت در کلیپ‌بورد کپی شد.';
  } catch {
    if (note) note.textContent = 'مرورگر از کپی مستقیم عکس پشتیبانی نمی‌کند؛ از «ذخیرهٔ عکس» استفاده کن.';
  }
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
    if (!e || e.name !== 'AbortError') downloadCard();
  }
}

function save() {
  saveCardStyle({
    theme: styleState.theme,
    template: styleState.template,
    aspect: styleState.aspect,
    backdrop: styleState.backdrop,
    paperMode: styleState.paperMode,
    accent: styleState.accent,
    heroMetric: styleState.heroMetric,
    metrics: [...styleState.metrics],
    sections: { ...styleState.sections },
    customClosing: styleState.customClosing,
  });
}

function applyPanelPalette() {
  const panel = $('.share-panel');
  if (!panel) return;
  const pal = paletteKey(styleState.theme);
  if (pal) panel.dataset.palette = pal;
  else delete panel.dataset.palette;
  panel.dataset.cardAspect = styleState.aspect;
}

function buildStaticControls() {
  /* Range switcher */
  const rangeBar = $('#shareRangeBar');
  if (rangeBar) {
    rangeBar.innerHTML = RANGES.map(r =>
      `<button type="button" class="share-range-btn" data-range="${r.key}" role="radio" aria-checked="false">${esc(r.label)}</button>`
    ).join('');
    rangeBar.addEventListener('click', e => {
      const btn = e.target.closest('[data-range]');
      if (!btn || btn.dataset.range === activeRangeKey) return;
      activeRangeKey = btn.dataset.range;
      syncControls();
      renderCard();
    });
  }

  /* Aspect ratios */
  const aspectWrap = $('#shareAspectChips');
  if (aspectWrap) {
    aspectWrap.innerHTML = ASPECTS.map(a => `
      <button type="button" class="st-aspect-btn" data-aspect="${a.key}" role="radio" aria-checked="false">
        <span class="st-aspect-glyph is-${a.key.replace(':', '-')}" aria-hidden="true"></span>
        <span>${esc(a.short)}</span>
      </button>`).join('');
    aspectWrap.addEventListener('click', e => {
      const btn = e.target.closest('[data-aspect]');
      if (!btn || btn.dataset.aspect === styleState.aspect) return;
      styleState = { ...styleState, aspect: btn.dataset.aspect };
      save(); syncControls(); renderCard();
    });
  }

  /* Templates */
  const tplWrap = $('#shareTemplateChips');
  if (tplWrap) {
    tplWrap.innerHTML = TEMPLATES.map(t => `
      <button type="button" class="st-tpl-card" data-template="${t.key}" role="radio" aria-checked="false">
        <span class="st-tpl-wire is-${t.key}" aria-hidden="true"><i></i><i></i><i></i></span>
        <strong>${esc(t.label)}</strong>
        <small>${esc(t.desc)}</small>
      </button>`).join('');
    tplWrap.addEventListener('click', e => {
      const btn = e.target.closest('[data-template]');
      if (!btn || btn.dataset.template === styleState.template) return;
      styleState = { ...styleState, template: btn.dataset.template };
      save(); syncControls(); renderCard();
    });
  }

  /* Hero metric */
  const heroWrap = $('#shareHeroChips');
  if (heroWrap) {
    heroWrap.innerHTML = HERO_OPTIONS.map(h =>
      `<button type="button" class="st-chip" data-hero="${h.key}" role="radio" aria-checked="false">${esc(h.label)}</button>`
    ).join('');
    heroWrap.addEventListener('click', e => {
      const btn = e.target.closest('[data-hero]');
      if (!btn || btn.dataset.hero === styleState.heroMetric) return;
      styleState = { ...styleState, heroMetric: btn.dataset.hero };
      save(); syncControls(); renderCard();
    });
  }

  /* Secondary metrics (live value updated in syncMetrics) */
  const metricsWrap = $('#shareMetricsChips');
  if (metricsWrap) {
    metricsWrap.innerHTML = METRICS.map(m => `
      <button type="button" class="st-metric-tile" data-metric="${m.key}" role="checkbox" aria-checked="false">
        <span class="st-metric-label">${esc(m.label)}</span>
        <span class="st-metric-val" data-mval="${m.key}">۰</span>
      </button>`).join('');
    metricsWrap.addEventListener('click', e => {
      const btn = e.target.closest('[data-metric]');
      if (!btn) return;
      const key = btn.dataset.metric;
      if (!metricByKey(key)) return;
      const on = styleState.metrics.includes(key);
      const next = on
        ? styleState.metrics.filter(k => k !== key)
        : [...styleState.metrics, key].slice(-MAX_METRICS);
      if (!next.length) return;
      styleState = { ...styleState, metrics: next };
      save(); syncControls(); renderCard();
    });
  }

  /* Paper mode */
  const paperWrap = $('#sharePaperChips');
  if (paperWrap) {
    paperWrap.innerHTML = PAPER_MODES.map(p =>
      `<button type="button" class="st-seg-btn" data-paper="${p.key}" role="radio" aria-checked="false">${esc(p.label)}</button>`
    ).join('');
    paperWrap.addEventListener('click', e => {
      const btn = e.target.closest('[data-paper]');
      if (!btn || btn.dataset.paper === styleState.paperMode) return;
      styleState = { ...styleState, paperMode: btn.dataset.paper };
      save(); syncControls(); renderCard();
    });
  }

  /* Backdrop style */
  const bgWrap = $('#shareBackdropChips');
  if (bgWrap) {
    bgWrap.innerHTML = BACKDROPS.map(b =>
      `<button type="button" class="st-chip" data-backdrop="${b.key}" role="radio" aria-checked="false">${esc(b.label)}</button>`
    ).join('');
    bgWrap.addEventListener('click', e => {
      const btn = e.target.closest('[data-backdrop]');
      if (!btn || btn.dataset.backdrop === styleState.backdrop) return;
      styleState = { ...styleState, backdrop: btn.dataset.backdrop };
      save(); syncControls(); renderCard();
    });
  }

  /* Accents */
  const accWrap = $('#shareAccentChips');
  if (accWrap) {
    accWrap.innerHTML = ACCENTS.map(a => `
      <button type="button" class="st-accent-dot" data-accent="${a.key}" role="radio" aria-checked="false" aria-label="${esc(a.label)}" title="${esc(a.label)}">
        <i class="st-dot-fill"></i>
      </button>`).join('');
    accWrap.addEventListener('click', e => {
      const btn = e.target.closest('[data-accent]');
      if (!btn || btn.dataset.accent === styleState.accent) return;
      styleState = { ...styleState, accent: btn.dataset.accent };
      save(); syncControls(); renderCard();
    });
  }

  /* Theme swatches (grouped: Core + Worlds) */
  const renderSwatches = (el, list) => {
    if (!el) return;
    el.innerHTML = list.map(t => `
      <button type="button" class="st-swatch" data-theme-key="${t.key}" ${t.palette ? `data-palette="${t.palette}"` : ''} role="radio" aria-checked="false" title="${esc(t.label)}">
        <span class="st-swatch-chip" aria-hidden="true"></span>
        <span class="st-swatch-name">${esc(t.label)}</span>
      </button>`).join('');
    el.addEventListener('click', e => {
      const btn = e.target.closest('[data-theme-key]');
      if (!btn || btn.dataset.themeKey === styleState.theme) return;
      styleState = { ...styleState, theme: btn.dataset.themeKey };
      save(); syncControls(); renderCard();
    });
  };
  renderSwatches($('#shareCoreThemes'), THEMES.filter(t => t.group === 'core'));
  renderSwatches($('#shareWorldThemes'), THEMES.filter(t => t.group === 'world'));

  /* Section toggles */
  const renderToggles = (el, group) => {
    if (!el) return;
    el.innerHTML = SECTIONS.filter(s => s.group === group).map(s => `
      <label class="st-toggle-row">
        <span class="st-toggle-text">
          <strong>${esc(s.label)}</strong>
          ${s.desc ? `<small>${esc(s.desc)}</small>` : ''}
        </span>
        <input type="checkbox" class="st-switch" data-section="${s.key}">
      </label>`).join('');
    el.addEventListener('change', e => {
      const inp = e.target.closest('[data-section]');
      if (!inp) return;
      const key = inp.dataset.section;
      styleState = {
        ...styleState,
        sections: { ...styleState.sections, [key]: Boolean(inp.checked) },
      };
      save(); syncControls(); renderCard();
    });
  };
  renderToggles($('#shareContentToggles'), 'content');
  renderToggles($('#shareSignatureToggles'), 'signature');

  /* Custom closing note */
  const closingInput = $('#shareClosingInput');
  closingInput?.addEventListener('input', e => {
    const val = String(e.target.value || '').slice(0, MAX_CLOSING_LEN);
    styleState = { ...styleState, customClosing: val };
    const cnt = $('#shareClosingCount');
    if (cnt) cnt.textContent = `${faDigits(val.length)} / ${faDigits(MAX_CLOSING_LEN)}`;
    clearTimeout(closingTimer);
    closingTimer = setTimeout(() => { save(); renderCard(); }, 180);
  });

  /* Studio tabs */
  $('.share-tabs')?.addEventListener('click', e => {
    const btn = e.target.closest('.share-tab[data-stab]');
    if (!btn) return;
    switchTab(btn.dataset.stab);
  });
}

function switchTab(name) {
  activeTab = name;
  document.querySelectorAll('.share-tab[data-stab]').forEach(t => {
    const on = t.dataset.stab === name;
    t.classList.toggle('on', on);
    t.setAttribute('aria-selected', String(on));
  });
  document.querySelectorAll('.share-pane[data-spane]').forEach(p => {
    p.hidden = p.dataset.spane !== name;
  });
}

function syncControls() {
  applyPanelPalette();

  document.querySelectorAll('#shareRangeBar [data-range]').forEach(b => {
    const on = b.dataset.range === activeRangeKey;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });

  const dimsBadge = $('#shareDimsBadge');
  if (dimsBadge) dimsBadge.textContent = aspectByKey(styleState.aspect).size;

  document.querySelectorAll('#shareAspectChips [data-aspect]').forEach(b => {
    const on = b.dataset.aspect === styleState.aspect;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });

  document.querySelectorAll('#shareTemplateChips [data-template]').forEach(b => {
    const on = b.dataset.template === styleState.template;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });

  document.querySelectorAll('#shareHeroChips [data-hero]').forEach(b => {
    const on = b.dataset.hero === styleState.heroMetric;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });

  document.querySelectorAll('#shareMetricsChips [data-metric]').forEach(b => {
    const idx = styleState.metrics.indexOf(b.dataset.metric);
    const on = idx >= 0;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
    b.dataset.order = on ? faDigits(idx + 1) : '';
  });

  const mCount = $('#shareMetricsCount');
  if (mCount) mCount.textContent = `${faDigits(styleState.metrics.length)} از ${faDigits(MAX_METRICS)}`;

  /* Update live values inside secondary metric tiles */
  if (lastModel) {
    METRICS.forEach(m => {
      const el = $(`[data-mval="${m.key}"]`);
      if (el) el.textContent = faNum(m.value(lastModel)) + (m.suffix || '');
    });
  }

  document.querySelectorAll('#sharePaperChips [data-paper]').forEach(b => {
    const on = b.dataset.paper === styleState.paperMode;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });

  document.querySelectorAll('#shareBackdropChips [data-backdrop]').forEach(b => {
    const on = b.dataset.backdrop === styleState.backdrop;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });

  const live = accentFor(palette(styleState.paperMode), 'auto');
  document.querySelectorAll('#shareAccentChips [data-accent]').forEach(b => {
    const key = b.dataset.accent;
    const on = key === styleState.accent;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
    const def = ACCENTS.find(a => a.key === key);
    const dot = b.querySelector('.st-dot-fill');
    if (dot && def) {
      dot.style.background = def.tint ? (live.dark ? def.tint.dark : def.tint.light) : live.accent;
    }
  });

  document.querySelectorAll('[data-theme-key]').forEach(b => {
    const on = b.dataset.themeKey === styleState.theme;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  });

  document.querySelectorAll('[data-section]').forEach(inp => {
    inp.checked = styleState.sections?.[inp.dataset.section] !== false;
  });

  const closingField = $('#shareClosingField');
  if (closingField) closingField.hidden = styleState.sections?.closing === false;

  const closingInput = $('#shareClosingInput');
  if (closingInput && closingInput.value !== styleState.customClosing) {
    closingInput.value = styleState.customClosing || '';
  }
  const closingCount = $('#shareClosingCount');
  if (closingCount) closingCount.textContent = `${faDigits((styleState.customClosing || '').length)} / ${faDigits(MAX_CLOSING_LEN)}`;
}

async function renderCard() {
  const img = $('#shareImg');
  const spinner = $('#shareSpinner');
  const note = $('#shareNote');
  const go = $('#shareGo');
  const panel = $('.share-panel');
  const token = ++renderToken;

  panel?.classList.add('is-busy');
  if (spinner && !img?.src) spinner.hidden = false;
  cardBlob = null;

  try {
    await fontsReady();
    if (sheetMode === 'stats') {
      lastModel = computeStats(activeRangeKey);
      METRICS.forEach(m => {
        const el = $(`[data-mval="${m.key}"]`);
        if (el) el.textContent = faNum(m.value(lastModel)) + (m.suffix || '');
      });
    }
    const canvas = sheetMode === 'birthday'
      ? paintBirthdayCard(styleState)
      : await paintCard(lastModel, styleState);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('card not painted');
    if (token !== renderToken) return;
    const url = URL.createObjectURL(blob);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = url;
    cardBlob = blob;
    if (img) {
      img.src = url;
      img.hidden = false;
      img.classList.remove('is-new');
      void img.offsetWidth;
      img.classList.add('is-new');
    }
  } catch {
    if (token === renderToken && note) note.textContent = 'این کارت ساخته نشد؛ یک بار دیگر امتحان کن.';
  } finally {
    if (token === renderToken) {
      if (spinner) spinner.hidden = true;
      panel?.classList.remove('is-busy');
    }
  }

  if (!cardBlob || token !== renderToken) return;
  const canShare = canShareFiles(cardBlob);
  if (go) go.hidden = !canShare;
  if (note) note.textContent = '';
}

function setSheetMode(mode) {
  sheetMode = mode;
  const sheet = $('#shareSheet');
  if (!sheet) return;
  sheet.dataset.kind = mode;
  const title = $('#shareTitle');
  if (title) title.textContent = mode === 'birthday' ? 'استودیوی کارت تولد' : 'استودیوی کارت آمار';
  const sub = $('#shareSubtitle');
  if (sub) sub.textContent = mode === 'birthday' ? 'کارت تبریک روز تولدت رو شخصی‌سازی کن' : 'ظاهر و بخش‌های کارتت رو بساز و منتشر کن';
  const img = $('#shareImg');
  if (img) img.alt = mode === 'birthday' ? 'کارت تولد دفتَرچه' : 'کارت آمار دفتَرچه';

  const rangeBar = $('#shareRangeBar');
  if (rangeBar) rangeBar.hidden = mode === 'birthday';
  const contentTab = document.querySelector('.share-tab[data-stab="content"]');
  if (contentTab) contentTab.hidden = mode === 'birthday';
  const tplField = $('#shareTemplateChips')?.closest('.st-field');
  if (tplField) tplField.hidden = mode === 'birthday';
  const closingField = $('#shareClosingField');
  if (closingField && mode === 'birthday') closingField.hidden = true;
  if (mode === 'birthday' && activeTab === 'content') switchTab('design');
}

export async function openShareCard() {
  await ensurePageCss('stats');
  initShareCard();
  const sheet = $('#shareSheet');
  if (!sheet) return;
  activeRangeKey = currentRangeKey();
  styleState = readStyle();
  setSheetMode('stats');
  switchTab('design');
  lastModel = computeStats(activeRangeKey);
  syncControls();
  releasePreview();
  cardBlob = null;
  if ($('#shareNote')) $('#shareNote').textContent = '';
  if ($('#shareGo')) $('#shareGo').hidden = true;
  sheet.hidden = false;
  await renderCard();
}

export async function openBirthdayShare() {
  await ensurePageCss('stats');
  initShareCard();
  const sheet = $('#shareSheet');
  if (!sheet) return;
  lastModel = null;
  styleState = readStyle();
  setSheetMode('birthday');
  switchTab('design');
  syncControls();
  releasePreview();
  cardBlob = null;
  if ($('#shareNote')) $('#shareNote').textContent = '';
  if ($('#shareGo')) $('#shareGo').hidden = true;
  sheet.hidden = false;
  await renderCard();
}

export function initShareCard() {
  if (cardInitialized) return;
  if (!$('#shareSheet')) document.body.insertAdjacentHTML('beforeend', SHARE_HTML);
  const sheet = $('#shareSheet');
  if (!sheet) return;
  cardInitialized = true;
  buildStaticControls();
  styleState = readStyle();
  syncControls();

  const close = () => {
    clearTimeout(closingTimer);
    closingTimer = null;
    sheet.hidden = true;
    setSheetMode('stats');
    releasePreview();
    cardBlob = null;
    renderToken++;
  };
  $('#shareClose')?.addEventListener('click', close);
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  sheet.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  $('#shareGo')?.addEventListener('click', shareCard);
  $('#shareDownload')?.addEventListener('click', downloadCard);
  $('#shareCopy')?.addEventListener('click', copyCard);
}
