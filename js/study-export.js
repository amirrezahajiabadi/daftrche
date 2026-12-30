/* ═══ Study Schedule Export (PNG Image & Offline PDF) ═══
   Renders the weekly 2-hour timetable or daily schedule onto a themed high-DPI
   canvas and exports either as PNG or as a standalone single-page PDF 1.4 file
   (embedding the rendered JPEG stream with zero external dependencies). */

import { formatJalaliDate } from './jalali.js';
import { saveAndShareBlob } from './native.js';
import {
  FONT_UI,
  FONT_MAD,
  parseColor,
  cssColor,
  readable,
  fillRound,
  strokeRound,
  fitText,
} from './sharecard-canvas.js';
import {
  STUDY_TIME_SLOTS,
  STUDY_ROLES,
  getStudyRoleLabels,
  getTodayClasses,
  buildWeeklyTimetable,
  iranianWeekdayFromKey,
} from './study-logic.js';
import { faNum, formatClock } from './utils.js';

const TOKEN_CSS_VAR = {
  accent: '--color-accent',
  success: '--color-success',
  warning: '--color-warning',
  danger: '--color-danger',
  info: '--color-info',
};

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const bg = parseColor(cs.getPropertyValue('--color-bg')) || [248, 246, 242, 1];
  const surface = parseColor(cs.getPropertyValue('--color-surface')) || [255, 255, 255, 1];
  const surface2 = parseColor(cs.getPropertyValue('--color-surface-2')) || [241, 238, 232, 1];
  const text = parseColor(cs.getPropertyValue('--color-text')) || [24, 24, 27, 1];
  const muted = parseColor(cs.getPropertyValue('--color-text-muted')) || [113, 113, 122, 1];
  const border = parseColor(cs.getPropertyValue('--color-border')) || [212, 212, 216, 1];
  const accent = parseColor(cs.getPropertyValue('--color-accent')) || [59, 130, 246, 1];

  const courses = {};
  for (const [token, varName] of Object.entries(TOKEN_CSS_VAR)) {
    courses[token] = parseColor(cs.getPropertyValue(varName)) || accent;
  }

  return { bg, surface, surface2, text, muted, border, accent, courses };
}

/**
 * Builds a minimal, valid single-page PDF 1.4 binary wrapping a baseline JPEG stream.
 * Zero DOM dependencies — 100% deterministic & Node-testable.
 * @param {Uint8Array} jpegBytes
 * @param {number} imgWidth
 * @param {number} imgHeight
 * @returns {Uint8Array}
 */
