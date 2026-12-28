// Příspěvky o kempech na stránku Kam vyrazit. Volá je administrace přes /api/admin (akce "kempy.…").
// hledej  – najde kempy podle názvu nebo místa (OpenStreetMap)
// priprav – ke kempu složí krátký popis česky, anglicky a německy a najde fotky na webu kempu
// foto    – stáhne jednu fotku z webu kempu, prohlížeč ji zmenší a uloží přes foto.nahraj
const dns = require("dns").promises;
const net = require("net");
const { db } = require("./_lib");

const TAGY = ["zima", "leto", "cesko", "zahranici"];
const JAZYKY = ["cs", "en", "de"];
const PROHLIZEC = "Mozilla/5.0 (compatible; campsite-preview/1.0)";
const SLUZBA = "campsite-preview/1.0"; // mapové služby adresu začínající „Mozilla“ odmítají
const txt = (s, max) => String(s == null ? "" : s).trim().slice(0, max);
const ano = (data) => ({ status: 200, data });
const ne = (status, chyba) => ({ status, data: { chyba } });

const pauza = (ms) => new Promise((r) => setTimeout(r, ms));
async function json(url, ms = 8000, o = {}, znovu = true) {
  const r = await fetch(url, { ...o, headers: { "user-agent": SLUZBA, accept: "*/*", ...(o.headers || {}) }, signal: AbortSignal.timeout(ms) });
  if (znovu && (r.status === 429 || r.status === 503)) { await pauza(800); return json(url, ms, o, false); } // služba je zrovna vytížená
  if (!r.ok) throw new Error(new URL(url).host + " " + r.status);
  return r.json();
}

// ---------- stahování z cizího webu: jen veřejné adresy, s limitem velikosti ----------
function soukroma(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
  }
  const s = ip.toLowerCase(), v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) return soukroma(v4[1]);
  return !/^[23]/.test(s); // z IPv6 jsou veřejné jen adresy 2000::/3
}
async function overAdresu(adresa) {
  let u;
  try { u = new URL(adresa); } catch (e) { throw new Error("Adresa webu nemá správný tvar."); }
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) throw new Error("Tuhle adresu nejde otevřít.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const ip = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!ip.length) throw new Error("Web kempu se nepodařilo najít. Zkontrolujte adresu.");
  if (ip.some((x) => soukroma(x.address))) throw new Error("Tuhle adresu nejde otevřít.");
  return u;
}
async function stahni(adresa, max, accept) {
  let u = await overAdresu(adresa);
  for (let i = 0; i < 5; i++) {
    const r = await fetch(u, { redirect: "manual", headers: { "user-agent": PROHLIZEC, accept }, signal: AbortSignal.timeout(9000) });
    const kam = r.status >= 300 && r.status < 400 && r.headers.get("location");
    if (kam) { u = await overAdresu(new URL(kam, u).href); continue; }
    if (!r.ok || !r.body) throw new Error("Web kempu neodpovídá (chyba " + r.status + ").");
    const casti = []; let velikost = 0;
    for await (const c of r.body) { velikost += c.length; if (velikost > max) throw new Error("Soubor je moc velký."); casti.push(c); }
    return { url: u.href, typ: (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), data: Buffer.concat(casti) };
  }
  throw new Error("Web kempu pořád přesměrovává jinam.");
}

