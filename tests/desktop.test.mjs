import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const TAURI = path.join(ROOT, 'src-tauri');

test('desktop shell config is Tauri 2, loads www and builds an NSIS installer', () => {
  const configPath = path.join(TAURI, 'tauri.conf.json');
  assert.ok(fs.existsSync(configPath), 'src-tauri/tauri.conf.json missing');
  const conf = JSON.parse(fs.readFileSync(configPath, 'utf8'));

  assert.equal(conf.identifier, 'com.amirreza.daftarche');
  assert.equal(conf.build?.frontendDist, '../www');
  assert.equal(conf.app?.withGlobalTauri, true, 'the page bridge uses the global Tauri API');
  assert.ok(conf.bundle?.icon?.some(i => i.endsWith('icon.ico')), 'Windows icon missing from bundle config');
  assert.ok(conf.bundle?.targets?.includes('nsis'), 'NSIS installer target missing');
  assert.equal(conf.bundle?.windows?.nsis?.installMode, 'currentUser');

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts['desktop:build'], 'npm run desktop:build missing');
  assert.ok(pkg.scripts['desktop:dev'], 'npm run desktop:dev missing');
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/build-desktop.mjs')), 'desktop build wrapper missing');
  assert.match(pkg.scripts['desktop:build'], /scripts\/build-desktop\.mjs/, 'desktop:build must use the MSVC wrapper');
  assert.equal(pkg.devDependencies['@tauri-apps/cli'] !== undefined, true, '@tauri-apps/cli missing');
  assert.equal(conf.version, pkg.version, 'Tauri version must match package.json');
});

test('desktop shell icons exist in the sizes Tauri expects', () => {
  for (const rel of ['icons/32x32.png', 'icons/128x128.png', 'icons/128x128@2x.png', 'icons/icon.ico']) {
    const file = path.join(TAURI, rel);
    assert.ok(fs.existsSync(file), `${rel} missing`);
    assert.ok(fs.statSync(file).size > 500, `${rel} is empty`);
  }
});

test('desktop shell has the reminder scheduler, tray and close-to-tray behaviour', () => {
  const lib = fs.readFileSync(path.join(TAURI, 'src/lib.rs'), 'utf8');
  assert.ok(lib.includes('tauri_plugin_notification'), 'notification plugin missing');
  assert.ok(lib.includes('desktop_notify'), 'desktop_notify command missing');
  assert.ok(lib.includes('desktop_schedule_notification'), 'schedule command missing');
  assert.ok(lib.includes('desktop_cancel_notification'), 'cancel command missing');
  assert.ok(lib.includes('notifications.json'), 'scheduled reminders must persist on disk');
  assert.ok(lib.includes('TrayIconBuilder'), 'tray icon missing');
  assert.ok(lib.includes('api.prevent_close()') && lib.includes('window.hide()'),
    'closing the window must hide it to the tray so reminders keep running');
  assert.ok(lib.includes('item.at <= now'), 'scheduler must fire due reminders');
  assert.ok(lib.includes('std::thread::spawn'), 'scheduler must not depend on WebView timers');

  const cargo = fs.readFileSync(path.join(TAURI, 'Cargo.toml'), 'utf8');
  assert.match(cargo, /tauri\s*=\s*\{[^}]*tray-icon/, 'tauri tray-icon feature missing');
  assert.match(cargo, /tauri-plugin-notification/);
});

test('desktop bridge routes notifications through Tauri commands when __TAURI__ is present', async () => {
  const native = await import('../js/native.js');
  const originalWindow = globalThis.window;
  const calls = [];
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (command, args) => {
          calls.push({ command, args });
          return true;
        },
      },
    },
  };
  try {
    assert.equal(native.isDesktop(), true, 'isDesktop should detect the Tauri bridge');
    assert.equal(native.isNative(), false, 'isNative must stay Android-only');

    assert.equal(native.hasNativeNotificationPermission !== undefined, true);
    const scheduled = await native.scheduleNativeTaskNotification(
      { id: 'daftarche-focus-s1', title: 'وقت تمرکز تموم شد', body: 'کار · کتاب', date: 1767225600000 },
    );
    assert.equal(scheduled, true);
    assert.equal(calls[0].command, 'desktop_schedule_notification');
    assert.deepEqual(calls[0].args.request, {
      id: 'daftarche-focus-s1',
      title: 'وقت تمرکز تموم شد',
      body: 'کار · کتاب',
      at: 1767225600000,
    });

    const cancelled = await native.cancelNativeTaskNotification('daftarche-focus-s1');
    assert.equal(cancelled, true);
    assert.equal(calls[1].command, 'desktop_cancel_notification');
    assert.deepEqual(calls[1].args, { id: 'daftarche-focus-s1' });

    const shown = await native.notifyDesktop({ id: 'daftarche-soon-t1', title: 'مهلت امروزشه', body: 'کار' });
    assert.equal(shown, true);
    assert.equal(calls[2].command, 'desktop_notify');
    assert.deepEqual(calls[2].args.request, { id: 'daftarche-soon-t1', title: 'مهلت امروزشه', body: 'کار' });

    assert.equal(await native.scheduleNativeTaskNotification({ id: 'x', title: 't', body: 'b', date: 'bad' }), false,
      'invalid dates must not reach the bridge');
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test('desktop notifications skip the browser path and keep the service worker off', () => {
  const notifications = fs.readFileSync(path.join(ROOT, 'js/notifications.js'), 'utf8');
  assert.ok(notifications.includes('isDesktop()'), 'notifications.js must know the desktop shell');
  assert.ok(notifications.includes('notifyDesktop'), 'immediate desktop toast helper is not used');
  assert.ok(notifications.includes('scheduleFocusEnd') &&
    /if \(\(!isNative\(\) && !isDesktop\(\)\) \|\| !session\?\.id\) return false;/.test(notifications),
    'focus end must be scheduled on Windows too');
  assert.ok(notifications.includes('cancelFocusEnd') &&
    /cancelFocusEnd[\s\S]{0,160}!isDesktop\(\)/.test(notifications),
    'focus end cancel must reach Windows too');

  const pwa = fs.readFileSync(path.join(ROOT, 'js/pwa.js'), 'utf8');
  assert.ok(pwa.includes('__TAURI__'), 'pwa.js must skip the service worker in the desktop shell');
});
