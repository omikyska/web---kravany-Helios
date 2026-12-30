// Vyrobí anglickou a německou verzi webu (složky en/ a de/) a slovníky pro skripty (js/slovnik-en.js, js/slovnik-de.js).
//   node nastroje/preloz.js            přeloží všechno; když nějaký text překlad nemá, vypíše ho a nic neuloží
//   node nastroje/preloz.js --chybi    jen vypíše texty bez překladu
//   node nastroje/preloz.js --over     jen ověří, že jsou en/ a de/ aktuální (pouští to i testy)
// Zároveň ve všech stránkách obnoví verze css a js souborů (?v=…), do Příslušenství dá seznam s cenami z js/cenik.js
// a vyrobí llms.txt (všechno nastroje/soubory.js).
// České stránky se upravují přímo. Překlady jsou v nastroje/preklady-stranky.js a nastroje/preklady-skripty.js.
// Složky en/ a de/ se ručně neupravují, příště by se změna přepsala.
const fs = require("fs"), path = require("path");
const R = path.join(__dirname, ".."), WEB = "https://www.karavanyhelios.cz/";
const STRANKY = ["index", "karavany", "cenik", "prislusenstvi", "karavan-lipno-cesky-krumlov", "obsazenost", "tipy", "kontakt", "podminky", "platba"].map((x) => x + ".html")
  .concat(fs.readdirSync(path.join(R, "karavany")).map((d) => "karavany/" + d + "/index.html"));
const { verze, llms, prislusenstvi } = require("./soubory.js");
const LOCALE = { en: "en_GB", de: "de_DE" };
const cti = (f) => fs.readFileSync(path.join(R, f), "utf8").replace(/\r\n/g, "\n");

// ---------- HTML → strom ----------
const PRAZDNE = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
const RADKOVE = new Set("a abbr b br code em i small span strong sub sup time u".split(" "));
function strom(html) {
  const koren = { deti: [] }, zas = [koren], re = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>|<\/?([a-zA-Z][\w-]*)(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
  let i = 0, m;
  const text = (t) => { if (t) zas[zas.length - 1].deti.push({ text: t }); };
  while ((m = re.exec(html))) {
    text(html.slice(i, m.index)); i = re.lastIndex;
    const kam = zas[zas.length - 1].deti;
    if (m[1] || !m[2]) { kam.push({ syrove: m[0], znacka: m[1] }); continue; }
    const z = m[2].toLowerCase();
    if (m[0][1] === "/") { if (zas.pop().znacka !== z) throw new Error("Křížem zavřená značka " + m[0] + " u: " + html.slice(m.index - 80, m.index)); continue; }
    const uzel = { znacka: z, otevri: m[0], deti: [] }; kam.push(uzel);
    if (!PRAZDNE.has(z)) zas.push(uzel);
  }
  text(html.slice(i));
  if (zas.length > 1) throw new Error("Nezavřená značka " + zas.pop().otevri);
  return koren;
}
const ENT = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const odkoduj = (s) => s.replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (e) => ENT[e]).replace(/\u00a0/g, " ");
const zakoduj = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pismena = (s) => /\p{L}{2}/u.test(s.replace(/<\/?\d+\/?>/g, "").replace(/\{k\d\}|\d[\d ]* Kč/g, ""));

