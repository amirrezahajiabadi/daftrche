/* ═══ PDF.js loader and time budgets ═══
   The local vendored engine is imported lazily and retried with a cache-busting
   query if it fails. Budget constants keep a stalled render from hanging the
   reader, and the fallback texts explain the simple browser viewer. */
const PDFJS_BASE = new URL('../assets/vendor/pdfjs', import.meta.url).href;

let pdfjsLib = null;
let pdfjsLoad = null;
let pdfjsAttempt = 0;

const pdfjsFile = (file, attempt) =>
  `${PDFJS_BASE}/${file}${attempt ? `?retry=${attempt}` : ''}`;

export function loadPdfJs() {
  if (pdfjsLib) return Promise.resolve(pdfjsLib);
  if (!pdfjsLoad) {
    const attempt = pdfjsAttempt;
    pdfjsLoad = withTimeout(import(pdfjsFile('build/pdf.min.mjs', attempt)), ENGINE_BUDGET_MS)
      .then(mod => {
        mod.GlobalWorkerOptions.workerSrc = pdfjsFile('build/pdf.worker.min.mjs', attempt);
        pdfjsLib = mod;
        return mod;
      })
      .catch(err => { pdfjsLoad = null; pdfjsAttempt++; throw err; });
  }
  return pdfjsLoad;
}
export const NO_ENGINE_TEXT = 'موتور نمایش PDF در دسترس نیست؛ اتصال اینترنت را بررسی کن و دوباره تلاش کن. تا آن وقت نمایشگر ساده فعال است و متن، هایلایت و یادداشت در دسترس نیست.';

export const FALLBACK_REASONS = {
  manual: 'نمایشگر مرورگر برای این کتاب انتخاب شده؛ متن و هایلایت در دسترس نیست.',
  engine: 'موتور نمایش PDF در دسترس نیست؛ اتصال اینترنت را بررسی کن و دوباره تلاش کن.',
  auto: 'نمایشگر اختصاصی موفق نشد؛ نمایشگر ساده فعال شد و متن، هایلایت و یادداشت در دسترس نیست.',
};

export const PDF_ASSETS = {
  cMapUrl: `${PDFJS_BASE}/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${PDFJS_BASE}/standard_fonts/`,
};

export const withTimeout = (p, ms) => Promise.race([
  p,
  new Promise((_, rej) => setTimeout(() => rej(new Error('render-timeout')), ms)),
]);

export const ENGINE_BUDGET_MS = 20000;
export const CANVAS_BUDGET = 12000;
export const CANVAS_BUDGET_LAST = 20000;
export const TEXT_BUDGET = 12000;
export const TEXT_BUDGET_LAST = 24000;
export const OPEN_BACKSTOP = 90000;
export const DOC_BUDGET_MS = 45000;
