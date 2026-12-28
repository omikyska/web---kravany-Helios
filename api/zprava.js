// POST /api/zprava – zpráva z formuláře na stránce Kontakt. Přepošle se majiteli e-mailem, nikam se neukládá.
const { J, posliMail, sablony, MAJITEL } = require("./_lib");

// nejvýš 3 zprávy za 10 minut z jedné adresy (paměť jedné běžící funkce, stačí proti hromadnému odesílání)
const posledni = new Map();
function moc(ip) {
  const ted = Date.now(), t = (posledni.get(ip) || []).filter((x) => ted - x < 600000);
  if (t.length >= 3) return true;
  if (posledni.size > 500) posledni.clear();
  posledni.set(ip, t.concat(ted));
  return false;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ chyba: "Pouze POST." });
  const b = req.body || {}, txt = (s, max) => String(s || "").trim().slice(0, max);
  if (b.web) return res.status(200).json({ ok: true }); // skryté pole vyplní jen robot
  const z = { jmeno: txt(b.jmeno, 120).replace(/\s+/g, " "), telefon: txt(b.telefon, 40), email: txt(b.email, 160).toLowerCase(), zprava: txt(b.zprava, 4000), jazyk: J.jazyk(String(b.jazyk || "cs")) };
  if (!z.jmeno || !z.zprava || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(z.email)) return res.status(400).json({ chyba: J.P("Vyplňte prosím jméno, platný e-mail a zprávu.", null, z.jazyk) });
  if ((z.zprava.match(/https?:\/\//g) || []).length > 2) return res.status(400).json({ chyba: J.P("Zpráva obsahuje moc odkazů. Napište nám prosím přímo na karavanyhelios@seznam.cz.", null, z.jazyk) });
  if (moc(String(req.headers["x-forwarded-for"] || "").split(",")[0].trim())) return res.status(429).json({ chyba: J.P("Poslali jste už několik zpráv po sobě. Zkuste to za chvíli, nebo zavolejte na 602 432 232.", null, z.jazyk) });
  const m = sablony.dotaz(z);
  const ok = await posliMail({ to: MAJITEL(), subject: m.subject, html: m.html, replyTo: z.email }).catch((e) => { console.error("Zpráva z webu", e); return false; });
  if (!ok) return res.status(502).json({ chyba: J.P("Zprávu se nepodařilo odeslat.", null, z.jazyk) });
  res.status(200).json({ ok: true });
};
