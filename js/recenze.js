// Recenze na úvodní stránce („Spokojení zákazníci“).
// Spravují se v administraci (admin.html → Recenze). Když databáze nevrátí žádné,
// zůstanou na stránce recenze napsané přímo v index.html.
(function () {
  var box = document.querySelector("#recenze-seznam");
  if (!box || location.protocol === "file:") return;
  var esc = function (s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var hvezdy = function (n) { n = Math.min(5, Math.max(1, +n || 5)); return "★★★★★".slice(0, n) + '<span class="stars-off">' + "★★★★★".slice(0, 5 - n) + "</span>"; };
  fetch("/api/verejne").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d) return;
    if (Array.isArray(d.recenze) && d.recenze.length) {
      box.classList.toggle("grid-3", d.recenze.length !== 2 && d.recenze.length !== 4);
      box.classList.toggle("grid-2", d.recenze.length === 2 || d.recenze.length === 4);
      box.innerHTML = d.recenze.map(function (r) {
        return '<blockquote class="review">' +
          '<div class="stars" aria-label="' + (r.hvezdy || 5) + ' z 5 hvězdiček">' + hvezdy(r.hvezdy) + "</div>" +
          "<p>„" + esc(r.text).replace(/\n/g, "<br>") + "“</p>" +
          "<cite>" + esc(r.jmeno) + (r.zdroj ? ' <small>' + esc(r.zdroj) + "</small>" : "") + "</cite></blockquote>";
      }).join("");
    }
    var odkaz = document.querySelector("#recenze-google");
    if (odkaz && d.googleRecenze) { odkaz.querySelector("a").href = d.googleRecenze; odkaz.hidden = false; }
  }).catch(function () {});
})();
