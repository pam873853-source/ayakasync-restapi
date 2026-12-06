// AYAKA API — applies the saved theme before first paint (prevents a dark/light flash).
// Preference: "system" (follow OS), "dark" or "light". Stored only in this browser + user settings.
(function () {
  var pref = 'dark';
  try { pref = localStorage.getItem('ayaka-theme') || 'dark'; } catch (e) { /* storage blocked */ }
  if (pref !== 'system' && pref !== 'light') pref = 'dark';
  var light = pref === 'light' || (pref === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
  var root = document.documentElement;
  root.setAttribute('data-theme', light ? 'light' : 'dark');
  root.setAttribute('data-theme-pref', pref);
  root.style.colorScheme = light ? 'light' : 'dark';
})();

// Lock the layout scale: iOS Safari ignores user-scalable=no, so block pinch and ctrl+wheel zoom explicitly.
(function () {
  var stop = function (e) { e.preventDefault(); };
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  window.addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '-' || e.key === '=' || e.key === '0')) e.preventDefault();
  });
})();
