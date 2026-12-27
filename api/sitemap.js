// GET /sitemap.xml (přesměrováno sem ve vercel.json) – mapa webu pro Google včetně článků z administrace.
const { nastaveno, db, dnes, WEB } = require("./_lib");

const STRANKY = [
  ["", "1.0"], ["obsazenost.html", "0.9"], ["karavany.html", "0.9"],
  ["karavany/burstner-premio-495/", "0.8"], ["karavany/dethleffs-c-trend-505/", "0.8"], ["karavany/knaus-sport-500/", "0.8"],
  ["karavany/dethleffs-camper-life-510/", "0.8"], ["karavany/eriba-touring-310/", "0.8"],
  ["cenik.html", "0.8"], ["prislusenstvi.html", "0.7"], ["tipy.html", "0.6"], ["kontakt.html", "0.6"], ["podminky.html", "0.4"]
];

module.exports = async (req, res) => {
  const w = WEB();
  const url = (loc, mod, pri) => `  <url><loc>${w}/${loc}</loc><lastmod>${mod}</lastmod><priority>${pri}</priority></url>`;
  const radky = STRANKY.map(([p, pri]) => url(p, dnes(), pri));
  if (nastaveno()) {
    const x = await db("clanky?select=slug,upraveno&publikovano=is.true&order=datum.desc");
    if (x.ok) x.data.forEach((c) => radky.push(url("clanky/" + c.slug, String(c.upraveno).slice(0, 10), "0.6")));
  }
  res.setHeader("content-type", "application/xml; charset=utf-8");
  res.setHeader("cache-control", "public, s-maxage=3600");
  res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${radky.join("\n")}\n</urlset>\n`);
};
