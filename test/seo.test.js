// Kontrola SEO: titulky, popisky, nadpisy, obrázky, odkazy a strukturovaná data všech stránek + Seznam Webmaster.
// Spuštění: node --test test/seo.test.js
const { test, beforeEach } = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), R = path.join(__dirname, "..");
const { stav, vymaz, volej, admin } = require("./atrapa");
const { KARAVANY } = require("../js/karavany.js"), { kc } = require("../js/cenik.js");
const WEB = "https://www.karavanyhelios.cz/";
const STRANKY = ["index", "karavany", "cenik", "prislusenstvi", "karavan-lipno-cesky-krumlov", "obsazenost", "tipy", "kontakt", "podminky"].map((x) => x + ".html")
  .concat(Object.values(KARAVANY).map((k) => k.url + "index.html"));
const VSECHNY = STRANKY.concat(STRANKY.map((f) => "en/" + f), STRANKY.map((f) => "de/" + f));
const cti = (f) => fs.readFileSync(path.join(R, f), "utf8").replace(/\r\n/g, "\n");
const text = (s) => s.replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const najdi = (h, r) => text((h.match(r) || [])[1] || "");
const data = (h) => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1])["@graph"]);
beforeEach(() => { vymaz(); delete process.env.SEZNAM_WM_KLIC; });

