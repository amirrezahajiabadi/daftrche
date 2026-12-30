/* ═══ Build WWW for Android (Capacitor) ═══
   Copies the offline web shell files (defined in sw.js SHELL) plus vendored
   local assets (pdf.js) into the www/ directory for Capacitor packaging.
   Zero bundler, zero transpilation, pure web assets. */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const WWW = path.resolve(ROOT, 'www');

// 1. Read version from js/version.js
const versionSource = fs.readFileSync(path.join(ROOT, 'js/version.js'), 'utf8');
const releaseMatch = versionSource.match(/DAFTARCHE_RELEASE\s*=\s*['"]([^'"]+)['"]/);
const buildMatch = versionSource.match(/DAFTARCHE_BUILD\s*=\s*['"]([^'"]+)['"]/);

if (!releaseMatch || !buildMatch) {
  console.error('❌ Could not parse DAFTARCHE_RELEASE or DAFTARCHE_BUILD from js/version.js');
  process.exit(1);
}

const versionName = releaseMatch[1];
const buildStr = buildMatch[1];
const buildNum = parseInt(buildStr.replace(/\D/g, ''), 10) || 1;
const versionCode = buildNum * 100;

console.log(`📦 Building www for دَفتَرچه v${versionName} (Build: ${buildStr}, Code: ${versionCode})`);

// 2. Read SHELL from sw.js
const swSource = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const shellMatch = swSource.match(/const\s+SHELL\s*=\s*\[([\s\S]*?)\];/);
if (!shellMatch) {
  console.error('❌ Could not parse SHELL array from sw.js');
  process.exit(1);
}

