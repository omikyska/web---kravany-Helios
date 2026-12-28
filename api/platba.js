// /api/platba – platební stránka zálohy (platba.html). Rezervaci pozná jen podle tajného kódu z e-mailu.
// GET  ?kod=…            → údaje k platbě (bez osobních údajů)
// GET  ?qr=…             → obrázek QR platby
// POST { kod }           → založí platbu na bráně a vrátí její adresu
// POST ?comgate=1        → zpráva od brány Comgate, že se platba změnila (stav se vždy ověří dotazem na bránu)
const { cenik, J, nastaveno, db } = require("./_lib");
const P = require("./_platby");

const KOD = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
async function najdi(kod) {
  if (!KOD.test(String(kod || ""))) return null;
  const x = await db("rezervace?select=*&kod=eq." + kod);
  if (!x.ok) throw new Error("databáze " + x.status);
  return x.data[0] || null;
}

module.exports = async (req, res) => {
  res.setHeader("cache-control", "no-store");
  if (!nastaveno()) return res.status(503).json({ chyba: "Databáze není nastavená." });
  const q = req.query || {}, b = req.body || {}, j = J.jazyk(String((req.method === "POST" ? b.jazyk : q.jazyk) || "cs"));
  try {
    if (req.method === "POST" && q.comgate) {
      const x = await db("platby?select=*&zdroj=eq.karta&externi_id=eq." + encodeURIComponent(String(b.transId || "")));
      if (!x.ok) throw new Error("databáze " + x.status);
      const p = x.data[0];
      if (p && p.stav === "zalozena" && (await P.overKartu(p)).stav === "zaplacena") {
        const r = await db("rezervace?select=*&id=eq." + p.rezervace_id);
        if (r.ok && r.data[0] && r.data[0].stav === "ceka_zaloha") await P.vyhodnot(r.data[0]);
      }
      return res.status(200).send("code=0&message=OK");
    }

    let r = await najdi(req.method === "POST" ? b.kod : q.qr || q.kod);
    if (!r) return res.status(404).json({ chyba: J.P("Rezervaci jsme nenašli. Zkontrolujte odkaz z e-mailu, nebo nám zavolejte.", null, j) });

    if (req.method === "POST") {
      if (r.stav !== "ceka_zaloha") return res.status(409).json({ chyba: J.P("U této rezervace už záloha zaplatit nejde.", null, j) });
      if (!P.kartaNastavena()) return res.status(503).json({ chyba: J.P("Platba kartou teď není dostupná. Zaplaťte prosím převodem.", null, j) });
      const v = await P.zaplatKartou(r, "https://" + req.headers.host);
      return res.status(200).json(v);
    }
    if (q.qr) {
      const obrazek = r.stav === "ceka_zaloha" && (await P.qr(r));
      if (!obrazek) return res.status(404).end();
      res.setHeader("content-type", "image/png");
      return res.status(200).send(obrazek);
    }
    // návrat z brány: rovnou ověřit, ať zákazník nečeká na pravidelnou kontrolu
    if (q.zpet && r.stav === "ceka_zaloha" && P.kartaNastavena()) {
      for (const p of await P.otevreneKarty([r.id])) await P.overKartu(p).catch((e) => console.error(e.message));
      await P.vyhodnot(r); r = await najdi(q.kod);
    }
    const k = cenik.CENIK.karavany[r.karavan], ceka = r.stav === "ceka_zaloha", u = P.udaje(r, "");
    res.status(200).json({
      stav: r.stav, nezaplaceno: r.zruseno_proc === "nezaplaceno", karavan: k ? k.nazev : r.karavan, od: r.datum_od, do: r.datum_do, castka: r.zaloha,
      ...(ceka ? { lhuta: r.splatnost, vs: u.vs, ucet: u.ucet, karta: u.karta } : {})
    });
  } catch (e) {
    console.error("platba", e);
    res.status(500).json({ chyba: J.P("Něco se nepovedlo. Zkuste to prosím za chvíli, nebo nám zavolejte.", null, j) });
  }
};
