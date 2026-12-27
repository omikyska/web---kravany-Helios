// GET /clanky/<adresa> → stránka článku (přesměrováno sem ve vercel.json).
// Vezme šablonu clanek.html z webu a doplní do ní článek z databáze, takže ho Google vidí celý.
const { nastaveno, db, esc, WEB } = require("./_lib");
const { naHtml } = require("../js/clanek-format.js");

// Vyhledávače mají znát jen hlavní adresu webu, i když je web otevřený přes zkušební doménu (WEB_URL je pro odkazy v e-mailech).
const HLAVNI = "https://www.karavanyhelios.cz";

function datumCz(iso) { const [y, m, d] = String(iso).split("-").map(Number); return d + ". " + m + ". " + y; }

module.exports = async (req, res) => {
  const slug = String((req.query && req.query.slug) || "").toLowerCase().replace(/\/+$/, "");
  const origin = "https://" + (req.headers["x-forwarded-host"] || req.headers.host);
  const sablona = await fetch(origin + "/clanek.html").then((r) => (r.ok ? r.text() : null)).catch(() => null);
  if (!sablona) return res.status(500).send("Šablona článku chybí.");

  let c = null;
  if (nastaveno() && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    const x = await db("clanky?select=*&publikovano=is.true&slug=eq." + slug + "&limit=1");
    c = x.ok && x.data && x.data[0];
  }
  res.setHeader("content-type", "text/html; charset=utf-8");
  if (!c) {
    res.setHeader("cache-control", "no-store");
    return res.status(404).send(sablona
      .replace(/__KOTVA__/g, () => "#obsah")
      .replace(/__TITULEK__/g, () => "Článek nenalezen | Karavany Helios")
      .replace(/__POPIS__/g, () => "Tento článek už neexistuje.")
      .replace(/\s*<link rel="canonical"[^>]*>/, "")
      .replace(/__DATA__/g, () => "")
      .replace(/__ADRESA__/g, () => WEB() + "/tipy.html")
      .replace(/__FOTO__/g, () => WEB() + "/images/nahled/tipy.jpg")
      .replace(/__NADPIS__/g, () => "Článek jsme nenašli")
      .replace(/__DATUM__/g, () => "")
      .replace(/__FOTO_HTML__/g, () => "")
      .replace(/__OBSAH__/g, () => '<p>Možná byl smazán nebo přejmenován. Podívejte se na <a href="tipy.html">další tipy, kam vyrazit</a>.</p>')
      .replace("<head>", '<head>\n  <meta name="robots" content="noindex">'));
  }
  const adresa = HLAVNI + "/clanky/" + c.slug;
  const popis = c.perex || String(c.obsah).replace(/[#*!\[\]()]/g, "").replace(/\s+/g, " ").slice(0, 155);
  const foto = c.foto ? (/^https?:/.test(c.foto) ? c.foto : WEB() + "/" + c.foto.replace(/^\//, "")) : WEB() + "/images/nahled/tipy.jpg";
  const firma = { "@type": "Organization", "@id": HLAVNI + "/#firma", name: "Karavany Helios", url: HLAVNI + "/", logo: { "@type": "ImageObject", url: HLAVNI + "/logo/logo-ikona.png" } };
  const data = { "@context": "https://schema.org", "@graph": [
    { "@type": "Article", headline: c.nadpis, description: popis, image: [foto], datePublished: c.datum, dateModified: String(c.upraveno || c.datum), inLanguage: "cs", mainEntityOfPage: adresa, author: firma, publisher: firma },
    { "@type": "BreadcrumbList", itemListElement: [["Úvod", "/"], ["Kam vyrazit s karavanem", "/tipy.html"], [c.nadpis, "/clanky/" + c.slug]].map(([name, u], i) => ({ "@type": "ListItem", position: i + 1, name, item: HLAVNI + u })) }
  ] };
  const html = sablona
    // „<“ se v datech zapisuje kódem, aby text článku nemohl ukončit značku script
    .replace(/__DATA__/g, () => '<script type="application/ld+json">' + JSON.stringify(data).replace(/</g, "\\u003c") + "</script>")
    .replace(/__KOTVA__/g, () => "clanky/" + c.slug + "#obsah")
    .replace(/__TITULEK__/g, () => esc(c.nadpis) + " | Karavany Helios")
    .replace(/__POPIS__/g, () => esc(popis))
    .replace(/__ADRESA__/g, () => esc(adresa))
    .replace(/__FOTO__/g, () => esc(foto))
    .replace(/__NADPIS__/g, () => esc(c.nadpis))
    .replace(/__DATUM__/g, () => '<time datetime="' + esc(c.datum) + '">' + datumCz(c.datum) + "</time>")
    .replace(/__FOTO_HTML__/g, () => c.foto ? '<img class="clanek-foto" src="' + esc(foto) + '" alt="' + esc(c.nadpis) + '">' : "")
    .replace(/__OBSAH__/g, () => (c.perex ? '<p class="clanek-perex">' + esc(c.perex) + "</p>\n" : "") + naHtml(c.obsah));
  res.setHeader("cache-control", "public, s-maxage=120, stale-while-revalidate=3600");
  res.status(200).send(html);
};
