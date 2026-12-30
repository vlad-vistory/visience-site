// Dacă turul nu poate porni (browser vechi, fără WebGL), omul primește un mesaj, nu un ecran gol.
(function () {
  function arata(t) { var m = document.getElementById('mesaj'); if (document.body.classList.contains('gata')) return; if (t) document.getElementById('mesaj-text').textContent = t; m.hidden = false; }
  var c = document.createElement('canvas');
  if (!c.getContext('webgl2')) arata('Browserul acesta nu poate afișa turul 3D. Deschide pagina într-o variantă recentă de Chrome, Safari, Edge sau Firefox.');
  function eroare() { arata('Turul nu s-a încărcat. Verifică legătura la internet și reîncarcă pagina.'); }
  addEventListener('error', eroare); addEventListener('unhandledrejection', eroare);
})();
