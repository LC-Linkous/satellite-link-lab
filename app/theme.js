// Light / dark theme. The choice is remembered in this browser (not in share links, so a
// link never forces a theme on anyone); with no choice the system setting rules.
import { setPlotTheme } from './plot.js';

const KEY = 'satellite-link-lab.theme';

export function storedTheme() {
  try { const t = localStorage.getItem(KEY); return t === 'dark' || t === 'light' ? t : null; } catch { return null; }
}

export function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  setPlotTheme(t);
}

export function saveTheme(t) {
  applyTheme(t);
  try { localStorage.setItem(KEY, t); } catch { /* private mode: the toggle still works for this visit */ }
}

/** Wire the top-bar toggle; onChange redraws the plots. */
export function initTheme(button, onChange) {
  applyTheme(storedTheme() ?? systemTheme());
  const sync = () => {
    const dark = currentTheme() === 'dark';
    button.setAttribute('aria-pressed', String(dark));
    button.textContent = dark ? 'Light' : 'Dark';
  button.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    button.title = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
  };
  sync();
  button.addEventListener('click', () => { saveTheme(currentTheme() === 'dark' ? 'light' : 'dark'); sync(); onChange(); });
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (storedTheme()) return;
    applyTheme(systemTheme()); sync(); onChange();
  });
}
