/* Regression guard for Sub-phase 1G: v4 CSS hygiene (zero raw hex, logical
   properties only, no letter-spacing on Persian text) and keyboard shortcuts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const stripComments = css =>
  css.split('/*').map((part, i) => (i === 0 ? part : part.slice(part.indexOf('*/') + 2))).join('');

test('v4 stylesheets strictly follow AGENTS.md rules (no raw hex, logical CSS only)', () => {
  for (const f of ['css/shell-v4.css', 'css/projects.css', 'css/taskviews.css', 'css/pages.css']) {
    const live = stripComments(read(f));
    assert.doesNotMatch(live, /#[0-9a-fA-F]{3,8}\b/, `${f} must not contain raw hex colors`);
    assert.doesNotMatch(live, /\b(margin|padding)-(left|right)\s*:/, `${f} must use logical properties`);
    assert.doesNotMatch(live, /text-transform\s*:\s*uppercase/, `${f} must not uppercase Persian text`);
    assert.doesNotMatch(live, /letter-spacing\s*:\s*(?!0\b)/, `${f} must not add positive letter-spacing`);
  }
});

test('v4 keyboard shortcuts and cheat-sheet match', () => {
  const js = read('js/shortcuts.js');
  const html = read('index.html');
  for (const code of ['KeyQ', 'KeyG', 'KeyI', 'KeyU', 'KeyX', 'KeyT']) {
    assert.ok(js.includes(code), `shortcuts.js missing ${code}`);
  }
  assert.match(html, /N \/ Q/);
  assert.match(html, /Shift\+T/);
  assert.match(html, /G → I \/ U/);
});
