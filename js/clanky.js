// Články a kempy na stránce Kam vyrazit. Přidávají se v administraci (admin.html → Články a kempy).
// Články jsou jen česky, v angličtině a němčině se neukazují. Kempy mají texty ve všech jazycích.
(function () {
  var box = document.querySelector("#posts"), mista = document.querySelector(".places"), K = window.HeliosKemp, cesky = window.HeliosJazyk.jazyk() === "cs";
  if (mista) K.sipky(mista);
  if (location.protocol === "file:") return;
  var esc = function (s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  fetch("/api/verejne").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (d && d.kempy && d.kempy.length && mista) {
      mista.insertAdjacentHTML("beforeend", d.kempy.map(function (k) { return K.karta(k); }).join(""));
      K.sipky(mista);
      var f = document.querySelector(".filter .active"); if (f) f.click(); // zvolený filtr platí i pro ně
    }
    if (!d || !box || !cesky || !d.clanky || !d.clanky.length) return;
    box.innerHTML = d.clanky.map(function (c) {
      var dat = String(c.datum).split("-").reverse().map(Number).join(". ");
      return '<a class="post" href="clanky/' + esc(c.slug) + '">' +
        (c.foto ? '<img src="' + esc(c.foto) + '" alt="" loading="lazy">' : '<span class="post-nofoto"></span>') +
        '<span class="post-body"><small>' + dat + "</small><strong>" + esc(c.nadpis) + "</strong>" +
        (c.perex ? "<span>" + esc(c.perex) + "</span>" : "") + '<em>Číst článek</em></span></a>';
    }).join("");
    box.closest("section").hidden = false;
  }).catch(function () {});
})();

// Filtr oblíbených míst (v zimě, v létě, Česko, zahraničí)
(function () {
  var btns = document.querySelectorAll(".filter button");
  btns.forEach(function (b) {
    b.setAttribute("aria-pressed", b.classList.contains("active"));
    b.addEventListener("click", function () {
      btns.forEach(function (x) { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b); });
      document.querySelectorAll(".place").forEach(function (p) { p.hidden = b.dataset.filter !== "vse" && p.dataset.tags.split(" ").indexOf(b.dataset.filter) < 0; });
    });
  });
})();
