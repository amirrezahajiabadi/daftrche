/* ═══ Share card painter — 4 publishable templates & 4 backdrops ═══
   Renders crisp high-DPI cards at 1:1 (1080×1080), 4:5 (1080×1350), and
   9:16 (1080×1920) with full WCAG contrast checks, monogram avatar fallback,
   and strict respect for every section toggle chosen in the studio. */
import { state } from './state.js';
import { faNum, faDigits } from './utils.js';
import { getPhoto } from './profile.js';
import { dateToJalali, JALALI_MONTHS } from './jalali.js';
import { loadName, loadBirthday } from './store.js';
import { currentAge, daysLived, nextBirthdayCountdown } from './worlds-data.js';
import { QORQORI_URL, qorqoriArt } from './qorqori.js';
import {
  R, HAIRLINE, FONT_UI, FONT_MAD, dimsFor, clamp, parseColor, cssColor,
  mixColor, alpha, readable, rounded, fillRound, strokeRound, fitText,
  wrapText, drawIcon, drawSoftGlow, drawDotGrid,
} from './sharecard-canvas.js';
import { palette, accentFor, boldColors, MAX_METRICS, metricByKey } from './sharecard-config.js';

/* ═══ Face, monogram & companion ═══ */

function userInitial() {
  const name = String(state.userName || loadName() || '').trim().replace(/^[\s«\u0022\u0027]+/, '');
  return name ? [...name][0] : 'د';
}

async function faceImage() {
  const photo = getPhoto();
  if (photo) {
    const img = new Image();
    img.src = photo;
    try {
      await img.decode();
      return { img, url: '', photo: true };
    } catch { /* fall through to crisp Persian monogram */ }
  }
  return null;
}

