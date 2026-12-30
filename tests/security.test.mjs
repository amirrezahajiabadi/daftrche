import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBackup } from '../js/backup.js';
import { buildZip, readZip } from '../js/pdfpack.js';
import { unpackFullBackup } from '../js/fullbackup.js';

test('parseBackup rejects prototype-pollution keys at root and nested JSON', () => {
  const rootPoison = '{"app":"daftarche","format":1,"data":{"daftarche-v1":"[]"},"__proto__":{"polluted":true}}';
  const nestedPoison = JSON.stringify({
    app: 'daftarche',
    format: 1,
    data: { 'daftarche-v1': '[{"constructor":{"x":1}}]' },
  });
  assert.equal(parseBackup(rootPoison).ok, false);
  assert.equal(parseBackup(nestedPoison).ok, false);
  assert.equal(({}).polluted, undefined);
});

test('readZip rejects path-traversal, backslash, and drive-prefixed entries', async () => {
  for (const name of ['pdfs/../../evil.pdf', 'pdfs\\evil.pdf', '/etc/passwd', 'C:evil.pdf']) {
    const zip = await buildZip([{ name, blob: new Blob(['%PDF-1.4']) }]);
    await assert.rejects(() => readZip(zip), /unsafe entry path/);
  }
});

test('unpackFullBackup allowlists audio MIME types and sanitizes fallback music ids', async () => {
  const goodBackup = JSON.stringify({ app: 'daftarche', format: 1, data: { 'daftarche-name': 'امیر' } });
  const zip = await buildZip([
    { name: 'backup.json', blob: new Blob([goodBackup], { type: 'application/json' }) },
    { name: 'music/track1', blob: new Blob(['fake'], { type: 'text/html' }) },
    { name: 'music/track!@#2', blob: new Blob(['fake'], { type: 'audio/mpeg' }) },
    { name: 'manifest.json', blob: new Blob([JSON.stringify({
      app: 'daftarche',
      music: [{ id: 'track1', name: 'x', mime: 'text/html', entry: 'music/track1' }],
    })]) },
  ]);
  const res = await unpackFullBackup(zip);
  assert.equal(res.ok, true);
  assert.equal(res.music.length, 2);
  assert.equal(res.music[0].mime, 'audio/mpeg');
  assert.equal(res.music[0].blob.type, 'audio/mpeg');
  assert.equal(res.music[1].id, 'track2');
});

test('Tauri desktop shell sets an explicit CSP matching index.html', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const tauri = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const m = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, 'index.html CSP missing');
  assert.equal(tauri.app?.security?.csp, m[1], 'Tauri CSP must match index.html CSP');
});
