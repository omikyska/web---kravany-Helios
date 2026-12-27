// Čtení tabulky ze souboru CSV (export z Webnode) nebo zkopírované z Excelu. Nic nikam neposílá.
(function (root) {
  function bez(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); }
  // UTF-8, UTF-16 i staré české kódování Windows
  function dekoduj(data) {
    var b = new Uint8Array(data);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (e) { return new TextDecoder("windows-1250").decode(b); }
  }
  function cti(text) {
    text = String(text || "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
    var m = text.match(/^"?sep=(.)"?\n/i), odd = m && m[1];
    if (m) text = text.slice(m[0].length);
    if (!odd) {
      var pocet = { "\t": 0, ";": 0, ",": 0 }, uv = false;
      for (var k = 0; k < text.length && (uv || text[k] !== "\n"); k++) { if (text[k] === '"') uv = !uv; else if (!uv && text[k] in pocet) pocet[text[k]]++; }
      odd = pocet["\t"] ? "\t" : pocet[";"] >= pocet[","] ? ";" : ",";
    }
    var radky = [], radek = [], b = "", v = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (v) { if (c !== '"') b += c; else if (text[i + 1] === '"') { b += '"'; i++; } else v = false; }
      else if (c === '"' && !b) v = true;
      else if (c === odd) { radek.push(b.trim()); b = ""; }
      else if (c === "\n") { radek.push(b.trim()); radky.push(radek); radek = []; b = ""; }
      else b += c;
    }
    if (b || radek.length) { radek.push(b.trim()); radky.push(radek); }
    radky = radky.filter(function (r) { return r.some(Boolean); });
    var sirka = radky.reduce(function (s, r) { return Math.max(s, r.length); }, 0);
    radky.forEach(function (r) { while (r.length < sirka) r.push(""); });
    return radky;
  }
  function jeMail(s) { return /^\S+@\S+\.\S+$/.test(s); } // celá buňka, ne zpráva, ve které je e-mail zmíněný
  function jeTelefon(s) { return /^[+\d][\d\s()./-]*$/.test(s) && s.replace(/\D/g, "").length >= 9 && s.replace(/\D/g, "").length <= 14; }
  // Odhadne, co je v kterém sloupci. Majitel to v náhledu může opravit.
  function odhad(radky) {
    if (!radky.length) return { hlavicka: false, sloupce: [] };
    var hlavicka = !radky[0].some(function (b) { return jeMail(b) || jeTelefon(b); });
    var data = radky.slice(hlavicka ? 1 : 0);
    function vetsina(i, f) { var p = data.map(function (r) { return r[i]; }).filter(Boolean); return p.length > 0 && p.filter(f).length * 2 > p.length; }
    var sloupce = radky[0].map(function (h, i) {
      var n = hlavicka ? bez(h) : "";
      if (vetsina(i, jeMail)) return "email";
      if (/e-?mail/.test(n)) return "email";
      if (/telefon|mobil|phone|^tel\b/.test(n)) return "telefon";
      if (/jmeno|zakaznik|^name$/.test(n) && !/uzivatel/.test(n)) return "jmeno";
      if (/prijmeni|surname/.test(n)) return "prijmeni";
      if (/karavan|vuz|model|termin|pujc|prevzet|vracen|^od\b|^do\b|datum od|datum do|^rok$/.test(n)) return "pujceni";
      return "";
    });
    if (sloupce.indexOf("telefon") < 0) radky[0].some(function (h, i) { return !sloupce[i] && vetsina(i, jeTelefon) && (sloupce[i] = "telefon"); });
    return { hlavicka: hlavicka, sloupce: sloupce };
  }
  function lide(radky, o) {
    return radky.slice(o.hlavicka ? 1 : 0).map(function (r) {
      function vem(typ, spoj) { return r.filter(function (b, i) { return b && o.sloupce[i] === typ; }).join(spoj); }
      return { jmeno: (vem("jmeno", " ") + " " + vem("prijmeni", " ")).trim(), email: vem("email", ", "), telefon: vem("telefon", ", "), pujceni: vem("pujceni", ", ") };
    }).filter(function (z) { return z.jmeno || z.email || z.telefon; });
  }
  var api = { dekoduj: dekoduj, cti: cti, odhad: odhad, lide: lide };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.HeliosTabulka = api;
})(this);
