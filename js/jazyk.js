// Jazyk webu (čeština, angličtina, němčina) pro texty, které kreslí skripty a posílá server.
// P("Volné karavany: {n}", { n: 3 }) najde překlad českého textu a doplní hodnoty. Co překlad nemá, zůstane česky.
// Překlady jsou v js/slovnik-en.js a js/slovnik-de.js. Stránky samotné se překládají příkazem „node nastroje/preloz.js“.
(function (root) {
  var naServeru = typeof module !== "undefined" && module.exports;
  var SLOVNIKY = naServeru ? { en: require("./slovnik-en.js"), de: require("./slovnik-de.js") } : root.HeliosSlovnik || {};
  var JAZYKY = ["cs", "en", "de"];
  var stranky = naServeru ? "cs" : (document.documentElement.lang || "cs").slice(0, 2);
  // bez udání jazyka platí jazyk stránky (na serveru čeština)
  function jazyk(j) { j = j || stranky; return JAZYKY.indexOf(j) > 0 ? j : "cs"; }

  function P(text, hodnoty, j) {
    var s = SLOVNIKY[jazyk(j)], t = (s && s[text]) || text;
    return hodnoty ? t.replace(/\{(\w+)\}/g, function (cele, k) { return hodnoty[k] == null ? cele : hodnoty[k]; }) : t;
  }
  // 1 750 Kč, CZK 1,750, 1.750 CZK (pevné mezery, ať se částka nezalomí)
  function kc(n, j) {
    j = jazyk(j); n = Math.round(n);
    var s = (n < 0 ? "-" : "") + String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, { cs: "\u00a0", en: ",", de: "." }[j]);
    return j === "cs" ? s + "\u00a0Kč" : j === "en" ? "CZK\u00a0" + s : s + "\u00a0CZK";
  }
  function dny(n, j) {
    j = jazyk(j);
    return n + (j === "en" ? (n === 1 ? " day" : " days") : j === "de" ? (n === 1 ? " Tag" : " Tage") : n === 1 ? " den" : n > 1 && n < 5 ? " dny" : " dní");
  }

  var MESICE = {
    cs: ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"],
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]
  };
  // dny od neděle, stejně jako Date.getDay()
  var DNY = {
    cs: ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"],
    en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    de: ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"]
  };
  var DOW = {
    cs: ["ne", "po", "út", "st", "čt", "pá", "so"],
    en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    de: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]
  };
  // 10. 7. | 10 Jul | 10.7.
  function kratce(d, j) {
    j = jazyk(j);
    return j === "en" ? d.getDate() + "\u00a0" + MESICE.en[d.getMonth()].slice(0, 3) : d.getDate() + (j === "de" ? "." : ".\u00a0") + (d.getMonth() + 1) + ".";
  }
  // 10. 7. 2027 | 10 Jul 2027 | 10.7.2027
  function datum(d, j) { return kratce(d, j) + (jazyk(j) === "de" ? "" : "\u00a0") + d.getFullYear(); }
  // so 10. 7. 2027 | Sat 10 Jul 2027 | Sa 10.7.2027
  function sDnem(d, j) { return DOW[jazyk(j)][d.getDay()] + " " + datum(d, j); }

  // adresa stránky ve stejném jazyce: cenik.html#otazky → /en/cenik.html#otazky (články a administrace jsou jen česky)
  function adresa(u, j) {
    j = jazyk(j);
    if (j === "cs" || /^([a-z]+:|\/\/|#)/i.test(u)) return u;
    u = u.replace(/^\//, "");
    return /^(images|css|js|clanky|api)\/|^admin\.html/.test(u) ? "/" + u : "/" + j + "/" + u;
  }

  var api = { JAZYKY: JAZYKY, jazyk: jazyk, P: P, kc: kc, dny: dny, kratce: kratce, datum: datum, sDnem: sDnem, adresa: adresa,
    MESICE: function (j) { return MESICE[jazyk(j)]; }, DNY: function (j) { return DNY[jazyk(j)]; }, DOW: function (j) { return DOW[jazyk(j)]; } };
  if (naServeru) module.exports = api; else root.HeliosJazyk = api;
})(this);
