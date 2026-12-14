// Spouští se každý den ráno (nastavení ve vercel.json, „crons“).
// 1) V den převzetí pošle zákazníkovi informace k předání.
// 2) Den po vrácení se zeptá, jak se mu pobyt líbil.
// Posílá se jen rezervacím ve stavu „potvrzeno“ a každý e-mail jen jednou.
const { nastaveno, db, posliMail, dnes, sablony } = require("./_lib");

async function rozeslat(filtr, sablona, sloupec) {
  const r = await db("rezervace?select=*&stav=eq.potvrzeno&" + sloupec + "=is.null&" + filtr);
  if (!r.ok) { console.error(r.status, r.data); return 0; }
  let n = 0;
  for (const rez of r.data) {
    const m = sablony[sablona](rez);
    if (await posliMail({ to: rez.email, subject: m.subject, html: m.html })) {
      await db("rezervace?id=eq." + rez.id, { method: "PATCH", body: { [sloupec]: new Date().toISOString() } });
      n++;
    }
  }
  return n;
}

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== "Bearer " + secret) return res.status(401).json({ chyba: "Neoprávněný přístup." });
  if (!nastaveno()) return res.status(503).json({ chyba: "Databáze není nastavená." });

  // malé okno o pár dní zpátky, kdyby se rozesílání jeden den nespustilo
  const start = await rozeslat("datum_od=lte." + dnes() + "&datum_od=gte." + dnes(-1) + "&datum_do=gt." + dnes(), "start", "mail_start_odeslan");
  const po = await rozeslat("datum_do=lte." + dnes(-1) + "&datum_do=gte." + dnes(-3), "po", "mail_po_odeslan");

  res.status(200).json({ ok: true, den: dnes(), odeslano: { start, po } });
};
