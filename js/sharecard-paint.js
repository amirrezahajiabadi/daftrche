/* ═══ Share card painter — the canvas drawing itself ═══
   Pure painting: fonts, the face and the companion, the blocks, and the two
   cards (stats and birthday). The dialog, picker and delivery live in
   js/sharecard.js; the template lists and palette resolution in
   js/sharecard-config.js. */
import { state } from './state.js';
import { $, faNum, faDigits } from './utils.js';
import { currentChar, getPhoto } from './profile.js';
import { dateToJalali, JALALI_MONTHS } from './jalali.js';
import { loadName, loadBirthday } from './store.js';
import { currentAge, daysLived, nextBirthdayCountdown } from './worlds-data.js';
import { QORQORI_URL, qorqoriArt } from './qorqori.js';
import {
  R, HAIRLINE, FONT_UI, FONT_MAD, dimsFor, clamp, parseColor, cssColor,
  mixColor, readable, rounded, fillRound, strokeRound, fitText, wrapText, drawIcon,
} from './sharecard-canvas.js';
import { palette, accentFor, MAX_METRICS, metricByKey } from './sharecard-config.js';

/* ═══ The face and the companion ═══ */

/* The reader's photo when there is one, their companion when there is not. The
   companion is drawn as its bust, not the animated sprite: an SVG loaded as an
   image cannot resolve the external sprite file behind the character, and the
   bust is the same companion at card size. */
async function faceImage() {
  const photo = getPhoto();
  if (photo) {
    const img = new Image();
    img.src = photo;
    try {
      await img.decode();
      return { img, url: '', photo: true };
    } catch { /* an unreadable photo falls back to the companion below */ }
  }
  const char = currentChar();
  if (!char || !char.svg) return null;
  /* The xmlns is not optional here. An SVG opened through an <img> is parsed as a
     standalone XML document, where the SVG namespace is not implicit the way it is
     for markup sitting inside an HTML page — without it the image simply fails to
     decode (`EncodingError`) and the card would go out headless. The explicit size
     is added for the same reason: nothing may depend on the browser's default
     300×150 box. */
  const svg = char.svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" ');
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return { img, url, photo: false };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

function drawFace(ctx, face, cx, cy, r, c) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = c.accentSoft;
  ctx.fill();
  if (face) {
    ctx.clip();
    ctx.drawImage(face.img, cx - r, cy - r, r * 2, r * 2);
  }
  ctx.restore();
  /* A ring, accent for a photo so the crop reads as deliberate. */
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = face && face.photo ? c.accent : c.border;
  ctx.stroke();
}

/* ── The companion, in the mood the window earned ──
   An SVG opened as an image resolves nothing outside itself, so the artwork
   cannot be referenced from the card: it is fetched once and travels into the
   document as a data URL, and the accents come from the same builder the page
   uses. That also means the palette variables fall back to their literal values
   here, which is why they are written as fallbacks in js/qorqori.js. */

let artPromise = null;

