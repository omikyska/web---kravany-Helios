// Spouští se každý den ráno (nastavení ve vercel.json, „crons“).
// 1) Pár dní před převzetím (PRIPOMENUTI_DNI, výchozí 3) pošle zákazníkovi připomínku s informacemi k předání a majiteli přehled, co připravit.
// 2) Pár dní po vrácení (RECENZE_PO_DNECH, výchozí 3) poprosí o recenzi.
// Posílá se jen rezervacím ve stavu „potvrzeno“ a každý e-mail jen jednou.
const { nastaveno, db, posliMail, dnes, sablony, env, MAJITEL } = require("./_lib");
const { neposilat } = require("./_rozesilka");

// majiteli = přehled pro majitele; ten chodí i u rezervací, kde zákazník nemá e-mail
// zakaz = adresy, na které se neposílá (prosba o recenzi je obchodní sdělení, připomínka převzetí ne)
async function rozeslat(filtr, sablona, sloupec, majiteli, zakaz = new Set()) {
  const r = await db("rezervace?select=*&stav=eq.potvrzeno&" + (majiteli ? "" : "email=neq.&") + sloupec + "=is.null&" + filtr);
  if (!r.ok) { console.error(r.status, r.data); return 0; }
  let n = 0;
  for (const rez of r.data) {
    if (zakaz.has(String(rez.email).toLowerCase())) continue;
    const m = sablony[sablona](rez);
    if (await posliMail({ to: majiteli ? MAJITEL() : rez.email, subject: m.subject, html: m.html, replyTo: majiteli && rez.email ? rez.email : undefined })) {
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
  const n = Math.max(0, parseInt(env("PRIPOMENUTI_DNI", "3"), 10) || 0);
  const brzy = "datum_od=lte." + dnes(n) + "&datum_od=gte." + dnes() + "&datum_do=gt." + dnes();
  const start = await rozeslat(brzy, "start", "mail_start_odeslan");
  const majitel = await rozeslat(brzy, "startMajitel", "mail_majitel_odeslan", true);
  // prosba o recenzi: N dní po vrácení (a ještě pár dní poté, kdyby se rozesílání jeden den nespustilo)
  const p = Math.max(1, parseInt(env("RECENZE_PO_DNECH", "3"), 10) || 3);
  // když se seznam „neposílat“ nepodaří načíst, prosby dnes neodejdou a zkusí se to zítra
  const zakaz = await neposilat().then((x) => new Set(x.map((a) => a.email))).catch((e) => { console.error(e.message); return null; });
  const po = zakaz ? await rozeslat("datum_do=lte." + dnes(-p) + "&datum_do=gte." + dnes(-p - 3), "po", "mail_po_odeslan", false, zakaz) : 0;

  res.status(200).json({ ok: true, den: dnes(), odeslano: { start, majitel, po } });
};
