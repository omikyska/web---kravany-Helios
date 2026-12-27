// Obsazenost karavanů a kalendář pro výběr termínu (úvodní stránka i rezervace).
// HeliosTerminy  – kdy je který karavan volný (z /api/obsazenost a z ručně zapsaných v js/obsazenost.js)
// HeliosKalendar – kalendář: první kliknutí = převzetí, druhé = vrácení
(function () {
  var C = window.HeliosCenik;
  if (!C) return;
  var KEYS = Object.keys(C.CENIK.karavany);
  var MAX = 60; // nejdelší pronájem přes web, stejně jako na serveru (api/rezervace.js)
  var MESICE = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
  var DNY = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"], DOW = ["ne", "po", "út", "st", "čt", "pá", "so"];
  var dnes = new Date(); dnes.setHours(0, 0, 0, 0);

  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function add(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function kratce(d) { return d.getDate() + ". " + (d.getMonth() + 1) + "."; }
  function cz(d) { return DOW[d.getDay()] + " " + kratce(d) + " " + d.getFullYear(); }

  // ---------- obsazenost ----------
  var obsazeno = {};    // karavan -> [[od, do)], den vrácení je volný pro dalšího
  var ceka = {};        // karavan -> [[od, do), do kdy zaplatit]: potvrzené rezervace, které čekají na zálohu
  var vybaveni = [];    // zamluvené půjčky příslušenství: [{ od, do, prislusenstvi }]
  function pridej(k, od, d) { (obsazeno[k] = obsazeno[k] || []).push([C.parse(od), C.parse(d)]); }
  Object.keys(window.OBSAZENO || {}).forEach(function (k) {
    (window.OBSAZENO[k] || []).forEach(function (r) { pridej(k, r[0], iso(add(C.parse(r[1]), 1))); }); // oba dny včetně
  });
  function obsK(k, d) { return (obsazeno[k] || []).some(function (r) { return d >= r[0] && d < r[1]; }); }
  function cekaK(k, d) { return (ceka[k] || []).filter(function (r) { return d >= r[0] && d < r[1]; })[0]; }
  function volnoK(k, a, b) { for (var d = new Date(a); d < b; d = add(d, 1)) if (obsK(k, d)) return false; return true; }
  function maxK(k, od) { var n = 0; while (n < MAX && !obsK(k, add(od, n))) n++; return n; }
  // V termínu překáží jen rezervace čekající na zálohu? Vrátí nejzazší lhůtu, dokdy se může uvolnit, jinak null.
  function uvolniSe(k, a, b) {
    var lhuta = null;
    for (var d = new Date(a); d < b; d = add(d, 1)) if (obsK(k, d)) {
      var r = cekaK(k, d); if (!r) return null;
      if (!lhuta || r[2] > lhuta) lhuta = r[2];
    }
    return lhuta;
  }
  function najdiK(k, od, len) {
    var d = new Date(od < dnes ? dnes : od);
    for (var i = 0; i < 400; i++, d = add(d, 1)) if (volnoK(k, d, add(d, len))) return d;
    return null;
  }
  var nacteno = null;
  function nacti() {
    if (nacteno) return nacteno;
    if (location.protocol === "file:") return (nacteno = Promise.resolve(false));
    return (nacteno = fetch("/api/obsazenost", { headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.obsazeno) return false;
        vybaveni = (data.vybaveni || []).map(function (r) { return { od: r[0], do: r[1], prislusenstvi: r[2] }; });
        Object.keys(data.obsazeno).forEach(function (k) { data.obsazeno[k].forEach(function (r) { pridej(k, r[0], r[1]); }); });
        Object.keys(data.ceka || {}).forEach(function (k) {
          data.ceka[k].forEach(function (r) {
            pridej(k, r[0], r[1]);
            (ceka[k] = ceka[k] || []).push([C.parse(r[0]), C.parse(r[1]), C.parse(r[2])]);
          });
        });
        return true;
      }).catch(function () { return false; }));
  }

  window.HeliosTerminy = {
    KEYS: KEYS, MAX: MAX, MESICE: MESICE, DOW: DOW, dnes: dnes, iso: iso, add: add, kratce: kratce, cz: cz,
    obsK: obsK, cekaK: cekaK, volnoK: volnoK, maxK: maxK, uvolniSe: uvolniSe, najdiK: najdiK,
    vybaveni: function () { return vybaveni; }, nacti: nacti
  };

  // ---------- kalendář ----------
  // o.karavany() = pro které karavany se obsazenost ukazuje, o.onZmena({ od, do }), o.mesicu = 1 | 2
  window.HeliosKalendar = function (el, o) {
    var od = null, doo = null, mesicu = o.mesicu || 2, hlaska = "";
    var view = new Date(dnes.getFullYear(), dnes.getMonth(), 1);
    // koncem měsíce by první měsíc byl skoro celý v minulosti
    if (mesicu === 1 && new Date(dnes.getFullYear(), dnes.getMonth() + 1, 0).getDate() - dnes.getDate() < 5) view.setMonth(view.getMonth() + 1);
    var rozsah = function () { return o.karavany ? o.karavany() : KEYS; };
    var volnych = function (d) { return rozsah().filter(function (k) { return !obsK(k, d); }).length; };
    var maxDelka = function (d) { return Math.max.apply(null, rozsah().map(function (k) { return maxK(k, d); })); };
    var cekaVraceni = function () { return !!od && !doo; };

    function den(d) {
      var cls = "cal-day", popis = "", nejde = d < dnes, v = volnych(d), n = rozsah().length;
      var zaDni = od ? C.dniMezi(od, d) : 0;
      if (nejde) popis = "minulost";
      else if (cekaVraceni() && zaDni > 0 && zaDni <= maxDelka(od)) { cls += " mozne"; popis = "vrácení, " + C.dny(zaDni); }
      else if (cekaVraceni() && zaDni > 0) { cls += " daleko"; popis = "takhle dlouho není žádný karavan volný"; nejde = v === 0; }
      else if (v === 0) popis = "obsazeno", nejde = true;
      else popis = v < n ? "volné " + v + " z " + n + " karavanů" : "volno";
      if (d >= dnes && v === 0) cls += rozsah().some(function (k) { return cekaK(k, d); }) ? " waiting" : " booked";
      else if (d >= dnes && v < n) cls += " partial";
      if (od && +d === +od) { cls += " start"; popis = "převzetí"; nejde = false; }
      if (doo && +d === +doo) { cls += " end"; popis = "vrácení"; nejde = false; }
      if (od && doo && d > od && d < doo) cls += " in-range";
      if (+d === +dnes) cls += " dnes";
      return '<button type="button" class="' + cls + '" data-date="' + iso(d) + '" aria-label="' + DNY[d.getDay()] + " " + d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear() + ", " + popis + '"' +
        (nejde ? " disabled" : "") + ((od && +d === +od) || (doo && +d === +doo) ? ' aria-pressed="true"' : "") + ">" + d.getDate() + "</button>";
    }
    function mesic(y, m) {
      var posun = (new Date(y, m, 1).getDay() + 6) % 7, dni = new Date(y, m + 1, 0).getDate(), h = '<div class="cal-month"><h3>' + MESICE[m] + " " + y + '</h3><div class="cal-grid">';
      ["po", "út", "st", "čt", "pá", "so", "ne"].forEach(function (d) { h += '<div class="cal-dow" aria-hidden="true">' + d + "</div>"; });
      for (var i = 0; i < posun; i++) h += "<span></span>";
      for (var dd = 1; dd <= dni; dd++) h += den(new Date(y, m, dd));
      return h + "</div></div>";
    }
    function kresli() {
      var kde = document.activeElement && el.contains(document.activeElement) && document.activeElement.dataset, focus = kde && (kde.date ? '[data-date="' + kde.date + '"]' : kde.cal ? '[data-cal="' + kde.cal + '"]' : "");
      var muzeZpet = view > new Date(dnes.getFullYear(), dnes.getMonth(), 1), h = "";
      var jeden = rozsah().length === 1;
      for (var i = 0; i < mesicu; i++) { var d = new Date(view.getFullYear(), view.getMonth() + i, 1); h += mesic(d.getFullYear(), d.getMonth()); }
      el.innerHTML =
        '<div class="cal-dates"><div class="' + (!od ? "on" : "") + '"><small>Převzetí</small><strong>' + (od ? cz(od) : "vyberte den") + "</strong></div>" +
        '<div class="' + (cekaVraceni() ? "on" : "") + '"><small>Vrácení</small><strong>' + (doo ? cz(doo) : od ? "vyberte den" : "–") + "</strong></div></div>" +
        '<p class="cal-stav" aria-live="polite">' + (hlaska || (!od ? "Klikněte na den, kdy si karavan převezmete." : !doo ? "Teď klikněte na den, kdy karavan vrátíte." : C.dny(C.dniMezi(od, doo)) + '. Den vrácení neplatíte. <button type="button" class="btn-link" data-cal="znovu">Vybrat jiný termín</button>')) + "</p>" +
        '<div class="cal-telo"><button type="button" class="cal-prev" data-cal="zpet" aria-label="Předchozí měsíc"' + (muzeZpet ? "" : " disabled") + '></button><button type="button" class="cal-next" data-cal="dal" aria-label="Další měsíc"></button>' +
        '<div class="cal-months cal-months--' + mesicu + '">' + h + "</div></div>" +
        '<div class="cal-legend">' + (jeden ? "" : '<span class="l-partial">něco je obsazené</span>') + '<span class="l-booked">' + (jeden ? "obsazeno" : "vše obsazeno") + '</span><span class="l-waiting" title="Karavan má někdo zamluvený, ale ještě nezaplatil zálohu. Když ji do 3 dnů nezaplatí, termín se uvolní.">čeká na zálohu</span></div>';
      if (focus) { var f = el.querySelector(focus); if (f && !f.disabled) f.focus({ preventScroll: true }); }
    }
    function hotovo() { kresli(); if (o.onZmena) o.onZmena({ od: od, do: doo }); }

    el.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.dataset.cal === "znovu") { od = doo = null; hlaska = ""; return hotovo(); }
      if (b.dataset.cal) { view.setMonth(view.getMonth() + (b.dataset.cal === "dal" ? 1 : -1)); return kresli(); }
      if (!b.dataset.date) return;
      var d = C.parse(b.dataset.date), max = od && maxDelka(od), n = od && C.dniMezi(od, d);
      hlaska = "";
      if (cekaVraceni() && n > 0 && n <= max) doo = d;
      else if (volnych(d)) {
        if (cekaVraceni() && n > max) hlaska = max >= MAX
          ? "Přes web jde půjčit nejvýš " + MAX + " dní. Převzetí jsme nastavili na " + kratce(d) + " Na delší pronájem prosím zavolejte."
          : "Od " + kratce(od) + " je volno nejvýš " + C.dny(max) + ". Převzetí jsme přesunuli na " + kratce(d) + " Teď vyberte vrácení.";
        od = d; doo = null;
      } else return;
      hotovo();
    });
    // šipky na klávesnici posouvají po dnech a týdnech
    el.addEventListener("keydown", function (e) {
      var krok = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key], t = e.target;
      if (!krok || !t.dataset || !t.dataset.date) return;
      e.preventDefault();
      var d = C.parse(t.dataset.date);
      for (var i = 0; i < 60; i++) {
        d = add(d, krok);
        if (d < dnes) return;
        if (d < view || d >= new Date(view.getFullYear(), view.getMonth() + mesicu, 1)) { view.setMonth(view.getMonth() + (krok > 0 ? 1 : -1)); kresli(); }
        var b = el.querySelector('[data-date="' + iso(d) + '"]');
        if (b && !b.disabled) return b.focus();
      }
    });
    // myší je hned vidět, jak dlouhý pobyt vychází
    el.addEventListener("mouseover", function (e) {
      if (!cekaVraceni()) return;
      var k = e.target.dataset && e.target.classList.contains("mozne") ? C.parse(e.target.dataset.date) : null;
      el.querySelectorAll(".cal-day").forEach(function (b) { var d = C.parse(b.dataset.date); b.classList.toggle("nahled", !!k && d > od && d <= k); });
      if (!hlaska) el.querySelector(".cal-stav").textContent = k ? "Vrácení " + kratce(k) + " = " + C.dny(C.dniMezi(od, k)) + "." : "Teď klikněte na den, kdy karavan vrátíte.";
    });

    kresli();
    return {
      kresli: kresli,
      hodnota: function () { return { od: od, do: doo }; },
      nastav: function (a, b, text) {
        od = a; doo = b; hlaska = text || "";
        if (a && (a < view || a >= new Date(view.getFullYear(), view.getMonth() + mesicu, 1))) view = new Date(a.getFullYear(), a.getMonth(), 1);
        kresli();
      }
    };
  };
})();
