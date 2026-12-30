/* ═══ Full backup — one zip: settings JSON, book PDFs and uploaded music ═══
   The JSON backup (js/backup.js) holds every setting, task, note and reading
   progress. Book PDFs and the reader's own music live in IndexedDB, so they
   ride beside it in the same plain zip:

     backup.json    the JSON backup, unchanged
     pdfs/<id>.pdf  every stored book file
     music/<id>     every uploaded track
     manifest.json  track names and types (only when there is music)

   Pure on purpose: it takes blobs and a storage object, and never touches the
   DOM or IndexedDB. Restoring a file never overwrites one already on the
   device; the caller's stores decide that. */

import { collectBackup, parseBackup, backupFileName } from './backup.js';
import { buildZip, readZip, looksLikePdf } from './pdfpack.js';

export const FULL_BACKUP_JSON = 'backup.json';
export const FULL_BACKUP_MANIFEST = 'manifest.json';
const PDF_DIR = 'pdfs/';
const MUSIC_DIR = 'music/';

/* One date, one name: the zip and the old JSON share the same stamp. */
export const fullBackupFileName = (now = new Date()) =>
  backupFileName(now).replace(/\.json$/i, '.zip');

const safeId = v => String(v ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
const cleanName = v => String(v ?? '').trim().slice(0, 80);

/* storage → { blob, pdfs, music } */
export async function packFullBackup({ storage, release = '', now = new Date(), files = [], tracks = [] } = {}) {
  const backup = collectBackup(storage, { release, now });
  const entries = [
    { name: FULL_BACKUP_JSON, blob: new Blob([JSON.stringify(backup)], { type: 'application/json' }) },
  ];

  const seen = new Set();
  let pdfCount = 0;
  for (const f of Array.isArray(files) ? files : []) {
    const id = safeId(f?.id);
    if (!id || !f?.blob || seen.has('p' + id)) continue;
    seen.add('p' + id);
    entries.push({ name: `${PDF_DIR}${id}.pdf`, blob: f.blob });
    pdfCount++;
  }

  const music = [];
  for (const t of Array.isArray(tracks) ? tracks : []) {
    const id = safeId(t?.id);
    if (!id || !t?.blob || seen.has('m' + id)) continue;
    seen.add('m' + id);
    const entry = `${MUSIC_DIR}${id}`;
    entries.push({ name: entry, blob: t.blob });
    music.push({ id, name: cleanName(t.name) || id, mime: t.blob.type || 'audio/mpeg', entry });
  }
  if (music.length) {
    entries.push({
      name: FULL_BACKUP_MANIFEST,
      blob: new Blob([JSON.stringify({ app: 'daftarche', music })], { type: 'application/json' }),
    });
  }

  return { blob: await buildZip(entries), pdfs: pdfCount, music: music.length };
}

/* A zip (Blob/File) → { ok: true, backup, pdfs, music } or { ok: false, reason }
   with the reason in the app's own voice. Never throws. A damaged PDF or a file
   without a usable id is skipped, so one bad file cannot lose the rest. */
export async function unpackFullBackup(file) {
  let entries;
  try { entries = await readZip(file); }
  catch { return { ok: false, reason: 'این فایل زیپ دفترچه نیست یا خراب شده.' }; }

  const map = new Map(entries.map(e => [e.name, e.blob]));
  const jsonBlob = map.get(FULL_BACKUP_JSON);
  if (!jsonBlob) return { ok: false, reason: 'داخل این زیپ پشتیبان دفترچه پیدا نشد.' };

  let text = '';
  try { text = await jsonBlob.text(); }
  catch { return { ok: false, reason: 'فایل پشتیبان داخل زیپ خوانده نشد.' }; }
  const parsed = parseBackup(text);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };

  /* The manifest only names the music; without it a track comes back named by
     its id. */
  let musicMeta = new Map();
  const manifestBlob = map.get(FULL_BACKUP_MANIFEST);
  if (manifestBlob) {
    try {
      const m = JSON.parse(await manifestBlob.text());
      if (m && m.app === 'daftarche' && Array.isArray(m.music)) {
        musicMeta = new Map(m.music.map(item => [item?.entry, item]));
      }
    } catch { /* optional */ }
  }

  const pdfs = [], music = [];
  for (const { name, blob } of entries) {
    if (name.startsWith(PDF_DIR)) {
      const id = name.slice(PDF_DIR.length).replace(/\.pdf$/i, '');
      if (!id || !/^[a-zA-Z0-9_-]+$/.test(id) || !(await looksLikePdf(blob))) continue;
      /* A slice keeps the bytes lazy and still gives the blob its real type —
         the zip carries no type, so a restored PDF would otherwise be "". */
      pdfs.push({ id, blob: blob.slice(0, blob.size, 'application/pdf') });
    } else if (name.startsWith(MUSIC_DIR)) {
      const meta = musicMeta.get(name);
      const id = safeId(meta?.id) || safeId(name.slice(MUSIC_DIR.length));
      if (!id) continue;
      const rawMime = (typeof meta?.mime === 'string' && meta.mime.trim()) || blob.type || '';
      const mime = /^audio\/[a-z0-9.+-]+$/i.test(rawMime) ? rawMime : 'audio/mpeg';
      music.push({
        id,
        name: cleanName(meta?.name) || id,
        mime,
        blob: blob.slice(0, blob.size, mime),
      });
    }
  }

  return { ok: true, backup: parsed.backup, pdfs, music };
}
