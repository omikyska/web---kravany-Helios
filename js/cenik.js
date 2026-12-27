// Ceník a výpočet ceny pronájmu.
// Stejný soubor používá kalkulačka na webu i server (api/rezervace.js), takže cena sedí všude.
// Ceny měňte jen tady.
(function (root) {
  var CENIK = {
    karavany: {
      burstner: { nazev: "Bürstner Premio 495 TK", osob: 6, ceny: [1600, 1500] },
      ctrend: { nazev: "Dethleffs C'Trend 505 FSK", osob: 6, ceny: [1600, 1500] },
      knaus: { nazev: "Knaus Sport 500 FDK", osob: 6, ceny: [1500, 1400] },
      camper: { nazev: "Dethleffs Camper Life 510 TK", osob: 6, ceny: [1600, 1500] },
      eriba: { nazev: "Eriba Touring 310 GT", osob: 3, ceny: [1400, 1300] }
    },
    // ceny za den; pocet = kolik kusů máme (víc rezervací naráz nejde potvrdit)
    prislusenstvi: [
      { id: "stolek", nazev: "Kempingový stolek a 4 židličky", cena: 100, pocet: 5 },
      { id: "nosic-oj", nazev: "Nosič na 2 kola na oj karavanu", cena: 100, pocet: 5 },
      { id: "thule", nazev: "2× střešní nosič kol Thule", cena: 100, pocet: 5 },
      { id: "paddleboard", nazev: "Nafukovací paddleboard Simmer", cena: 150, pocet: 5 },
      { id: "klimatizace", nazev: "Přenosná klimatizace Mestic", cena: 200, pocet: 5 },
      { id: "predstan", nazev: "Letní předstan ke karavanu", cena: 300, pocet: 5 }
    ],
    zaKm: 18,             // přistavení karavanu, Kč za km
    topeni: 150,          // Kč za den, říjen až květen
    kratka: 800,          // jednorázově při zápůjčce kratší než 3 dny
    slevaMimoPrazdniny: 0.1, // od 6 dní, když termín nezasahuje do prázdnin
    vecerniPrevzeti: true,   // převzetí po 18:00 = první den se neúčtuje (false = volba se nezobrazí)
    kauce: "10 000 Kč"
  };

  function parse(s) { var p = String(s).split("-"); return new Date(+p[0], p[1] - 1, +p[2]); }
  function dniMezi(a, b) { return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000); }
  function kc(n) { return Math.round(n).toLocaleString("cs-CZ").replace(/ /g, " ") + " Kč"; }
  function dny(n) { return n + (n === 1 ? " den" : n < 5 ? " dny" : " dní"); }

  // vstup: { karavan, od: "RRRR-MM-DD", do: "RRRR-MM-DD", prislusenstvi: [id], km, vecer }
  function spocitej(v) {
    var k = CENIK.karavany[v.karavan];
    if (!k || !v.od || !v.do) return null;
    var od = parse(v.od), dd = parse(v.do);
    var celkemDni = dniMezi(od, dd);
    if (celkemDni < 1) return null;
    var vecer = !!(v.vecer && CENIK.vecerniPrevzeti && celkemDni > 1);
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

    var radky = [];
    if (vysoke) radky.push({ text: dny(vysoke) + " × " + kc(k.ceny[0]) + " (prázdniny)", castka: vysoke * k.ceny[0], typ: "najem" });
    if (nizke) radky.push({ text: dny(nizke) + " × " + kc(k.ceny[1]), castka: nizke * k.ceny[1], typ: "najem" });
    var najem = vysoke * k.ceny[0] + nizke * k.ceny[1];
    if (vecer) radky.push({ text: "Převzetí po 18:00, první den neúčtujeme", castka: 0, typ: "sleva" });
    if (!prazdniny && placene >= 6) radky.push({ text: "Sleva 10 % mimo prázdniny", castka: -Math.round(najem * CENIK.slevaMimoPrazdniny), typ: "sleva" });
    if (topeni) radky.push({ text: "Topení (říjen–květen), " + dny(topeni) + " × " + kc(CENIK.topeni), castka: topeni * CENIK.topeni, typ: "priplatek" });
    if (celkemDni < 3) radky.push({ text: "Krátká zápůjčka (méně než 3 dny)", castka: CENIK.kratka, typ: "priplatek" });

    (v.prislusenstvi || []).forEach(function (id) {
      var p = CENIK.prislusenstvi.filter(function (x) { return x.id === id; })[0];
      if (p) radky.push({ text: p.nazev + ", " + dny(placene) + " × " + kc(p.cena), castka: placene * p.cena, typ: "nacini", id: p.id });
    });

    var km = Math.max(0, Math.round(+v.km || 0));
    if (km) radky.push({ text: "Přistavení karavanu, " + km + " km × " + kc(CENIK.zaKm), castka: km * CENIK.zaKm, typ: "doprava" });

    var celkem = radky.reduce(function (s, r) { return s + r.castka; }, 0);
    return { karavan: k.nazev, dni: celkemDni, placene: placene, radky: radky, celkem: celkem, zaloha: zaloha(celkem), kc: kc };
  }

  // Záloha: do 10 000 Kč 3 000 Kč, nad 10 000 Kč 4 000 Kč (nikdy víc než celá cena).
  function zaloha(celkem) { return celkem > 0 ? Math.min(celkem, celkem > 10000 ? 4000 : 3000) : 0; }

  // Nejnižší cena za den: mimo prázdniny, aspoň na 6 dní, tedy se slevou. Na webu jako „od … Kč“.
  // storno zákazníkem podle obchodních podmínek: měsíc a víc před začátkem se vrací polovina zálohy, později nic
  function storno(zaloha, od, dnesIso) {
    var p = dnesIso.split("-").map(Number), posledni = new Date(Date.UTC(p[0], p[1] + 1, 0)).getUTCDate();
    var zaMesic = new Date(Date.UTC(p[0], p[1], Math.min(p[2], posledni))).toISOString().slice(0, 10);
    return od >= zaMesic ? Math.round((zaloha || 0) / 2) : 0;
  }
  function cenaOd(karavan) { return Math.round(CENIK.karavany[karavan].ceny[1] * (1 - CENIK.slevaMimoPrazdniny)); }

  function isoDen(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

  // Kolik kusů příslušenství zbývá v termínu od–do (den vrácení se nepočítá).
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

  var api = { CENIK: CENIK, spocitej: spocitej, zaloha: zaloha, cenaOd: cenaOd, storno: storno, kc: kc, dny: dny, parse: parse, dniMezi: dniMezi, volneVybaveni: volneVybaveni };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HeliosCenik = api;
})(this);
