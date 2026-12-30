// Google Search Console: co lidé hledali na Googlu, když se jim ukázal web.
// Přihlášení (jen čtení), bez dalších knihoven, jedním ze dvou způsobů:
//  a) vlastním Google účtem (vlastník v Search Console):
//     GSC_CLIENT_ID, GSC_CLIENT_SECRET, GSC_REFRESH_TOKEN   (tajné, jen ve Vercelu)
//  b) servisním účtem: GSC_KLIC = celý obsah JSON klíče
//   GSC_WEB    vlastnost v Search Console, výchozí "sc-domain:karavanyhelios.cz"
const crypto = require("crypto");

const env = (k, d) => process.env[k] || d || "";
let token = null, tokenDo = 0;

function klic() {
  try { const k = JSON.parse(env("GSC_KLIC")); return k.client_email && k.private_key ? k : null; } catch (e) { return null; }
}
const ucet = () => (env("GSC_CLIENT_ID") && env("GSC_CLIENT_SECRET") && env("GSC_REFRESH_TOKEN")) ? true : false;
const nastaveno = () => ucet() || !!klic();

const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");

async function pristup() {
  if (token && Date.now() < tokenDo) return token;
  if (ucet()) {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", client_id: env("GSC_CLIENT_ID"), client_secret: env("GSC_CLIENT_SECRET"), refresh_token: env("GSC_REFRESH_TOKEN") }).toString()
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error("Přihlášení ke Googlu se nepovedlo (" + (j.error || r.status) + "). Zkontrolujte GSC_CLIENT_ID, GSC_CLIENT_SECRET a GSC_REFRESH_TOKEN, případně vygenerujte nový refresh token.");
    token = j.access_token; tokenDo = Date.now() + (j.expires_in - 120) * 1000;
    return token;
  }
  const k = klic(), ted = Math.floor(Date.now() / 1000);
  const hlavicka = b64({ alg: "RS256", typ: "JWT" });
  const telo = b64({ iss: k.client_email, scope: "https://www.googleapis.com/auth/webmasters.readonly", aud: "https://oauth2.googleapis.com/token", iat: ted, exp: ted + 3600 });
  const podpis = crypto.createSign("RSA-SHA256").update(hlavicka + "." + telo).sign(k.private_key.replace(/\\n/g, "\n")).toString("base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + hlavicka + "." + telo + "." + podpis
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error("Přihlášení ke Googlu se nepovedlo (zkontrolujte GSC_KLIC).");
  token = j.access_token; tokenDo = Date.now() + (j.expires_in - 120) * 1000;
  return token;
}

async function dotaz(t, od, az, dimenze, limit) {
  const web = env("GSC_WEB", "sc-domain:karavanyhelios.cz");
  const r = await fetch("https://searchconsole.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(web) + "/searchAnalytics/query", {
    method: "POST",
    headers: { authorization: "Bearer " + t, "content-type": "application/json" },
    body: JSON.stringify({ startDate: od, endDate: az, dimensions: dimenze, rowLimit: limit, dataState: "all" })
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 403) throw new Error(ucet()
    ? "Google nepustil k datům: refresh token musí patřit účtu, který je v Search Console vlastníkem nebo uživatelem služby " + web + "."
    : "Google nepustil k datům: přidejte e-mail servisního účtu (" + klic().client_email + ") v Search Console → Nastavení → Uživatelé a oprávnění.");
  if (!r.ok) throw new Error("Search Console vrátil chybu: " + ((j.error && j.error.message) || r.status));
  return (j.rows || []).map((x) => ({ k: x.keys ? x.keys[0] : null, kliky: x.clicks, zobrazeni: x.impressions, pozice: Math.round(x.position * 10) / 10 }));
}

const posun = (iso, d) => new Date(Date.parse(iso) + d * 864e5).toISOString().slice(0, 10);

// Hledání, u kterých majitel chce vědět, kolikátý web je (administrace → Návštěvnost). První je i v dlaždici nahoře.
const SLEDOVANE = ["půjčovna karavanů české budějovice", "pronájem karavanů české budějovice", "půjčovna karavanů jižní čechy", "půjčovna karavanů český krumlov",
  "půjčovna karavanů lipno", "půjčovna karavanů", "pronájem karavanu", "půjčení karavanu", "karavany helios"];
// stejné hledání s háčky i bez nich se počítá dohromady (karavanů = karavanu)
const bezHacku = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
// průměrná pozice výrazu: každé zobrazení má stejnou váhu; null = Google o výrazu za období nic nemá
function soucet(dotazy, vyraz) {
  const r = dotazy.filter((x) => bezHacku(x.k) === bezHacku(vyraz) && x.zobrazeni), zobrazeni = r.reduce((s, x) => s + x.zobrazeni, 0);
  return zobrazeni ? { pozice: Math.round(r.reduce((s, x) => s + x.pozice * x.zobrazeni, 0) / zobrazeni * 10) / 10, zobrazeni, kliky: r.reduce((s, x) => s + x.kliky, 0) } : null;
}
const mista = (ted, pred) => SLEDOVANE.map((vyraz) => ({ vyraz, ted: soucet(ted, vyraz), predtim: soucet(pred, vyraz) }));

async function hledani(od, az) {
  const t = await pristup();
  const n = Math.round((Date.parse(az) - Date.parse(od)) / 864e5) + 1;
  const [dny, dotazy, stranky, zarizeni, zeme, celkem, predtim, dotazyPred] = await Promise.all([
    dotaz(t, od, az, ["date"], 500),
    dotaz(t, od, az, ["query"], 5000),
    dotaz(t, od, az, ["page"], 30),
    dotaz(t, od, az, ["device"], 5),
    dotaz(t, od, az, ["country"], 10),
    dotaz(t, od, az, [], 1),
    dotaz(t, posun(od, -n), posun(od, -1), [], 1).catch(() => []),
    dotaz(t, posun(od, -n), posun(od, -1), ["query"], 5000).catch(() => [])
  ]);
  const nula = { kliky: 0, zobrazeni: 0, pozice: 0 };
  const mist = mista(dotazy, dotazyPred);
  dotazy.sort((a, b) => b.kliky - a.kliky || b.zobrazeni - a.zobrazeni);
  return { dny, dotazy: dotazy.slice(0, 300), mista: mist, stranky, zarizeni, zeme, celkem: celkem[0] || nula, predtim: predtim[0] || nula };
}

// Jak web vypadá ve výsledcích Googlu: nadpis a popis úvodní stránky + stav v indexu Googlu.
async function vzhled() {
  const t = await pristup();
  const web = env("GSC_WEB", "sc-domain:karavanyhelios.cz");
  const url = env("GSC_STRANKA", "https://www.karavanyhelios.cz/");
  const out = { url };
  const html = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (KaravanyHelios admin)" }, redirect: "follow" }).then((r) => r.text()).catch(() => "");
  const ent = (x) => String(x || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const m1 = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const m2 = html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i);
  out.nadpis = m1 ? ent(m1[1]) : null;
  out.popis = m2 ? ent(m2[1]) : null;
  try {
    const r = await fetch("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
      method: "POST",
      headers: { authorization: "Bearer " + t, "content-type": "application/json" },
      body: JSON.stringify({ inspectionUrl: url, siteUrl: web, languageCode: "cs" })
    });
    const j = await r.json().catch(() => ({}));
    const x = j.inspectionResult && j.inspectionResult.indexStatusResult;
    if (x) out.index = { verdikt: x.verdict, stav: x.coverageState, prochazeno: x.lastCrawlTime || null, kanonicka: x.googleCanonical || null };
  } catch (e) { /* bez stavu indexu */ }
  try {
    const r = await fetch("https://searchconsole.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(web) + "/sitemaps", { headers: { authorization: "Bearer " + t } });
    const j = await r.json().catch(() => ({}));
    out.mapy = (j.sitemap || []).map((m) => ({ adresa: m.path, stazeno: m.lastDownloaded || null, chyby: +m.errors || 0 }));
  } catch (e) { out.mapy = null; }
  return out;
}

module.exports = { nastaveno, hledani, vzhled };
