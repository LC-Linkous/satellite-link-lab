// Boot: build the shell from the tab registry.
import { Shell } from './shell.js';
import { TABS } from './tabs/index.js';

// If something breaks, say so instead of leaving old numbers on screen as if they were current.
const broke = (e) => {
  if (!(e.error ?? e.reason)) return; // the browser's own notices, not a fault in the lab
  window.lab?.clock?.pause();
  document.getElementById('status').textContent = 'Something went wrong, so the numbers may be out of date. Reset this tab, and please Report it.';
};
window.addEventListener('error', broke);
window.addEventListener('unhandledrejection', broke);

function boot() { window.lab = new Shell(TABS); }

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
