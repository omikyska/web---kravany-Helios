// Spouští se každý den ráno (nastavení ve vercel.json, „crons“).
// 1) Pár dní před převzetím (PRIPOMENUTI_DNI, výchozí 2) pošle připomínku s informacemi k předání.
// 2) Pár dní po vrácení (RECENZE_PO_DNECH, výchozí 3) poprosí o recenzi.
// Posílá se jen rezervacím ve stavu „potvrzeno“ a každý e-mail jen jednou.
const { nastaveno, db, posliMail, dnes, sablony, env } = require("./_lib");

async function rozeslat(filtr, sablona, sloupec) {
  const r = await db("rezervace?select=*&stav=eq.potvrzeno&email=neq.&" + sloupec + "=is.null&" + filtr);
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

  // připomínka: převzetí za N dní nebo dřív (kdyby se rozesílání jeden den nespustilo), ale ne v minulosti
  const n = Math.max(0, parseInt(env("PRIPOMENUTI_DNI", "2"), 10) || 0);
  const start = await rozeslat("datum_od=lte." + dnes(n) + "&datum_od=gte." + dnes() + "&datum_do=gt." + dnes(), "start", "mail_start_odeslan");
  // prosba o recenzi: N dní po vrácení (a ještě pár dní poté, kdyby se rozesílání jeden den nespustilo)
  const p = Math.max(1, parseInt(env("RECENZE_PO_DNECH", "3"), 10) || 3);
  const po = await rozeslat("datum_do=lte." + dnes(-p) + "&datum_do=gte." + dnes(-p - 3), "po", "mail_po_odeslan");

  res.status(200).json({ ok: true, den: dnes(), odeslano: { start, po } });
};