function drawFace(ctx, face, cx, cy, r, c) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = c.softFill;
  ctx.fill();
  if (face) {
    ctx.clip();
    ctx.drawImage(face.img, cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.92)}px ${FONT_UI}`;
    ctx.fillStyle = c.onSoft;
    ctx.fillText(userInitial(), cx, cy + 2);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = c.isBold ? 2.5 : 2;
  ctx.strokeStyle = face && face.photo ? c.accent : c.border;
  ctx.stroke();
}

let artPromise = null;
function artSource() {
  if (!artPromise) {
    artPromise = fetch(QORQORI_URL)
      .then(r => (r.ok ? r.blob() : null))
      .then(blob => blob ? new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      }) : '')
      .catch(() => '');
  }
  return artPromise;
}

async function mascotImage(expr) {
  const href = await artSource();
  if (!href) return null;
  const url = URL.createObjectURL(new Blob([qorqoriArt(expr, href, 420)], { type: 'image/svg+xml' }));
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return { img, url };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

function mascotMood(model) {
  const h = model.headline;
  if (!model.hasAny) return 'sleepy';
  if (h.bestStreak >= 7 || h.done >= 25 || (h.rate !== null && h.rate >= 85 && h.done >= 6)) return 'celebrating';
  if ((h.delta > 0 && h.done >= 5) || h.bestStreak >= 4) return 'proud';
  if (h.done >= 3 || h.activeDays >= 3 || h.focusMinutes > 0 || model.reading.minutes > 0) return 'happy';
  return 'determined';
}

/* ═══ Copy & metric helpers ═══ */

function heroPick(model, style) {
  const chosen = style.heroMetric && style.heroMetric !== 'auto' ? metricByKey(style.heroMetric) : null;
  if (chosen) {
    return { key: chosen.key, v: faNum(chosen.value(model)) + (chosen.suffix || ''), l: chosen.label };
  }
  const h = model.headline;
  const order = [
    ['done', h.done],
    ['focus', h.focusMinutes],
    ['read', model.reading.minutes],
    ['active', h.activeDays],
  ];
  const win = order.find(([, v]) => v > 0);
  if (!win) return { key: 'done', v: faNum(0), l: 'بازه‌ای که تازه شروع شده' };
  const m = metricByKey(win[0]);
  return { key: win[0], v: faNum(m.value(model)) + (m.suffix || ''), l: m.label };
}

function secondaryStats(model, style, heroKey) {
  const raw = (style.metrics || [])
    .filter(k => k !== heroKey)
    .map(metricByKey)
    .filter(Boolean)
    .map(m => ({ key: m.key, icon: m.icon, l: m.label, short: m.short || m.label, v: faNum(m.value(model)) + (m.suffix || ''), n: m.value(model) }));
  const nonZero = raw.filter(it => it.n > 0);
  return (nonZero.length ? nonZero : raw).slice(0, MAX_METRICS);
}

function categoryRows(model, limit = 3) {
  const cats = model.cats || [];
  if (!cats.length) return [];
  return cats.slice(0, limit);
}

function deltaSentence(model) {
  const h = model.headline;
  if (!h.done && !h.donePrev) return '';
  if (h.delta === 0) return 'هم‌اندازهٔ بازهٔ قبل';
  return `${faNum(Math.abs(h.delta))} کار ${h.delta > 0 ? 'بیشتر' : 'کمتر'} از بازهٔ قبل`;
}

function closingSentence(model, style) {
  const custom = String(style.customClosing || '').trim();
  if (custom) return custom;
  const h = model.headline;
  if (!model.hasAny) return 'شروعش سخت‌ترین بخشه — یه قدم کوچیک کافیه.';
  if (h.bestStreak >= 7) return `${faNum(h.bestStreak)} روز پیاپی — این ریتم رو نگه دار.`;
  if (h.focusMinutes >= 90 && h.focusMinutes >= h.done * 25) return 'این بازه بیشتر تمرکز عمیق بود تا فقط تیک زدن.';
  if (h.delta >= 5) return `از بازهٔ قبل ${faNum(h.delta)} کار جلوتری — عالیه!`;
  if (h.rate !== null && h.rate >= 80 && h.done >= 5) return 'تقریباً هر کاری که شروع کردی، تا آخر رفت.';
  if (model.reading.minutes >= 60) return `این بازه ${faNum(model.reading.minutes)} دقیقه مطالعه داشتی.`;
  if (h.activeDays >= 10) return `${faNum(h.activeDays)} روز از این بازه یه قدم رو به جلو برداشتی.`;
  if (h.done > 0) return 'همین قدم‌های کوچیک، مسیر رو می‌سازن.';
  return 'این بازه بیشتر تمرکز و مطالعه بود.';
}

const jalaliDay = ts => {
  const j = dateToJalali(new Date(ts));
  return `${faDigits(j.jd)} ${JALALI_MONTHS[j.jm - 1]}`;
};

function fitFontSize(ctx, str, maxW, start, min, font) {
  let size = Math.max(min, Math.round(start));
  for (;;) {
    ctx.font = `700 ${size}px ${font}`;
    if (size <= min || ctx.measureText(str).width <= maxW) return size;
    size -= 4;
  }
}

/* ═══ Atmospheric Stage & Backdrops ═══ */

function paintBackdrop(ctx, d, c, backdrop) {
  if (backdrop === 'bold') {
    const grad = ctx.createLinearGradient(0, 0, d.W, d.H);
    grad.addColorStop(0, c.surface);
    grad.addColorStop(1, c.bgGradEnd || c.bg);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, d.W, d.H);

    drawSoftGlow(ctx, d.W * 0.85, d.H * 0.14, d.W * 0.62, '#ffffff', 0.16);
    drawSoftGlow(ctx, d.W * 0.15, d.H * 0.88, d.W * 0.56, '#ffffff', 0.1);
    drawDotGrid(ctx, 28, 28, d.W - 56, d.H - 56, 48, 2, '#ffffff', 0.08);

    strokeRound(ctx, 32, 32, d.W - 64, d.H - 64, R, cssColor(alpha([255, 255, 255, 1], 0.16)), 2);
    return;
  }

  /* Outer canvas frame */
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, d.W, d.H);
  if (backdrop === 'glow') {
    drawSoftGlow(ctx, d.W * 0.18, d.H * 0.12, d.W * 0.55, c.accent, c.dark ? 0.16 : 0.12);
    drawSoftGlow(ctx, d.W * 0.84, d.H * 0.9, d.W * 0.5, c.accent, c.dark ? 0.1 : 0.08);
  }

  /* Elevated inner card surface */
  ctx.save();
  ctx.shadowColor = c.dark ? 'rgba(0,0,0,.42)' : 'rgba(15,23,42,.10)';
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 18;
  rounded(ctx, d.pad, d.pad, d.cardW, d.cardH, R);
  ctx.fillStyle = c.surface;
  ctx.fill();
  ctx.restore();

  strokeRound(ctx, d.pad + 1, d.pad + 1, d.cardW - 2, d.cardH - 2, R - 1, c.border, 2);

  /* Inside-card texture */
  ctx.save();
  rounded(ctx, d.pad, d.pad, d.cardW, d.cardH, R);
  ctx.clip();
  if (backdrop === 'glow') {
    drawSoftGlow(ctx, d.right - 80, d.cardTop + 60, 440, c.accent, c.dark ? 0.14 : 0.09);
    drawSoftGlow(ctx, d.left + 60, d.cardBottom - 80, 380, c.accent, c.dark ? 0.09 : 0.06);
  } else if (backdrop === 'dots') {
    drawDotGrid(ctx, d.pad + 20, d.pad + 20, d.cardW - 40, d.cardH - 40, 40, 2.2, c.text, c.dark ? 0.09 : 0.06);
  }
  /* Crisp top accent bar */
  ctx.fillStyle = c.accent;
  ctx.fillRect(d.pad, d.pad, d.cardW, HAIRLINE);
  ctx.restore();
}

/* ═══ Shared Header & Footer Bands ═══ */

function drawHeader(ctx, d, c, face, model, style, { centered = false } = {}) {
  const s = style.sections || {};
  const showId = s.identity !== false;
  const showDates = s.dates !== false;
  const showBrand = s.brand !== false;
  const name = String(state.userName || loadName() || '').trim();
  const topY = d.cardTop + (d.story ? 74 : d.portrait ? 64 : 54);

  if (centered) {
    let y = topY;
    if (showBrand) {
      ctx.textAlign = 'center';
      ctx.font = `700 ${d.portrait ? 30 : 28}px ${FONT_MAD}`;
      ctx.fillStyle = c.isBold ? '#ffffff' : c.accent;
      ctx.fillText('دفتَرچه', d.cx, y + 26);
      y += 48;
    }
    if (showDates) {
      const rangeStr = `${model.range.sub}  |  ${jalaliDay(model.window.from)} تا ${jalaliDay(model.window.to)}`;
      ctx.font = `600 22px ${FONT_UI}`;
      const pw = Math.min(d.cw - 40, ctx.measureText(rangeStr).width + 44);
      fillRound(ctx, d.cx - pw / 2, y, pw, 42, 21, c.softFill);
      ctx.textAlign = 'center';
      ctx.fillStyle = c.onSoft;
      ctx.fillText(fitText(ctx, rangeStr, pw - 24), d.cx, y + 28);
      y += 58;
    }
    if (showId && name) {
      const r = 24;
      ctx.font = `600 24px ${FONT_UI}`;
      const totalW = Math.min(d.cw - 40, ctx.measureText(name).width + r * 2 + 16);
      const startX = d.cx + totalW / 2;
      drawFace(ctx, face, startX - r, y + r, r, c);
      ctx.textAlign = 'right';
      ctx.fillStyle = c.text;
      ctx.fillText(fitText(ctx, name, totalW - r * 2 - 16), startX - r * 2 - 14, y + r + 8);
      y += r * 2 + 18;
    }
    return Math.max(y, topY + 24);
  }

  let leftEndY = topY + 18;
  let rightEndY = topY + 18;

  if (showId) {
    const r = d.portrait ? 44 : 40;
    const cy = topY + r;
    const ax = d.right - r;
    drawFace(ctx, face, ax, cy, r, c);
    const maxW = d.cw - r * 2 - 22 - (showBrand ? 180 : 0);
    let tx = ax - r - 20;
    ctx.textAlign = 'right';
    if (name) {
      ctx.font = `700 ${d.portrait ? 34 : 30}px ${FONT_UI}`;
      ctx.fillStyle = c.text;
      ctx.fillText(fitText(ctx, name, maxW), tx, cy - (showDates ? 6 : -10));
    } else if (showDates) {
      ctx.font = `700 ${d.portrait ? 28 : 26}px ${FONT_UI}`;
      ctx.fillStyle = c.text;
      ctx.fillText(model.range.sub, tx, cy - 4);
    }
    if (showDates) {
      ctx.font = `500 21px ${FONT_UI}`;
      ctx.fillStyle = c.soft;
      const line = name
        ? `${model.range.sub}  |  ${jalaliDay(model.window.from)} تا ${jalaliDay(model.window.to)}`
        : `${jalaliDay(model.window.from)} تا ${jalaliDay(model.window.to)}`;
      ctx.fillText(fitText(ctx, line, maxW), tx, cy + (name ? 28 : 24));
    }
    rightEndY = topY + r * 2 + 12;
  } else if (showDates) {
    const text = `${model.range.sub}  |  ${jalaliDay(model.window.from)} تا ${jalaliDay(model.window.to)}`;
    ctx.textAlign = 'right';
    ctx.font = `600 23px ${FONT_UI}`;
    const pw = Math.min(d.cw - (showBrand ? 180 : 0), ctx.measureText(text).width + 42);
    fillRound(ctx, d.right - pw, topY + 6, pw, 44, 22, c.softFill);
    ctx.textAlign = 'center';
    ctx.fillStyle = c.onSoft;
    ctx.fillText(fitText(ctx, text, pw - 22), d.right - pw / 2, topY + 35);
    rightEndY = topY + 58;
  }

  if (showBrand) {
    ctx.textAlign = 'left';
    ctx.font = `700 ${d.portrait ? 30 : 28}px ${FONT_MAD}`;
    ctx.fillStyle = c.isBold ? '#ffffff' : c.accent;
    ctx.fillText('دفتَرچه', d.left, topY + 36);
    leftEndY = topY + 52;
  }

  const endY = Math.max(rightEndY, leftEndY) + 12;
  ctx.fillStyle = c.grid;
  ctx.fillRect(d.left, endY, d.cw, 1.5);
  return endY + 26;
}

function drawFooter(ctx, d, c, model, style) {
  const s = style.sections || {};
  const showClosing = s.closing !== false;
  const showBrand = s.brand !== false;
  if (!showClosing && !showBrand) return d.cardBottom - 40;

  const padB = d.story ? 74 : d.portrait ? 60 : 48;
  let y = d.cardBottom - padB;

  if (showBrand) {
    ctx.textAlign = 'center';
    ctx.font = `500 21px ${FONT_UI}`;
    ctx.fillStyle = c.soft;
    ctx.fillText('ساخته‌شده با دفتَرچه', d.cx, y);
    y -= 48;
  }

  if (showClosing) {
    const size = d.story ? 36 : d.portrait ? 31 : 28;
    ctx.font = `700 ${size}px ${FONT_UI}`;
    const lines = wrapText(ctx, closingSentence(model, style), d.cw - 48, 2);
    const blockTop = y - (lines.length - 1) * size * 1.48;
    const divY = blockTop - size * 1.4;
    ctx.fillStyle = c.grid;
    ctx.fillRect(d.left, divY, d.cw, 1.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = c.text;
    lines.forEach((ln, i) => ctx.fillText(ln, d.cx, blockTop + i * size * 1.48));
    return divY - 24;
  }

  return y;
}

/* ═══ Reusable Visual Blocks ═══ */

function tileBg(c) {
  if (c.isBold) return c.tile;
  return cssColor(mixColor(parseColor(c.surface) || [255, 255, 255, 1], parseColor(c.text) || [17, 24, 39, 1], c.dark ? 0.08 : 0.04));
}

function drawDeltaPill(ctx, d, c, text, cx, y) {
  if (!text) return 0;
  ctx.font = `600 22px ${FONT_UI}`;
  const w = ctx.measureText(text).width + 44;
  const h = 44;
  fillRound(ctx, cx - w / 2, y, w, h, 22, c.softFill);
  ctx.textAlign = 'center';
  ctx.fillStyle = c.onSoft;
  ctx.fillText(text, cx, y + 29);
  return h;
}

function drawStatsTiles(ctx, d, c, items, y, h, { bordered = false } = {}) {
  if (!items.length) return 0;
  const n = items.length;
  const gap = 18;
  const tw = (d.cw - gap * (n - 1)) / n;
  const fill = tileBg(c);

  items.forEach((it, i) => {
    const x = d.right - tw - i * (tw + gap);
    fillRound(ctx, x, y, tw, h, 28, fill);
    if (bordered) strokeRound(ctx, x + 1, y + 1, tw - 2, h - 2, 27, c.border, 1.5);

    const iconSize = 40;
    const cx = x + tw / 2;
    fillRound(ctx, cx - iconSize / 2, y + 18, iconSize, iconSize, 13, c.softFill);
    drawIcon(ctx, it.icon, cx, y + 18 + iconSize / 2, 21, c.onSoft);

    ctx.textAlign = 'center';
    ctx.font = `700 ${n === 3 ? 44 : 50}px ${FONT_MAD}`;
    ctx.fillStyle = c.text;
    ctx.fillText(fitText(ctx, it.v, tw - 20), cx, y + h - 42);

    ctx.font = `500 20px ${FONT_UI}`;
    ctx.fillStyle = c.soft;
    ctx.fillText(fitText(ctx, it.short || it.l, tw - 20), cx, y + h - 14);
  });
  return h;
}

function drawStatsInline(ctx, d, c, items, y) {
  if (!items.length) return 0;
  const h = 110;
  const n = items.length;
  const colW = d.cw / n;
  ctx.fillStyle = c.grid;
  ctx.fillRect(d.left, y, d.cw, 1.5);
  items.forEach((it, i) => {
    const cx = d.right - colW * (i + 0.5);
    if (i > 0) {
      const sx = d.right - colW * i;
      ctx.fillStyle = c.grid;
      ctx.fillRect(sx, y + 22, 1.5, h - 34);
    }
    ctx.textAlign = 'center';
    ctx.font = `700 46px ${FONT_MAD}`;
    ctx.fillStyle = c.text;
    ctx.fillText(it.v, cx, y + 64);
    ctx.font = `500 21px ${FONT_UI}`;
    ctx.fillStyle = c.soft;
    ctx.fillText(fitText(ctx, it.l, colW - 24), cx, y + 98);
  });
  return h;
}

function drawTrendChart(ctx, d, c, model, y, h) {
  const buckets = model.buckets || [];
  if (!buckets.length) return 0;
  const fill = tileBg(c);
  fillRound(ctx, d.left, y, d.cw, h, 28, fill);

  const innerPad = 28;
  const max = Math.max(...buckets.map(b => b.done), 1);
  ctx.textAlign = 'right';
  ctx.font = `700 22px ${FONT_UI}`;
  ctx.fillStyle = c.text;
  ctx.fillText('روند بازه', d.right - innerPad, y + 38);

  ctx.textAlign = 'left';
  ctx.font = `500 19px ${FONT_UI}`;
  ctx.fillStyle = c.soft;
  ctx.fillText(`اوج: ${faNum(max)} کار`, d.left + innerPad, y + 38);

  const base = y + h - 24;
  const top = y + 64;
  const barAreaH = Math.max(30, base - top);
  const availW = d.cw - innerPad * 2;
  const n = buckets.length;
  const gap = n > 20 ? 6 : n > 10 ? 11 : 18;
  const bw = Math.max(6, (availW - gap * (n - 1)) / n);
  const stub = cssColor(alpha(parseColor(c.text) || [100, 100, 100, 1], c.isBold ? 0.2 : 0.12));

  buckets.forEach((b, i) => {
    const x = d.right - innerPad - bw - i * (bw + gap);
    if (!b.done) {
      fillRound(ctx, x, base - 7, bw, 7, 3.5, stub);
      return;
    }
    const bh = Math.max(14, (b.done / max) * barAreaH);
    ctx.save();
    ctx.globalAlpha = b.today ? 1 : (c.isBold ? 0.56 : 0.42);
    fillRound(ctx, x, base - bh, bw, bh, Math.min(8, bw / 2), c.accent);
    ctx.restore();
  });
  return h;
}

function drawCatsBlock(ctx, d, c, rows, y) {
  if (!rows.length) return 0;
  const topCount = Math.max(...rows.map(r => r.count || 0), 1);
  const rowH = 54;
  const h = 44 + rows.length * rowH;

  ctx.textAlign = 'right';
  ctx.font = `700 22px ${FONT_UI}`;
  ctx.fillStyle = c.text;
  ctx.fillText('دسته‌های پرتکرار', d.right, y + 24);

  const labelW = 136;
  const valW = 112;
  const trackEnd = d.right - labelW;
  const trackStart = d.left + valW;
  const trackW = Math.max(80, trackEnd - trackStart);

  rows.forEach((cat, i) => {
    const ry = y + 48 + i * rowH;
    const hue = c.isBold ? '#ffffff' : readable(cat.color || c.accent, c.surface, 2.1, c.accent);
    ctx.textAlign = 'right';
    ctx.font = `600 22px ${FONT_UI}`;
    ctx.fillStyle = c.text;
    ctx.fillText(fitText(ctx, cat.label, labelW - 14), d.right, ry + 22);

    fillRound(ctx, trackStart, ry + 9, trackW, 14, 7, c.grid);
    const w = Math.max(16, (cat.count / topCount) * trackW);
    fillRound(ctx, trackEnd - w, ry + 9, w, 14, 7, hue);

    ctx.textAlign = 'left';
    ctx.font = `600 20px ${FONT_UI}`;
    ctx.fillStyle = c.soft;
    ctx.fillText(`${faNum(cat.count)} کار`, d.left, ry + 22);
  });
  return h;
}

function drawMascotAt(ctx, mascot, cx, y, size, c) {
  if (!mascot) return 0;
  ctx.save();
  ctx.globalAlpha = c.isBold ? 0.22 : 0.12;
  ctx.fillStyle = c.isBold ? '#000000' : c.text;
  ctx.beginPath();
  ctx.ellipse(cx, y + size - size * 0.04, size * 0.3, size * 0.036, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.drawImage(mascot.img, cx - size / 2, y, size, size);
  return size;
}

function layoutBlocks(blocks, top, bottom, gap = 28) {
  const active = blocks.filter(b => b.h > 0);
  if (!active.length) return;
  const room = Math.max(0, bottom - top);
  const total = active.reduce((s, b) => s + b.h, 0);
  const gaps = active.length - 1;
  const maxGap = gaps ? clamp((room - total) / gaps, Math.min(gap, 22), 68) : 0;
  const used = total + maxGap * gaps;
  let y = top + Math.max(0, (room - used) / 2);
  active.forEach(b => {
    b.draw(y);
    y += b.h + maxGap;
  });
}

/* ═══ Template 1: Editorial (default — Apple / Notion magazine polish) ═══ */
function renderEditorial(ctx, d, c, model, style, face, mascot) {
  const s = style.sections || {};
  const top = drawHeader(ctx, d, c, face, model, style);
  const bottom = drawFooter(ctx, d, c, model, style);
  const room = Math.max(200, bottom - top);
  const hero = heroPick(model, style);
  const stats = secondaryStats(model, style, hero.key);
  const showDelta = s.delta !== false && !!deltaSentence(model);
  const showChart = s.chart !== false && (model.buckets || []).length > 0 && d.portrait;
  const showCats = s.cats !== false && categoryRows(model, 2).length > 0 && d.story;
  const showMascot = s.mascot !== false && !!mascot;

  const blocks = [];

  /* Hero row (number + optional balanced Qorqori on start side) */
  const heroH = clamp(room * (d.portrait ? 0.31 : 0.44), 190, 300);
  blocks.push({
    h: heroH,
    draw(y) {
      const mSize = showMascot ? clamp(heroH * 0.78, 120, 210) : 0;
      const numColW = d.cw - (showMascot ? mSize + 28 : 0);
      const rightX = d.right;
      if (showMascot) {
        drawSoftGlow(ctx, d.left + mSize / 2, y + heroH / 2, mSize * 0.62, c.accent, c.isBold ? 0.2 : 0.14);
        drawMascotAt(ctx, mascot, d.left + mSize / 2, y + (heroH - mSize) / 2, mSize, c);
      }
      ctx.textAlign = showMascot ? 'right' : 'center';
      const anchorX = showMascot ? rightX : d.cx;
      const size = fitFontSize(ctx, hero.v, numColW - 12, d.portrait ? 180 : 168, 92, FONT_MAD);
      const numY = y + size * 0.76 + (showDelta ? 0 : 16);
      ctx.fillStyle = c.isBold ? '#ffffff' : c.accent;
      ctx.fillText(hero.v, anchorX, numY);
      ctx.font = `600 30px ${FONT_UI}`;
      ctx.fillStyle = c.text;
      ctx.fillText(fitText(ctx, hero.l, numColW - 16), anchorX, numY + 46);
      if (showDelta) {
        const dt = deltaSentence(model);
        ctx.font = `600 21px ${FONT_UI}`;
        const pw = ctx.measureText(dt).width + 40;
        const px = showMascot ? anchorX - pw : d.cx - pw / 2;
        fillRound(ctx, px, numY + 66, pw, 42, 21, c.softFill);
        ctx.textAlign = 'center';
        ctx.fillStyle = c.onSoft;
        ctx.fillText(dt, px + pw / 2, numY + 94);
      }
    },
  });

  if (stats.length) {
    const sh = d.portrait ? 156 : 148;
    blocks.push({ h: sh, draw: y => drawStatsTiles(ctx, d, c, stats, y, sh) });
  }
  if (showChart) {
    const ch = d.story ? 260 : 210;
    blocks.push({ h: ch, draw: y => drawTrendChart(ctx, d, c, model, y, ch) });
  }
  if (showCats) {
    const rows = categoryRows(model, 2);
    blocks.push({ h: 44 + rows.length * 54, draw: y => drawCatsBlock(ctx, d, c, rows, y) });
  }

  layoutBlocks(blocks, top, bottom, 28);
}

/* ═══ Template 2: Poster (bold typographic hero, minimal) ═══ */
function renderPoster(ctx, d, c, model, style, face, mascot) {
  const s = style.sections || {};
  const top = drawHeader(ctx, d, c, face, model, style, { centered: true });
  const bottom = drawFooter(ctx, d, c, model, style);
  const room = Math.max(200, bottom - top);
  const hero = heroPick(model, style);
  const stats = secondaryStats(model, style, hero.key);
  const showDelta = s.delta !== false && !!deltaSentence(model);
  const showMascot = s.mascot !== false && !!mascot;

  const blocks = [];
  if (showMascot) {
    const ms = clamp(room * 0.25, 130, 220);
    blocks.push({
      h: ms,
      draw(y) {
        drawSoftGlow(ctx, d.cx, y + ms / 2, ms * 0.65, c.accent, c.isBold ? 0.22 : 0.16);
        drawMascotAt(ctx, mascot, d.cx, y, ms, c);
      },
    });
  }

  const heroH = clamp(room * (showMascot ? 0.44 : 0.56), 240, 420);
  blocks.push({
    h: heroH,
    draw(y) {
      const size = fitFontSize(ctx, hero.v, d.cw - 60, d.story ? 310 : d.portrait ? 260 : 220, 120, FONT_MAD);
      const numY = y + heroH * 0.52;
      ctx.textAlign = 'center';
      ctx.fillStyle = c.isBold ? '#ffffff' : c.accent;
      ctx.fillText(hero.v, d.cx, numY);
      ctx.font = `700 34px ${FONT_UI}`;
      ctx.fillStyle = c.text;
      ctx.fillText(fitText(ctx, hero.l, d.cw - 60), d.cx, numY + 58);
      if (showDelta) drawDeltaPill(ctx, d, c, deltaSentence(model), d.cx, numY + 80);
    },
  });

  if (stats.length) {
    blocks.push({ h: 110, draw: y => drawStatsInline(ctx, d, c, stats, y) });
  }

  layoutBlocks(blocks, top, bottom, 32);
}

/* ═══ Template 3: Analytics (data-rich chart + tiles + categories) ═══ */
function renderAnalytics(ctx, d, c, model, style, face, mascot) {
  const s = style.sections || {};
  const top = drawHeader(ctx, d, c, face, model, style);
  const bottom = drawFooter(ctx, d, c, model, style);
  const room = Math.max(220, bottom - top);
  const hero = heroPick(model, style);
  const stats = secondaryStats(model, style, hero.key);
  const showDelta = s.delta !== false && !!deltaSentence(model);
  const showChart = s.chart !== false && (model.buckets || []).length > 0;
  const rows = s.cats !== false ? categoryRows(model, d.story ? 3 : 2) : [];
  const showMascot = s.mascot !== false && !!mascot && d.story;

  const blocks = [];

  /* Compact horizontal hero strip */
  const heroStripH = 128;
  blocks.push({
    h: heroStripH,
    draw(y) {
      fillRound(ctx, d.left, y, d.cw, heroStripH, 28, c.softFill);
      const size = fitFontSize(ctx, hero.v, 280, 74, 48, FONT_MAD);
      ctx.textAlign = 'right';
      ctx.fillStyle = c.onSoft;
      ctx.fillText(hero.v, d.right - 30, y + 78);
      ctx.font = `600 22px ${FONT_UI}`;
      ctx.fillStyle = c.isBold ? c.soft : c.onSoft;
      ctx.fillText(hero.l, d.right - 30, y + 108);
      if (showDelta) {
        const dt = deltaSentence(model);
        ctx.textAlign = 'left';
        ctx.font = `600 20px ${FONT_UI}`;
        ctx.fillStyle = c.text;
        ctx.fillText(fitText(ctx, dt, d.cw - 320), d.left + 30, y + 72);
      } else if (showMascot) {
        drawMascotAt(ctx, mascot, d.left + 72, y + 12, 104, c);
      }
    },
  });

  if (showChart) {
    const ch = d.story ? 340 : d.portrait ? 240 : 196;
    blocks.push({ h: ch, draw: y => drawTrendChart(ctx, d, c, model, y, ch) });
  }
  if (stats.length) {
    const sh = d.portrait ? 150 : 138;
    blocks.push({ h: sh, draw: y => drawStatsTiles(ctx, d, c, stats, y, sh, { bordered: !c.isBold }) });
  }
  if (rows.length) {
    blocks.push({ h: 44 + rows.length * 54, draw: y => drawCatsBlock(ctx, d, c, rows, y) });
  }

  layoutBlocks(blocks, top, bottom, 24);
}

/* ═══ Template 4: Companion (warm polished Qorqori spotlight) ═══ */
function renderCompanion(ctx, d, c, model, style, face, mascot) {
  const s = style.sections || {};
  const top = drawHeader(ctx, d, c, face, model, style);
  const bottom = drawFooter(ctx, d, c, model, style);
  const room = Math.max(220, bottom - top);
  const hero = heroPick(model, style);
  const stats = secondaryStats(model, style, hero.key);
  const showDelta = s.delta !== false && !!deltaSentence(model);
  const showMascot = s.mascot !== false && !!mascot;

  const blocks = [];
  const ms = showMascot ? clamp(room * (d.story ? 0.28 : 0.36), 160, 290) : 0;
  if (showMascot) {
    blocks.push({
      h: ms,
      draw(y) {
        drawSoftGlow(ctx, d.cx, y + ms * 0.52, ms * 0.72, c.accent, c.isBold ? 0.24 : 0.16);
        drawMascotAt(ctx, mascot, d.cx, y, ms, c);
      },
    });
  }

  const badgeH = d.portrait ? 196 : 164;
  blocks.push({
    h: badgeH,
    draw(y) {
      const bw = Math.min(d.cw, 720);
      const bx = d.cx - bw / 2;
      fillRound(ctx, bx, y, bw, badgeH, 36, tileBg(c));
      if (!c.isBold) strokeRound(ctx, bx + 1, y + 1, bw - 2, badgeH - 2, 35, c.border, 1.5);
      const size = fitFontSize(ctx, hero.v, bw - 60, d.portrait ? 104 : 88, 60, FONT_MAD);
      ctx.textAlign = 'center';
      ctx.fillStyle = c.isBold ? '#ffffff' : c.accent;
      ctx.fillText(hero.v, d.cx, y + size * 0.78 + 20);
      ctx.font = `600 26px ${FONT_UI}`;
      ctx.fillStyle = c.text;
      ctx.fillText(hero.l, d.cx, y + badgeH - (showDelta ? 54 : 26));
      if (showDelta) {
        ctx.font = `500 20px ${FONT_UI}`;
        ctx.fillStyle = c.soft;
        ctx.fillText(deltaSentence(model), d.cx, y + badgeH - 20);
      }
    },
  });

  if (stats.length) {
    const sh = 144;
    blocks.push({ h: sh, draw: y => drawStatsTiles(ctx, d, c, stats, y, sh) });
  }
  if (s.chart !== false && d.story && (model.buckets || []).length) {
    blocks.push({ h: 240, draw: y => drawTrendChart(ctx, d, c, model, y, 240) });
  }

  layoutBlocks(blocks, top, bottom, 26);
}

/* ═══ Entry Points ═══ */

async function fontsReady() {
  if (!document.fonts || !document.fonts.load) return;
  const mad = [310, 260, 220, 180, 120, 96, 74, 54, 46, 30];
  const ui = [36, 34, 30, 28, 26, 24, 22, 21, 20, 19];
  try {
    await Promise.all([
      ...mad.map(s => document.fonts.load(`700 ${s}px ${FONT_MAD}`)),
      ...ui.flatMap(s => [
        document.fonts.load(`700 ${s}px ${FONT_UI}`),
        document.fonts.load(`600 ${s}px ${FONT_UI}`),
        document.fonts.load(`500 ${s}px ${FONT_UI}`),
      ]),
    ]);
  } catch { /* fallback font renders gracefully */ }
}

async function paintCard(model, style) {
  const d = dimsFor(style.aspect || '4:5');
  const canvas = document.createElement('canvas');
  canvas.width = d.W;
  canvas.height = d.H;
  const ctx = canvas.getContext('2d');
  let c = accentFor(palette(style.paperMode || 'app'), style.accent);
  const backdrop = style.backdrop || 'glow';
  if (backdrop === 'bold') c = boldColors(c);

  const [face, mascot] = await Promise.all([
    style.sections?.identity === false ? Promise.resolve(null) : faceImage(),
    style.sections?.mascot === false ? Promise.resolve(null) : mascotImage(mascotMood(model)),
  ]);

  try {
    ctx.direction = 'rtl';
    ctx.textBaseline = 'alphabetic';
    paintBackdrop(ctx, d, c, backdrop);

    const tpl = style.template || 'editorial';
    if (tpl === 'poster') renderPoster(ctx, d, c, model, style, face, mascot);
    else if (tpl === 'analytics') renderAnalytics(ctx, d, c, model, style, face, mascot);
    else if (tpl === 'companion') renderCompanion(ctx, d, c, model, style, face, mascot);
    else renderEditorial(ctx, d, c, model, style, face, mascot);
  } finally {
    if (face && face.url) URL.revokeObjectURL(face.url);
    if (mascot && mascot.url) URL.revokeObjectURL(mascot.url);
  }
  return canvas;
}

/* ═══ Birthday Card (uses the same studio backdrops, palettes & ratios) ═══ */

function birthdayModel() {
  const stored = loadBirthday();
  const now = new Date();
  return {
    name: String(loadName() || '').trim(),
    age: currentAge(now, stored),
    days: daysLived(now, stored),
    countdown: nextBirthdayCountdown(now, stored),
    date: dateToJalali(now),
  };
}

function drawBirthdayCake(ctx, cx, baseY, w, c) {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, baseY, w * 0.6, 15, 0, 0, Math.PI * 2);
  ctx.fillStyle = c.softFill;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = c.border;
  ctx.stroke();

  const tiers = [
    { w, h: w * 0.28 },
    { w: w * 0.72, h: w * 0.23 },
    { w: w * 0.48, h: w * 0.19 },
  ];
  let top = baseY - 4;
  tiers.forEach((t, i) => {
    top -= t.h;
    const x = cx - t.w / 2;
    fillRound(ctx, x, top, t.w, t.h, 18, c.isBold ? c.tile : c.surface);
    strokeRound(ctx, x, top, t.w, t.h, 18, c.border, 2.5);
    ctx.save();
    rounded(ctx, x, top, t.w, t.h, 18);
    ctx.clip();
    const bandH = t.h * 0.34;
    ctx.fillStyle = i % 2 ? c.softFill : c.accentSoft;
    ctx.fillRect(x, top, t.w, bandH);
    ctx.restore();
  });

  const topW = tiers[2].w;
  const gap = topW / 5;
  for (let i = 0; i < 5; i++) {
    const x = cx - topW / 2 + gap * (i + 0.5);
    fillRound(ctx, x - 5, top - 50, 10, 52, 4, c.accent);
    ctx.save();
    ctx.shadowColor = c.accent;
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.ellipse(x, top - 68, 8, 13, 0, 0, Math.PI * 2);
    ctx.fillStyle = c.accent;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function paintBirthdayCard(style) {
  const d = dimsFor(style.aspect || '1:1');
  const m = birthdayModel();
  const canvas = document.createElement('canvas');
  canvas.width = d.W;
  canvas.height = d.H;
  const ctx = canvas.getContext('2d');
  let c = accentFor(palette(style.paperMode || 'app'), style.accent);
  const backdrop = style.backdrop || 'glow';
  if (backdrop === 'bold') c = boldColors(c);

  ctx.direction = 'rtl';
  ctx.textBaseline = 'alphabetic';
  paintBackdrop(ctx, d, c, backdrop);

  const showId = style.sections?.identity !== false;
  const showDates = style.sections?.dates !== false;
  const showBrand = style.sections?.brand !== false;
  const topY = d.cardTop + (d.story ? 160 : d.portrait ? 110 : 84);

  ctx.textAlign = 'center';
  if (showId && m.name) {
    ctx.font = `700 32px ${FONT_MAD}`;
    ctx.fillStyle = c.accent;
    ctx.fillText('تولدت مبارک', d.cx, topY);
    ctx.font = `700 78px ${FONT_MAD}`;
    ctx.fillStyle = c.text;
    ctx.fillText(fitText(ctx, m.name, d.cw - 60), d.cx, topY + 86);
  } else {
    ctx.font = `700 74px ${FONT_MAD}`;
    ctx.fillStyle = c.text;
    ctx.fillText('تولدت مبارک', d.cx, topY + 60);
  }
  if (showDates && m.date) {
    ctx.font = `600 28px ${FONT_UI}`;
    ctx.fillStyle = c.soft;
    ctx.fillText(`${faNum(m.date.jd)} ${JALALI_MONTHS[m.date.jm - 1]}`, d.cx, topY + 138);
  }

  const cakeY = d.H * (d.story ? 0.56 : 0.65);
  drawBirthdayCake(ctx, d.cx, cakeY, d.portrait ? 380 : 330, c);

  const chips = [];
  if (m.days !== null) chips.push({ icon: 'grid', v: faNum(m.days), short: 'روز زندگی', l: 'روز زندگی' });
  if (m.age !== null) chips.push({ icon: 'target', v: faNum(m.age), short: 'سالگی', l: 'سالگی' });
  if (m.days !== null && m.countdown) chips.push({ icon: 'clock', v: faNum(m.countdown), short: 'تا تولد بعدی', l: 'روز تا تولد' });
  if (chips.length) {
    drawStatsTiles(ctx, d, c, chips, cakeY + 46, 138);
  }

  if (showBrand) {
    ctx.textAlign = 'center';
    ctx.fillStyle = c.isBold ? '#ffffff' : c.accent;
    ctx.font = `700 28px ${FONT_MAD}`;
    ctx.fillText('دفتَرچه', d.cx, d.cardBottom - 54);
  }

  return canvas;
}

export { fontsReady, paintCard, paintBirthdayCard };
