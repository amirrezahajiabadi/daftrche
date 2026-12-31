/* ═══ Share Card Canvas & Colour Primitives ═══
   Pure geometry, WCAG contrast nudging, text fitting, and vector icon glyphs
   shared by js/sharecard.js. */

export const SIZE = 1080;            // width of every card and square height
export const PORTRAIT_H = 1350;      // the 4:5 feed card
export const STORY_H = 1920;         // the 9:16 stories card
export const PAD = 60;               // the paper margin around the card
export const IN = 52;                // content inset from the card's edge
export const R = 52;                 // the card's corner radius
export const HAIRLINE = 8;           // the accent line under the card's top edge

export const FONT_UI = "'Estedad', system-ui, sans-serif";
export const FONT_MAD = "'Estedad Mad', 'Estedad', system-ui, sans-serif";

/* ── Geometry ──
   One shape per aspect ratio, decided here and nowhere else. Legacy layout
   keys ('classic', 'hero', 'dense') still resolve cleanly for callers. */
export function dimsFor(aspect = '4:5') {
  const W = SIZE;
  let H = PORTRAIT_H;
  if (aspect === '1:1' || aspect === 'classic' || aspect === 'hero') H = SIZE;
  else if (aspect === '9:16' || aspect === 'dense') H = STORY_H;
  else if (aspect === '4:5') H = PORTRAIT_H;
  const pad = H > PORTRAIT_H ? 56 : PAD;
  const inset = H === SIZE ? 48 : IN;
  const cardTop = pad;
  const cardBottom = H - pad;
  const left = pad + inset;
  const right = W - pad - inset;
  return {
    W, H, pad, inset, left, right,
    cw: right - left,
    cx: W / 2,
    cardTop, cardBottom,
    cardW: W - 2 * pad,
    cardH: H - 2 * pad,
    portrait: H > SIZE,
    story: H >= STORY_H,
    ratio: H === STORY_H ? '9:16' : (H === PORTRAIT_H ? '4:5' : '1:1'),
  };
}

/* ═══ Colour ═══
   Everything below works on [r, g, b, a] and is deliberately small: the card
   needs three questions answered — how light is this, can that be read on it,
   and what does it look like halfway to the thing behind it. */

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function parseColor(str) {
  if (!str) return null;
  const s = String(str).trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map(ch => ch + ch).join('');
    const n = parseInt(h.slice(0, 6), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255, h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (rgb) {
    const p = rgb[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (p.length >= 3 && p.slice(0, 3).every(v => !Number.isNaN(v))) {
      return [p[0], p[1], p[2], p.length > 3 && !Number.isNaN(p[3]) ? p[3] : 1];
    }
  }
  return null;
}

export const cssColor = ([r, g, b, a = 1]) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

export function luminance([r, g, b]) {
  const f = v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(fg, bg) {
  const a = luminance(fg) + 0.05;
  const b = luminance(bg) + 0.05;
  return a > b ? a / b : b / a;
}

export const mixColor = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  (a[3] ?? 1) + ((b[3] ?? 1) - (a[3] ?? 1)) * t,
];

/* A translucent colour, laid over what is behind it. */
export function flatten(fgStr, bgStr) {
  const fg = parseColor(fgStr) || [0, 0, 0, 1];
  const bg = parseColor(bgStr) || [255, 255, 255, 1];
  return cssColor(mixColor(bg, fg, clamp(fg[3] ?? 1, 0, 1)));
}

export const alpha = (c, a) => [c[0], c[1], c[2], a];

/* A colour that can be read on the one under it. */
export function readable(fg, bg, floor, fallback) {
  const base = parseColor(fg) || parseColor(fallback) || [40, 40, 40, 1];
  const back = parseColor(bg) || [255, 255, 255, 1];
  if (contrastRatio(base, back) >= floor) return cssColor(base);
  const lightPaper = (back[0] + back[1] + back[2]) / 3 > 150;
  const end = lightPaper ? [12, 10, 8, 1] : [255, 252, 246, 1];
  for (let i = 1; i <= 10; i++) {
    const step = mixColor(base, end, i / 10);
    if (contrastRatio(step, back) >= floor) return cssColor(step);
  }
  return cssColor(end);
}

/* ═══ Painting helpers ═══ */

export function rounded(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export const fillRound = (ctx, x, y, w, h, r, color) => {
  rounded(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
};

export const strokeRound = (ctx, x, y, w, h, r, color, lw = 2) => {
  rounded(ctx, x, y, w, h, r);
  ctx.lineWidth = lw;
  ctx.strokeStyle = color;
  ctx.stroke();
};

export function drawSoftGlow(ctx, cx, cy, radius, colorStr, opacity = 0.22) {
  const c = parseColor(colorStr);
  if (!c) return;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  g.addColorStop(0, cssColor(alpha(c, opacity)));
  g.addColorStop(0.55, cssColor(alpha(c, opacity * 0.35)));
  g.addColorStop(1, cssColor(alpha(c, 0)));
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawDotGrid(ctx, x, y, w, h, step, radius, colorStr, opacity = 0.16) {
  const c = parseColor(colorStr);
  if (!c) return;
  ctx.save();
  ctx.fillStyle = cssColor(alpha(c, opacity));
  for (let py = y + step / 2; py < y + h; py += step) {
    for (let px = x + step / 2; px < x + w; px += step) {
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function fitText(ctx, str, maxW) {
  if (ctx.measureText(str).width <= maxW) return str;
  let s = str;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

export function wrapText(ctx, str, maxW, maxLines = 2) {
  const words = String(str).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = w; }
    else line = next;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitText(ctx, lines.slice(maxLines - 1).join(' '), maxW);
  return kept;
}

const ICON_GLYPHS = {
  check(ctx) {
    ctx.beginPath();
    ctx.moveTo(-7.5, 0.5);
    ctx.lineTo(-2.5, 5.5);
    ctx.lineTo(7.5, -6);
    ctx.stroke();
  },
  flame(ctx) {
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.quadraticCurveTo(6.4, -1.5, 5.4, 2.6);
    ctx.arc(0, 2.6, 5.4, 0, Math.PI);
    ctx.quadraticCurveTo(-6.4, -1.5, 0, -9);
    ctx.stroke();
  },
  grid(ctx) {
    [[-7, -7], [1.4, -7], [-7, 1.4], [1.4, 1.4]].forEach(([x, y]) => {
      rounded(ctx, x, y, 5.6, 5.6, 2);
      ctx.fill();
    });
  },
  clock(ctx) {
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -4.6);
    ctx.moveTo(0, 0);
    ctx.lineTo(3.6, 0);
    ctx.stroke();
  },
  book(ctx) {
    ctx.beginPath();
    ctx.moveTo(-8, -5.6);
    ctx.quadraticCurveTo(-4, -7.6, 0, -5.2);
    ctx.quadraticCurveTo(4, -7.6, 8, -5.6);
    ctx.lineTo(8, 5.4);
    ctx.quadraticCurveTo(4, 3.4, 0, 5.8);
    ctx.quadraticCurveTo(-4, 3.4, -8, 5.4);
    ctx.closePath();
    ctx.stroke();
  },
  target(ctx) {
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
  },
  bars(ctx) {
    [[-7, 4.5], [-1.5, 9], [4, 6.5]].forEach(([x, h]) => {
      rounded(ctx, x, 7 - h, 4.5, h, 2);
      ctx.fill();
    });
  },
};

export function drawIcon(ctx, name, cx, cy, size, color) {
  const glyph = ICON_GLYPHS[name];
  if (!glyph) return;
  const scale = size / 24;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  glyph(ctx);
  ctx.restore();
}
