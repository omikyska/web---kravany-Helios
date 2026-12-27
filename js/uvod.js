// Úvodní stránka: výběr termínu v kalendáři, pokračuje se do rezervace.
(function () {
  var el = document.querySelector("#uvod-kalendar"), btn = document.querySelector("#uvod-hledat");
  if (!el || !window.HeliosKalendar) return;
  var T = window.HeliosTerminy, C = window.HeliosCenik;
  var kal = window.HeliosKalendar(el, { mesicu: 1, onZmena: function (t) {
    var hotovo = t.od && t.do;
    btn.classList.toggle("btn--ceka", !hotovo);
    btn.href = "obsazenost.html" + (hotovo ? "?od=" + T.iso(t.od) + "&do=" + T.iso(t.do) : "") + "#rezervace";
    if (!hotovo) { btn.textContent = "Zobrazit volné karavany"; return; }
    var ceny = T.KEYS.filter(function (k) { return T.volnoK(k, t.od, t.do); }).map(function (k) { return C.spocitej({ karavan: k, od: T.iso(t.od), do: T.iso(t.do) }).celkem; });
    btn.textContent = ceny.length === 1 ? "Zobrazit 1 volný karavan za " + C.kc(ceny[0]) : "Zobrazit " + ceny.length + (ceny.length < 5 ? " volné karavany" : " volných karavanů") + " od " + C.kc(Math.min.apply(null, ceny));
  } });
  T.nacti().then(function (ok) { if (ok) kal.kresli(); });
})();
