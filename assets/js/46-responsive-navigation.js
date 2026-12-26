/**
 * Phone module navigation. The desktop sidebar remains controlled by
 * dmSetSidebar/dmToggleSidebar; on a phone, a labelled drawer gives tables
 * and cards the entire screen width.
 */
(function initMobileNavigation() {
  const app = document.getElementById('appShell');
  const sidebar = document.getElementById('dmSidebar');
  const toggle = document.getElementById('dmMobileMenu');
  const scrim = document.getElementById('dmMobileScrim');
  if (!app || !sidebar || !toggle || !scrim) return;

  const phone = window.matchMedia('(max-width: 700px)');
  function setOpen(open, restoreFocus = false) {
    const visible = phone.matches && open;
    app.classList.toggle('dm-mobile-nav-open', visible);
    toggle.setAttribute('aria-expanded', String(visible));
    toggle.setAttribute('aria-label', visible ? 'Close modules' : 'Open modules');
    scrim.hidden = !visible;
    if (phone.matches) {
      // Open the labelled sidebar rather than the narrow desktop icon rail.
      if (visible) dmSetSidebar(false);
      sidebar.inert = !visible;
    } else {
      sidebar.inert = false;
    }
    if (!visible && restoreFocus && phone.matches) toggle.focus();
  }
  function syncViewport() {
    setOpen(false);
    // Restore the original desktop/tablet preference whenever leaving phone view.
    if (!phone.matches) dmSyncSidebarViewport();
  }
  toggle.addEventListener('click', () => setOpen(!app.classList.contains('dm-mobile-nav-open')));
  scrim.addEventListener('click', () => setOpen(false, true));
  sidebar.addEventListener('click', event => {
    if (!phone.matches || event.target.closest('#dmExpExpand')) return;
    if (event.target.closest('.nav-link, .dm-subnav button')) setOpen(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && app.classList.contains('dm-mobile-nav-open')) setOpen(false, true);
  });
  phone.addEventListener('change', syncViewport);
  syncViewport();
})();
