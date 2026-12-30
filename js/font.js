/* Font choice.
   The interface ships with Estedad as its default face and Sheed as a second
   family the reader can pick in settings. The choice is one attribute on the
   root (<html data-font="sheed">); the CSS variables --font-ui and
   --font-personality do the rest, so app name, headings and body text all
   follow the same switch. */
import { STORAGE_KEYS } from './constants.js';
import { readString, safeSet, safeRemove } from './store.js';

export const FONTS = [
  { id: 'estedad', label: 'استعداد' },
  { id: 'sheed', label: 'شید' },
];
export const loadFont = () => {
  const v = readString(STORAGE_KEYS.font);
  return FONTS.some(f => f.id === v) ? v : 'estedad';
};
export function applyFont(id = loadFont()) {
  const root = document.documentElement;
  if (id === 'sheed') root.dataset.font = 'sheed';
  else delete root.dataset.font;
}
export function saveFont(id) {
  if (!FONTS.some(f => f.id === id) || id === 'estedad') safeRemove(STORAGE_KEYS.font);
  else safeSet(STORAGE_KEYS.font, id);
  applyFont();
}
