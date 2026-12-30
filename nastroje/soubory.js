// Pomocník pro nastroje/preloz.js:
// 1. verze souborů – k adresám css/… a js/… přidá ?v=otisk obsahu. Prohlížeč si je pak může nechat rok,
//    a když se soubor změní, změní se i adresa a stáhne se nový.
// 2. llms.txt – stručný popis půjčovny pro AI asistenty, ceny si bere z js/cenik.js.
// 3. dlaždice příslušenství s cenami z js/cenik.js rovnou v HTML, ať je přečtou i roboti, kteří nespouští JavaScript.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const R = path.join(__dirname, ".."), WEB = "https://www.karavanyhelios.cz/";
const { CENIK, cenaOd, kc } = require("../js/cenik.js"), { KARAVANY } = require("../js/karavany.js"), J = require("../js/jazyk.js");

function verze(ven) {
  const otisky = {};
  const otisk = (f) => (otisky[f] = otisky[f] || crypto.createHash("sha1").update(ven[f] || fs.readFileSync(path.join(R, f), "utf8").replace(/\r\n/g, "\n")).digest("hex").slice(0, 8));
  return (h) => h.replace(/(<(?:link|script)\b[^>]*?(?:href|src)=")((?:\.\.\/)*\/?)((?:css|js)\/[\w-]+\.(?:css|js))(?:\?v=\w+)?"/g, (c, a, koren, f) => `${a}${koren}${f}?v=${otisk(f)}"`);
}

// obsah <div id="acc-grid"> na stránce Příslušenství v daném jazyce; bez jazyka ho vyprázdní
function prislusenstvi(h, j) {
  const P = (t) => J.P(t, null, j).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const dlazdice = !j ? "" : "\n" + CENIK.prislusenstvi.map((p) => `        <article class="acc-card"><h2>${P(p.nazev)}</h2><p><strong>${kc(p.cena, j)}</strong> ${P("za den")}</p><a class="btn btn-light btn-sm" href="${J.adresa("obsazenost.html", j)}?prislusenstvi=${p.id}#rezervace" aria-label="${P("Přidat do rezervace")}: ${P(p.nazev)}">${P("Přidat do rezervace")}</a></article>\n`).join("") + "      ";
  return h.replace(/(<div class="acc-grid" id="acc-grid">)[\s\S]*?(<\/div>)/, (c, a, b) => a + dlazdice + b);
}

function llms() {
  const k = CENIK.karavany, cena = (x) => kc(x).replace(/\u00a0/g, " ");
  const karavany = Object.keys(KARAVANY).map((id) => `- [${k[id].nazev}](${WEB}${KARAVANY[id].url}): až ${k[id].osob} ${k[id].osob < 5 ? "osoby" : "osob"}, od ${cena(cenaOd(id))} za den`);
  return `# Karavany Helios

> Rodinná půjčovna karavanů v Českých Budějovicích. Pronajímá ${karavany.length} vybavených karavanů, přes web jde rovnou ověřit volný termín, spočítat cenu a poslat rezervaci. Karavan umí i přivézt na místo.

- Telefon: +420 602 432 232
- E-mail: karavanyhelios@seznam.cz
- Předání karavanů: letiště Planá u Českých Budějovic, Dethleffs Camper Life v Jindřichově Hradci
- Provozovatel: Jaroslav Mikyška, Polní 360, 370 01 Litvínovice, IČO 04887450
- Jazyky webu: čeština, angličtina (${WEB}en/), němčina (${WEB}de/)

## Karavany

${karavany.join("\n")}

Cena „od“ platí mimo červenec a srpen při pronájmu aspoň na 6 dní.

## Ceny a podmínky

- V ceně: havarijní pojištění, plyn, voda, chemie do WC, nádobí, prostěradla, kabel na elektřinu, sluneční střecha nebo markýza a zaškolení.
- Zvlášť: topení od října do května ${cena(CENIK.topeni)} za den, půjčení na méně než 3 dny ${cena(CENIK.kratka)} jednorázově, přivezení ${cena(CENIK.zaKm)} za km (počítá se cesta tam a zpět), příslušenství podle seznamu níže.
- Platí se každý den pronájmu včetně dne vrácení.
- Odeslání rezervace nic nestojí. Závazná je až po zaplacení zálohy, zbytek ceny se platí hotově při převzetí.
- Vratná kauce: ${cena(CENIK.kauce)}.

## Příslušenství k zapůjčení

${CENIK.prislusenstvi.map((p) => `- ${p.nazev}: ${cena(p.cena)} za den`).join("\n")}

Příslušenství se půjčuje ke karavanu a přidává se rovnou v rezervaci.

## Důležité stránky

- [Volné termíny a rezervace](${WEB}obsazenost.html): kalendář všech karavanů a výpočet ceny
- [Ceník](${WEB}cenik.html): ceny za den, co je v ceně a časté otázky
- [Všechny karavany](${WEB}karavany.html): fotky, půdorysy a výbava
- [Příslušenství](${WEB}prislusenstvi.html): nosiče kol, předstan, klimatizace a další
- [Kam vyrazit](${WEB}tipy.html): tipy na kempy a cesty s karavanem
- [Obchodní podmínky](${WEB}podminky.html): záloha, zrušení, kauce
- [Kontakt](${WEB}kontakt.html): telefon, formulář a mapa
`;
}
module.exports = { verze, llms, prislusenstvi };