function prekladac(jazyk, slova, chybi, { STEJNE, PRAVIDLA }) {
  const J = require("../js/jazyk.js"), cisty = {};
  // mezi číslem a jednotkou se řádek nezalomí
  const mezery = (s) => s.replace(/(\d) (kg|km|cm|mm|m|l|m²|%|CZK|a\.m\.|p\.m\.)(?![\p{L}\d])/gu, "$1\u00a0$2");
  // cs → překlad; ceny v korunách se přepíšou samy, v klíči jsou jako {k1}, {k2}…
  function P(cs) {
    const klicCely = cs.replace(/\s+/g, " ").trim();
    if (STEJNE.includes(klicCely)) return klicCely;
    if (!(klicCely in slova)) for (const [vzor, f] of PRAVIDLA) { const m = vzor.exec(klicCely); if (m) return mezery(f(m, jazyk, P)); }
    if (!pismena(klicCely) && !/\d Kč/.test(klicCely)) return null;
    const ceny = [], klic = klicCely.replace(/(\d{1,3}(?: \d{3})*) Kč/g, (c, n) => { ceny.push(+n.replace(/ /g, "")); return "{k" + ceny.length + "}"; });
    let t = pismena(klic) ? slova[klic] : klic;
    if (t == null) { t = cisty[klicCely]; if (t != null) return t; chybi.add(klic); return klicCely; }
    if (JSON.stringify((klic.match(/<\/?\d+\/?>/g) || []).sort()) !== JSON.stringify((t.match(/<\/?\d+\/?>/g) || []).sort())) throw new Error(jazyk + ": jiné značky v překladu: " + klic);
    const kc = (klic.match(/\{k\d\}/g) || []).sort().join(); if (kc !== (t.match(/\{k\d\}/g) || []).sort().join()) throw new Error(jazyk + ": jiné ceny v překladu: " + klic);
    t = mezery(t.replace(/\{k(\d)\}/g, (c, i) => J.kc(ceny[i - 1], jazyk)));
    const bez = (s) => s.replace(/<\/?\d+\/?>/g, ""); cisty[bez(klicCely)] = bez(t);
    return t;
  }
  return { P, J };
}