// ---------- fotky a popisek z webu kempu ----------
const rozkoduj = (s) => String(s || "").replace(/&#(\d+);/g, (c, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (c, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const NENI_FOTKA = /logo|icon|ikon|sprite|flag|vlajk|banner|badge|button|avatar|placeholder|loading|pixel|award|auszeichnung|klassifikation|adac|siegel|partner|sponsor|facebook|instagram|youtube|tripadvisor|booking|captcha|plan\b|map(a|e)?[-_.]/i;
function atribut(znacka, jmeno) { const m = znacka.match(new RegExp("\\s" + jmeno + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i")); return m ? rozkoduj(m[1] != null ? m[1] : m[2]).trim() : ""; }
function fotkyZHtml(html, zaklad) {
  const ven = [];
  const pridej = (u) => {
    let a; try { a = new URL(u, zaklad); } catch (e) { return; }
    if (!/^https?:$/.test(a.protocol) || !/\.(jpe?g|webp|png)$/i.test(a.pathname) || NENI_FOTKA.test(decodeURIComponent(a.pathname))) return;
    ven.push(a.href);
  };
  const znacky = html.match(/<(meta|img|source|a)\b[^>]*>/gi) || [];
  znacky.forEach((z) => {
    if (/^<meta/i.test(z)) { if (/^(og:image(:secure_url)?|twitter:image)$/i.test(atribut(z, "property") || atribut(z, "name"))) pridej(atribut(z, "content")); return; }
    if (/^<a/i.test(z)) { const h = atribut(z, "href"); if (/\.(jpe?g|webp)(\?|$)/i.test(h)) pridej(h); return; }
    // z více velikostí vzít tu největší
    const sady = (atribut(z, "srcset") || atribut(z, "data-srcset")).split(/,\s+/).map((s) => s.trim().split(/\s+/)).filter((s) => s[0]).sort((a, b) => (parseFloat(b[1]) || 0) - (parseFloat(a[1]) || 0));
    if (sady.length) pridej(sady[0][0]);
    else if (/^<img/i.test(z)) pridej(atribut(z, "data-src") || atribut(z, "data-lazy-src") || atribut(z, "src"));
  });
  (html.match(/background(?:-image)?\s*:\s*url\(([^)]+)\)/gi) || []).forEach((z) => pridej(rozkoduj(z.replace(/^[^(]*\(|\)$/g, "")).replace(/^['"]|['"]$/g, "")));
  return ven;
}
// stejná fotka v různých velikostech (foto-300x225.jpg a foto.jpg) jen jednou, nejraději v té větší
function bezOpakovani(seznam) {
  const klic = (u) => new URL(u).pathname.split("/").pop().toLowerCase().replace(/([-_.]\d{2,4}x\d{1,4})+(?=\.)/, "").replace(/-scaled(?=\.)/, "").replace(/-(?=[a-z]*\d)[a-z0-9]{12,20}(?=\.)/, "");
  const m = new Map();
  seznam.forEach((u) => { const k = klic(u), p = m.get(k); if (!p || (/\d{2,4}x\d{1,4}/.test(p) && !/\d{2,4}x\d{1,4}/.test(u))) m.set(k, u); });
  return [...m.values()];
}
async function zWebu(web) {
  const s = await stahni(web, 3e6, "text/html,application/xhtml+xml");
  if (!/html/.test(s.typ)) throw new Error("Na téhle adrese není webová stránka.");
  const html = s.data.toString("utf8"), host = new URL(s.url).hostname;
  const meta = (html.match(/<meta\b[^>]*>/gi) || []).find((z) => /^(description|og:description)$/i.test(atribut(z, "name") || atribut(z, "property")) && atribut(z, "content"));
  let fotky = fotkyZHtml(html, s.url);
  // k tomu nejvýš čtyři stránky s fotkami nebo o kempu
  const dalsi = [...new Set((html.match(/<a\b[^>]*>/gi) || []).map((z) => { try { return new URL(atribut(z, "href"), s.url); } catch (e) { return null; } })
    .filter((u) => u && u.hostname === host && /^https?:$/.test(u.protocol) && !/\.[a-z]{3,4}$/i.test(u.pathname.replace(/\.(html?|php|aspx?)$/i, "")) && u.pathname !== new URL(s.url).pathname)
    .map((u) => { u.hash = ""; return u.href; }))];
  const skore = (u) => { const kemp = /kemp|camp|stellpl/i.test(new URL(u).pathname), galerie = /galer|galler|foto|photo|bilder|impress/i.test(u); return /agb|datenschutz|dsgvo|ordnung|regul|rules|preis|price|cenik|kontakt|contact/i.test(u) ? 9 : kemp && galerie ? 0 : galerie || kemp ? 1 : /winter|sommer|summer|zima|leto/i.test(u) ? 2 : 9; };
  const vybrane = dalsi.filter((u) => skore(u) < 9).sort((a, b) => skore(a) - skore(b) || a.length - b.length).slice(0, 4);
  const stranky = await Promise.all(vybrane.map((u) => stahni(u, 3e6, "text/html").then((x) => fotkyZHtml(x.data.toString("utf8"), x.url)).catch(() => [])));
  // napřed fotky, které mají kemp v názvu, obrázky PNG (většinou grafika) až na konec
  const poradi = (u) => (/\.png$/i.test(new URL(u).pathname) ? 2 : /kemp|camp|stellpl|luftbild|überblick|ueberblick|panorama/i.test(decodeURIComponent(new URL(u).pathname.split("/").pop())) ? 0 : 1);
  fotky = bezOpakovani([].concat(...stranky, fotky)).map((u, i) => ({ u, i, p: poradi(u) })).sort((a, b) => a.p - b.p || a.i - b.i).map((x) => x.u).slice(0, 30);
  return { fotky, popisWebu: meta ? atribut(meta, "content").replace(/\s+/g, " ").slice(0, 600) : "" };
}

// ---------- popis složený z údajů o kempu ----------
const MESICE = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const OD = {
  cs: ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  de: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]
};
const SLUZBY = {
  cs: { power_supply: "elektřinu", shower: "sprchy", internet_access: "wi-fi", sanitary_dump_station: "výlevku na chemické WC", washing_machine: "pračku", swimming_pool: "bazén", restaurant: "restauraci", sauna: "saunu" },
  en: { power_supply: "electricity", shower: "showers", internet_access: "Wi-Fi", sanitary_dump_station: "a chemical toilet disposal point", washing_machine: "a washing machine", swimming_pool: "a pool", restaurant: "a restaurant", sauna: "a sauna" },
  de: { power_supply: "Strom", shower: "Duschen", internet_access: "WLAN", sanitary_dump_station: "eine Entsorgungsstation für die Chemietoilette", washing_machine: "eine Waschmaschine", swimming_pool: "ein Schwimmbad", restaurant: "ein Restaurant", sauna: "eine Sauna" }
};
const seznam = (p, j) => (p.length < 2 ? p.join("") : p.slice(0, -1).join(", ") + { cs: " a ", en: " and ", de: " und " }[j] + p[p.length - 1]);
const velke = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function daleko(m, j) {
  if (m < 950) return Math.max(50, Math.round(m / 50) * 50) + " m";
  const km = (Math.round(m / 100) / 10).toFixed(1).replace(/\.0$/, "");
  return (j === "en" ? km : km.replace(".", ",")) + " km";
}
function popis(f, j) {
  const v = [], T = (cs, en, de) => v.push({ cs, en, de }[j]);
  const vyska = f.vyska >= 300 ? Math.round(f.vyska / 10) * 10 : 0, cislo = (n) => (n < 1000 ? String(n) : { cs: String(n).replace(/(\d)(\d{3})$/, "$1 $2"), en: String(n).replace(/(\d)(\d{3})$/, "$1,$2"), de: String(n).replace(/(\d)(\d{3})$/, "$1.$2") }[j]);
  if (vyska && f.mist) T(`Kemp leží ve výšce kolem ${cislo(vyska)} m, míst na stání je tu ${f.mist}.`, `The campsite lies at around ${cislo(vyska)} m above sea level and has ${f.mist} pitches.`, `Der Campingplatz liegt auf rund ${cislo(vyska)} m Höhe und hat ${f.mist} Stellplätze.`);
  else if (vyska) T(`Kemp leží ve výšce kolem ${cislo(vyska)} m.`, `The campsite lies at around ${cislo(vyska)} m above sea level.`, `Der Campingplatz liegt auf rund ${cislo(vyska)} m Höhe.`);
  else if (f.mist) T(`Míst na stání je tu ${f.mist}.`, `The campsite has ${f.mist} pitches.`, `Der Campingplatz hat ${f.mist} Stellplätze.`);
  if (f.vlek != null) T(`K nejbližší lanovce nebo vleku je to asi ${daleko(f.vlek, j)}.`, `The nearest ski lift is about ${daleko(f.vlek, j)} away.`, `Bis zum nächsten Skilift sind es etwa ${daleko(f.vlek, j)}.`);
  if (f.bezky) T("Kousek od kempu vedou běžecké tratě.", "There are cross-country ski trails close by.", "Ganz in der Nähe verlaufen Langlaufloipen.");
  if (f.voda) T(`Voda je blízko: ${f.voda.jmeno}, asi ${daleko(f.voda.m, j)}.`, `There is water nearby: ${f.voda.jmeno}, about ${daleko(f.voda.m, j)} away.`, `Wasser ist nicht weit: ${f.voda.jmeno}, etwa ${daleko(f.voda.m, j)} entfernt.`);
  const sluzby = f.sluzby.map((k) => SLUZBY[j][k]);
  if (sluzby.length) T(`Kemp nabízí ${seznam(sluzby, j)}.`, `On site you will find ${seznam(sluzby, j)}.`, `Vor Ort finden Sie ${seznam(sluzby, j)}.`);
  if (f.psi) T(f.psi === "voditko" ? "Psi jsou vítaní, jen musí být na vodítku." : "Psi jsou vítaní.", f.psi === "voditko" ? "Dogs are welcome on a lead." : "Dogs are welcome.", f.psi === "voditko" ? "Hunde sind an der Leine willkommen." : "Hunde sind willkommen.");
  if (f.otevreno) T(`Otevřeno je od ${OD.cs[f.otevreno[0]]} do ${OD.cs[f.otevreno[1]]}.`, `It is open from ${OD.en[f.otevreno[0]]} to ${OD.en[f.otevreno[1]]}.`, `Geöffnet ist von ${OD.de[f.otevreno[0]]} bis ${OD.de[f.otevreno[1]]}.`);
  return v.map(velke).join(" ");
}
function vzdalenost(a, b, c, d) {
  const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}
// lanovky, běžky a voda v okolí; když mapa neodpoví, popis se složí bez nich
async function okoli(lat, lon) {
  const kde = (m) => `(around:${m},${lat},${lon})`;
  const q = `[out:json][timeout:8];way${kde(5000)}[aerialway~"^(cable_car|gondola|mixed_lift|chair_lift|drag_lift|t-bar|j-bar|platter|magic_carpet)$"];out tags geom 40;way${kde(1500)}["piste:type"=nordic];out tags geom 1;(way${kde(2000)}[natural=water][name][water!~"river|stream|canal|basin|wastewater|pool"];relation${kde(2000)}[natural=water][name][water!~"river|stream|canal|basin|wastewater|pool"];);out tags bb 20;`;
  const d = await json("https://overpass-api.de/api/interpreter", 9500, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) });
  const v = { vlek: null, bezky: false, voda: null };
  (d.elements || []).forEach((e) => {
    const t = e.tags || {};
    if (t.aerialway) { const m = Math.min(...(e.geometry || []).map((g) => vzdalenost(lat, lon, g.lat, g.lon))); if (isFinite(m) && (v.vlek == null || m < v.vlek)) v.vlek = m; }
    else if (t["piste:type"]) v.bezky = true;
    else if (t.natural === "water" && e.bounds) {
      const m = vzdalenost(lat, lon, Math.min(Math.max(lat, e.bounds.minlat), e.bounds.maxlat), Math.min(Math.max(lon, e.bounds.minlon), e.bounds.maxlon));
      const plocha = (e.bounds.maxlat - e.bounds.minlat) * (e.bounds.maxlon - e.bounds.minlon);
      if (plocha > 1.5e-6 && (!v.voda || m < v.voda.m)) v.voda = { jmeno: t.name, m };
    }
  });
  return v;
}

const zeme = (kod, j) => new Intl.DisplayNames([j], { type: "region" }).of(kod.toUpperCase());
async function udajeKempu(osm) {
  const jeden = (j) => json("https://nominatim.openstreetmap.org/lookup?format=jsonv2&extratags=1&addressdetails=1&accept-language=" + j + "&osm_ids=" + osm).then((x) => x[0]);
  const cs = await jeden("cs");
  if (!cs) throw new Error("Kemp se v mapě nepodařilo najít.");
  const lat = +cs.lat, lon = +cs.lon, t = cs.extratags || {};
  const jinak = (async () => { await pauza(1000); const de = await jeden("de").catch(() => null); await pauza(1000); return { de, en: await jeden("en").catch(() => null) }; })();
  const [o, vyska, dalsi] = await Promise.all([
    okoli(lat, lon).catch((e) => { console.error("okolí kempu", e.message); return { vlek: null, bezky: false, voda: null }; }),
    json("https://api.open-meteo.com/v1/elevation?latitude=" + lat + "&longitude=" + lon, 5000).then((x) => x.elevation[0]).catch(() => 0),
    jinak
  ]);
  const kod = (cs.address && cs.address.country_code) || "";
  const misto = (x, j) => { const a = (x || cs).address || {}; return [a.village || a.town || a.city || a.municipality || a.hamlet || "", kod === "cz" ? "" : a.state || a.region || "", kod ? zeme(kod, j) : ""].filter((s, i, p) => s && p.indexOf(s) === i).join(", "); };
  const mo = String(t.opening_hours || t.seasonal || "").match(/^([A-Z][a-z]{2})(?: \d+)?\s*-\s*([A-Z][a-z]{2})(?: \d+)?\b/);
  let otevreno = mo ? [MESICE.indexOf(mo[1]), MESICE.indexOf(mo[2])] : null;
  if (otevreno && (otevreno.includes(-1) || (otevreno[0] === 0 && otevreno[1] === 11))) otevreno = null;
  const f = Object.assign({
    vyska, mist: Math.max(0, parseInt(t.capacity, 10) || parseInt(t["capacity:caravans"], 10) || 0), otevreno,
    psi: t.dog === "leashed" ? "voditko" : t.dog === "yes" ? "ano" : null,
    sluzby: Object.keys(SLUZBY.cs).filter((k) => t[k] && !/^(no|none)$/.test(t[k]))
  }, o);
  // v zimě: kemp není jen na léto a lanovka nebo běžky jsou blízko
  const jenLeto = otevreno && otevreno[0] >= 2 && otevreno[1] <= 10;
  const tagy = [!jenLeto && (f.vlek != null || f.bezky) ? "zima" : "", "leto", kod === "cz" ? "cesko" : "zahranici"].filter(Boolean);
  const web = t.website || t["contact:website"] || t.url || "";
  return {
    nazev: cs.name || "", web: /^https?:\/\//i.test(web) ? web : web ? "https://" + web : "", tagy,
    misto: misto(cs, "cs"), misto_en: misto(dalsi.en, "en"), misto_de: misto(dalsi.de, "de"),
    popis: popis(f, "cs"), popis_en: popis(f, "en"), popis_de: popis(f, "de")
  };
}

const JE_KEMP = (typ) => typ === "camp_site" || typ === "caravan_site";
// Photon: kempy s tímhle názvem a k tomu všechny do 12 km od místa, které se tak jmenuje
async function hledejPhoton(q, bez) {
  const P = "https://photon.komoot.io/", kemp = "&osm_tag=tourism:camp_site&osm_tag=tourism:caravan_site";
  const [a, m] = await Promise.all([
    json(P + "api?limit=12" + kemp + "&q=" + encodeURIComponent(q), 5000),
    json(P + "api?limit=1&layer=city&layer=district&layer=locality&q=" + encodeURIComponent(bez), 5000).then((d) => d.features[0]).catch(() => null)
  ]);
  const c = !m ? [] : await json(P + "reverse?radius=12&limit=15" + kemp + "&lon=" + m.geometry.coordinates[0] + "&lat=" + m.geometry.coordinates[1], 5000).then((d) => d.features || []).catch(() => []);
  return (a.features || []).concat(c).map((f) => f.properties).map((p) => ({ osm: p.osm_type + p.osm_id, nazev: p.name, misto: p.city || p.district || p.locality || p.county, kod: p.countrycode }));
}
// záloha, když Photon neodpovídá
async function hledejNominatim(q, bez) {
  const N = (s) => json("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=20&accept-language=cs&q=" + encodeURIComponent(s), 7000).catch(() => []);
  const a = await N(q); await pauza(1000);
  const x = a.concat(await N("[tourism=camp_site] " + bez)).filter((k) => JE_KEMP(k.type));
  return x.map((k) => { const m = k.address || {}; return { osm: k.osm_type.charAt(0).toUpperCase() + k.osm_id, nazev: k.name, misto: m.village || m.town || m.city || m.municipality || m.county, kod: m.country_code }; });
}
async function hledej(b) {
  const q = txt(b.q, 120);
  if (q.length < 2) return ne(400, "Napište název kempu nebo místo, kde je.");
  const bez = q.replace(/(^|\s)(kemp|kempink|kemping|camp|camping|autokemp|autocamp|campingplatz)(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim() || q;
  try {
    const n = await hledejPhoton(q, bez).catch((e) => { console.error("photon", e.message); return hledejNominatim(q, bez); });
    const videno = new Set();
    return ano({ kempy: n.filter((k) => k.nazev && /^[NWR]\d+$/.test(k.osm) && !videno.has(k.osm) && videno.add(k.osm)).slice(0, 20).map((k) => ({ osm: k.osm, nazev: k.nazev, misto: [k.misto, k.kod ? zeme(k.kod, "cs") : ""].filter(Boolean).join(", ") })) });
  } catch (e) { console.error("hledání kempu", e.message); return ne(502, "Vyhledávání kempů teď neodpovídá. Zkuste to za chvíli, nebo kemp vyplňte ručně."); }
}
async function priprav(b) {
  const osm = /^[NWR]\d{1,14}$/.test(String(b.osm || "")) ? b.osm : null;
  let web = txt(b.web, 300), k = {};
  if (web && !/^https?:\/\//i.test(web)) web = "https://" + web;
  if (!osm && !web) return ne(400, "Vyberte kemp ze seznamu, nebo napište adresu jeho webu.");
  if (osm) try { k = await udajeKempu(osm); web = web || k.web; } catch (e) { console.error("údaje kempu", e.message); return ne(502, "Údaje o kempu se nepodařilo načíst. Zkuste to za chvíli, nebo kemp vyplňte ručně."); }
  let w = { fotky: [], popisWebu: "" }, upozorneni = "";
  if (web) try { w = await zWebu(web); } catch (e) { console.error("web kempu", e.message); upozorneni = "Fotky z webu kempu se nepodařilo načíst. Můžete nahrát vlastní."; }
  else upozorneni = "Mapa u kempu nemá adresu webu. Doplňte ji a klikněte na „Načíst fotky z webu“, nebo nahrajte vlastní fotky.";
  if (!upozorneni && !w.fotky.length) upozorneni = "Na webu kempu se nenašly žádné fotky. Můžete nahrát vlastní.";
  return ano({ kemp: Object.assign(k, { web }), fotky: w.fotky, popisWebu: w.popisWebu, upozorneni });
}
async function foto(b) {
  try {
    const f = await stahni(txt(b.url, 1000), 3.2e6, "image/jpeg,image/webp,image/png");
    if (!/^image\/(jpeg|png|webp)$/.test(f.typ)) return ne(400, "Tohle není fotka.");
    return ano({ data: "data:" + f.typ + ";base64," + f.data.toString("base64") });
  } catch (e) { return ne(400, "Fotku se nepodařilo stáhnout: " + (/^[A-ZÁ-Ž]/.test(e.message) ? e.message : "web kempu neodpovídá.")); }
}

async function uloz(b) {
  const k = { nazev: txt(b.nazev, 120), web: txt(b.web, 300) || null, publikovano: !!b.publikovano, upraveno: new Date().toISOString() };
  ["misto", "misto_en", "misto_de"].forEach((s) => { k[s] = txt(b[s], 160) || null; });
  ["popis", "popis_en", "popis_de"].forEach((s) => { k[s] = txt(b[s], 1500) || null; });
  k.tagy = TAGY.filter((t) => Array.isArray(b.tagy) && b.tagy.includes(t));
  k.fotky = (Array.isArray(b.fotky) ? b.fotky : []).slice(0, 12).map((f) => ({ url: txt(f && f.url, 500), zdroj: txt(f && f.zdroj, 80) })).filter((f) => /^https:\/\/[^\s"'<>]+\/storage\/v1\/object\/public\/fotky\/[^\s"'<>]+$/.test(f.url));
  if (!k.nazev) return ne(400, "Vyplňte název kempu.");
  if (k.web && !/^https?:\/\/[^\s"'<>]+$/i.test(k.web)) return ne(400, "Adresa webu kempu musí začínat https://");
  if (k.publikovano && !k.popis) return ne(400, "Než kemp zveřejníte, napište k němu popis.");
  if (k.publikovano && !k.fotky.length) return ne(400, "Než kemp zveřejníte, přidejte aspoň jednu fotku.");
  if (k.publikovano && !k.tagy.some((t) => t === "cesko" || t === "zahranici")) return ne(400, "Vyberte, jestli je kemp v Česku, nebo v zahraničí.");
  const id = parseInt(b.id, 10);
  const x = id ? await db("kempy?id=eq." + id, { method: "PATCH", body: k, prefer: "return=representation" }) : await db("kempy", { method: "POST", body: k, prefer: "return=representation" });
  return x.ok ? ano({ ok: true, kemp: x.data && x.data[0] }) : ne(500, "Uložení kempu se nepovedlo.");
}

async function akce(b) {
  switch (b.akce) {
    case "kempy.seznam": { const x = await db("kempy?select=*&order=vytvoreno.desc,id.desc"); return x.ok ? ano({ kempy: x.data }) : ne(500, "Načtení kempů se nepovedlo."); }
    case "kempy.uloz": return uloz(b);
    case "kempy.smaz": { const id = parseInt(b.id, 10); if (!id) return ne(400, "Chybí kemp."); const x = await db("kempy?id=eq." + id, { method: "DELETE" }); return x.ok ? ano({ ok: true }) : ne(500, "Smazání se nepovedlo."); }
    case "kempy.hledej": return hledej(b);
    case "kempy.priprav": return priprav(b);
    case "kempy.foto": return foto(b);
    default: return ne(400, "Neznámá akce.");
  }
}

module.exports = { akce, popis, fotkyZHtml, bezOpakovani, soukroma, JAZYKY };
