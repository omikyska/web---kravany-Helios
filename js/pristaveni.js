// Přistavení karavanu: zákazník napíše, kam jede, a spočítá se vzdálenost po silnici z půjčovny a cena.
// Hledání míst: OpenStreetMap Nominatim, trasa: OSRM, mapa: Leaflet + dlaždice OpenStreetMap. Bez klíčů.
// Použití: HeliosPristaveni.vytvor(element, { onZmena: function (vysledek|null) {}, odkaz: true })
//   vysledek = { km, cena, misto, lat, lon }
(function () {
  var C = window.HeliosCenik;
  var START = { lat: 48.950555, lon: 14.447668, nazev: "Letiště Planá u Českých Budějovic" };
  var ZEME = "cz,sk,at,de,pl,hu,si,hr,it,ch";
  var leafletSlib;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function kc(n) { return C ? C.kc(n) : Math.round(n) + " Kč"; }
  function zaKm() { return C ? C.CENIK.zaKm : 18; }

  function nactiLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletSlib) return leafletSlib;
    leafletSlib = new Promise(function (ok, ko) {
      var css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
      document.head.appendChild(css);
      var s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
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
    var okres = a.county || a.state_district;
    if (okres && casti.indexOf(okres) < 0) casti.push(okres);
    if (a.country) casti.push(a.country);
    return casti.filter(Boolean).join(", ");
  }

  function vytvor(root, o) {
    o = o || {};
    root.classList.add("pr");
    root.innerHTML =
      '<div class="pr-hledat" role="search">' +
        '<input type="search" class="pr-input" placeholder="Kam jedete? Např. Lipno, kemp Frymburk, Chorvatsko…" aria-label="Kam karavan přivézt" autocomplete="off">' +
        '<button type="button" class="btn btn-brown pr-btn">Spočítat</button>' +
      "</div>" +
      '<p class="pr-stav" aria-live="polite"></p>' +
      '<ul class="pr-nabidka" hidden></ul>' +
      '<div class="pr-mapa" aria-hidden="true"></div>' +
      '<div class="pr-vysledek" hidden></div>';
    var input = root.querySelector(".pr-input"), nabidka = root.querySelector(".pr-nabidka"),
        stav = root.querySelector(".pr-stav"), mapaEl = root.querySelector(".pr-mapa"), vysl = root.querySelector(".pr-vysledek");
    var mapa, vrstva, aktualni = null;

    function zprava(t, chyba) { stav.textContent = t || ""; stav.classList.toggle("pr-stav--chyba", !!chyba); }

    nactiLeaflet().then(function (L) {
      mapa = L.map(mapaEl, { scrollWheelZoom: false, attributionControl: true }).setView([START.lat, START.lon], 7);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(mapa);
      vrstva = L.layerGroup().addTo(mapa);
      kresliStart();
      if (aktualni && aktualni.trasa) kresliTrasu(aktualni);
    }).catch(function () { mapaEl.hidden = true; });

    function kresliStart() {
      if (!mapa) return;
      vrstva.clearLayers();
      window.L.circleMarker([START.lat, START.lon], { radius: 8, color: "#fff", weight: 3, fillColor: "#1d4a6d", fillOpacity: 1 })
        .bindTooltip("Odtud karavan vezeme: letiště Planá u Č. Budějovic", { permanent: !aktualni, direction: "top" }).addTo(vrstva);
    }
    function kresliTrasu(v) {
      if (!mapa) return;
      kresliStart();
      var L = window.L;
      var cara = L.geoJSON(v.trasa, { style: { color: "#8b5e34", weight: 4, opacity: .9 } }).addTo(vrstva);
      L.circleMarker([v.lat, v.lon], { radius: 8, color: "#fff", weight: 3, fillColor: "#8b5e34", fillOpacity: 1 }).bindTooltip(esc(v.misto), { direction: "top" }).addTo(vrstva);
      mapa.fitBounds(cara.getBounds(), { padding: [24, 24] });
    }

    function hotovo(v) {
      aktualni = v;
      zprava("");
      vysl.hidden = !v;
      if (v) {
        vysl.innerHTML =
          '<div class="pr-cisla"><div><small>Vzdálenost po silnici</small><strong>' + v.km + ' km</strong></div>' +
          '<div><small>Přistavení karavanu</small><strong>' + kc(v.cena) + "</strong></div></div>" +
          '<p class="pr-pozn">Z letiště Planá u Českých Budějovic do místa ' + esc(v.misto) + ", " + zaKm() + " Kč za km. Účtujeme jen cestu tam, po pobytu karavan odvezeme bez příplatku.</p>" +
          (o.odkaz ? '<a class="btn btn-primary" href="obsazenost.html?misto=' + encodeURIComponent(v.misto) + "&lat=" + v.lat + "&lon=" + v.lon + '#rezervace">Zjistit volný termín s přistavením</a>' : "");
        kresliTrasu(v);
      }
      if (o.onZmena) o.onZmena(v);
    }

    function trasa(misto, lat, lon) {
      zprava("Počítám trasu…");
      nabidka.hidden = true;
      return fetch("https://router.project-osrm.org/route/v1/driving/" + START.lon + "," + START.lat + ";" + lon + "," + lat + "?overview=simplified&geometries=geojson")
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j.routes || !j.routes[0]) throw new Error("trasa");
          var km = Math.max(1, Math.round(j.routes[0].distance / 1000));
          hotovo({ km: km, cena: km * zaKm(), misto: misto, lat: +(+lat).toFixed(5), lon: +(+lon).toFixed(5), trasa: j.routes[0].geometry });
        })
        .catch(function () { zprava("Trasu se nepodařilo spočítat. Zkuste jiné místo, nebo nám zavolejte: 602 432 232.", true); });
    }

    function hledej(q) {
      q = q.trim();
      if (q.length < 2) return zprava("Napište, kam karavan přivézt.", true);
      zprava("Hledám…");
      nabidka.hidden = true;
      fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&accept-language=cs&countrycodes=" + ZEME + "&q=" + encodeURIComponent(q))
        .then(function (r) { return r.json(); })
        .then(function (list) {
          if (!list.length) return zprava("Takové místo jsme nenašli. Zkuste napsat obec nebo název kempu.", true);
          if (list.length === 1) return trasa(kratky(list[0]), list[0].lat, list[0].lon);
          zprava("Vyberte, které místo myslíte:");
          nabidka.innerHTML = list.map(function (r, i) {
            return '<li><button type="button" data-i="' + i + '"><strong>' + esc(kratky(r)) + "</strong><small>" + esc(r.display_name) + "</small></button></li>";
          }).join("");
          nabidka.hidden = false;
          nabidka.onclick = function (e) {
            var b = e.target.closest("button[data-i]"); if (!b) return;
            var r = list[+b.dataset.i]; input.value = kratky(r); trasa(kratky(r), r.lat, r.lon);
          };
        })
        .catch(function () { zprava("Hledání teď nefunguje. Zkuste to za chvíli, nebo nám zavolejte: 602 432 232.", true); });
    }

    root.querySelector(".pr-btn").addEventListener("click", function () { hledej(input.value); });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); hledej(input.value); } });

    return {
      nastav: function (misto, lat, lon) { input.value = misto; return trasa(misto, lat, lon); },
      zrus: function () { aktualni = null; vysl.hidden = true; zprava(""); kresliStart(); if (mapa) mapa.setView([START.lat, START.lon], 7); },
      prekresli: function () { if (mapa) { mapa.invalidateSize(); if (aktualni) kresliTrasu(aktualni); } }
    };
  }

  window.HeliosPristaveni = { vytvor: vytvor };
})();
