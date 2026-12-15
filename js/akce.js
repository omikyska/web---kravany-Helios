// Akční nabídky na úvodní stránce.
// Novou akci přidáte tak, že zkopírujete jeden blok { ... } a upravíte texty.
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
  var box = document.querySelector("#offers");
  if (!box) return;
  var dnes = new Date().toISOString().slice(0, 10);
  var esc = function (s) { return String(s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var akce = (window.AKCE || []).filter(function (a) { return !a.platiDo || a.platiDo >= dnes; });
  if (!akce.length) return;
  box.innerHTML = akce.map(function (a) {
    return '<article class="offer reveal">' +
      (a.stitek ? '<span class="offer-tag">' + esc(a.stitek) + "</span>" : "") +
      "<h3>" + esc(a.nadpis) + "</h3><p>" + esc(a.text) + "</p>" +
      (a.platiDo ? '<p class="offer-until">Platí do ' + a.platiDo.split("-").reverse().map(Number).join(". ") + "</p>" : "") +
      (a.odkaz ? '<a class="card-link" href="' + esc(a.odkaz) + '">' + esc(a.tlacitko || "Více") + "</a>" : "") +
      "</article>";
  }).join("");
  box.closest("section").hidden = false;
})();
