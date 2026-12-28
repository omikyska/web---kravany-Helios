// GET /api/verejne – akční nabídky, publikované články, kempy a recenze pro web (bez osobních údajů).
const { nastaveno, db, dnes, env } = require("./_lib");

module.exports = async (req, res) => {
  if (!nastaveno()) return res.status(503).json({ chyba: "Databáze není nastavená." });
  const [a, c, r, k] = await Promise.all([
    db("akce?select=stitek,nadpis,text,odkaz,tlacitko,plati_do&aktivni=is.true&or=(plati_do.is.null,plati_do.gte." + dnes() + ")&order=poradi.asc,id.asc"),
    db("clanky?select=slug,nadpis,perex,foto,datum&publikovano=is.true&order=datum.desc,id.desc&limit=60"),
    db("recenze?select=jmeno,hvezdy,text,zdroj,datum&aktivni=is.true&order=poradi.asc,id.asc&limit=30"),
    db("kempy?select=nazev,misto,misto_en,misto_de,popis,popis_en,popis_de,web,fotky,tagy&publikovano=is.true&order=vytvoreno.asc,id.asc&limit=60")
  ]);
  if (!a.ok && !c.ok) return res.status(500).json({ chyba: "Nepodařilo se načíst data." });
  res.setHeader("cache-control", "public, s-maxage=60, stale-while-revalidate=600");
  res.status(200).json({ akce: a.ok ? a.data : null, clanky: c.ok ? c.data : null, kempy: k.ok ? k.data : null, recenze: r.ok ? r.data : null, googleRecenze: env("GOOGLE_RECENZE_URL") || null });
};
