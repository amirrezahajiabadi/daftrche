/* Full backup (js/fullbackup.js) — one zip: settings JSON, book PDFs and music.
   Pure Node: the pack takes a storage object and blobs, and the unpack returns
   plain data the page puts back through the same stores. */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  packFullBackup, unpackFullBackup, fullBackupFileName,
  FULL_BACKUP_JSON, FULL_BACKUP_MANIFEST,
} from '../js/fullbackup.js';
import { collectBackup, applyBackup } from '../js/backup.js';
import { buildZip, readZip } from '../js/pdfpack.js';

class FakeStorage {
  constructor(init = {}) { this.map = new Map(Object.entries(init)); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

const store = () => new FakeStorage({
  'daftarche-v1': JSON.stringify([{ id: 'a1', text: 'کار', done: false }]),
  'daftarche-name': 'امیر',
  'theme': 'kashi',
});
const pdf = s => new Blob([`%PDF-1.4\n${s}`], { type: 'application/pdf' });
const music = s => new Blob([`ID3${s}`], { type: 'audio/mpeg' });

test('fullBackupFileName: dated like the JSON backup, but a zip', () => {
  assert.equal(fullBackupFileName(new Date(2026, 0, 5)), 'daftarche-backup-2026-01-05.zip');
});

test('pack puts the backup, manifest, PDFs and music in one ordinary zip', async () => {
  const packed = await packFullBackup({
    storage: store(),
    release: '3.5.0',
    now: new Date('2026-12-24T10:00:00Z'),
    files: [{ id: 'b1', blob: pdf('one') }, { id: 'b2', blob: pdf('two') }],
    tracks: [{ id: '17', name: 'باران', blob: music('rain') }],
  });
  assert.equal(packed.pdfs, 2);
  assert.equal(packed.music, 1);

  const names = (await readZip(packed.blob)).map(e => e.name).sort();
  assert.deepEqual(names, [
    FULL_BACKUP_JSON, FULL_BACKUP_MANIFEST,
    'music/17', 'pdfs/b1.pdf', 'pdfs/b2.pdf',
  ]);
});

test('round trip: unpack returns the backup, PDFs and music, and the data applies to a fresh device', async () => {
  const packed = await packFullBackup({
    storage: store(),
    files: [{ id: 'b1', blob: pdf('one') }],
    tracks: [{ id: '17', name: 'باران', blob: music('rain') }],
  });
  const back = await unpackFullBackup(packed.blob);
  assert.equal(back.ok, true);
  assert.equal(back.backup.data['daftarche-name'], 'امیر');

  assert.equal(back.pdfs.length, 1);
  assert.equal(back.pdfs[0].id, 'b1');
  assert.equal(back.pdfs[0].blob.type, 'application/pdf', 'restored PDF gets its real type');
  assert.equal(await back.pdfs[0].blob.text(), '%PDF-1.4\none');

  assert.equal(back.music.length, 1);
  assert.equal(back.music[0].id, '17');
  assert.equal(back.music[0].name, 'باران');
  assert.equal(back.music[0].mime, 'audio/mpeg');
  assert.equal(back.music[0].blob.type, 'audio/mpeg');
  assert.equal(await back.music[0].blob.text(), 'ID3rain');

  const fresh = new FakeStorage();
  const res = applyBackup(fresh, back.backup);
  assert.equal(res.ok, true);
  assert.equal(fresh.getItem('daftarche-name'), 'امیر');
  assert.equal(fresh.getItem('theme'), 'kashi');
});

test('a zip without backup.json is refused with a clear reason', async () => {
  const zip = await buildZip([{ name: 'pdfs/b1.pdf', blob: pdf('x') }]);
  const res = await unpackFullBackup(zip);
  assert.equal(res.ok, false);
  assert.match(res.reason, /پشتیبان دفترچه/);
});

test('a file that is not a zip is refused', async () => {
  const res = await unpackFullBackup(new Blob(['hello, not a zip']));
  assert.equal(res.ok, false);
  assert.match(res.reason, /زیپ/);
});

test('a damaged PDF is skipped; a good one still comes back', async () => {
  const backup = collectBackup(store());
  const zip = await buildZip([
    { name: FULL_BACKUP_JSON, blob: new Blob([JSON.stringify(backup)], { type: 'application/json' }) },
    { name: 'pdfs/bad.pdf', blob: new Blob(['not a pdf']) },
    { name: 'pdfs/good.pdf', blob: pdf('ok') },
  ]);
  const res = await unpackFullBackup(zip);
  assert.equal(res.ok, true);
  assert.deepEqual(res.pdfs.map(p => p.id), ['good']);
});

test('pack ignores entries without an id or file and keeps ids safe', async () => {
  const packed = await packFullBackup({
    storage: store(),
    files: [{ id: '', blob: pdf('x') }, { id: 'a/b', blob: pdf('safe') }],
    tracks: [{ id: '9', name: '' }],
  });
  assert.equal(packed.pdfs, 1);
  assert.equal(packed.music, 0);
  const names = (await readZip(packed.blob)).map(e => e.name);
  assert.ok(names.includes('pdfs/ab.pdf'), 'id is reduced to safe characters');
  assert.ok(!names.includes(FULL_BACKUP_MANIFEST), 'no manifest when there is no music');
});

test('music without a manifest still restores, named by its id', async () => {
  const backup = collectBackup(store());
  const zip = await buildZip([
    { name: FULL_BACKUP_JSON, blob: new Blob([JSON.stringify(backup)], { type: 'application/json' }) },
    { name: 'music/42', blob: music('x') },
  ]);
  const res = await unpackFullBackup(zip);
  assert.equal(res.ok, true);
  assert.equal(res.music.length, 1);
  assert.equal(res.music[0].id, '42');
  assert.equal(res.music[0].name, '42');
});
