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
      if (/karavan|vuz|model|termin|pujc|prevzet|vracen|^od\b|^do\b|datum od\b|datum do\b|poptavk|^rok$/.test(n)) return "pujceni";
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
  // ---------- export z Webnode ----------
  // „Všechny formuláře“ jsou v jednom souboru pod sebou, každý má vlastní hlavičku a jinak seřazené sloupce.
  // Navíc je v něm spousta spamu od robotů. Vrátí srovnanou tabulku bez spamu, nebo null, když to export z Webnode není.
  var KARAVANY = /b[uü]rstner( premio)?( life)?( \d{3} ?t[sk])?|hobby( de luxe)?|knaus( sport| eif+elland)?|cristall?( samoa)?|eif+elland( holl?iday)?|dethleff?s( camper)?( life)?|weinsberg( cara ?one)?|eriba|c'?trend/i;
  function ceskyTelefon(t) { var c = t.replace(/\D/g, "").replace(/^00/, ""); return /^[2-79]\d{8}$/.test(c) || /^42[01][2-79]\d{8}$/.test(c) || /^09\d{8}$/.test(c); } // i slovenský
  function jeSpam(z) {
    var t = z.text, b = bez(t), cizi = /[\u0370-\u03ff\u0400-\u04ff\u0590-\u06ff\u3000-\u9fff]/.test(t + z.jmeno);
    var slova = (b.match(/\b(dobry den|karavan[ueyů]?\b|pujc|zapuj|pronaj|terminu?\b|zajem|dekuj|diky|prosim|dny|dni|mate|volny)/g) || []).length;
    var odkaz = /https?:|www\.|\[url|<a /i.test(t);
    if (cizi || /^(\S)\1{3,}$/.test(z.jmeno)) return true;
    if (z.telefony.some(ceskyTelefon) || !z.telefony.length) return !slova && !z.karavan && !/\d\s?\.\s?\d/.test(t) && !/[ěščřžýůňťď]/i.test(t) && !KARAVANY.test(t) && (t.match(/[a-z]{3,}/gi) || []).length > 2;
    // vymyšlené ruské číslo robotů (8 a deset číslic)
    if (z.telefony.every(function (x) { return /^8\d{10}$/.test(x.replace(/\D/g, "")); })) return true;
    return odkaz || !(slova > 1 || (!!z.karavan && t.length < 60) || /\b(rent|hire|mieten|location)\b[^.]*\b(caravan|wohnwagen)/i.test(t));
  }
  function poptavka(z) {
    var t = z.text.replace(/\s+/g, " ").replace(/^dobrý den[\s,.!:]*/i, "").replace(/[\s,.!]*(předem )?d[ěe]kuj[iu][\s\S]*$|[\s,.!]*díky[\s,.!]*$/i, "").trim(), k = z.karavan || (t.match(KARAVANY) || [""])[0].trim();
    if (t.length > 60) t = (t.match(/\d{1,2}\s?\.[\d.\s]*(?:-|–|až|do|a)\s*(?:do )?\d{1,2}\s?\.\s?\d{1,2}\.?(?:\s?20\d\d)?/i) || [""])[0].trim();
    var co = [k, t].filter(Boolean).join(", ");
    return "Poptávka" + (/20[12]\d/.test(co) ? "" : " " + (z.datum.match(/20\d\d/) || [""])[0]) + (co ? ": " + co : "");
  }
  function webnode(radky) {
    if (radky.length < 2 || bez(radky[0][0]) !== "datum odeslani" || bez(radky[0][1]) !== "ip adresa") return null;
    var h = [], maJmeno = true, lide = [], spam = 0;
    radky.forEach(function (r) {
      if (bez(r[0]) === "datum odeslani") { h = r.map(bez); maJmeno = h.some(function (n) { return /jmeno/.test(n); }); return; }
      var z = { datum: r[0], jmeno: "", mail: "", telefony: [], karavan: "", text: "" };
      r.forEach(function (b, i) {
        if (i < 2 || !b) return;
        if (/e-?mail/.test(h[i])) z.mail = b;
        else if (/telefon/.test(h[i])) z.telefony.push(b.slice(0, 40));
        // některé formuláře nemají jméno, lidé ho píšou do jiného pole
        else if (/jmeno/.test(h[i]) || (!maJmeno && !z.jmeno && /^[^\d.,?!:]{3,40}$/.test(b) && b.split(" ").length < 4)) z.jmeno = (z.jmeno + " " + b).trim();
        else if (/zajem|sluzba|rezervovat|moznosti/.test(h[i])) z.karavan = b.replace(/^(pronájem( karavanu)?|chci si pronajmout)\s*/i, "").replace(/^(konzultaci|předběžnou rezervaci|rezervaci|další informace)$/i, "");
        else z.text = (z.text + " " + b.replace(/souhlasím se zpracováním osobních údajů|\s*půjčovna karavanů\s*$/gi, "")).trim();
      });
      if (z.karavan.length > 60) { z.text = (z.karavan + " " + z.text).trim(); z.karavan = ""; }
      if (/karavan|nabídka|\?/i.test(z.jmeno)) z.jmeno = ""; // místo jména dotaz
      if (!jeMail(z.mail) && !z.telefony.some(ceskyTelefon)) { spam++; return; }
      if (jeSpam(z) || z.telefony.some(function (t) { return t.replace(/\D/g, "").slice(-9) === "602432232"; })) { spam++; return; } // i vlastní zkušební zprávy půjčovny
      lide.push([z.jmeno, z.mail, z.telefony.join(", "), poptavka(z)]);
    });
    return { radky: [["Jméno", "E-mail", "Telefon", "Poptávka"]].concat(lide), spam: spam };
  }
  var api = { dekoduj: dekoduj, cti: cti, odhad: odhad, lide: lide, webnode: webnode, _jeSpam: jeSpam };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.HeliosTabulka = api;
})(this);
