// Läuft vor dem ersten Zeichnen, damit nichts aufblitzt.
(function () {
  const root = document.documentElement;
  const COLORS = { light: '#f4f5f8', dark: '#0f1115' };
  function apply(theme) {
    const forced = theme === 'light' || theme === 'dark';
    if (forced) root.dataset.theme = theme;
    else delete root.dataset.theme;
    // Farbe der Statusleiste (iPhone) an das gewählte Schema angleichen.
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.content = COLORS[forced ? theme : meta.media.includes('dark') ? 'dark' : 'light'];
    }
  }
  try { apply(localStorage.getItem('nt-theme')); } catch (e) { /* egal */ }
  window.setTheme = function (theme) {
    apply(theme);
    try { localStorage.setItem('nt-theme', theme); } catch (e) { /* egal */ }
  };
})();
