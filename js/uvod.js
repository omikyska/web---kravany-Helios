// Úvodní stránka: výběr termínu v kalendáři, pokračuje se do rezervace.
(function () {
  var el = document.querySelector("#uvod-kalendar"), btn = document.querySelector("#uvod-hledat");
  if (!el || !window.HeliosKalendar) return;
  var T = window.HeliosTerminy, C = window.HeliosCenik, J = window.HeliosJazyk, P = J.P;
  var kal = window.HeliosKalendar(el, { mesicu: 1, onZmena: function (t) {
    var hotovo = t.od && t.do;
    btn.classList.toggle("btn--ceka", !hotovo);
    btn.href = J.adresa("obsazenost.html") + (hotovo ? "?od=" + T.iso(t.od) + "&do=" + T.iso(t.do) : "") + "#rezervace";
    if (!hotovo) { btn.textContent = P("Zobrazit volné karavany"); return; }
    var ceny = T.KEYS.filter(function (k) { return T.volnoK(k, t.od, t.do); }).map(function (k) { return C.spocitej({ karavan: k, od: T.iso(t.od), do: T.iso(t.do) }).celkem; });
    btn.textContent = P(ceny.length === 1 ? "Zobrazit 1 volný karavan za {cena}" : ceny.length < 5 ? "Zobrazit {n} volné karavany od {cena}" : "Zobrazit {n} volných karavanů od {cena}", { n: ceny.length, cena: C.kc(Math.min.apply(null, ceny)) });
  } });
  T.nacti().then(function (ok) { if (ok) kal.kresli(); });
})();
