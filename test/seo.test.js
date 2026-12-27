// Kontrola SEO: titulky, popisky, nadpisy, obrázky, odkazy a strukturovaná data všech stránek + Seznam Webmaster.
// Spuštění: node --test test/seo.test.js
const { test, beforeEach } = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), R = path.join(__dirname, "..");
const { stav, vymaz, volej, admin } = require("./atrapa");
const { KARAVANY } = require("../js/karavany.js"), { kc } = require("../js/cenik.js");
const WEB = "https://www.karavanyhelios.cz/";
const STRANKY = ["index", "karavany", "cenik", "prislusenstvi", "obsazenost", "tipy", "kontakt", "podminky"].map((x) => x + ".html")
  .concat(Object.values(KARAVANY).map((k) => k.url + "index.html"));
const cti = (f) => fs.readFileSync(path.join(R, f), "utf8").replace(/\r\n/g, "\n");
const text = (s) => s.replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const najdi = (h, r) => text((h.match(r) || [])[1] || "");
const data = (h) => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => JSON.parse(m[1])["@graph"]);
beforeEach(() => { vymaz(); delete process.env.SEZNAM_WM_KLIC; });

test("titulky, popisky, adresy a nadpisy", () => {
  const T = new Set(), D = new Set();
  for (const f of STRANKY) {
    const h = cti(f), t = najdi(h, /<title>([^<]*)/), d = najdi(h, /name="description" content="([^"]*)/);
    assert.ok(t.length >= 25 && t.length <= 66, f + " titulek " + t.length); assert.ok(d.length >= 90 && d.length <= 160, f + " popis " + d.length);
    assert.ok(!T.has(t) && !D.has(d), f + ": titulek nebo popis už má jiná stránka"); T.add(t); D.add(d);
    assert.equal(najdi(h, /og:title" content="([^"]*)/), t, f); assert.equal(najdi(h, /og:description" content="([^"]*)/), d, f);
    const adresa = WEB + f.replace(/index\.html$/, "");
    assert.equal(najdi(h, /rel="canonical" href="([^"]*)/), adresa, f); assert.equal(najdi(h, /og:url" content="([^"]*)/), adresa, f);
    const n = [...h.matchAll(/<h([1-6])[\s>]/g)].map((m) => +m[1]);
    assert.equal(n.filter((x) => x === 1).length, 1, f + ": má být jeden h1"); assert.equal(n[0], 1, f + ": h1 má být první");
    n.forEach((x, i) => assert.ok(!i || x <= n[i - 1] + 1, f + ": přeskočená úroveň nadpisu"));
    assert.ok(/<html lang="cs"/.test(h) && !/noindex/.test(h), f);
  }
});
test("obrázky mají popis a rozměry, odkazy a soubory existují", () => {
  for (const f of STRANKY.concat("404.html", "platba.html")) {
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
  for (const f of STRANKY) assert.ok(data(cti(f)).length, f + ": bez strukturovaných dat");
  for (const f of ["index.html", "kontakt.html"]) { const h = cti(f), x = data(h).find((d) => d["@type"] === "LocalBusiness"); assert.ok(x.geo && x.address && x.telephone, f); }
  const h = cti("cenik.html"), otazky = data(h).find((d) => d["@type"] === "FAQPage").mainEntity.map((q) => [q.name, text(q.acceptedAnswer.text)]);
  assert.deepEqual(otazky, [...h.matchAll(/<details[^>]*><summary>([^<]*)<\/summary><div><p>([\s\S]*?)<\/p><\/div><\/details>/g)].map((m) => [text(m[1]), text(m[2])]));
  for (const k of Object.values(KARAVANY)) {
    const s = cti(k.url + "index.html"), p = data(s).find((d) => d["@type"] === "Product");
    assert.equal(p.offers.price, String(k.ceny[1]), k.nazev); assert.ok(text(s).includes(text(kc(k.ceny[1])) + " / den"), k.nazev + ": cena na stránce");
    assert.deepEqual(p.image, k.fotky.map((x) => WEB + "images/" + x + ".jpg"));
    assert.deepEqual([...s.matchAll(/data-index="(\d+)"><img src="images\/thumb\/([^"]+)\.jpg" alt="([^,"]+)/g)].map((m) => [+m[1], m[2], m[3]]), k.fotky.map((x, i) => [i, x, k.popisky[i]]), k.nazev);
    p.additionalProperty.forEach((x) => assert.ok(s.includes("<dt>" + x.name + "</dt><dd>" + x.value + "</dd>"), k.nazev + " " + x.name));
  }
});
test("mapa webu: všechny stránky, články a fotky", async () => {
  stav.tab.clanky.push({ slug: "lipno", upraveno: "2026-12-01T10:00:00Z", publikovano: true, datum: "2026-12-01" });
  const { data: x } = await volej("sitemap"), u = [...x.matchAll(/<loc>https:\/\/www\.karavanyhelios\.cz\/([^<]*)/g)].map((m) => m[1]);
  assert.deepEqual(u.slice().sort(), STRANKY.map((f) => f.replace(/index\.html$/, "")).concat("clanky/lipno").sort());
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
test("každá stránka má titulek a náhledový obrázek 1200 × 630", () => {
  for (const f of [...STRANKY, "404.html", "platba.html", "admin.html"]) {
    const h = cti(f), n = najdi(h, /property="og:image" content="https:\/\/www\.karavanyhelios\.cz\/([^"]*)/);
    assert.ok(najdi(h, /<title>([^<]+)/) && najdi(h, /property="og:title" content="([^"]+)/), f + ": titulek");
    assert.ok(/og:image:alt/.test(h) && /summary_large_image/.test(h), f);
    const b = require("fs").readFileSync(require("path").join(__dirname, "..", n)); let i = 2;
    while (b[i + 1] < 0xc0 || b[i + 1] > 0xc2) i += 2 + b.readUInt16BE(i + 2);
    assert.deepEqual([b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)], [1200, 630], n);
  }
});
