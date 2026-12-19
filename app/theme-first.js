// Sets the theme before the first paint, so a dark-mode visit doesn't flash white. A plain script,
// not a module: modules wait for the page. It is a file of its own because the page's content
// security policy (index.html) allows no inline script.
try {
  let t = localStorage.getItem('satellite-link-lab.theme');
  if (t !== 'dark' && t !== 'light') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
} catch { /* storage blocked: the stylesheet default (light) applies */ }
