// Seznam Webmaster: kolik stránek webu Seznam zná a ukazuje ve výsledcích.
//   SEZNAM_WM_KLIC   klíč pro čtení ze Seznam Webmasteru (reporter.seznam.cz/wm → web → API → Přístupové klíče), tajný, jen ve Vercelu
// Hledané výrazy ani kliknutí Seznam přes rozhraní nedává. Návštěvy ze Seznamu počítá vlastní počítadlo webu.
const env = (k, d) => process.env[k] || d || "";
const nastaveno = () => !!env("SEZNAM_WM_KLIC");

async function dotaz(cesta, parametry) {
  const u = new URL("https://reporter.seznam.cz/wm-api" + cesta);
  u.searchParams.set("key", env("SEZNAM_WM_KLIC").trim());
  Object.keys(parametry || {}).forEach((k) => u.searchParams.set(k, parametry[k]));
  let r;
  // text chyby se nepředává dál, může v něm být adresa i s klíčem
  try { r = await fetch(u, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) }); }
  catch (e) { throw new Error("Seznam teď neodpovídá. Zkuste to za chvíli."); }
  if (r.status === 204 || r.status === 404) return null;
  if (r.status === 401 || r.status === 403) throw new Error("Seznam odmítl klíč. Zkontrolujte ve Vercelu SEZNAM_WM_KLIC.");
  if (r.status === 429) throw new Error("Seznam dostal moc dotazů najednou. Zkuste to za minutu.");
  if (!r.ok) throw new Error("Seznam vrátil chybu " + r.status + ". Zkuste to později.");
  return r.json().catch(() => null);
}

const cislo = (x) => (Number.isFinite(+x) ? +x : 0);
const adresy = (x) => ((x && Array.isArray(x.urls)) ? x.urls : []).filter((u) => /^https?:\/\//.test(u)).slice(0, 50);
// časová značka může být v sekundách i milisekundách
const datum = (t) => (+t > 0 ? new Date(+t > 1e12 ? +t : +t * 1000).toISOString().slice(0, 10) : null);

async function stav(od, az) {
  const uvod = env("GSC_STRANKA", "https://www.karavanyhelios.cz/");
  const [web, u] = await Promise.all([dotaz("/web"), dotaz("/web/document", { url: uvod }).catch(() => null)]);
  if (!web || !web.documents) return { prazdne: true };
  const d = web.documents, pocet = (k) => cislo(d[k] && d[k].count);
  return {
    pocty: { index: pocet("index"), chyby: pocet("error"), presmerovani: pocet("redirect"), stazene: pocet("content") },
    stranky: adresy(d.index), chybne: adresy(d.error),
    vyvoj: (Array.isArray(web.history) ? web.history : []).map((x) => ({ den: String(x.date || "").slice(0, 10), index: cislo(x.counts && x.counts.indexed) }))
      .filter((x) => x.den >= od && x.den <= az).sort((a, b) => (a.den < b.den ? -1 : 1)),
    uvod: u ? { url: uvod, zna: !!u.isIndexed, nadpis: u.title || null, popis: (u.meta && u.meta.desc) || null, stazeno: datum(u.downloadTimestamp) } : null
  };
}

module.exports = { nastaveno, stav };
