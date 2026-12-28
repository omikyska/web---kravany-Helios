// Doprava karavanu: zákazník napíše, kam jede, a spočítá se vzdálenost po silnici z půjčovny a cena.
// Přivezení = tam a zpět (2× vzdálenost), přivezení i odvoz po pobytu = 2× tam a zpět (4× vzdálenost).
// Hledání míst: OpenStreetMap Nominatim, trasa: OSRM, mapa: Leaflet + dlaždice OpenStreetMap. Bez klíčů.
// Použití: HeliosPristaveni.vytvor(element, { onZmena: function (vysledek|null) {}, odkaz: true, odvoz: function () { return true|false; } })
//   bez odvoz() se ukážou obě ceny
//   vysledek = { km, misto, lat, lon }, km = vzdálenost jedním směrem
(function () {
  var C = window.HeliosCenik, J = window.HeliosJazyk, P = J.P, kc = J.kc;
  var TELEFON = (J.jazyk() === "cs" ? "" : "+420 ") + "602 432 232";
  var START = { lat: 48.950555, lon: 14.447668, nazev: "Letiště Planá u Českých Budějovic" };
  var ZEME = "cz,sk,at,de,pl,hu,si,hr,it,ch";
  var leafletSlib;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function zaKm() { return C.CENIK.zaKm; }

  function nactiLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletSlib) return leafletSlib;
    leafletSlib = new Promise(function (ok, ko) {
      var css = document.createElement("link");
      css.rel = "stylesheet"; css.crossOrigin = "anonymous"; css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
      css.integrity = "sha512-h9FcoyWjHcOcmEVkxOfTLnmZFWIH0iZhZT1H2TbOq55xssQGEJHEaIm+PgoUaZbRvQTNTluNOEfb1ZRy6D3BOw==";
      document.head.appendChild(css);
      var s = document.createElement("script");
      s.crossOrigin = "anonymous"; s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
      s.integrity = "sha512-puJW3E/qXDqYp9IfhAI54BJEaWIfloJ7JWs7OeD5i6ruC9JZL1gERT1wjtwXFlh7CjE7ZJ+/vcRZRkIYIb6p4g==";
      s.onload = function () { ok(window.L); };
      s.onerror = ko;
      document.head.appendChild(s);
    });
    return leafletSlib;
  }

  // krátký název z výsledku hledání: „Frymburk, Jihočeský kraj, Česko“
  function kratky(r) {
    var a = r.address || {};
    var hlavni = r.name || a.village || a.town || a.city || a.municipality || (r.display_name || "").split(",")[0];
    var obec = a.village || a.town || a.city || a.municipality;
    var casti = [hlavni];
    if (obec && obec !== hlavni) casti.push(obec);
    var okres = a.county || a.state_district || a.state;
    if (okres && casti.indexOf(okres) < 0) casti.push(okres);
    if (a.country) casti.push(a.country);
    return casti.filter(Boolean).join(", ");
  }

  function vytvor(root, o) {
    o = o || {};
    root.classList.add("pr");
    root.innerHTML =
      '<div class="pr-hledat" role="search">' +
        '<input type="search" class="pr-input" placeholder="' + P("Obec nebo kemp, třeba Frymburk") + '" aria-label="' + P("Kam karavan přivézt") + '" autocomplete="off">' +
        '<button type="button" class="btn btn-primary pr-btn">' + P("Spočítat") + "</button>" +
      "</div>" +
      '<p class="pr-stav" aria-live="polite"></p>' +
      '<ul class="pr-nabidka" hidden></ul>' +
      '<div class="pr-mapa" role="region" aria-label="' + P("Mapa trasy") + '"><p>' + P("Tady uvidíte trasu na mapě a pod ní cenu cesty.") + "</p></div>" +
      '<div class="pr-vysledek" hidden></div>';
    var input = root.querySelector(".pr-input"), nabidka = root.querySelector(".pr-nabidka"),
        stav = root.querySelector(".pr-stav"), mapaEl = root.querySelector(".pr-mapa"), vysl = root.querySelector(".pr-vysledek");
    var mapa, vrstva, aktualni = null;

    function zprava(t, chyba) { stav.textContent = t || ""; stav.classList.toggle("pr-stav--chyba", !!chyba); }

    // Mapa se načítá odjinud (Cloudflare, OpenStreetMap), proto až když si zákazník cestu spočítá.
    function ukazMapu(v) {
      nactiLeaflet().then(function (L) {
        if (v !== aktualni) return;
        if (!mapa) {
          mapaEl.textContent = "";
          mapa = L.map(mapaEl, { scrollWheelZoom: false, attributionControl: true }).setView([START.lat, START.lon], 7);
          L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(mapa);
          vrstva = L.layerGroup().addTo(mapa);
        }
        mapa.invalidateSize();
        kresliTrasu(v);
      }).catch(function () { mapaEl.hidden = true; });
    }

    function kresliStart() {
      if (!mapa) return;
      vrstva.clearLayers();
      window.L.circleMarker([START.lat, START.lon], { radius: 8, color: "#fff", weight: 3, fillColor: "#0f3350", fillOpacity: 1 })
        .bindTooltip(P("Odtud karavan vezeme: letiště Planá u Č. Budějovic"), { direction: "top" }).addTo(vrstva);
    }
    function kresliTrasu(v) {
      if (!mapa) return;
      kresliStart();
      var L = window.L;
      var cara = L.geoJSON(v.trasa, { style: { color: "#1b659e", weight: 4, opacity: .9 } }).addTo(vrstva);
      L.circleMarker([v.lat, v.lon], { radius: 8, color: "#fff", weight: 3, fillColor: "#1b659e", fillOpacity: 1 }).bindTooltip(esc(v.misto), { direction: "top" }).addTo(vrstva);
      mapa.fitBounds(cara.getBounds(), { padding: [24, 24] });
    }

    function kresliCenu(v) {
      var volby = o.odvoz ? [o.odvoz()] : [false, true];
      vysl.innerHTML =
        '<div class="cedule"><ul>' + volby.map(function (odvoz) {
          var km = C.kmDopravy(v.km, odvoz);
          return "<li>" + P(odvoz ? "Přivézt i odvézt" : "Jen přivézt") + " <span>" + km + " km</span> <span>" + kc(km * zaKm()) + "</span></li>";
        }).join("") + "</ul></div>" +
        '<p class="pr-pozn">' + P("{misto} je od nás {km} km.", { misto: "<strong>" + esc(v.misto.split(",")[0]) + "</strong>", km: v.km }) + " " +
        (o.odvoz ? (o.odvoz() ? P("Karavan přivezeme a vrátíme se, po pobytu pro něj znovu přijedeme a odvezeme ho. To jsou čtyři cesty, 4 × {km} km.", { km: v.km }) : P("Karavan přivezeme a jedeme zpátky, to jsou dvě cesty, 2 × {km} km. Na konci ho vrátíte sami.", { km: v.km }))
          : P("Jen přivézt jsou dvě cesty: tam a zpátky. Když ho po pobytu i odvezeme, jedeme tam a zpátky ještě jednou.")) + " " + P("Jeden kilometr stojí {cena}.", { cena: kc(zaKm()) }) + "</p>" +
        (o.odkaz ? '<a class="btn btn-primary" href="' + J.adresa("obsazenost.html") + "?misto=" + encodeURIComponent(v.misto) + "&lat=" + v.lat + "&lon=" + v.lon + '#rezervace">' + P("Zjistit volný termín s dopravou") + "</a>" : "");
    }

    function hotovo(v) {
      aktualni = v;
      zprava("");
      vysl.hidden = !v;
      if (v) { kresliCenu(v); ukazMapu(v); }
      if (o.onZmena) o.onZmena(v);
    }

    function trasa(misto, lat, lon) {
      zprava(P("Počítám trasu…"));
      nabidka.hidden = true;
      return fetch("https://router.project-osrm.org/route/v1/driving/" + START.lon + "," + START.lat + ";" + lon + "," + lat + "?overview=simplified&geometries=geojson")
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j.routes || !j.routes[0]) throw new Error("trasa");
          var km = Math.max(1, Math.round(j.routes[0].distance / 1000));
          hotovo({ km: km, misto: misto, lat: +(+lat).toFixed(5), lon: +(+lon).toFixed(5), trasa: j.routes[0].geometry });
        })
        .catch(function () { zprava(P("Trasu se nepodařilo spočítat. Zkuste jiné místo, nebo nám zavolejte: {telefon}.", { telefon: TELEFON }), true); });
    }

    function hledej(q) {
      q = q.trim();
      if (q.length < 2) return zprava(P("Napište, kam karavan přivézt."), true);
      zprava(P("Hledám…"));
      nabidka.hidden = true;
      fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&accept-language=" + J.jazyk() + "&countrycodes=" + ZEME + "&q=" + encodeURIComponent(q))
        .then(function (r) { return r.json(); })
        .then(function (list) {
          if (!list.length) return zprava(P("Takové místo jsme nenašli. Zkuste napsat obec nebo název kempu."), true);
          if (list.length === 1) return trasa(kratky(list[0]), list[0].lat, list[0].lon);
          zprava(P("Vyberte, které místo myslíte:"));
          nabidka.innerHTML = list.map(function (r, i) {
            return '<li><button type="button" data-i="' + i + '"><strong>' + esc(kratky(r)) + "</strong><small>" + esc(r.display_name) + "</small></button></li>";
          }).join("");
          nabidka.hidden = false;
          nabidka.onclick = function (e) {
            var b = e.target.closest("button[data-i]"); if (!b) return;
            var r = list[+b.dataset.i]; input.value = kratky(r); trasa(kratky(r), r.lat, r.lon);
          };
        })
        .catch(function () { zprava(P("Hledání teď nefunguje. Zkuste to za chvíli, nebo nám zavolejte: {telefon}.", { telefon: TELEFON }), true); });
    }

    root.querySelector(".pr-btn").addEventListener("click", function () { hledej(input.value); });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); hledej(input.value); } });

    return {
      nastav: function (misto, lat, lon) { input.value = misto; return trasa(misto, lat, lon); },
      zrus: function () { aktualni = null; vysl.hidden = true; zprava(""); kresliStart(); if (mapa) mapa.setView([START.lat, START.lon], 7); },
      prekresli: function () { if (mapa) { mapa.invalidateSize(); if (aktualni) kresliTrasu(aktualni); } if (aktualni) kresliCenu(aktualni); }
    };
  }

  window.HeliosPristaveni = { vytvor: vytvor };
})();
