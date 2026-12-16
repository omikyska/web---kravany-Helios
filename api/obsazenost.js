// GET /api/obsazenost – obsazené termíny karavanů pro kalendář na webu.
// Vrací jen data (žádné osobní údaje): { obsazeno: { burstner: [["2027-07-10", "2027-07-17"], ...] } }
// Den vrácení (druhé datum) je volný pro dalšího zákazníka.
const { nastaveno, db, dnes } = require("./_lib");

module.exports = async (req, res) => {
  if (!nastaveno()) return res.status(503).json({ chyba: "Databáze není nastavená." });
  const r = await db("rezervace?select=karavan,datum_od,datum_do,stav,prislusenstvi&stav=neq.zruseno&datum_do=gt." + dnes() + "&order=datum_od");
  if (!r.ok) { console.error(r.status, r.data); return res.status(500).json({ chyba: "Nepodařilo se načíst obsazenost." }); }
  const obsazeno = {};
  r.data.forEach((x) => (obsazeno[x.karavan] = obsazeno[x.karavan] || []).push([x.datum_od, x.datum_do]));
  // potvrzené půjčky příslušenství (počty kusů jsou omezené), opět bez osobních údajů
  const vybaveni = r.data.filter((x) => x.stav === "potvrzeno" && x.prislusenstvi && x.prislusenstvi.length).map((x) => [x.datum_od, x.datum_do, x.prislusenstvi]);
  res.setHeader("cache-control", "no-store");
  res.status(200).json({ obsazeno, vybaveni });
};