// ---------- překlad jedné stránky ----------
function preloz(soubor, jazyk, T) {
  const { P, J } = T, adresaStranky = soubor.replace(/index\.html$/, "");
  const abs = (u) => (/^([a-z]+:|\/|#)/i.test(u) ? u : "/" + u);
  const stranka = (u) => (u.startsWith(WEB) ? WEB.slice(0, -1) + J.adresa("/" + u.slice(WEB.length), jazyk) : u);
  const atributy = (tag, z) => tag.replace(/([\w:-]+)="([^"]*)"/g, (cele, a, h) => {
    const prelozit = ["alt", "title", "aria-label", "placeholder", "data-l", "data-title"].includes(a) || (a === "content" && z === "meta" && /name="description"|og:(title|description|image:alt)"/.test(tag));
    if (prelozit) { const t = h && !/class="jazyky"|hreflang=/.test(tag) && P(odkoduj(h)); return t && t !== null ? `${a}="${zakoduj(t).replace(/"/g, "&quot;")}"` : cele; }
    if (a === "href" && z === "a") return /hreflang=/.test(tag) ? cele : `href="${J.adresa(h, jazyk)}"`;
    if (a === "href" && z === "link") return /rel="canonical"/.test(tag) ? `href="${stranka(h)}"` : /hreflang=/.test(tag) ? cele : `href="${abs(h)}"`;
    if (a === "content" && /property="og:url"/.test(tag)) return `content="${stranka(h)}"`;
    if (a === "content" && /property="og:locale"/.test(tag)) return `content="${LOCALE[jazyk]}"`;
    if (a === "src" || a === "poster") return `${a}="${abs(h)}"`;
    if (a === "srcset") return `srcset="${h.split(",").map((x) => abs(x.trim())).join(", ")}"`;
    if (a === "style") return `style="${h.replace(/url\('([^']+)'\)/g, (c, u) => "url('" + abs(u) + "')")}"`;
    return cele;
  });
  const otevri = (n) => {
    let t = n.otevri;
    if (/\shreflang=/.test(t) && n.znacka === "a") { t = t.replace(' aria-current="true"', ""); if (t.includes(`hreflang="${jazyk}"`)) t = t.replace(/>$/, ' aria-current="true">'); return t; }
    if (n.znacka === "html") return t.replace('lang="cs"', `lang="${jazyk}"`);
    return atributy(t, n.znacka);
  };
  function data(x, klic) {
    if (Array.isArray(x)) return x.map((y) => data(y, klic));
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, data(v, k)]));
    if (typeof x !== "string" || /^@|^(telephone|email|sku|price|priceCurrency|streetAddress|postalCode|addressLocality|addressRegion|addressCountry|image|logo|sameAs|hasMap|opens|closes|availability|itemCondition|unitCode|uploadDate|duration|embedUrl|contentUrl|thumbnailUrl|dayOfWeek)$/.test(klic)) return x;
    if (klic === "inLanguage") return jazyk;
    if (klic === "priceRange") return x.replace(/[ \u00a0](?=\d{3})/g, "").replace(/^(\d+)–(\d+) Kč.*$/, "CZK $1–$2");
    if (x.startsWith(WEB)) return stranka(x);
    if (/^https?:|^\d{4}-/.test(x)) return x;
    return (P(odkoduj(x)) || x).replace(/\u00a0/g, " ");
  }
  // klíč segmentu: vložené značky jako <1>…</1>, zpátky se doplní i s atributy
  const segment = (deti) => {
    const uzly = [], klic = (d) => d.map((n) => { if (n.text != null) return odkoduj(n.text); if (n.syrove) { uzly.push(n); return `<${uzly.length}/>`; } uzly.push(n); const c = uzly.length; return PRAZDNE.has(n.znacka) ? `<${c}/>` : `<${c}>${klic(n.deti)}</${c}>`; }).join("");
    const cs = klic(deti), t = P(cs); if (t == null) return null;
    const kraj = [/^\s*/.exec(cs)[0], /\s*$/.exec(cs)[0]];
    return kraj[0] + t.split(/(<\/?\d+\/?>)/).map((c) => { const m = /^<(\/?)(\d+)(\/?)>$/.exec(c); if (!m) return zakoduj(c); const n = uzly[m[2] - 1]; return m[1] ? `</${n.znacka}>` : n.syrove || otevri(n); }).join("") + kraj[1];
  };
  const radkovy = (n) => n.text != null || (n.syrove && n.znacka === "svg") || RADKOVE.has(n.znacka);
  function vypis(deti) {
    let ven = "", rada = [];
    const konec = () => {
      if (!rada.length) return;
      const vlastni = rada.some((n) => n.text != null && (pismena(odkoduj(n.text)) || /\d Kč/.test(odkoduj(n.text)))), t = vlastni ? segment(rada) : null;
      ven += t != null ? t : rada.map((n) => (n.text != null ? n.text : n.syrove || (PRAZDNE.has(n.znacka) ? otevri(n) : otevri(n) + vypis(n.deti) + `</${n.znacka}>`))).join("");
      rada = [];
    };
    for (const n of deti) {
      if (radkovy(n)) { rada.push(n); continue; }
      konec();
      if (n.syrove) {
        if (/^<script/.test(n.syrove)) {
          const m = /^(<script type="application\/ld\+json">)([\s\S]*)(<\/script>)$/.exec(n.syrove);
          ven += m ? m[1] + JSON.stringify(data(JSON.parse(m[2]))).replace(/</g, "\\u003c") + m[3] : (/js\/jazyk\.js/.test(n.syrove) ? `<script src="/js/slovnik-${jazyk}.js"></script>\n` : "") + atributy(n.syrove, "script");
        } else ven += n.syrove;
      } else if (n.znacka === "base" || / data-jen-cs/.test(n.otevri)) ven = ven.replace(/\n[ \t]*$/, "");
      else ven += PRAZDNE.has(n.znacka) ? otevri(n) : otevri(n) + vypis(n.deti) + `</${n.znacka}>`;
    }
    konec(); return ven;
  }
  // strukturovaná data až nakonec: mluví stejnými větami jako stránka, jen bez značek
  const s = strom(prislusenstvi(cti(soubor))); let h = "";
  const odloz = []; (function najdi(n) { n.deti && n.deti.forEach((d) => { if (d.syrove && /ld\+json/.test(d.syrove)) { odloz.push(d.syrove); d.syrove = `<!--DATA${odloz.length - 1}-->`; d.znacka = undefined; } else najdi(d); }); })(s);
  h = vypis(s.deti).replace(/<!--DATA(\d+)-->/g, (c, i) => vypis([{ syrove: odloz[i], znacka: "script" }]));
  h = h.replace(/>602 432 232</g, ">+420 602 432 232<"); // ze zahraničí se volá s předvolbou
  return h.replace("<!DOCTYPE html>", `<!DOCTYPE html>\n<!-- Vyrobeno z ${soubor} příkazem node nastroje/preloz.js, ručně neupravovat. -->`);
}

