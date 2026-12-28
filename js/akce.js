// Akční nabídky na úvodní stránce.
// Spravují se v administraci webu (admin.html → Akce). Tento seznam je jen záloha,
// která se ukáže, dokud není připojená databáze.
// "platiDo" je poslední den, kdy se akce zobrazuje (RRRR-MM-DD); bez něj se zobrazuje pořád.
// Když je seznam prázdný, sekce Akční nabídky se na webu vůbec neukáže.
window.AKCE = [
  {
    stitek: "Sleva 10 %",
    nadpis: "Mimo prázdniny levněji",
    text: "Při pronájmu alespoň na 6 dní mimo červenec a srpen dostanete slevu 10 % z ceny pronájmu.",
    odkaz: "obsazenost.html#rezervace",
    tlacitko: "Spočítat cenu"
    // platiDo: "2027-06-30"
  },
  {
    stitek: "První den zdarma",
    nadpis: "Převzetí po 18:00",
    text: "Když si karavan převezmete až večer po 18. hodině, první den vám neúčtujeme.",
    odkaz: "obsazenost.html#rezervace",
    tlacitko: "Vybrat termín"
  }
];

(function () {
  var box = document.querySelector("#offers"), J = window.HeliosJazyk, P = J && J.P;
  if (!box || !J) return;
  // nabídku napsanou v administraci ukáže anglická a německá stránka jen tehdy, když na ni máme překlad
  var prelozeno = function (a) { return J.jazyk() === "cs" || (P(a.nadpis) !== a.nadpis && P(a.text) !== a.text); };
  var dnes = new Date().toISOString().slice(0, 10);
  function vykresli(seznam) {
  var esc = function (s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var akce = (seznam || []).filter(function (a) { return (!a.platiDo || a.platiDo >= dnes) && prelozeno(a); });
  if (!akce.length) { box.closest("section").hidden = true; return; }
  box.innerHTML = akce.map(function (a) {
    return '<article class="offer">' +
      (a.stitek ? '<span class="offer-tag">' + esc(P(a.stitek)) + "</span>" : "") +
      "<h3>" + esc(P(a.nadpis)) + "</h3><p>" + esc(P(a.text)) + "</p>" +
      (a.platiDo ? '<p class="offer-until">' + P("Platí do {datum}", { datum: J.datum(window.HeliosCenik.parse(a.platiDo)) }) + "</p>" : "") +
      (a.odkaz ? '<a class="card-link" href="' + esc(J.adresa(a.odkaz)) + '">' + esc(P(a.tlacitko || "Více")) + "</a>" : "") +
      "</article>";
  }).join("");
  box.closest("section").hidden = false;
  }
  // akce z administrace; když databáze ještě není, použije se seznam výše
  if (location.protocol === "file:") return vykresli(window.AKCE);
  fetch("/api/verejne").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (d && Array.isArray(d.akce)) vykresli(d.akce.map(function (a) { return { stitek: a.stitek, nadpis: a.nadpis, text: a.text, odkaz: a.odkaz, tlacitko: a.tlacitko, platiDo: a.plati_do }; }));
    else vykresli(window.AKCE);
  }).catch(function () { vykresli(window.AKCE); });
})();
