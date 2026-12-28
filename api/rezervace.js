// POST /api/rezervace – uloží rezervaci a pošle potvrzení zákazníkovi a upozornění majiteli.
// Nová rezervace (stav „poptavka“) termín neblokuje, dokud ji majitel nepotvrdí v administraci.
const { cenik, J, nastaveno, db, posliMail, dnes, sablony, MAJITEL, chybiVybaveni, brzda } = require("./_lib");
const { nastavNeposilat } = require("./_rozesilka");

const moc = brzda(6);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ chyba: "Pouze POST." });
  if (!nastaveno()) return res.status(503).json({ chyba: "Rezervace zatím nejsou propojené s databází." });

  const b = req.body || {};
  const txt = (s, max) => String(s || "").trim().slice(0, max);
  const jazyk = J.jazyk(String(b.jazyk || "cs")), P = (s, h) => J.P(s, h, jazyk);

  // ochrana proti robotům: skryté pole musí zůstat prázdné
  if (b.web) return res.status(200).json({ ok: true });

  const r = {
    karavan: txt(b.karavan, 20),
    datum_od: txt(b.od, 10),
    datum_do: txt(b.do, 10),
    jmeno: txt(b.jmeno, 120),
    telefon: txt(b.telefon, 40),
    email: txt(b.email, 160).toLowerCase(),
    poznamka: txt(b.poznamka, 2000),
    prislusenstvi: Array.isArray(b.prislusenstvi) ? b.prislusenstvi.filter((id) => cenik.CENIK.prislusenstvi.some((p) => p.id === id)) : [],
    pristaveni_km: Math.max(0, Math.min(5000, Math.round(+b.km || 0))),
    pristaveni_odvoz: !!b.odvoz && +b.km > 0,
    vecerni_prevzeti: !!b.vecer,
    jazyk
  };

  if (!cenik.CENIK.karavany[r.karavan]) return res.status(400).json({ chyba: P("Neznámý karavan.") });
  if (!ISO.test(r.datum_od) || !ISO.test(r.datum_do) || r.datum_do <= r.datum_od) return res.status(400).json({ chyba: P("Neplatný termín.") });
  if (r.datum_od < dnes()) return res.status(400).json({ chyba: P("Termín nesmí začínat v minulosti.") });
  if (cenik.pocetDni(cenik.parse(r.datum_od), cenik.parse(r.datum_do)) > 60) return res.status(400).json({ chyba: P("Na delší pronájem než 60 dní se nám prosím ozvěte telefonicky.") });
  if (!r.jmeno || !r.telefon || !/^\S+@\S+\.\S+$/.test(r.email)) return res.status(400).json({ chyba: P("Vyplňte prosím jméno, telefon a platný e-mail.") });

  // potvrzení odchází na adresu z formuláře, robot by přes něj mohl obtěžovat cizí lidi a vyčerpat denní limit e-mailů
  if (req.headers["x-forwarded-for"] && moc(req)) return res.status(429).json({ chyba: P("Poslali jste už několik rezervací po sobě. Zkuste to za chvíli, nebo zavolejte na 602 432 232.") });

  // nejvýš 3 nepotvrzené rezervace na jeden e-mail (ochrana proti zahlcení)
  const otevrene = await db("rezervace?select=id&stav=eq.poptavka&datum_do=gt." + dnes() + "&email=eq." + encodeURIComponent(r.email));
  if (otevrene.ok && otevrene.data.length >= 3) return res.status(400).json({ chyba: P("Máte u nás už několik nepotvrzených rezervací. Ozvěte se nám prosím telefonicky.") });

  // termín už drží potvrzená rezervace nebo blokace
  const drzi = await db("rezervace?select=stav,splatnost&stav=in.(ceka_zaloha,potvrzeno,blokace)&karavan=eq." + r.karavan + "&datum_od=lt." + r.datum_do + "&datum_do=gt." + r.datum_od);
  if (!drzi.ok) { console.error(drzi.status, drzi.data); return res.status(500).json({ chyba: P("Rezervaci se nepodařilo uložit.") }); }
  if (drzi.data.length) return res.status(409).json({ chyba: P("Tento termín si mezitím zarezervoval někdo jiný. Vyberte prosím jiný.") });

  // příslušenství je omezené: co je v termínu už zamluvené, nejde objednat
  const chybi = await chybiVybaveni(r.prislusenstvi, r.datum_od, r.datum_do);
  if (chybi) return res.status(409).json({ chyba: P("V tomto termínu už nemáme volné: {veci}. Odeberte je prosím z rezervace, nebo nám zavolejte.", { veci: chybi.map((c) => P(c)).join(", ") }) });

  // cenu vždy přepočítá server, ne prohlížeč
  const spocti = (j) => cenik.spocitej({ karavan: r.karavan, od: r.datum_od, do: r.datum_do, prislusenstvi: r.prislusenstvi, km: r.pristaveni_km, odvoz: r.pristaveni_odvoz, vecer: r.vecerni_prevzeti, jazyk: j });
  const v = spocti("cs");
  r.cena = v.celkem;
  r.zaloha = v.zaloha;

  const ins = await db("rezervace", { method: "POST", body: r, prefer: "return=representation" });
  if (!ins.ok) {
    console.error("Uložení rezervace selhalo", ins.status, ins.data);
    return res.status(500).json({ chyba: P("Rezervaci se nepodařilo uložit.") });
  }

  // nechce novoroční přání ani prosbu o recenzi (zákon č. 480/2004 Sb.: možnost odmítnout už při rezervaci)
  if (b.bezSdeleni === true) await nastavNeposilat([r.email], true).catch((e) => console.error("Neposílat", e));

  // e-maily: chyba při odeslání rezervaci nezruší
  const z = sablony.prijato(r, spocti(jazyk)), m = sablony.majitel(r, v);
  await Promise.all([
    posliMail({ to: r.email, subject: z.subject, html: z.html }),
    posliMail({ to: MAJITEL(), subject: m.subject, html: m.html, replyTo: r.email })
  ]).catch((e) => console.error("E-mail", e));

  res.status(200).json({ ok: true, id: ins.data && ins.data[0] && ins.data[0].id, cena: v.celkem });
};
