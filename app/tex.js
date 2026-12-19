// KaTeX, or the source text if it has not loaded. index.html defers katex.min.js ahead of the
// modules, so in practice it is always there.
import { el } from './ui.js';

export function typeset(tex, display = false, cls = '') {
  const box = el(display ? 'div' : 'span', { class: cls });
  if (window.katex) window.katex.render(tex, box, { displayMode: display, throwOnError: false });
  else box.textContent = tex;
  return box;
}
