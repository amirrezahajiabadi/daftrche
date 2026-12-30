/* Secondary-page stylesheets, loaded on first need.
   index.html links only the styles the first screen can use (Today and the shared
   shell). A page's stylesheet arrives when that page is opened, and the reader or
   share styles arrive when those open from anywhere. Each call returns a promise
   that settles when the stylesheet is ready (or failed), so callers can wait
   before showing the page or sheet instead of flashing unstyled content. */
const PAGE_CSS = {
  stats: ['css/stats.css'],
  profile: ['css/profile.css', 'css/achievements.css'],
  achv: ['css/profile.css', 'css/achievements.css'],
  settings: ['css/settings.css'],
  study: ['css/study.css'],
  calendar: ['css/planner.css', 'css/calendar.css'],
  week: ['css/planner.css', 'css/calendar.css'],
  library: ['css/library.css'],
};

const loading = new Map();

function loadOne(href) {
  if (loading.has(href)) return loading.get(href);
  const p = new Promise(resolve => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.lazyCss = '';
    link.addEventListener('load', resolve, { once: true });
    /* A missing stylesheet is not worth blocking the page forever. */
    link.addEventListener('error', resolve, { once: true });
    document.head.appendChild(link);
  });
  loading.set(href, p);
  return p;
}

export function ensureCss(href) {
  if (typeof document === 'undefined' || !document.head || !href) return Promise.resolve();
  return loadOne(href);
}

export function ensurePageCss(page) {
  if (typeof document === 'undefined' || !document.head) return Promise.resolve();
  return Promise.all((PAGE_CSS[page] || []).map(loadOne));
}
