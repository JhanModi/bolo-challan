// Watchdog (classic script, runs even if the app's modules fail to load):
// if the app hasn't started after 8 s, show a reload screen instead of a
// frozen "Bolo Challan…". The app sets window.__boloStarted when it boots.
(function () {
  setTimeout(function () {
    if (window.__boloStarted) return;
    var app = document.getElementById('app');
    if (!app) return;
    app.innerHTML = '<div class="fatal"><h1>એપ શરૂ ન થઈ / App did not start</h1>' +
      '<p>ઇન્ટરનેટ ચાલુ કરીને ફરી ખોલો. તમારો ડેટા ફોનમાં સલામત છે.<br>Turn on internet and reload. Your data is safe on this phone.</p>' +
      '<button class="btn btn-primary btn-lg" id="boot-reload">ફરી ખોલો / Reload</button></div>';
    document.getElementById('boot-reload').addEventListener('click', function () { location.reload(); });
  }, 8000);
})();