const shellFiles = shellMatch[1]
  .split('\n')
  .map(line => line.trim())
  .filter(line => line.startsWith("'") || line.startsWith('"'))
  .map(line => line.replace(/^['"]|['"],?$/g, ''));

console.log(`📋 Found ${shellFiles.length} files in sw.js SHELL`);

// 3. Zero-dependency production minifiers (safe for CSP inline script hash & CSS syntax)
function minifyCss(css) {
  let out = '';
  let i = 0;
  const n = css.length;
  while (i < n) {
    const ch = css[i];
    // Preserve strings verbatim
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += ch;
      i++;
      while (i < n) {
        out += css[i];
        if (css[i] === '\\' && i + 1 < n) {
          out += css[++i];
        } else if (css[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    // Strip comments (leave a separating space if needed between tokens)
    if (ch === '/' && css[i + 1] === '*') {
      i += 2;
      while (i < n && !(css[i] === '*' && css[i + 1] === '/')) i++;
      i += 2;
      if (out.length && !/[\s{:;,>+~(]/.test(out[out.length - 1])) out += ' ';
      continue;
    }
    // Preserve url(...) verbatim (including data:image/svg+xml)
    if ((ch === 'u' || ch === 'U') && css.slice(i, i + 4).toLowerCase() === 'url(') {
      out += css.slice(i, i + 4);
      i += 4;
      while (i < n && /\s/.test(css[i])) i++;
      if (css[i] === '"' || css[i] === "'") {
        const q = css[i];
        out += q;
        i++;
        while (i < n) {
          out += css[i];
          if (css[i] === '\\' && i + 1 < n) out += css[++i];
          else if (css[i] === q) { i++; break; }
          i++;
        }
      } else {
        while (i < n && css[i] !== ')') out += css[i++];
      }
      while (i < n && css[i] !== ')') i++;
      if (i < n) { out += ')'; i++; }
      continue;
    }
    // Collapse whitespace runs
    if (/\s/.test(ch)) {
      while (i < n && /\s/.test(css[i])) i++;
      if (out.length && i < n) {
        const prev = out[out.length - 1];
        const next = css[i];
        // Never strip space before ':' (descendant pseudo-selectors like `.a :is(b)`)
        if (!/[\s{};,>]/.test(prev) && !/[\s{};,>]/.test(next)) {
          if (prev !== ':') out += ' ';
        }
      }
      continue;
    }
    // Remove redundant semicolon right before '}'
    if (ch === ';' && css[i + 1] === '}') {
      i++;
      continue;
    }
    if ((ch === '{' || ch === '}' || ch === ';' || ch === ',' || ch === '>') && out.endsWith(' ')) {
      out = out.slice(0, -1);
    }
    if (ch === '}' && out.endsWith(';')) {
      out = out.slice(0, -1);
    }
    out += ch;
    i++;
  }
  return out.trim();
}

function minifyHtml(html) {
  // Split out raw-content tags untouched so CSP SHA-256 hash of inline <script> stays exact
  const parts = html.split(/(<(?:script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/(?:script|style|pre|textarea)>)/gi);
  return parts.map((part, idx) => {
    if (idx % 2 === 1) return part;
    return part
      .replace(/<!--[\s\S]*?-->/g, '')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .join('\n');
  }).join('');
}

// 4. Prepare www directory
if (fs.existsSync(WWW)) {
  fs.rmSync(WWW, { recursive: true, force: true });
}
fs.mkdirSync(WWW, { recursive: true });

// Detect core <link rel="stylesheet"> files in index.html to bundle into css/core.bundle.css
const rawIndex = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const cssLinkRe = /<link\s+rel="stylesheet"\s+href="(css\/[^"]+)"\s*\/?>/g;
const coreCssList = [...rawIndex.matchAll(cssLinkRe)].map(m => m[1]);
const coreCssSet = new Set(coreCssList);

// 5. Copy SHELL files (minifying lazy CSS, bundling core CSS, minifying HTML)
let copiedCount = 0;
let totalBytes = 0;
let rawCssBytes = 0;
let minCssBytes = 0;

for (const relPath of shellFiles) {
  // Service Worker is for Web PWA only, excluded from native Android APK assets
  if (relPath === 'sw.js' || relPath === 'index.html' || coreCssSet.has(relPath)) continue;
  const src = path.join(ROOT, relPath);
  if (!fs.existsSync(src)) {
    console.error(`❌ Missing shell file: ${relPath}`);
    process.exit(1);
  }
  const dest = path.join(WWW, relPath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (relPath.endsWith('.css')) {
    const raw = fs.readFileSync(src, 'utf8');
    const min = minifyCss(raw);
    fs.writeFileSync(dest, min, 'utf8');
    rawCssBytes += Buffer.byteLength(raw);
    minCssBytes += Buffer.byteLength(min);
    totalBytes += Buffer.byteLength(min);
  } else {
    fs.copyFileSync(src, dest);
    totalBytes += fs.statSync(src).size;
  }
  copiedCount++;
}

// Build single css/core.bundle.css in exact cascade order
if (coreCssList.length > 0) {
  const bundledParts = coreCssList.map(relPath => {
    const src = path.join(ROOT, relPath);
    if (!fs.existsSync(src)) {
      console.error(`❌ Missing core stylesheet: ${relPath}`);
      process.exit(1);
    }
    const raw = fs.readFileSync(src, 'utf8');
    const min = minifyCss(raw);
    rawCssBytes += Buffer.byteLength(raw);
    minCssBytes += Buffer.byteLength(min);
    return min;
  });
  const bundle = bundledParts.join('\n');
  const bundleDest = path.join(WWW, 'css/core.bundle.css');
  fs.mkdirSync(path.dirname(bundleDest), { recursive: true });
  fs.writeFileSync(bundleDest, bundle, 'utf8');
  copiedCount++;
  totalBytes += Buffer.byteLength(bundle);
  console.log(`🎨 Bundled ${coreCssList.length} core stylesheets → css/core.bundle.css (${(Buffer.byteLength(bundle) / 1024).toFixed(1)} KB)`);
}

// Write minified index.html pointing at css/core.bundle.css (CSP inline script untouched!)
let firstCssLink = true;
const bundledIndex = rawIndex.replace(cssLinkRe, () => {
  if (!firstCssLink) return '';
  firstCssLink = false;
  return '<link rel="stylesheet" href="css/core.bundle.css">';
});
const minHtml = minifyHtml(bundledIndex);
fs.writeFileSync(path.join(WWW, 'index.html'), minHtml, 'utf8');
copiedCount++;
totalBytes += Buffer.byteLength(minHtml);
console.log(`📄 HTML minified: ${(Buffer.byteLength(rawIndex) / 1024).toFixed(1)} KB → ${(Buffer.byteLength(minHtml) / 1024).toFixed(1)} KB`);
console.log(`🗜  CSS total minified: ${(rawCssBytes / 1024).toFixed(1)} KB → ${(minCssBytes / 1024).toFixed(1)} KB`);

// 6. Copy vendored pdf.js assets if they exist
const pdfjsSrc = path.join(ROOT, 'assets/vendor/pdfjs');
if (fs.existsSync(pdfjsSrc)) {
  const copyRecursive = (srcDir, destDir) => {
    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        copyRecursive(srcPath, destPath);
      } else {
        fs.copyFileSync(srcPath, destPath);
        copiedCount++;
        totalBytes += fs.statSync(srcPath).size;
      }
    }
  };
  copyRecursive(pdfjsSrc, path.join(WWW, 'assets/vendor/pdfjs'));
  console.log(`📚 Copied local pdf.js vendor assets`);
}

// 6. Write build-info.json into www
const buildInfo = {
  appName: 'دَفتَرچه',
  appId: 'com.Amirreza.daftarche',
  versionName,
  versionCode,
  build: buildStr,
  builtAt: new Date().toISOString(),
  fileCount: copiedCount,
  totalBytes,
};
fs.writeFileSync(path.join(WWW, 'build-info.json'), JSON.stringify(buildInfo, null, 2), 'utf8');

const mb = (totalBytes / (1024 * 1024)).toFixed(2);
console.log(`✅ Successfully built www/: ${copiedCount} files (${mb} MB)`);
console.log(`   versionName: ${versionName}, versionCode: ${versionCode}`);
