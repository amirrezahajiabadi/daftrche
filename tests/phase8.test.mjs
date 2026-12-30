/* Phase 8: simpler remaining pages.
   Badges merged into the profile, today's note written on Today, and the study
   and planner forms shorter and lazy. */
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const HTML = read('index.html');
const APP = read('js/app.js');
const SW = read('sw.js');

test('badges are a section of Profile and their old page is gone', () => {
  assert.ok(!HTML.includes('id="page-achv"'), 'the badges page must be gone');
  assert.ok(!read('js/globalsearch.js').includes("page: 'achv'"), 'search must not point at the old page');
  assert.ok(!read('js/i18n.js').includes('#page-achv'), 'i18n must not look for the old page');
  assert.match(APP, /achv:\s*'profile'/, 'an old achv link must land on Profile');
  assert.match(APP, /showBadgeSection/, 'the alias must bring the badge section into view');
  assert.match(read('js/achievementsview.js'), /#page-profile'\)\?\.classList\.contains\('active'\)/,
    'badges redraw while the profile is on screen');
  assert.match(APP, /pageRenderers\.profile\s*=\s*\(\)\s*=>\s*\{\s*pf\.renderProfile\(\);\s*ac\.renderAchievements\(\)/,
    'Profile paints its badges together with the profile');
});

test("today's note is written on the Today page", () => {
  assert.match(HTML, /id="todayNoteInput"/, 'Today needs the note box');
  assert.ok(!HTML.includes('id="todayJournalSnippet"'), 'the old read-only snippet is replaced');
  const journal = read('js/journal.js');
  assert.match(journal, /flushTodayNote/, 'the note flushes before the page is left');
  assert.match(journal, /#todayNoteStatus/, 'the note says when it was saved');
  assert.ok(!journal.includes("$('#todayJournalCard')?.addEventListener('click'"), 'the card is not a door that swallows typing');
});

test('study modals leave index.html and load with the study page', () => {
  assert.match(HTML, /id="studyHost"/, 'index.html keeps only the host');
  assert.ok(!HTML.includes('id="studyCourseFormOverlay"'), 'the course form is not in the first load');
  assert.ok(!HTML.includes('id="studyCourseDetailOverlay"'), 'the detail sheet is not in the first load');
  const markup = read('js/study-markup.js');
  assert.match(markup, /export const STUDY_HTML/);
  assert.match(markup, /id="studyCourseFormOverlay"/);
  assert.match(APP, /import\('\.\/study-markup\.js'\)/, 'the markup loads with the page');
  assert.ok(SW.includes("'js/study-markup.js'"), 'the new module is in the offline shell');
});

test('study export and the planner editor load only when used', () => {
  const study = read('js/study.js');
  assert.ok(!/^import[^\n]*from '\.\/study-export\.js'/m.test(study), 'study-export must not be a static import');
  assert.match(study, /await import\('\.\/study-export\.js'\)/, 'the export loads on the export button');
  const planner = read('js/planner.js');
  assert.ok(!/^import[^\n]*from '\.\/taskedit\.js'/m.test(planner), 'taskedit must not be a static import of the planner');
  assert.match(planner, /import\('\.\/taskedit\.js'\)/, 'the editor loads on the first edit');
});

test('study and planner forms keep the optional fields behind one summary', () => {
  const markup = read('js/study-markup.js');
  assert.match(markup, /<details class="scf-more" id="scfMore">\s*<summary>/, 'the course form has one optional half');
  assert.match(markup, /<\/details>\s*<div class="te-actions">[\s\S]*?id="scfSaveBtn"/, 'the actions stay outside');
  assert.match(read('js/study.js'), /more\.open\s*=\s*Boolean\(existing/, 'editing an existing course opens its details');
  assert.match(HTML, /<details class="te-more" id="teMore">\s*<summary>/, 'the task editor has one optional half');
  assert.match(read('js/taskedit.js'), /more\.open\s*=\s*Boolean\(/, 'the editor opens the optional half only when the task uses it');
});
