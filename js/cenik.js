// Ceník a výpočet ceny pronájmu.
// Stejný soubor používá kalkulačka na webu i server (api/rezervace.js), takže cena sedí všude.
// Ceny měňte jen tady.
(function (root) {
  var J = typeof module !== "undefined" && module.exports ? require("./jazyk.js") : root.HeliosJazyk, P = J.P;
  var CENIK = {
    karavany: {
      burstner: { nazev: "Bürstner Premio 495 TK", osob: 6, ceny: [1750, 1650] },
      ctrend: { nazev: "Dethleffs C'Trend 505 FSK", osob: 6, ceny: [1750, 1650] },
      knaus: { nazev: "Knaus Sport 500 FDK", osob: 6, ceny: [1650, 1550] },
      camper: { nazev: "Dethleffs Camper Life 510 TK", osob: 6, ceny: [1750, 1650] },
      eriba: { nazev: "Eriba Touring 310 GT", osob: 3, ceny: [1550, 1450] }
    },
    // ceny za den; pocet = kolik kusů máme (víc rezervací naráz nejde potvrdit)
    prislusenstvi: [
      { id: "stolek", nazev: "Kempingový stolek a 4 židličky", cena: 100, pocet: 2 },
      { id: "nosic-oj", nazev: "Nosič na 2 kola na oj karavanu", cena: 100, pocet: 2 },
      { id: "thule", nazev: "2× střešní nosič kol Thule", cena: 100, pocet: 1 },
      { id: "paddleboard", nazev: "Nafukovací paddleboard", cena: 150, pocet: 2 },
      { id: "klimatizace", nazev: "Přenosná klimatizace Mestic", cena: 200, pocet: 1 },
      { id: "predstan", nazev: "Letní předstan ke karavanu", cena: 300, pocet: 1 }
    ],
    zaKm: 18,             // doprava karavanu, Kč za km; přivezení = cesta tam a zpět, odvoz po pobytu = znovu tam a zpět
    topeni: 150,          // Kč za den, říjen až květen
    kratka: 800,          // jednorázově při zápůjčce kratší než 3 dny (počítá se i den vrácení)
    slevaMimoPrazdniny: 0.1, // od 6 dní, když termín nezasahuje do prázdnin
    vecerniPrevzeti: true,   // převzetí po 18:00 = první den se neúčtuje (false = volba se nezobrazí)
    kauce: 10000
  };

  function parse(s) { var p = String(s).split("-"); return new Date(+p[0], p[1] - 1, +p[2]); }
  function dniMezi(a, b) { return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000); }
  var kc = J.kc, dny = J.dny;
  // Dny pronájmu včetně dne převzetí i dne vrácení (10. až 12. = 3 dny).
  function pocetDni(od, doo) { return dniMezi(od, doo) + 1; }
  // Kolik km se opravdu najede: přivezení = tam a zpět (2×), když karavan i odvážíme, jedeme tam a zpět ještě jednou (4×).
  function kmDopravy(km, odvoz) { return km * (odvoz ? 4 : 2); }

  // vstup: { karavan, od: "RRRR-MM-DD", do: "RRRR-MM-DD", prislusenstvi: [id], km (vzdálenost jedním směrem), odvoz (po pobytu ho i odvezeme), vecer, jazyk }
  // Platí se každý den včetně dne vrácení. Neplatí se jen první den, když se karavan přebírá po 18:00.
  function spocitej(v) {
    var k = CENIK.karavany[v.karavan];
    if (!k || !v.od || !v.do) return null;
    var od = parse(v.od), dd = parse(v.do);
    if (dniMezi(od, dd) < 1) return null;
    var celkemDni = pocetDni(od, dd), j = v.jazyk;
    var vecer = !!(v.vecer && CENIK.vecerniPrevzeti);
    var prvni = vecer ? 1 : 0;
    var placene = celkemDni - prvni;

    var vysoke = 0, nizke = 0, topeni = 0, prazdniny = false;
    for (var i = prvni; i < celkemDni; i++) {
      var d = new Date(od); d.setDate(d.getDate() + i);
      var m = d.getMonth();
      var leto = m === 6 || m === 7;
      if (leto) prazdniny = true;
      if (leto && i - prvni < 5) vysoke++; else nizke++;
      if (m >= 9 || m <= 4) topeni++;
    }

    var radky = [], krat = function (n, cena) { return dny(n, j) + " × " + kc(cena, j); };
    if (vysoke) radky.push({ text: P("{krat} (prázdniny)", { krat: krat(vysoke, k.ceny[0]) }, j), castka: vysoke * k.ceny[0], typ: "najem" });
    if (nizke) radky.push({ text: krat(nizke, k.ceny[1]), castka: nizke * k.ceny[1], typ: "najem" });
    var najem = vysoke * k.ceny[0] + nizke * k.ceny[1];
    if (vecer) radky.push({ text: P("Převzetí po 18:00, první den neúčtujeme", null, j), castka: 0, typ: "sleva" });
    if (!prazdniny && placene >= 6) radky.push({ text: P("Sleva 10 % mimo prázdniny", null, j), castka: -Math.round(najem * CENIK.slevaMimoPrazdniny), typ: "sleva" });
    if (topeni) radky.push({ text: P("Topení (říjen až květen), {krat}", { krat: krat(topeni, CENIK.topeni) }, j), castka: topeni * CENIK.topeni, typ: "priplatek" });
    if (celkemDni < 3) radky.push({ text: P("Krátká zápůjčka (méně než 3 dny)", null, j), castka: CENIK.kratka, typ: "priplatek" });

    (v.prislusenstvi || []).forEach(function (id) {
      var p = CENIK.prislusenstvi.filter(function (x) { return x.id === id; })[0];
      if (p) radky.push({ text: P(p.nazev, null, j) + ", " + krat(placene, p.cena), castka: placene * p.cena, typ: "nacini", id: p.id });
    });

    var km = Math.max(0, Math.round(+v.km || 0)), kmCelkem = kmDopravy(km, v.odvoz);
    if (km) radky.push({ text: P(v.odvoz ? "Přivezení i odvoz karavanu, 2× tam a zpět: {km} km × {cena}" : "Přivezení karavanu, tam a zpět: {km} km × {cena}", { km: kmCelkem, cena: kc(CENIK.zaKm, j) }, j), castka: kmCelkem * CENIK.zaKm, typ: "doprava" });

    var celkem = radky.reduce(function (s, r) { return s + r.castka; }, 0);
    return { karavan: k.nazev, dni: celkemDni, placene: placene, radky: radky, celkem: celkem, zaloha: zaloha(celkem) };
  }

  // Záloha: do 10 000 Kč 3 000 Kč, nad 10 000 Kč 4 000 Kč (nikdy víc než celá cena).
  function zaloha(celkem) { return celkem > 0 ? Math.min(celkem, celkem > 10000 ? 4000 : 3000) : 0; }

  // Nejnižší cena za den: mimo prázdniny, aspoň na 6 dní, tedy se slevou. Na webu jako „od … Kč“.
  function cenaOd(karavan) { return Math.round(CENIK.karavany[karavan].ceny[1] * (1 - CENIK.slevaMimoPrazdniny)); }

  function isoDen(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

  // Kolik kusů příslušenství zbývá v termínu od–do (den vrácení je volný pro dalšího zákazníka).
  // zabrane: [{ od, do, prislusenstvi: [id] }] = potvrzené rezervace. Vrací { id: počet volných }.
  function volneVybaveni(zabrane, od, doo) {
    var max = {}, d = parse(od), konec = parse(doo);
    for (; d < konec; d.setDate(d.getDate() + 1)) {
      var den = isoDen(d), dnes = {};
      (zabrane || []).forEach(function (z) {
        if (z.od <= den && den < z.do) (z.prislusenstvi || []).forEach(function (id) { dnes[id] = (dnes[id] || 0) + 1; });
      });
      Object.keys(dnes).forEach(function (id) { if (dnes[id] > (max[id] || 0)) max[id] = dnes[id]; });
    }
    var out = {};
    CENIK.prislusenstvi.forEach(function (p) { out[p.id] = Math.max(0, (p.pocet == null ? 99 : p.pocet) - (max[p.id] || 0)); });
    return out;
  }

  var api = { CENIK: CENIK, spocitej: spocitej, zaloha: zaloha, cenaOd: cenaOd, kc: kc, dny: dny, parse: parse, dniMezi: dniMezi, pocetDni: pocetDni, kmDopravy: kmDopravy, volneVybaveni: volneVybaveni };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HeliosCenik = api;
})(this);
