// Karta kempu na stránce Kam vyrazit a v náhledu v administraci. Více fotek se přepíná šipkami.
(function () {
  var J = window.HeliosJazyk, P = J.P;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function karta(k, j) {
    j = J.jazyk(j);
    var vJazyce = function (pole) { return j === "cs" ? k[pole] : k[pole + "_" + j]; }, fotky = k.fotky || [], zdroj = fotky.length && fotky[0].zdroj;
    return '<article class="place" data-tags="' + esc((k.tagy || []).join(" ")) + '"><figure>' +
      fotky.map(function (f, i) { return '<img src="' + esc(f.url) + '" alt="' + esc(k.nazev) + '" loading="lazy" referrerpolicy="no-referrer" data-zdroj="' + esc(f.zdroj || "") + '"' + (i ? " hidden" : "") + ">"; }).join("") +
      (fotky.length ? "<figcaption" + (zdroj ? "" : " hidden") + ">" + esc(P("Foto: {kdo}", { kdo: zdroj || "" }, j)) + "</figcaption>" : "") + '</figure><div class="place-body">' +
      '<p class="place-where">' + esc(vJazyce("misto") || k.misto) + "</p><h3>" + esc(k.nazev) + "</h3>" +
      String(vJazyce("popis") || "").split(/\n\s*\n/).filter(function (o) { return o.trim(); }).map(function (o) { return "<p>" + esc(o.trim()).replace(/\n/g, "<br>") + "</p>"; }).join("") +
      (/^https?:\/\//i.test(k.web || "") ? '<a href="' + esc(k.web) + '" target="_blank" rel="noopener" class="card-link">' + esc(P("Web kempu", null, j)) + "</a>" : "") + "</div></article>";
  }

  // šipky u karet, které mají víc fotek
  function sipky(kde, j) {
    kde.querySelectorAll(".place figure").forEach(function (f) {
      var o = f.querySelectorAll("img"), i = 0; if (o.length < 2 || f.querySelector(".foto-sipka")) return;
      var popisek = f.querySelector("figcaption"), pocet = document.createElement("span");
      pocet.className = "foto-pocet"; pocet.textContent = "1 / " + o.length; f.appendChild(pocet);
      [[-1, "Předchozí fotka"], [1, "Další fotka"]].forEach(function (s) {
        var b = document.createElement("button"); b.type = "button"; b.className = "foto-sipka" + (s[0] < 0 ? " foto-sipka--zpet" : "");
        b.setAttribute("aria-label", P(s[1], null, j));
        b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        b.addEventListener("click", function () {
          o[i].hidden = true; i = (i + s[0] + o.length) % o.length; o[i].hidden = false;
          pocet.textContent = (i + 1) + " / " + o.length;
          if (popisek && o[i].dataset.zdroj != null) { popisek.hidden = !o[i].dataset.zdroj; popisek.textContent = P("Foto: {kdo}", { kdo: o[i].dataset.zdroj }, j); }
        });
        f.appendChild(b);
      });
    });
  }
  window.HeliosKemp = { karta: karta, sipky: sipky };
})();