test("titulky, popisky, adresy a nadpisy", () => {
  const T = new Set(), D = new Set();
  for (const f of VSECHNY) {
    const h = cti(f), t = najdi(h, /<title>([^<]*)/), d = najdi(h, /name="description" content="([^"]*)/);
    assert.ok(t.length >= 25 && t.length <= 66, f + " titulek " + t.length); assert.ok(d.length >= 90 && d.length <= 160, f + " popis " + d.length);
    assert.ok(!T.has(t) && !D.has(d), f + ": titulek nebo popis už má jiná stránka"); T.add(t); D.add(d);
    assert.equal(najdi(h, /og:title" content="([^"]*)/), t, f); assert.equal(najdi(h, /og:description" content="([^"]*)/), d, f);
    const adresa = WEB + f.replace(/index\.html$/, "");
    assert.equal(najdi(h, /rel="canonical" href="([^"]*)/), adresa, f); assert.equal(najdi(h, /og:url" content="([^"]*)/), adresa, f);
    const n = [...h.matchAll(/<h([1-6])[\s>]/g)].map((m) => +m[1]);
    assert.equal(n.filter((x) => x === 1).length, 1, f + ": má být jeden h1"); assert.equal(n[0], 1, f + ": h1 má být první");
    n.forEach((x, i) => assert.ok(!i || x <= n[i - 1] + 1, f + ": přeskočená úroveň nadpisu"));
    assert.ok(h.includes('<html lang="' + (/^(en|de)\//.exec(f) || [0, "cs"])[1] + '"') && !/noindex/.test(h), f);
  }
});
test("obrázky mají popis a rozměry, odkazy a soubory existují", () => {
  for (const f of VSECHNY.concat("404.html", "platba.html", "en/platba.html", "de/platba.html")) {
    const h = cti(f), koren = /<base href="\/">/.test(h) ? "" : path.dirname(f);
    for (const [i] of h.matchAll(/<img\b[^>]*>/g)) assert.ok(/ alt="/.test(i) && / width="\d/.test(i) && / height="\d/.test(i), f + " " + i);
    const adresy = [...h.matchAll(/(?:href|src|content)="([^"]+)"|url\('([^']+)'\)/g)].map((m) => m[1] || m[2]).filter((u) => !/^(#|tel:|mailto:|data:)/.test(u) && (/^(\/|https:\/\/www\.karavanyhelios\.cz\/)/.test(u) || /^[\w./-]+\.(html|css|js|svg|png|jpe?g|webp)/.test(u) || /^karavany\//.test(u)));
    for (let u of adresy) {
      const cista = u.replace(WEB, "/").split(/[?#]/)[0];
      let p = cista.startsWith("/") ? path.join(R, cista) : path.join(R, koren, cista); if (cista.endsWith("/")) p = path.join(p, "index.html");
      assert.ok(fs.existsSync(p), f + ": chybí " + u);
      const kotva = u.split("#")[1]; if (kotva && p.endsWith(".html")) assert.ok(fs.readFileSync(p, "utf8").includes('id="' + kotva + '"') || kotva === "rezervace", f + ": chybí kotva " + u);
      assert.ok(!/(^|\/)index\.html/.test(u), f + ": na úvod se odkazuje jako /");
    }
  }
});
test("strukturovaná data sedí s tím, co je na stránce", () => {
  for (const f of VSECHNY) assert.ok(data(cti(f)).length, f + ": bez strukturovaných dat");
  for (const f of ["index.html", "kontakt.html"]) { const h = cti(f), x = data(h).find((d) => d["@type"] === "LocalBusiness"); assert.ok(x.geo && x.address && x.telephone, f); }
  const h = cti("cenik.html"), otazky = data(h).find((d) => d["@type"] === "FAQPage").mainEntity.map((q) => [q.name, text(q.acceptedAnswer.text)]);
  assert.deepEqual(otazky, [...h.matchAll(/<details[^>]*><summary>([^<]*)<\/summary><div><p>([\s\S]*?)<\/p><\/div><\/details>/g)].map((m) => [text(m[1]), text(m[2])]));
  for (const k of Object.values(KARAVANY)) {
    const s = cti(k.url + "index.html"), p = data(s).find((d) => d["@type"] === "Product");
    assert.equal(p.offers.price, String(k.ceny[1]), k.nazev); assert.ok(text(s).includes(text(kc(k.ceny[1])) + " / den"), k.nazev + ": cena na stránce");
    assert.deepEqual(p.image, k.fotky.map((x) => WEB + "images/" + x + ".jpg"));
    assert.deepEqual([...s.matchAll(/data-index="(\d+)"><img src="images\/thumb\/([^"]+)\.webp" alt="([^,"]+)/g)].map((m) => [+m[1], m[2], m[3]]), k.fotky.map((x, i) => [i, x, k.popisky[i]]), k.nazev);
    p.additionalProperty.forEach((x) => assert.ok(s.includes("<dt>" + x.name + "</dt><dd>" + x.value + "</dd>"), k.nazev + " " + x.name));
  }
});
test("stránka Lipno a Český Krumlov: ceny sedí s ceníkem", () => {
  const { CENIK, spocitej } = require("../js/cenik.js"), h = text(cti("karavan-lipno-cesky-krumlov.html").replace(/<\/t[dh]>/g, "|")), cena = (n) => text(kc(n));
  const cesty = [...h.matchAll(/ (\d+) km\|([\d ]+ Kč)\|([\d ]+ Kč)\|/g)]; assert.equal(cesty.length, 6);
  for (const [, km, tam, zpet] of cesty) assert.deepEqual([tam, zpet], [cena(km * 2 * CENIK.zaKm), cena(km * 4 * CENIK.zaKm)], km + " km");
  const doprava = 46 * 4 * CENIK.zaKm, tydny = [["2027-06-05", "2027-06-12"], ["2027-07-10", "2027-07-17"]].map(([od, d]) => spocitej({ karavan: "knaus", od, do: d, km: 46, odvoz: true }).celkem);
  assert.ok(h.includes("Pronájem, 8 dní|" + tydny.map((c) => cena(c - doprava) + "|").join(""))); assert.ok(h.includes("Celkem|" + tydny.map((c) => cena(c) + "|").join("")));
});
test("příslušenství: názvy a ceny jsou přímo v HTML i v llms.txt a sedí s ceníkem", () => {
  const { CENIK } = require("../js/cenik.js"), J = require("../js/jazyk.js"), P = CENIK.prislusenstvi, cena = (n, j) => text(kc(n, j)), l = cti("llms.txt");
  for (const j of J.JAZYKY) {
    const h = cti((j === "cs" ? "" : j + "/") + "prislusenstvi.html"), d = [...h.matchAll(/<article class="acc-card"><h2>([^<]*)<\/h2><p><strong>([^<]*)<\/strong>[^<]*<\/p><a [^>]*prislusenstvi=([\w-]+)#rezervace"/g)].map((m) => [m[3], text(m[1]), text(m[2])]);
    assert.deepEqual(d, P.map((p) => [p.id, J.P(p.nazev, null, j), cena(p.cena, j)]), j + ": spusťte node nastroje/preloz.js");
  }
  const c = P.map((p) => p.cena); assert.ok(text(cti("prislusenstvi.html")).includes(Math.min(...c) + " až " + cena(Math.max(...c)) + " / den"), "rozpětí cen v textu stránky");
  for (const p of P) assert.ok(l.includes("- " + p.nazev + ": " + cena(p.cena) + " za den\n"), "llms.txt: " + p.nazev);
});
test("překlady jsou aktuální, úplné a stránky na sebe odkazují", () => {
  const { ven, chybi, nepouzite } = require("../nastroje/preloz.js").vse();
  assert.deepEqual([[...chybi.en], [...chybi.de], nepouzite], [[], [], []]);
  for (const f of Object.keys(ven)) assert.equal(cti(f), ven[f], f + ": spusťte node nastroje/preloz.js");
  for (const f of STRANKY) for (const j of ["", "en/", "de/"]) {
    const h = cti(j + f), a = f.replace(/index\.html$/, "");
    for (const [k, p] of [["cs", ""], ["en", "en/"], ["de", "de/"], ["x-default", ""]]) assert.ok(h.includes('rel="alternate" hreflang="' + k + '" href="' + WEB + p + a + '"'), j + f + " " + k);
    // v překladu nesmí zůstat český text (kromě přepínače jazyků, jmen a adres)
    if (j) { const t = text(h.replace(/<div class="jazyky"[\s\S]*?<\/div>|<li class="menu-jazyky">[\s\S]*?<\/li>|<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, "")), c = t.match(/[^.!?\n]*(?:\b(?:karavan(?:u|y|ů|em)?|půjčovna|přivez\w*|převzetí|zálohy?|ceny|nebo|který|vašeho)\b)[^.!?\n]*/i); assert.ok(!c || /@|Karavany Helios/.test(c[0]), j + f + ": " + (c && c[0].trim())); }
  }
  const P = require("../nastroje/preklady-skripty.js"), J = require("../js/jazyk.js"), { KARAVANY: K } = require("../js/karavany.js"), { CENIK } = require("../js/cenik.js"), klice = new Set(P.map((r) => r[0]));
  assert.equal(klice.size, P.length); assert.ok(P.every((r) => r.length === 3 && r[1] && r[2]));
  for (const r of P) for (const t of [r[1], r[2]]) assert.deepEqual((t.match(/\{\w+\}|<\/?\w+>/g) || []).sort(), (r[0].match(/\{\w+\}|<\/?\w+>/g) || []).sort(), r[0]);
  // všechno, co skripty a server překládají, má překlad
  const nalezene = new Set([...Object.values(K).flatMap((k) => k.popisky), ...CENIK.prislusenstvi.map((p) => p.nazev)]);
  for (const s of ["js", "api"]) for (const f of fs.readdirSync(path.join(R, s)).filter((x) => /\.js$/.test(x) && !/^slovnik/.test(x))) {
    for (const m of cti(s + "/" + f).replace(/^\s*\/\/.*$/gm, "").matchAll(/\b(?:P|t)\((?:[^()"]*\? )?"((?:[^"\\]|\\.)*)"(?: : "((?:[^"\\]|\\.)*)")?/g)) for (const x of [m[1], m[2]]) if (x && /\p{L}{2}/u.test(x)) nalezene.add(JSON.parse('"' + x + '"'));
  }
  assert.ok(nalezene.size > 200); assert.deepEqual([...nalezene].filter((x) => !klice.has(x)), []);
  assert.equal(J.P("{od} až {do}", { od: 1, do: 2 }, "de"), "1 bis 2");
});
test("písmo je u nás, css a js mají verzi, llms.txt a security.txt platí", () => {
  for (const f of VSECHNY.concat("404.html", "clanek.html", "admin.html", "platba.html")) {
    const h = cti(f); assert.ok(!/fonts\.(googleapis|gstatic)/.test(h), f + ": písmo od Googlu");
    assert.equal((h.match(/rel="preload" href="\/fonts\/overpass-v19-latin(-ext)?\.woff2"/g) || []).length, 2, f + ": písmo");
    for (const m of h.matchAll(/(?:href|src)="([^"]*\b(?:css|js)\/[^"]+\.(?:css|js)[^"]*)"/g)) if (!/^https?:/.test(m[1])) assert.ok(/\?v=[0-9a-f]{8}$/.test(m[1]), f + ": bez verze " + m[1] + ", spusťte node nastroje/preloz.js");
  }
  for (const m of cti("css/style.css").matchAll(/url\("\/(fonts\/[^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(R, m[1])), m[1]);
  const l = cti("llms.txt"); for (const m of l.matchAll(/https:\/\/www\.karavanyhelios\.cz\/([^)\s]*)/g)) assert.ok(fs.existsSync(path.join(R, m[1], /\.html$/.test(m[1]) ? "" : "index.html")), "llms.txt: " + m[1]);
  const konec = new Date((cti(".well-known/security.txt").match(/^Expires: (.+)$/m) || [])[1]);
  assert.ok(konec - Date.now() > 14 * 864e5, ".well-known/security.txt brzy vyprší, posuňte datum Expires (nejvýš o rok)");
});
test("mapa webu: všechny stránky, články a fotky", async () => {
  stav.tab.clanky.push({ slug: "lipno", upraveno: "2026-12-01T10:00:00Z", publikovano: true, datum: "2026-12-01" });
  const { data: x } = await volej("sitemap"), u = [...x.matchAll(/<loc>https:\/\/www\.karavanyhelios\.cz\/([^<]*)/g)].map((m) => m[1]);
  assert.deepEqual(u.slice().sort(), VSECHNY.map((f) => f.replace(/index\.html$/, "")).concat("clanky/lipno").sort());
  assert.equal((x.match(/<lastmod>/g) || []).length, 1); assert.ok(x.includes("<lastmod>2026-12-01</lastmod>")); assert.equal((x.match(/<image:image>/g) || []).length, Object.values(KARAVANY).reduce((s, k) => s + k.fotky.length, 0));
});
test("článek: strukturovaná data a neexistující adresa", async () => {
  const puvodni = global.fetch; global.fetch = (a, o) => (String(a).endsWith("/clanek.html") ? Promise.resolve(new Response(cti("clanek.html"))) : puvodni(a, o));
  try {
    stav.tab.clanky.push({ slug: "lipno", nadpis: 'Lipno </script><b>"x"', perex: "Kam na Lipno.", obsah: "Text", foto: null, datum: "2026-12-01", upraveno: "2026-12-02T10:00:00Z", publikovano: true });
    const c = await volej("clanek", { query: { slug: "lipno" } }); assert.equal(c.status, 200); assert.ok(!/__[A-Z_]+__/.test(c.data));
    const d = data(c.data); assert.equal(d[0]["@type"], "Article"); assert.equal(d[0].headline, 'Lipno </script><b>"x"'); assert.equal(d[1].itemListElement.length, 3); assert.equal(d[0].mainEntityOfPage, WEB + "clanky/lipno"); assert.equal(najdi(c.data, /rel="canonical" href="([^"]*)/), WEB + "clanky/lipno");
    const n = await volej("clanek", { query: { slug: "neni" } }); assert.equal(n.status, 404); assert.ok(/noindex/.test(n.data) && !/canonical/.test(n.data) && !/__[A-Z_]+__/.test(n.data));
  } finally { global.fetch = puvodni; }
});
test("Seznam Webmaster: nenastaveno, data, prázdno a chyby bez klíče v textu", async () => {
  const o = { od: "2026-12-01", az: "2026-12-27" }, s = async () => { const v = await admin("seznam", o); assert.equal(v.status, 200); return v.data; };
  assert.deepEqual(await s(), { nastaveno: false });
  process.env.SEZNAM_WM_KLIC = "tajnyklic";
  const d = await s(); assert.deepEqual(d.pocty, { index: 2, chyby: 1, presmerovani: 3, stazene: 5 }); assert.deepEqual(d.vyvoj, [{ den: "2026-12-20", index: 1 }, { den: "2026-12-21", index: 2 }]);
  assert.deepEqual(d.chybne, ["https://www.karavanyhelios.cz/stara"]); assert.equal(d.uvod.zna, true); assert.equal(d.uvod.stazeno, "2025-12-21");
  stav.seznam.status = 204; assert.equal((await s()).prazdne, true);
  for (const k of [401, 403, 429, 500]) { stav.seznam.status = k; const e = await s(); assert.ok(e.chyba, k); assert.ok(!JSON.stringify(e).includes("tajnyklic")); }
  assert.equal((await admin("seznam", { od: "x", az: "y" })).status, 400);
  assert.notEqual((await volej("admin", { method: "POST", body: { akce: "seznam", ...o } })).status, 200);
});
test("Google: místo u konkrétních hledání, s háčky i bez dohromady", async () => {
  const puvodni = global.fetch, E = { GSC_CLIENT_ID: "a", GSC_CLIENT_SECRET: "b", GSC_REFRESH_TOKEN: "c" }, odp = (d) => Promise.resolve(new Response(JSON.stringify(d)));
  const r = (k, clicks, impressions, position) => ({ keys: [k], clicks, impressions, position });
  Object.assign(process.env, E);
  global.fetch = (a, o) => {
    if (String(a).includes("oauth2.googleapis.com")) return odp({ access_token: "t", expires_in: 3600 });
    if (!String(a).includes("searchAnalytics")) return puvodni(a, o);
    const b = JSON.parse(o.body);
    if (b.dimensions[0] !== "query") return odp({ rows: b.dimensions.length ? [] : [{ clicks: 4, impressions: 100, position: 11.1 }] });
    return odp({ rows: b.startDate === "2026-12-01" ? [r("půjčovna karavanů české budějovice", 1, 30, 3), r("karavan", 0, 2, 40), r("pujcovna karavanu  ceske budejovice", 1, 10, 7), r("půjčovna karavanů", 0, 50, 13)] : [r("půjčovna karavanů", 0, 5, 20)] });
  };
  try {
    const { status, data: d } = await admin("hledani", { od: "2026-12-01", az: "2026-12-28" }), m = Object.fromEntries(d.mista.map((x) => [x.vyraz, x])); assert.equal(status, 200);
    assert.equal(d.mista[0].vyraz, "půjčovna karavanů české budějovice"); assert.deepEqual(d.mista[0], { vyraz: d.mista[0].vyraz, ted: { pozice: 4, zobrazeni: 40, kliky: 2 }, predtim: null });
    assert.equal(m["půjčovna karavanů"].ted.pozice, 13); assert.equal(m["půjčovna karavanů"].predtim.pozice, 20); assert.equal(m["půjčovna karavanů lipno"].ted, null);
    assert.deepEqual(d.dotazy.map((x) => x.zobrazeni), [30, 10, 50, 2]);
  } finally { global.fetch = puvodni; Object.keys(E).forEach((k) => delete process.env[k]); }
});
test("každá stránka má titulek a náhledový obrázek 1200 × 630", () => {
  for (const f of [...VSECHNY, "404.html", "platba.html", "admin.html"]) {
    const h = cti(f), n = najdi(h, /property="og:image" content="https:\/\/www\.karavanyhelios\.cz\/([^"]*)/);
    assert.ok(najdi(h, /<title>([^<]+)/) && najdi(h, /property="og:title" content="([^"]+)/), f + ": titulek");
    assert.ok(/og:image:alt/.test(h) && /summary_large_image/.test(h), f);
    const b = require("fs").readFileSync(require("path").join(__dirname, "..", n)); let i = 2;
    while (b[i + 1] < 0xc0 || b[i + 1] > 0xc2) i += 2 + b.readUInt16BE(i + 2);
    assert.deepEqual([b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)], [1200, 630], n);
  }
});
