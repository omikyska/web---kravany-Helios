// GET /api/kontrola – spáruje platby záloh a zruší nezaplacené rezervace po lhůtě.
// Volá se každých 10 minut z databáze (Supabase, pg_cron, viz supabase/schema.sql).
// Adresa nepotřebuje heslo: dělá jen to, co by se stalo i samo, nic neprozradí a častěji než jednou za 2 minuty se nespustí.
const { nastaveno } = require("./_lib");
const { zkontrolujPlatby } = require("./_platby");

module.exports = async (req, res) => {
  res.setHeader("cache-control", "no-store");
  if (!nastaveno()) return res.status(503).json({ chyba: "Databáze není nastavená." });
  try { const v = await zkontrolujPlatby(); if (v.chyby && v.chyby.length) console.error("Kontrola plateb:", v.chyby.join(" ")); res.status(200).json({ ok: true }); }
  catch (e) { console.error("Kontrola plateb", e); res.status(500).json({ chyba: "Kontrola se nepovedla." }); }
};