function vse() {
  const DATA = require("./preklady-stranky.js"), STR = DATA.TEXTY, SKR = require("./preklady-skripty.js"), ven = {}, chybi = {}, nepouzite = new Set(STR.map((r) => r[0]));
  ["en", "de"].forEach((j, i) => {
    const skripty = Object.fromEntries(SKR.map((r) => [r[0], r[i + 1]])), slova = Object.fromEntries(STR.map((r) => [r[0], r[i + 1]]));
    const hlidane = new Proxy(slova, { has: (o, k) => k in o || k in skripty, get: (o, k) => { if (k in o) { nepouzite.delete(k); return o[k]; } return skripty[k]; } });
    chybi[j] = new Set();
    ven[`js/slovnik-${j}.js`] = `// Vyrobeno příkazem node nastroje/preloz.js, ručně neupravovat. Texty se mění v nastroje/preklady-skripty.js.\n(function (s) { if (typeof module !== "undefined" && module.exports) module.exports = s; else (window.HeliosSlovnik = window.HeliosSlovnik || {}).${j} = s; })(${JSON.stringify(skripty, null, 1)});\n`;
    for (const f of STRANKY) ven[j + "/" + f] = preloz(f, j, prekladac(j, hlidane, chybi[j], DATA));
  });
  // verze css a js souborů a seznam příslušenství do všech stránek (i českých) a popis pro AI asistenty
  const ocisluj = verze(ven);
  for (const f of Object.keys(ven)) if (/\.html$/.test(f)) ven[f] = ocisluj(prislusenstvi(ven[f], f.slice(0, 2)));
  for (const f of STRANKY.concat("404.html", "clanek.html", "admin.html")) ven[f] = ocisluj(prislusenstvi(cti(f), "cs"));
  ven["llms.txt"] = llms();
  return { ven, chybi, nepouzite: [...nepouzite] };
}
module.exports = { vse, STRANKY };

if (require.main === module) {
  const { ven, chybi, nepouzite } = vse(), ch = [...new Set([...chybi.en, ...chybi.de])];
  if (ch.length) { ch.forEach((x) => console.log(x)); console.error("\nBez překladu: " + ch.length + ". Doplňte je do nastroje/preklady-stranky.js."); process.exitCode = 1; }
  else if (nepouzite.length) { nepouzite.forEach((x) => console.log(x)); console.error("\nTyhle překlady už na webu nejsou, smažte je: " + nepouzite.length); process.exitCode = 1; }
  if (!ch.length && !process.argv.includes("--chybi")) {
    const jine = Object.keys(ven).filter((f) => !fs.existsSync(path.join(R, f)) || cti(f) !== ven[f]);
    if (process.argv.includes("--over")) { if (jine.length) { console.error("Neaktuální: " + jine.join(", ")); process.exitCode = 1; } else console.log("Překlady jsou aktuální."); }
    else { jine.forEach((f) => { fs.mkdirSync(path.dirname(path.join(R, f)), { recursive: true }); fs.writeFileSync(path.join(R, f), ven[f]); }); console.log("Hotovo, změněno souborů: " + jine.length); }
  }
}
