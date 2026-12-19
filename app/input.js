// Input that belongs to the whole page: keyboard shortcuts, and files dropped anywhere.

/**
 * Space plays and pauses. The arrows move the clock a minute, or an hour with Shift. Escape closes the
 * phone's controls. Anything that uses a key itself keeps it: sliders, menus, text boxes, the globe.
 */
export function listenForKeys(shell) {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { shell.openControls(false); return; }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !shell.tab) return;
    const t = e.target, arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (t.closest?.('input, select, textarea, canvas') && !(arrow && t.matches('.clock-range'))) return;
    if (arrow) {
      const wide = t.closest?.('.table-wrap'); // a table scrolling sideways wants the arrows
      if (wide && wide.scrollWidth > wide.clientWidth) return;
      e.preventDefault();
      shell.clock.step(arrow * (e.shiftKey ? 3600 : 60));
    } else if (e.key === ' ' && !e.shiftKey) {
      if (t.closest?.('button, a, summary') && !t.closest('.tab[aria-current]')) return; // space presses these, but the tab you are on has nothing to press
      e.preventDefault();
      if (!e.repeat) { if (shell.clock.playing) shell.clock.pause(); else shell.clock.play(); }
    }
  });
}

/** A file dropped anywhere opens in the Doppler tab. Without this the browser would leave the lab to show it. */
export function listenForFiles(shell) {
  const isFile = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files'), mark = (on) => document.body.classList.toggle('is-dropping', on);
  document.addEventListener('dragover', (e) => { if (!isFile(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; mark(true); });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) mark(false); }); // left the window
  document.addEventListener('drop', (e) => {
    if (!isFile(e)) return;
    e.preventDefault(); mark(false);
    shell.go('doppler');
    shell.tab.open(e.dataTransfer.files[0]);
  });
}
