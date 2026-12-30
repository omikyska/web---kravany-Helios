// GET /sitemap.xml (přesměrováno sem ve vercel.json) – mapa webu pro vyhledávače včetně článků z administrace a fotek karavanů.
const { nastaveno, db, esc } = require("./_lib");
const { KARAVANY } = require("../js/karavany.js");

// Vyhledávače mají znát jen hlavní adresu webu, i když je web otevřený přes zkušební doménu (WEB_URL je pro odkazy v e-mailech).
const HLAVNI = "https://www.karavanyhelios.cz";
const STRANKY = [
  ["", "1.0"], ["obsazenost.html", "0.9"], ["karavany.html", "0.9"],
  ["karavany/burstner-premio-495/", "0.8"], ["karavany/dethleffs-c-trend-505/", "0.8"], ["karavany/knaus-sport-500/", "0.8"],
  ["karavany/dethleffs-camper-life-510/", "0.8"], ["karavany/eriba-touring-310/", "0.8"],
  ["cenik.html", "0.8"], ["karavan-lipno-cesky-krumlov.html", "0.8"], ["prislusenstvi.html", "0.7"], ["tipy.html", "0.6"], ["kontakt.html", "0.6"], ["podminky.html", "0.4"]
];

module.exports = async (req, res) => {
  const w = HLAVNI;
  // datum změny jen u článků, kde ho opravdu známe (vymyšlené datum vyhledávače přestanou brát vážně)
  const url = (loc, mod, pri, fotky) => `  <url><loc>${w}/${esc(loc)}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ""}<priority>${pri}</priority>${(fotky || []).map((f) => `<image:image><image:loc>${w}/images/${f}.jpg</image:loc></image:image>`).join("")}</url>`;
  const fotky = {};
  Object.values(KARAVANY).forEach((k) => { fotky[k.url] = k.fotky; });
  // česká stránka a hned po ní její anglická a německá verze (které k sobě patří, říkají odkazy hreflang v hlavičce stránek)
  const radky = STRANKY.flatMap(([p, pri]) => [url(p, "", pri, fotky[p]), url("en/" + p, "", pri), url("de/" + p, "", pri)]);
  if (nastaveno()) {
    const x = await db("clanky?select=slug,upraveno&publikovano=is.true&order=datum.desc");
    if (x.ok) x.data.forEach((c) => radky.push(url("clanky/" + c.slug, String(c.upraveno).slice(0, 10), "0.6")));
  }
  res.setHeader("content-type", "application/xml; charset=utf-8");
  res.setHeader("cache-control", "public, s-maxage=3600");
  res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${radky.join("\n")}\n</urlset>\n`);
};
