// Boot: build the shell from the tab registry.
import { Shell } from './shell.js';
import { TABS } from './tabs/index.js';

function boot() { window.lab = new Shell(TABS); }

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