function artSource() {
  if (!artPromise) {
    artPromise = fetch(QORQORI_URL)
      .then(r => (r.ok ? r.blob() : null))
      .then(blob => blob ? new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        /* An unreadable file is a card without a companion, not a failed card. */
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

  const url = URL.createObjectURL(new Blob([qorqoriArt(expr, href, 400)], { type: 'image/svg+xml' }));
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

/* How the companion takes the window: nothing yet and it is asleep, a run worth
   being pleased about and it is up. The pose is a mirror of the numbers, never a
   decoration that has to be explained. */
function mascotMood(model) {
  const h = model.headline;
  if (!model.hasAny) return 'sleepy';
  if (h.bestStreak >= 7 || h.done >= 25 || (h.rate !== null && h.rate >= 85 && h.done >= 6)) return 'celebrating';
  if ((h.delta > 0 && h.done >= 5) || h.bestStreak >= 4) return 'proud';
  if (h.done >= 3 || h.activeDays >= 3 || h.focusMinutes > 0 || model.reading.minutes > 0) return 'happy';
  return 'determined';
}

/* ═══ What the card says ═══ */

/* The hero is the biggest thing the window can say, in the order a reader would
   want to read it: what got done, how long they sat with it, what they read,
   and how many days they turned up. It is chosen, not set, so a reader with no
   ticks yet still gets a card about the part they did do. */
function heroPick(model) {
  const h = model.headline;
  const order = [
    ['done', h.done],
    ['focus', h.focusMinutes],
    ['read', model.reading.minutes],
    ['active', h.activeDays],
  ];
  const win = order.find(([, v]) => v > 0);
  if (!win) return { key: '', v: faNum(0), l: 'بازه‌ای که هنوز شروع نشده' };
  const m = metricByKey(win[0]);
  return { key: win[0], v: faNum(m.value(model)) + (m.suffix || ''), l: m.label };
}

/* The row under the hero: the numbers the reader asked for, minus the one the
   hero already took, minus the ones with nothing behind them — a column of
   zeroes is not a statistic, it is a hole with a number in it. */
function secondaryStats(model, style) {
  const hero = heroPick(model);
  const items = style.metrics
    .filter(k => k !== hero.key)
    .map(metricByKey)
    .filter(Boolean)
    .map(m => ({ icon: m.icon, l: m.label, v: faNum(m.value(model)) + (m.suffix || ''), n: m.value(model) }))
    .filter(it => it.n > 0);
  return items.slice(0, MAX_METRICS);
}

/* The two ends of the category list: what the window leaned on and what it
   almost forgot. «درس بیشتر، پروژه کمتر» is a sentence the reader can act on; a
   full breakdown is a table the card has no room for. */
function categoryRows(model) {
  const cats = model.cats || [];
  if (!cats.length) return [];
  if (cats.length === 1) return [{ cat: cats[0], label: 'بیشترین' }];
  return [{ cat: cats[0], label: 'بیشترین' }, { cat: cats[cats.length - 1], label: 'کمترین' }];
}

function deltaSentence(model) {
  const h = model.headline;
  if (!h.done && !h.donePrev) return '';
  if (h.delta === 0) return 'هم‌اندازهٔ بازهٔ قبل';
  return `${faNum(Math.abs(h.delta))} کار ${h.delta > 0 ? 'بیشتر' : 'کمتر'} از بازهٔ قبل`;
}

/* The closing line answers what the window actually holds, the way the rest of
   the app speaks: it is the one place the card talks, so it is written from the
   numbers rather than pasted under them. */
function closingSentence(model) {
  const h = model.headline;
  if (!model.hasAny) return 'شروعش سخت‌ترین بخشه — یه کار کوچیک کافیه.';
  if (h.bestStreak >= 7) return `${faNum(h.bestStreak)} روز پیاپی — این ریتم رو نگه دار.`;
  if (h.focusMinutes >= 90 && h.focusMinutes >= h.done * 25) return 'این بازه بیشتر تمرکز بود تا فقط تیک زدن.';
  if (h.delta >= 5) return `از بازهٔ قبل ${faNum(h.delta)} کار جلوتری — همین‌جور ادامه بده.`;
  if (h.rate !== null && h.rate >= 80 && h.done >= 5) return 'تقریباً هر کاری که شروع کردی، تا آخر رفت.';
  if (model.reading.minutes >= 60) return `این بازه ${faNum(model.reading.minutes)} دقیقه کتاب خوندی.`;
  if (h.activeDays >= 10) return `${faNum(h.activeDays)} روز از این بازه یه قدم برداشتی.`;
  if (h.done > 0) return 'همین چند قدم کوچیک، مسیر رو جلو می‌بره.';
  return 'این بازه بیشتر تمرکز و مطالعه بود تا تیک زدن.';
}

/* A day on the card: «۴ مهر». The year is written the way a reader writes it —
   every digit, no grouping separator — because ۱۴۰۵ is a year, not a quantity. */
const jalaliDay = ts => {
  const j = dateToJalali(new Date(ts));
  return `${faDigits(j.jd)} ${JALALI_MONTHS[j.jm - 1]}`;
};

/* ═══ Laying the middle out ═══
   Blocks keep the height they asked for, the slack is shared into the gaps (no
   more than maxGap each, so two blocks never drift to opposite ends of the
   paper), and whatever is still left over is split above and below the group.
   That is the whole layout engine: it is what lets a card with no name, no
   categories or no chart still look composed rather than assembled. */
function layoutStack(blocks, top, bottom, { gap = 24, maxGap = 72 } = {}) {
  if (!blocks.length) return [];
  const room = Math.max(0, bottom - top);
  const total = blocks.reduce((s, b) => s + b.h, 0);
  const gaps = blocks.length - 1;
  const slack = Math.max(0, room - total);
  const g = gaps ? clamp(slack / gaps, gap, maxGap) : 0;
  const used = total + g * gaps;
  /* A stack taller than its room is squeezed rather than allowed to spill: the
     proportions survive, only the scale changes. */
  const scale = used > room ? room / used : 1;
  let y = top + Math.max(0, (room - used) / 2);
  return blocks.map(b => {
    const box = { h: b.h * scale, y, draw: b.draw };
    y += b.h * scale + g;
    return box;
  });
}

/* ═══ The bands ═══ */

/* Who the card is about, and which stretch of time it is about: the reader's
   face and name at the start edge, the window as a small pill under the name,
   and the app's name — quietly — in the far corner. */
function drawIdentity(ctx, d, c, face, model) {
  const r = d.portrait ? 56 : 46;
  const cy = d.cardTop + (d.portrait ? 84 : 70) + r;
  const ax = d.right - r;
  drawFace(ctx, face, ax, cy, r, c);

  /* The name's column runs from the avatar to the brand's corner. */
  const nameW = d.cw - (r * 2 + 26) - 170;
  let ny = cy + 8;
  if (state.userName) {
    ctx.textAlign = 'right';
    ctx.font = `700 ${d.portrait ? 40 : 34}px ${FONT_UI}`;
    ctx.fillStyle = c.text;
    ctx.fillText(fitText(ctx, state.userName, nameW), ax - r - 24, ny);
    ny += d.portrait ? 46 : 40;
  }

  const label = model.range.sub;
  ctx.font = `600 ${d.portrait ? 25 : 23}px ${FONT_UI}`;
  const pw = ctx.measureText(label).width + 46;
  const ph = d.portrait ? 48 : 44;
  const px = ax - r - 24 - pw;
  fillRound(ctx, px, ny, pw, ph, ph / 2, c.softFill);
  ctx.textAlign = 'center';
  ctx.fillStyle = c.onSoft;
  ctx.fillText(label, px + pw / 2, ny + ph / 2 + 8);

  /* And the days that pill stands for, beside it: «۹۰ روز گذشته» says how long
     the window was, this says which days it covers — the one thing a reader of
     a shared card cannot work out on their own. It shares the pill's line rather
     than opening a row of its own, so the identity band costs the hero nothing. */
  ctx.textAlign = 'right';
  ctx.font = `400 ${d.portrait ? 22 : 20}px ${FONT_UI}`;
  ctx.fillStyle = c.soft;
  ctx.fillText(
    fitText(ctx, `از ${jalaliDay(model.window.from)} تا ${jalaliDay(model.window.to)}`, d.cw * 0.42),
    px - 18, ny + ph / 2 + 8,
  );

  /* The wordmark: the corner is the one place the app signs the picture, and it
     signs it small. */
  ctx.textAlign = 'left';
  ctx.font = `700 ${d.portrait ? 32 : 28}px ${FONT_MAD}`;
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = c.accent;
  ctx.fillText('دفتَرچه', d.left, cy + 12);
  ctx.globalAlpha = 1;

  return { top: d.cardTop + 40, bottom: Math.max(cy + r, ny + ph) + 16 };
}

/* The emotional end of the card: a hairline, the sentence that answers the
   window, and the signature line under it. Anchored to the bottom of the paper
   rather than stacked on the cursor, so a tall card keeps its footer where a
   reader's eye expects a footer. */
function drawClosing(ctx, d, c, model) {
  const brandY = d.cardBottom - (d.portrait ? 74 : 56);
  const size = d.portrait ? 40 : 34;
  ctx.textAlign = 'center';
  ctx.font = `700 ${size}px ${FONT_UI}`;
  const lines = wrapText(ctx, closingSentence(model), d.cw - 40, 2);

  const lastLine = brandY - (d.portrait ? 74 : 62);
  const firstLine = lastLine - (lines.length - 1) * size * 1.5;
  const divY = firstLine - size * 1.9;

  ctx.fillStyle = c.grid;
  ctx.fillRect(d.left, divY, d.cw, 2);

  ctx.fillStyle = c.text;
  lines.forEach((ln, i) => ctx.fillText(ln, d.cx, firstLine + i * size * 1.5));

  ctx.font = `400 ${d.portrait ? 24 : 22}px ${FONT_UI}`;
  ctx.fillStyle = c.soft;
  ctx.fillText('ساخته‌شده با دفتَرچه', d.cx, brandY);

  return { top: divY - 30 };
}

const drawDeltaChip = (ctx, d, c, text, y, cx = d.cx) => {
  ctx.textAlign = 'center';
  ctx.font = `600 ${d.portrait ? 26 : 24}px ${FONT_UI}`;
  const w = ctx.measureText(text).width + 52;
  const h = d.portrait ? 52 : 48;
  fillRound(ctx, cx - w / 2, y, w, h, h / 2, c.softFill);
  ctx.fillStyle = c.onSoft;
  ctx.fillText(text, cx, y + h / 2 + 9);
};

/* ═══ The card ═══ */

async function fontsReady() {
  if (!document.fonts || !document.fonts.load) return;
  const mad = [340, 260, 220, 190, 160, 120, 96, 60, 48, 40];
  const ui = [40, 34, 30, 26, 24, 23, 22, 20, 19, 18];
  try {
    await Promise.all([
      ...mad.map(s => document.fonts.load(`700 ${s}px ${FONT_MAD}`)),
      ...ui.flatMap(s => [
        document.fonts.load(`700 ${s}px ${FONT_UI}`),
        document.fonts.load(`600 ${s}px ${FONT_UI}`),
        document.fonts.load(`400 ${s}px ${FONT_UI}`),
      ]),
    ]);
  } catch { /* a font that will not load still paints, in the system fallback */ }
}

/* ── The blocks ──
   Each one is a height and a way to draw itself at a given y. They are built
   from the model and the room they were given, which is why a layout can ask for
   a block in one line and trust it to fit. */

function blockMascot(ctx, d, c, mascot, h) {
  return {
    h,
    draw(y) {
      if (!mascot) return;
      const w = h;
      ctx.save();
      /* A soft shadow on the ground under it: the companion stands on the card
         rather than floating over it. */
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = c.text;
      ctx.beginPath();
      ctx.ellipse(d.cx, y + h - h * 0.035, w * 0.32, h * 0.035, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.drawImage(mascot.img, d.cx - w / 2, y, w, h);
    },
  };
}

/* The number the card leads with. Its size is derived from the room that is
   actually left above the label and the comparison chip, and then trimmed until
   the digits themselves fit the width — a four-digit window («۱۲۳۴ کار») is not
   allowed to run off the paper, it is allowed to be smaller. */
function fitFontSize(ctx, str, maxW, start, min, font) {
  let size = Math.max(min, Math.round(start));
  for (;;) {
    ctx.font = `700 ${size}px ${font}`;
    if (size <= min || ctx.measureText(str).width <= maxW) return size;
    size -= 4;
  }
}

function blockHero(ctx, d, c, model, hero, h, { showDelta = false } = {}) {
  const delta = showDelta ? deltaSentence(model) : '';
  const chipH = delta ? (d.portrait ? 52 : 48) : 0;
  return {
    h,
    draw(y) {
      const labelBase = y + h - chipH - (chipH ? 16 : 0);
      const numberBase = labelBase - (d.portrait ? 58 : 48);
      const size = fitFontSize(ctx, hero.v, d.cw - 60, (numberBase - y) / 0.78, 84, FONT_MAD);
      ctx.textAlign = 'center';
      ctx.font = `700 ${size}px ${FONT_MAD}`;
      ctx.fillStyle = c.accent;
      ctx.fillText(hero.v, d.cx, numberBase);
      ctx.font = `400 ${d.portrait ? 32 : 29}px ${FONT_UI}`;
      ctx.fillStyle = c.soft;
      ctx.fillText(fitText(ctx, hero.l, d.cw - 80), d.cx, labelBase);
      if (delta) drawDeltaChip(ctx, d, c, delta, y + h - chipH);
    },
  };
}

function blockStats(ctx, d, c, items) {
  const h = d.portrait ? 158 : 132;
  return {
    h,
    draw(y) {
      fillRound(ctx, d.left, y, d.cw, h, 38, c.bg);
      strokeRound(ctx, d.left + 1, y + 1, d.cw - 2, h - 2, 37, c.border, 2);
      const n = items.length;
      const colW = d.cw / n;
      const icon = d.portrait ? 52 : 46;
      items.forEach((it, i) => {
        const cx = d.cx + colW * ((n - 1) / 2 - i);
        fillRound(ctx, cx - icon / 2, y + (d.portrait ? 24 : 20), icon, icon, icon * 0.34, c.softFill);
        drawIcon(ctx, it.icon, cx, y + (d.portrait ? 24 : 20) + icon / 2, icon * 0.52, c.onSoft);
        ctx.textAlign = 'center';
        ctx.font = `700 ${d.portrait ? 54 : 46}px ${FONT_MAD}`;
        ctx.fillStyle = c.text;
        ctx.fillText(it.v, cx, y + h - (d.portrait ? 48 : 40));
        ctx.font = `400 ${d.portrait ? 22 : 20}px ${FONT_UI}`;
        ctx.fillStyle = c.soft;
        ctx.fillText(fitText(ctx, it.l, colW - 26), cx, y + h - (d.portrait ? 16 : 13));
        /* The separators mirror each other about the axis: a column boundary,
           drawn solid because a dashed rule reads as something not filled in. */
        if (i > 0) {
          const sx = d.cx + colW * ((n - 1) / 2 - i + 0.5);
          ctx.fillStyle = c.grid;
          ctx.fillRect(sx - 1, y + 28, 2, h - 60);
        }
      });
    },
  };
}

function blockCats(ctx, d, c, rows, topCount) {
  const h = 58 + rows.length * 62;
  return {
    h,
    draw(y) {
      ctx.textAlign = 'right';
      ctx.font = `600 ${d.portrait ? 26 : 25}px ${FONT_UI}`;
      ctx.fillStyle = c.soft;
      ctx.fillText('دسته‌ها', d.right, y + 26);
      ctx.textAlign = 'left';
      ctx.font = `400 21px ${FONT_UI}`;
      ctx.fillText('سهم این بازه', d.left, y + 26);

      const trackEnd = d.right - 130;
      const trackStart = d.left + 190;
      const trackW = Math.max(80, trackEnd - trackStart);
      rows.forEach((row, i) => {
        const ry = y + 52 + i * 62;
        const hue = readable(row.cat.color, c.surface, 2, c.accent);
        ctx.textAlign = 'right';
        ctx.font = `600 25px ${FONT_UI}`;
        ctx.fillStyle = c.text;
        ctx.fillText(fitText(ctx, row.cat.label, 120), d.right, ry + 22);
        ctx.font = `400 19px ${FONT_UI}`;
        ctx.fillStyle = c.soft;
        ctx.fillText(row.label, d.right, ry + 50);
        fillRound(ctx, trackEnd - trackW, ry + 8, trackW, 18, 9, c.grid);
        const w = Math.max(18, (row.cat.count / topCount) * trackW);
        fillRound(ctx, trackEnd - w, ry + 8, w, 18, 9, hue);
        ctx.textAlign = 'left';
        ctx.font = `700 23px ${FONT_UI}`;
        ctx.fillStyle = c.soft;
        ctx.fillText(`${faNum(row.cat.count)} کار`, d.left, ry + 24);
      });
    },
  };
}

/* The shape of the window: the one block that grows, so a tall card is filled by
   the window itself rather than by empty space. Oldest on the right, the way the
   app's own chart reads, today in full accent and every other bar quieter. */
function blockChart(ctx, d, c, model, h) {
  const buckets = model.buckets;
  return {
    h,
    draw(y) {
      const n = Math.max(buckets.length, 1);
      const max = Math.max(...buckets.map(b => b.done), 1);
      ctx.textAlign = 'right';
      ctx.font = `600 25px ${FONT_UI}`;
      ctx.fillStyle = c.soft;
      ctx.fillText('روند بازه', d.right, y + 26);
      ctx.textAlign = 'left';
      ctx.font = `400 20px ${FONT_UI}`;
      if (max > 1) ctx.fillText(`بیشترین: ${faNum(max)} کار`, d.left, y + 26);

      const base = y + h - 4;
      const gap = n > 20 ? 6 : n > 8 ? 14 : 24;
      const bw = Math.max(6, (d.cw - gap * (n - 1)) / n);
      const top = y + 56;
      const barH = Math.max(24, base - top);
      const stub = cssColor(mixColor(parseColor(c.grid) || [0, 0, 0, 0.12], parseColor(c.surface) || [255, 255, 255, 1], 0.35));
      buckets.forEach((b, i) => {
        const x = d.right - bw - i * (bw + gap);
        if (!b.done) {
          fillRound(ctx, x, base - 7, bw, 7, 3.5, stub);
          return;
        }
        const bh = 16 + (b.done / max) * (barH - 16);
        ctx.save();
        ctx.globalAlpha = b.today ? 1 : 0.4;
        fillRound(ctx, x, base - bh, bw, bh, Math.min(9, bw / 2), c.accent);
        ctx.restore();
      });
      ctx.fillStyle = c.grid;
      ctx.fillRect(d.left, base + 2, d.cw, 3);
    },
  };
}

/* The hero band of «کلاسیک»: the companion and the number as one pair, standing
   together on the card's axis. The number's size comes from the room above the
   label — height, not width, is what makes a figure read as the hero — and the
   pair is then centred as a whole, so the companion sits at the number's
   shoulder instead of drifting to the far edge of the paper. */
function blockHeroBand(ctx, d, c, model, hero, mascot, h) {
  const delta = deltaSentence(model);
  const chipH = delta ? 48 : 0;
  const mh = mascot ? Math.min(h * 0.66, 240) : 0;
  const room = d.cw - mh - 40;          // the width the digits may use
  return {
    h,
    draw(y) {
      const labelBase = y + h - chipH - 14;
      const numberBase = labelBase - 50;
      const size = fitFontSize(ctx, hero.v, room, (numberBase - y) / 0.78, 90, FONT_MAD);
      ctx.font = `700 ${size}px ${FONT_MAD}`;
      const numW = ctx.measureText(hero.v).width;
      const groupW = numW + (mascot ? mh + 40 : 0);
      const groupRight = d.cx + groupW / 2;      /* the pair, centred on the axis */
      const numCx = groupRight - (mascot ? mh + 40 : 0) - numW / 2;

      if (mascot) {
        ctx.save();
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = c.text;
        ctx.beginPath();
        ctx.ellipse(groupRight - mh / 2, y + (h + mh) / 2 - 4, mh * 0.3, mh * 0.032, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.drawImage(mascot.img, groupRight - mh, y + (h - mh) / 2, mh, mh);
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = c.accent;
      ctx.fillText(hero.v, numCx, numberBase);
      ctx.font = `400 29px ${FONT_UI}`;
      ctx.fillStyle = c.soft;
      ctx.fillText(fitText(ctx, hero.l, d.cw * 0.7), d.cx, labelBase);
      if (delta) drawDeltaChip(ctx, d, c, delta, y + h - chipH);
    },
  };
}

/* The blocks a layout puts between the identity and the closing line. The room
   is what the two bands left behind, and every height below is a fraction of it
   — so the same code composes a square card and a story. */
function planBlocks(ctx, layout, d, c, model, mascot, room, style) {
  const hero = heroPick(model);
  const stats = secondaryStats(model, style);
  const rows = layout === 'dense' ? categoryRows(model) : [];

  /* «شاخص» spends everything on one figure: no numbers beside it, no categories,
     no chart — the room the other layouts divide is what makes this one loud. */
  if (layout === 'hero') {
    const mascotH = clamp(room * 0.3, 190, 280);
    const heroH = clamp(room * 0.56, 240, 460);
    return [
      blockMascot(ctx, d, c, mascot, mascotH),
      blockHero(ctx, d, c, model, hero, heroH),
    ];
  }

  /* «فشرده» is the story: the same blocks as «کلاسیک» plus the categories, with
     the chart last and allowed to grow — it is what turns the extra height of a
     9:16 paper into the shape of the window instead of a gap. */
  if (layout === 'dense') {
    const mascotH = clamp(room * 0.22, 230, 360);
    const heroH = clamp(room * 0.24, 210, 330);
    const statsH = stats.length ? (d.portrait ? 158 : 132) : 0;
    const catsH = rows.length ? 58 + rows.length * 62 : 0;
    const count = (statsH ? 1 : 0) + (catsH ? 1 : 0) + 2;
    const chartH = clamp(room - (mascotH + heroH + statsH + catsH) - 30 * (count - 1), 150, 520);
    const blocks = [
      blockMascot(ctx, d, c, mascot, mascotH),
      blockHero(ctx, d, c, model, hero, heroH, { showDelta: true }),
    ];
    if (stats.length) blocks.push(blockStats(ctx, d, c, stats));
    if (rows.length) blocks.push(blockCats(ctx, d, c, rows, Math.max(rows[0].cat.count, 1)));
    blocks.push(blockChart(ctx, d, c, model, chartH));
    return blocks;
  }

  /* «کلاسیک»: the companion and the number share a band — facing each other
     across it — and the slip of numbers sits under them. The number is given the
     most room of anything on the card, which is the whole point of a hero. */
  const heroH = clamp(room * 0.68, 260, 460);
  const blocks = [blockHeroBand(ctx, d, c, model, hero, mascot, heroH)];
  if (stats.length) blocks.push(blockStats(ctx, d, c, stats));
  return blocks;
}

async function paintCard(model, style) {
  const d = dimsFor(style.layout);
  const canvas = document.createElement('canvas');
  canvas.width = d.W;
  canvas.height = d.H;
  const ctx = canvas.getContext('2d');
  const c = accentFor(palette(), style.accent);
  const [face, mascot] = await Promise.all([faceImage(), mascotImage(mascotMood(model))]);

  try {
    ctx.direction = 'rtl';
    ctx.textBaseline = 'alphabetic';

    /* Paper, then the card, then the accent hairline that holds its top edge. */
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, d.W, d.H);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.20)';
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 20;
    rounded(ctx, d.pad, d.pad, d.W - 2 * d.pad, d.H - 2 * d.pad, R);
    ctx.fillStyle = c.surface;
    ctx.fill();
    ctx.restore();

    ctx.save();
    rounded(ctx, d.pad, d.pad, d.W - 2 * d.pad, d.H - 2 * d.pad, R);
    ctx.clip();
    ctx.fillStyle = c.accent;
    ctx.fillRect(d.pad, d.pad, d.W - 2 * d.pad, HAIRLINE);
    ctx.restore();

    const band = drawIdentity(ctx, d, c, face, model);
    const foot = drawClosing(ctx, d, c, model);

    const blocks = planBlocks(ctx, style.layout, d, c, model, mascot, Math.max(0, foot.top - band.bottom), style);
    layoutStack(blocks, band.bottom, foot.top, {
      gap: d.portrait ? 30 : 24,
      maxGap: style.layout === 'hero' ? 110 : d.portrait ? 84 : 72,
    }).forEach(b => b.draw(b.y));
  } finally {
    if (face && face.url) URL.revokeObjectURL(face.url);
    if (mascot && mascot.url) URL.revokeObjectURL(mascot.url);
  }

  return canvas;
}

/* ═══ The birthday card ═══
   The same paper and palette as the stats card, for the one day the app dresses
   the whole page: the name, the age and the count of days, under a garland and
   over a cake. It is square like «کلاسیک» and it follows the same template, so a
   reader who picked a rose card for their stats gets a rose birthday card too.
   The only thing of theirs on it is the name they typed. */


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

/* A garland across the card: one slack line and the flags that hang from it,
   alternating between the accent and its soft fill so the row never reads as a
   single stripe. */
function drawBunting(ctx, d, c, y) {
  const w = d.right - d.left;
  ctx.save();
  ctx.strokeStyle = c.border;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(d.left, y);
  ctx.quadraticCurveTo(d.cx, y + 54, d.right, y);
  ctx.stroke();
  const n = 11;
  const flagW = 58;
  const flagH = 62;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = d.left + w * t;
    /* The point on the curve at t, so a flag hangs from the string it is tied
       to rather than from a straight line under it. */
    const py = y + 108 * t * (1 - t);
    ctx.beginPath();
    ctx.moveTo(x - flagW / 2, py);
    ctx.lineTo(x + flagW / 2, py);
    ctx.lineTo(x, py + flagH);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? c.accent : c.softFill;
    ctx.fill();
  }
  ctx.restore();
}

/* Confetti is thrown on a ring around the cake instead of across the card: the
   name and the numbers need quiet paper, and a ring is what a camera sees when
   the table is shaken. Positions come from a fixed seed, so the same card is
   painted twice the same way. */
function drawBirthdayConfetti(ctx, d, c, cy) {
  let seed = 20250822;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const colors = [c.accent, c.accent, c.softFill];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + 0.35;
    const x = d.cx + Math.cos(a) * 400 + (rnd() - 0.5) * 44;
    const y = cy + Math.sin(a) * 246 + (rnd() - 0.5) * 44;
    if (x < d.left - 10 || x > d.right + 10) continue;
    if (y < d.cardTop + 120 || y > d.cardBottom - 90) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rnd() * Math.PI);
    ctx.globalAlpha = 0.45 + rnd() * 0.35;
    ctx.fillStyle = colors[i % colors.length];
    const kind = i % 3;
    if (kind === 0) ctx.fillRect(-4, -9, 8, 18);
    else if (kind === 1) { ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill(); }
    else {
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(6, 6);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

/* Three tiers, icing that drips a little, sprinkles and five candles. Drawn,
   not fetched: the card has to survive a share sheet with no network. */
function drawBirthdayCake(ctx, cx, baseY, w, c) {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, baseY, w * 0.62, 16, 0, 0, Math.PI * 2);
  ctx.fillStyle = c.softFill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = c.border;
  ctx.stroke();

  const tiers = [
    { w, h: w * 0.30 },
    { w: w * 0.74, h: w * 0.24 },
    { w: w * 0.50, h: w * 0.20 },
  ];
  let top = baseY - 4;
  tiers.forEach((t, i) => {
    top -= t.h;
    const x = cx - t.w / 2;
    fillRound(ctx, x, top, t.w, t.h, 20, c.surface);
    strokeRound(ctx, x, top, t.w, t.h, 20, c.border, 3);
    ctx.save();
    rounded(ctx, x, top, t.w, t.h, 20);
    ctx.clip();
    const bandH = t.h * 0.34;
    ctx.fillStyle = i % 2 ? c.softFill : c.accentSoft;
    ctx.fillRect(x, top, t.w, bandH);
    const scallop = t.w / 6;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.arc(x + scallop * (k + 0.5), top + bandH, scallop * 0.5, 0, Math.PI);
      ctx.fill();
    }
    for (let k = 0; k < Math.floor(t.w / 42); k++) {
      ctx.save();
      ctx.translate(x + 26 + k * 38, top + bandH * 0.46);
      ctx.rotate(-0.6);
      ctx.fillStyle = k % 2 ? c.accent : c.soft;
      ctx.fillRect(-3, -8, 6, 16);
      ctx.restore();
    }
    ctx.restore();
  });

  /* Five candles, evenly spread over the top tier. The glow is the flame's own
     colour blurred, so a dark palette gets a candlelit card rather than five
     stickers. */
  const topW = tiers[2].w;
  const gap = topW / 5;
  const onAccent = readable(c.text, c.accent, 4.5, '#fff');
  for (let i = 0; i < 5; i++) {
    const x = cx - topW / 2 + gap * (i + 0.5);
    fillRound(ctx, x - 5, top - 54, 10, 56, 4, c.accent);
    ctx.save();
    ctx.strokeStyle = onAccent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, top - 54);
    ctx.lineTo(x, top - 62);
    ctx.stroke();
    ctx.shadowColor = c.accent;
    ctx.shadowBlur = 32;
    ctx.beginPath();
    ctx.ellipse(x, top - 76, 9, 15, 0, 0, Math.PI * 2);
    ctx.fillStyle = c.accent;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawStatChip(ctx, x, y, w, h, c, value, label) {
  fillRound(ctx, x, y, w, h, 28, c.softFill);
  strokeRound(ctx, x, y, w, h, 28, c.border, 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = c.onSoft;
  ctx.font = `700 46px ${FONT_MAD}`;
  ctx.fillText(value, x + w / 2, y + 60);
  ctx.fillStyle = c.soft;
  ctx.font = `600 23px ${FONT_UI}`;
  ctx.fillText(label, x + w / 2, y + h - 20);
}

function paintBirthdayCard(style) {
  const d = dimsFor('classic');
  const m = birthdayModel();
  const canvas = document.createElement('canvas');
  canvas.width = d.W;
  canvas.height = d.H;
  const ctx = canvas.getContext('2d');
  const c = accentFor(palette(), style.accent);

  ctx.direction = 'rtl';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, d.W, d.H);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.20)';
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 20;
  rounded(ctx, d.pad, d.pad, d.W - 2 * d.pad, d.H - 2 * d.pad, R);
  ctx.fillStyle = c.surface;
  ctx.fill();
  ctx.restore();

  ctx.save();
  rounded(ctx, d.pad, d.pad, d.W - 2 * d.pad, d.H - 2 * d.pad, R);
  ctx.clip();
  ctx.fillStyle = c.accent;
  ctx.fillRect(d.pad, d.pad, d.W - 2 * d.pad, HAIRLINE);
  drawBirthdayConfetti(ctx, d, c, 640);
  drawBunting(ctx, d, c, d.cardTop + 72);
  ctx.restore();

  /* The name is the headline; without one the day itself takes it, because a
     card addressed to nobody is worse than a card that just says it. */
  ctx.textAlign = 'center';
  ctx.fillStyle = c.text;
  ctx.font = `700 82px ${FONT_MAD}`;
  const title = fitText(ctx, m.name || 'تولدت مبارک', d.cw - 60);
  ctx.fillText(title, d.cx, 352);

  if (m.name) {
    ctx.font = `700 34px ${FONT_MAD}`;
    ctx.fillStyle = c.accent;
    ctx.fillText('تولدت مبارک', d.cx, 300);
  }

  const j = m.date;
  if (j) {
    ctx.font = `600 30px ${FONT_UI}`;
    ctx.fillStyle = c.soft;
    ctx.fillText(`${faNum(j.jd)} ${JALALI_MONTHS[j.jm - 1]}`, d.cx, 408);
  }

  drawBirthdayCake(ctx, d.cx, 760, 340, c);

  /* The numbers, as the same little cards the world card uses: the count of
     days is the one nobody can recite, so it comes first. */
  const chips = [];
  if (m.days !== null) chips.push([faNum(m.days), 'روز زندگی']);
  if (m.age !== null) chips.push([faNum(m.age), 'سالگی']);
  /* Zero would print «۰ روز تا تولد» on the one day the card is for, so the
     countdown only earns its chip when there is something to count. */
  if (m.days !== null && m.countdown) chips.push([faNum(m.countdown), 'روز تا تولد']);
  if (chips.length) {
    const gap = chips.length > 2 ? 26 : 34;
    const w = (d.cw - gap * (chips.length - 1)) / chips.length;
    const x0 = d.left;
    chips.forEach(([value, label], i) => {
      drawStatChip(ctx, x0 + i * (w + gap), 796, w, 114, c, value, label);
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = c.accent;
  ctx.font = `700 30px ${FONT_MAD}`;
  ctx.fillText('دفتَرچه', d.cx, 946);
  ctx.fillStyle = c.soft;
  ctx.font = `400 21px ${FONT_UI}`;
  ctx.fillText('هر روزت یه صفحهٔ تازه', d.cx, 974);

  return canvas;
}


export { fontsReady, paintCard, paintBirthdayCard };
