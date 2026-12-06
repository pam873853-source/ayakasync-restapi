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