export function buildPdfFromJpeg(jpegBytes, imgWidth, imgHeight) {
  if (!(jpegBytes instanceof Uint8Array) || jpegBytes.length === 0) {
    throw new Error('Invalid JPEG payload');
  }
  const w = Math.max(1, Math.round(Number(imgWidth) || 842));
  const h = Math.max(1, Math.round(Number(imgHeight) || 595));

  // Scale page to 842pt wide (A4 landscape width) with exact image aspect ratio
  const pageW = 842;
  const pageH = Math.max(240, Math.round((pageW * h) / w));

  const enc = new TextEncoder();
  const chunks = [];
  let byteLen = 0;
  const pushBytes = arr => {
    chunks.push(arr);
    byteLen += arr.length;
  };
  const pushStr = s => pushBytes(enc.encode(s));

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  const offsets = [0];
  const startObj = id => {
    offsets[id] = byteLen;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  startObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  endObj();

  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] `
    + `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`
  );
  endObj();

  startObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} `
    + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream');
  endObj();

  const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  startObj(5);
  pushStr(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream`);
  endObj();

  const xrefOffset = byteLen;
  pushStr(`xref\n0 6\n0000000000 65535 f \n`);
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(byteLen);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

function decodeBase64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function drawHeader(ctx, { width, pad, pal, title, subtitle, badgeText }) {
  const headerH = 84;
  fillRound(ctx, pad, pad, width - pad * 2, headerH, 16, cssColor(pal.surface));
  strokeRound(ctx, pad, pad, width - pad * 2, headerH, 16, cssColor(pal.border, 0.7), 1.5);

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  // Right side: Title + subtitle
  const rightX = width - pad - 24;
  ctx.font = `700 24px ${FONT_MAD}`;
  ctx.fillStyle = cssColor(pal.text);
  fitText(ctx, title, rightX, pad + 30, width * 0.56);

  ctx.font = `500 14px ${FONT_UI}`;
  ctx.fillStyle = cssColor(pal.muted);
  fitText(ctx, subtitle, rightX, pad + 58, width * 0.56);

  // Left side: Brand + optional badge
  ctx.textAlign = 'left';
  const leftX = pad + 24;
  ctx.font = `700 16px ${FONT_MAD}`;
  ctx.fillStyle = cssColor(pal.accent);
  ctx.fillText('دَفتَرچه', leftX, pad + (badgeText ? 30 : 42));

  if (badgeText) {
    ctx.font = `600 13px ${FONT_UI}`;
    const tw = Math.ceil(ctx.measureText(badgeText).width) + 22;
    fillRound(ctx, leftX, pad + 44, tw, 26, 999, cssColor(pal.accent, 0.14));
    ctx.fillStyle = cssColor(pal.accent);
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, leftX + tw / 2, pad + 57);
  }
  ctx.restore();

  return pad + headerH + 16;
}

function drawFooter(ctx, { width, height, pad, pal }) {
  ctx.save();
  ctx.direction = 'rtl';
  ctx.font = `500 12px ${FONT_UI}`;
  ctx.fillStyle = cssColor(pal.muted, 0.85);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ساخته‌شده با دَفتَرچه · برنامهٔ کلاسی', width / 2, height - pad / 2 - 4);
  ctx.restore();
}

function drawWeeklyCanvas(data, todayKeyStr, parityFilter, pal) {
  const timetable = buildWeeklyTimetable(data.courses, todayKeyStr, { parityFilter });
  const slots = timetable.slots;
  const days = timetable.days;

  const width = 1280;
  const pad = 28;
  const dayColW = 132;
  const gridW = width - pad * 2;
  const slotColW = (gridW - dayColW) / slots.length;
  const slotHeadH = 54;
  const pillH = 68;
  const pillGap = 8;
  const cellPadY = 10;
  const extraBarH = 34;

  const rowHeights = days.map(d => {
    const maxPills = Math.max(1, ...d.cells.map(c => c.length));
    const mainH = Math.max(88, maxPills * pillH + (maxPills - 1) * pillGap + cellPadY * 2);
    return mainH + (d.extraSessions.length ? extraBarH : 0);
  });

  const bodyH = slotHeadH + rowHeights.reduce((a, b) => a + b, 0);
  const height = pad + 84 + 16 + bodyH + 44;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = cssColor(pal.bg);
  ctx.fillRect(0, 0, width, height);

  const labels = getStudyRoleLabels(data.role);
  const todayDate = new Date(`${todayKeyStr}T12:00:00`);
  const jalaliToday = Number.isNaN(todayDate.getTime()) ? '' : formatJalaliDate(todayDate);
  const parityLabel = parityFilter === 'even' ? 'هفتهٔ زوج' : parityFilter === 'odd' ? 'هفتهٔ فرد' : '';
  const subtitle = [data.activeSemester || labels.periodDefault, jalaliToday].filter(Boolean).join(' · ');

  const topY = drawHeader(ctx, {
    width,
    pad,
    pal,
    title: data.role === STUDY_ROLES.SCHOOL ? 'برنامهٔ هفتگی مدرسه' : 'برنامهٔ هفتگی دانشگاه',
    subtitle,
    badgeText: parityLabel,
  });

  // Outer table card
  fillRound(ctx, pad, topY, gridW, bodyH, 16, cssColor(pal.surface));
  strokeRound(ctx, pad, topY, gridW, bodyH, 16, cssColor(pal.border, 0.75), 1.5);

  // Header row (RTL: day column on the right, slots 0..5 right-to-left)
  ctx.save();
  ctx.fillStyle = cssColor(pal.surface2, 0.9);
  fillRound(ctx, pad, topY, gridW, slotHeadH, 16, cssColor(pal.surface2, 0.9));
  ctx.fillRect(pad, topY + slotHeadH - 14, gridW, 14);

  const dayX = pad + gridW - dayColW;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 15px ${FONT_UI}`;
  ctx.fillStyle = cssColor(pal.text);
  ctx.fillText('روز / ساعت', dayX + dayColW / 2, topY + slotHeadH / 2);

  for (let i = 0; i < slots.length; i++) {
    const sx = dayX - (i + 1) * slotColW;
    ctx.strokeStyle = cssColor(pal.border, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx + slotColW, topY);
    ctx.lineTo(sx + slotColW, topY + bodyH);
    ctx.stroke();

    ctx.font = `700 15px ${FONT_MAD}`;
    ctx.fillStyle = cssColor(pal.accent);
    ctx.fillText(slots[i].label, sx + slotColW / 2, topY + 21);

    ctx.font = `500 11px ${FONT_UI}`;
    ctx.fillStyle = cssColor(pal.muted);
    ctx.fillText(slots[i].rangeLabel, sx + slotColW / 2, topY + 40);
  }
  ctx.restore();

  // Day rows
  let curY = topY + slotHeadH;
  for (let r = 0; r < days.length; r++) {
    const d = days[r];
    const rowH = rowHeights[r];

    // Row divider
    ctx.strokeStyle = cssColor(pal.border, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, curY);
    ctx.lineTo(pad + gridW, curY);
    ctx.stroke();

    if (d.isToday) {
      ctx.fillStyle = cssColor(pal.accent, 0.05);
      ctx.fillRect(pad, curY, gridW, rowH);
    }

    // Day name cell on the right
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 16px ${FONT_UI}`;
    ctx.fillStyle = d.isToday ? cssColor(pal.accent) : cssColor(pal.text);
    ctx.fillText(d.dayName, dayX + dayColW / 2, curY + rowH / 2 - (d.isToday ? 8 : 0));
    if (d.isToday) {
      ctx.font = `600 11px ${FONT_UI}`;
      ctx.fillStyle = cssColor(pal.accent);
      ctx.fillText('امروز', dayX + dayColW / 2, curY + rowH / 2 + 12);
    }
    ctx.restore();

    // Slot cells
    for (let i = 0; i < slots.length; i++) {
      const cellItems = d.cells[i];
      if (!cellItems.length) continue;
      const sx = dayX - (i + 1) * slotColW;
      for (let k = 0; k < cellItems.length; k++) {
        const s = cellItems[k];
        const px = sx + 6;
        const py = curY + cellPadY + k * (pillH + pillGap);
        const pw = slotColW - 12;
        const cRgb = pal.courses[s.colorToken] || pal.accent;

        fillRound(ctx, px, py, pw, pillH, 10, cssColor(cRgb, 0.13));
        strokeRound(ctx, px, py, pw, pillH, 10, cssColor(cRgb, 0.48), 1.2);
        // Right accent bar
        fillRound(ctx, px + pw - 5, py + 6, 3.5, pillH - 12, 2, cssColor(cRgb));

        ctx.save();
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.font = `700 13.5px ${FONT_UI}`;
        ctx.fillStyle = cssColor(pal.text);
        fitText(ctx, s.courseName, px + pw - 12, py + 22, pw - 20);

        ctx.font = `500 11.5px ${FONT_UI}`;
        ctx.fillStyle = cssColor(pal.muted);
        const pTxt = s.parity === 'even' ? ' · زوج' : s.parity === 'odd' ? ' · فرد' : '';
        const meta = [s.timeLabel, s.room].filter(Boolean).join(' · ') + pTxt;
        fitText(ctx, meta, px + pw - 12, py + 45, pw - 20);
        ctx.restore();
      }
    }

    if (d.extraSessions.length) {
      ctx.save();
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `500 12px ${FONT_UI}`;
      ctx.fillStyle = cssColor(pal.muted);
      const extraText = 'سایر ساعت‌ها: ' + d.extraSessions
        .map(s => `${s.courseName} (${s.timeLabel}${s.room ? ` · ${s.room}` : ''})`)
        .join('، ');
      fitText(ctx, extraText, dayX - 12, curY + rowH - extraBarH / 2, gridW - dayColW - 24);
      ctx.restore();
    }

    curY += rowH;
  }

  drawFooter(ctx, { width, height, pad, pal });
  return canvas;
}

function drawDailyCanvas(data, todayKeyStr, pal) {
  const active = (Array.isArray(data.courses) ? data.courses : []).filter(c => c && !c.deletedAt);
  const todayClasses = getTodayClasses(active, todayKeyStr);
  const dow = iranianWeekdayFromKey(todayKeyStr);
  const todayDate = new Date(`${todayKeyStr}T12:00:00`);
  const jalaliToday = Number.isNaN(todayDate.getTime()) ? '' : formatJalaliDate(todayDate);

  const width = 920;
  const pad = 28;
  const slotBarH = 54;
  const cardH = 74;
  const cardGap = 10;
  const listH = todayClasses.length
    ? todayClasses.length * cardH + (todayClasses.length - 1) * cardGap
    : 76;
  const height = pad + 84 + 16 + slotBarH + 14 + listH + 46;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = cssColor(pal.bg);
  ctx.fillRect(0, 0, width, height);

  const labels = getStudyRoleLabels(data.role);
  let y = drawHeader(ctx, {
    width,
    pad,
    pal,
    title: data.role === STUDY_ROLES.SCHOOL ? 'برنامهٔ روزانه مدرسه' : 'برنامهٔ روزانه کلاسی',
    subtitle: [data.activeSemester || labels.periodDefault, jalaliToday].filter(Boolean).join(' · '),
    badgeText: dow !== null ? ['شنبه', 'یک‌شنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'][dow] : '',
  });

  // 2-hour time-slot strip across top (RTL: 8-10 on right .. 18-20 on left)
  const barW = width - pad * 2;
  const slotW = barW / STUDY_TIME_SLOTS.length;
  fillRound(ctx, pad, y, barW, slotBarH, 14, cssColor(pal.surface));
  strokeRound(ctx, pad, y, barW, slotBarH, 14, cssColor(pal.border, 0.7), 1.2);

  for (let i = 0; i < STUDY_TIME_SLOTS.length; i++) {
    const slot = STUDY_TIME_SLOTS[i];
    const sx = pad + barW - (i + 1) * slotW;
    const hasClass = todayClasses.some(c => c.timeFrom < slot.end && slot.start < c.timeTo);
    if (hasClass) {
      fillRound(ctx, sx + 4, y + 4, slotW - 8, slotBarH - 8, 10, cssColor(pal.accent, 0.14));
    }
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 14px ${FONT_MAD}`;
    ctx.fillStyle = hasClass ? cssColor(pal.accent) : cssColor(pal.text);
    ctx.fillText(slot.label, sx + slotW / 2, y + 20);
    ctx.font = `500 11px ${FONT_UI}`;
    ctx.fillStyle = cssColor(pal.muted);
    ctx.fillText(`${faNum(slot.start / 60)}:۰۰–${faNum(slot.end / 60)}:۰۰`, sx + slotW / 2, y + 39);
    ctx.restore();
  }

  y += slotBarH + 14;

  if (!todayClasses.length) {
    fillRound(ctx, pad, y, barW, 76, 14, cssColor(pal.surface));
    strokeRound(ctx, pad, y, barW, 76, 14, cssColor(pal.border, 0.7), 1.2);
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 15px ${FONT_UI}`;
    ctx.fillStyle = cssColor(pal.muted);
    ctx.fillText('امروز کلاسی در برنامه ثبت نشده است.', width / 2, y + 38);
    ctx.restore();
  } else {
    for (let i = 0; i < todayClasses.length; i++) {
      const item = todayClasses[i];
      const cy = y + i * (cardH + cardGap);
      const cRgb = pal.courses[item.colorToken] || pal.accent;

      fillRound(ctx, pad, cy, barW, cardH, 14, cssColor(pal.surface));
      strokeRound(ctx, pad, cy, barW, cardH, 14, cssColor(pal.border, 0.75), 1.2);
      fillRound(ctx, pad + barW - 8, cy + 12, 4, cardH - 24, 2, cssColor(cRgb));

      ctx.save();
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `700 17px ${FONT_UI}`;
      ctx.fillStyle = cssColor(pal.text);
      fitText(ctx, item.courseName, pad + barW - 24, cy + 26, barW - 240);

      const meta = [item.room, item.instructor, item.parity === 'even' ? 'هفتهٔ زوج' : item.parity === 'odd' ? 'هفتهٔ فرد' : '']
        .filter(Boolean)
        .join(' · ');
      if (meta) {
        ctx.font = `500 13px ${FONT_UI}`;
        ctx.fillStyle = cssColor(pal.muted);
        fitText(ctx, meta, pad + barW - 24, cy + 50, barW - 240);
      }

      // Time pill on the left
      const timeStr = `${formatClock(item.timeFrom)} تا ${formatClock(item.timeTo)}`;
      ctx.font = `700 13.5px ${FONT_UI}`;
      const pillW = Math.max(132, Math.ceil(ctx.measureText(timeStr).width) + 26);
      fillRound(ctx, pad + 18, cy + 20, pillW, 34, 10, cssColor(cRgb, 0.14));
      ctx.fillStyle = readable(cRgb, cRgb) ? cssColor(cRgb) : cssColor(pal.text);
      ctx.textAlign = 'center';
      ctx.fillText(timeStr, pad + 18 + pillW / 2, cy + 37);
      ctx.restore();
    }
  }

  drawFooter(ctx, { width, height, pad, pal });
  return canvas;
}

/**
 * Renders the schedule canvas for either weekly or daily mode.
 */
export function renderScheduleCanvas({ mode = 'week', data, todayKeyStr, parityFilter = 'all' }) {
  const pal = readPalette();
  if (mode === 'today') {
    return drawDailyCanvas(data, todayKeyStr, pal);
  }
  return drawWeeklyCanvas(data, todayKeyStr, parityFilter, pal);
}

/**
 * Exports the current schedule as a PNG image or standalone PDF file via saveAndShareBlob.
 * @param {{ format: 'png'|'pdf', mode: 'week'|'today', data: Object, todayKeyStr: string, parityFilter?: string }} opts
 */
export async function exportSchedule({ format = 'png', mode = 'week', data, todayKeyStr, parityFilter = 'all' }) {
  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch { /* font readiness best-effort */ }

  const canvas = renderScheduleCanvas({ mode, data, todayKeyStr, parityFilter });
  const baseName = mode === 'today' ? `daftarche-daily-${todayKeyStr}` : `daftarche-weekly-${todayKeyStr}`;

  if (format === 'pdf') {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const b64 = dataUrl.split(',')[1] || '';
    const jpegBytes = decodeBase64ToBytes(b64);
    const pdfBytes = buildPdfFromJpeg(jpegBytes, canvas.width, canvas.height);
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    return saveAndShareBlob(blob, `${baseName}.pdf`, {
      title: 'برنامهٔ کلاسی دَفتَرچه (PDF)',
      mimeType: 'application/pdf',
    });
  }

  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return { ok: false, error: new Error('Canvas export failed') };
  return saveAndShareBlob(blob, `${baseName}.png`, {
    title: 'برنامهٔ کلاسی دَفتَرچه',
    mimeType: 'image/png',
  });
}
