// /api/admin – vše, co dělá administrace webu (admin.html).
// GET  /api/admin            → veřejné nastavení pro přihlášení (adresa Supabase a veřejný klíč)
// POST /api/admin  { akce: "...", ... } s hlavičkou Authorization: Bearer <token z přihlášení>
// Pustí jen přihlášené účty, jejichž e-mail je v proměnné ADMIN_EMAILY.
const { cenik, nastaveno, db, posliMail, dnes, sablony, env, overAdmina, volneVybaveni, chybiVybaveni } = require("./_lib");

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const STAVY = ["poptavka", "potvrzeno", "zruseno", "blokace"];
const txt = (s, max) => String(s == null ? "" : s).trim().slice(0, max);
const datumNeboNull = (s) => (ISO.test(String(s || "")) ? s : null);

function chyba(res, status, text) { return res.status(status).json({ chyba: text }); }

// ---------- rezervace ----------
async function rezervaceSeznam(b) {
  const f = b.filtr || "aktualni";
  let q = "rezervace?select=*&order=datum_od.asc";
  if (f === "aktualni") q += "&datum_do=gte." + dnes() + "&stav=neq.zruseno";
  else if (f === "nove") q += "&stav=eq.poptavka&datum_do=gte." + dnes();
  else if (f === "probehle") q = "rezervace?select=*&order=datum_od.desc&datum_do=lt." + dnes() + "&stav=neq.zruseno&limit=200";
  else if (f === "obdobi" && ISO.test(b.od || "") && ISO.test(b.az || "")) q = "rezervace?select=*&order=datum_od.asc&stav=neq.zruseno&datum_od=lte." + b.az + "&datum_do=gt." + b.od + "&limit=1000";
  else if (f === "zrusene") q = "rezervace?select=*&order=datum_od.desc&stav=eq.zruseno&limit=200";
  else q = "rezervace?select=*&order=datum_od.desc&limit=500";
  return db(q);
}

function rezervaceZTela(b) {
  const r = {
    karavan: txt(b.karavan, 20),
    datum_od: txt(b.datum_od, 10),
    datum_do: txt(b.datum_do, 10),
    stav: STAVY.includes(b.stav) ? b.stav : "potvrzeno",
    jmeno: txt(b.jmeno, 120),
    telefon: txt(b.telefon, 40),
    email: txt(b.email, 160).toLowerCase(),
    poznamka: txt(b.poznamka, 2000),
    prislusenstvi: Array.isArray(b.prislusenstvi) ? b.prislusenstvi.filter((id) => cenik.CENIK.prislusenstvi.some((p) => p.id === id)) : [],
    pristaveni_km: Math.max(0, Math.min(5000, Math.round(+b.pristaveni_km || 0))),
    vecerni_prevzeti: !!b.vecerni_prevzeti
  };
  if (!cenik.CENIK.karavany[r.karavan]) return { chyba: "Vyberte karavan." };
  if (!ISO.test(r.datum_od) || !ISO.test(r.datum_do) || r.datum_do <= r.datum_od) return { chyba: "Neplatný termín: vrácení musí být až po převzetí." };
  if (r.stav === "blokace") { if (!r.jmeno) r.jmeno = "Blokace termínu"; r.telefon = r.telefon || "-"; }
  else if (!r.jmeno || !r.telefon) return { chyba: "Vyplňte jméno a telefon zákazníka." };
  if (r.email && !/^\S+@\S+\.\S+$/.test(r.email)) return { chyba: "E-mail nemá správný tvar." };
  // cena: zadaná ručně, jinak spočítaná podle ceníku
  const v = cenik.spocitej({ karavan: r.karavan, od: r.datum_od, do: r.datum_do, prislusenstvi: r.prislusenstvi, km: r.pristaveni_km, vecer: r.vecerni_prevzeti });
  r.cena = b.cena === "" || b.cena == null ? (r.stav === "blokace" ? null : v.celkem) : Math.max(0, Math.round(+b.cena || 0));
  r.zaloha = r.cena ? v.zaloha : null;
  return { r };
}

async function rezervaceUloz(b) {
  const { r, chyba: ch } = rezervaceZTela(b);
  if (ch) return { status: 400, data: { chyba: ch } };
  const idR = parseInt(b.id, 10);
  if (r.stav === "potvrzeno") {
    const chybi = await chybiVybaveni(r.prislusenstvi, r.datum_od, r.datum_do, idR);
    if (chybi) return { status: 409, data: { chyba: "Příslušenství už je v tomto termínu rozpůjčené: " + chybi.join(", ") + ". Odeberte ho z rezervace, nebo nechte rezervaci nepotvrzenou." } };
  }
  const id = parseInt(b.id, 10);
  const x = id
    ? await db("rezervace?id=eq." + id, { method: "PATCH", body: r, prefer: "return=representation" })
    : await db("rezervace", { method: "POST", body: r, prefer: "return=representation" });
  if (!x.ok) {
    if (x.data && x.data.code === "23P01") return { status: 409, data: { chyba: "V tomto termínu je karavan už obsazený jinou rezervací." } };
    console.error("rezervace", x.status, x.data);
    return { status: 500, data: { chyba: "Uložení se nepovedlo." } };
  }
  return { status: 200, data: { ok: true, rezervace: x.data && x.data[0] } };
}

async function rezervaceStav(b) {
  const id = parseInt(b.id, 10);
  if (!id || !STAVY.includes(b.stav)) return { status: 400, data: { chyba: "Chybí rezervace nebo stav." } };
  if (b.stav === "potvrzeno") {
    const p = await db("rezervace?select=datum_od,datum_do,prislusenstvi&id=eq." + id);
    const rr = p.ok && p.data[0];
    const chybi = rr && await chybiVybaveni(rr.prislusenstvi, rr.datum_od, rr.datum_do, id);
    if (chybi) return { status: 409, data: { chyba: "Nejde potvrdit: v tomto termínu už je rozpůjčené " + chybi.join(", ") + " (všechny kusy mají potvrzené jiné rezervace). Otevřete rezervaci přes „Upravit“ a příslušenství odeberte, nebo se domluvte se zákazníkem." } };
  }
  const x = await db("rezervace?id=eq." + id, { method: "PATCH", body: { stav: b.stav }, prefer: "return=representation" });
  if (!x.ok) {
    if (x.data && x.data.code === "23P01") return { status: 409, data: { chyba: "Termín už mezitím obsadila jiná rezervace, nejde ji obnovit." } };
    return { status: 500, data: { chyba: "Změna stavu se nepovedla." } };
  }
  const r = x.data && x.data[0];
  let mail = false;
  if (r && b.stav === "potvrzeno" && b.poslatMail && r.email) {
    const m = sablony.potvrzeno(r);
    mail = await posliMail({ to: r.email, subject: m.subject, html: m.html });
  }
  if (r && b.stav === "zruseno" && b.poslatMail && r.email) {
    const m = sablony.zruseno(r, txt(b.zprava, 1000));
    mail = await posliMail({ to: r.email, subject: m.subject, html: m.html });
  }
  return { status: 200, data: { ok: true, rezervace: r, mail } };
}

// ---------- akce ----------
async function akceUloz(b) {
  const a = {
    stitek: txt(b.stitek, 40) || null,
    nadpis: txt(b.nadpis, 120),
    text: txt(b.text, 600) || null,
    odkaz: txt(b.odkaz, 300) || null,
    tlacitko: txt(b.tlacitko, 40) || null,
    plati_do: datumNeboNull(b.plati_do),
    aktivni: b.aktivni !== false,
    poradi: Math.round(+b.poradi || 0)
  };
  if (!a.nadpis) return { status: 400, data: { chyba: "Akce musí mít nadpis." } };
  const id = parseInt(b.id, 10);
  const x = id
    ? await db("akce?id=eq." + id, { method: "PATCH", body: a, prefer: "return=representation" })
    : await db("akce", { method: "POST", body: a, prefer: "return=representation" });
  return x.ok ? { status: 200, data: { ok: true, akce: x.data && x.data[0] } } : { status: 500, data: { chyba: "Uložení akce se nepovedlo." } };
}

// ---------- recenze ----------
async function recenzeUloz(b) {
  const r = {
    jmeno: txt(b.jmeno, 80),
    hvezdy: Math.min(5, Math.max(1, Math.round(+b.hvezdy || 5))),
    text: txt(b.text, 1500),
    zdroj: txt(b.zdroj, 40) || null,
    datum: datumNeboNull(b.datum),
    aktivni: b.aktivni !== false,
    poradi: Math.round(+b.poradi || 0)
  };
  if (!r.jmeno || !r.text) return { status: 400, data: { chyba: "Vyplňte jméno a text recenze." } };
  const id = parseInt(b.id, 10);
  const x = id
    ? await db("recenze?id=eq." + id, { method: "PATCH", body: r, prefer: "return=representation" })
    : await db("recenze", { method: "POST", body: r, prefer: "return=representation" });
  if (!x.ok && x.status === 404) return { status: 500, data: { chyba: "V databázi chybí tabulka recenze. Spusťte v Supabase SQL z README (část Recenze)." } };
  return x.ok ? { status: 200, data: { ok: true, recenze: x.data && x.data[0] } } : { status: 500, data: { chyba: "Uložení recenze se nepovedlo." } };
}

// ---------- články ----------
async function clanekUloz(b) {
  const c = {
    slug: txt(b.slug, 80).toLowerCase(),
    nadpis: txt(b.nadpis, 160),
    perex: txt(b.perex, 400) || null,
    obsah: txt(b.obsah, 60000),
    foto: txt(b.foto, 500) || null,
    publikovano: !!b.publikovano,
    datum: datumNeboNull(b.datum) || dnes(),
    upraveno: new Date().toISOString()
  };
  if (!c.nadpis) return { status: 400, data: { chyba: "Článek musí mít nadpis." } };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug)) return { status: 400, data: { chyba: "Adresa článku smí obsahovat jen malá písmena bez diakritiky, číslice a pomlčky." } };
  const id = parseInt(b.id, 10);
  const x = id
    ? await db("clanky?id=eq." + id, { method: "PATCH", body: c, prefer: "return=representation" })
    : await db("clanky", { method: "POST", body: c, prefer: "return=representation" });
  if (!x.ok) {
    if (x.data && x.data.code === "23505") return { status: 409, data: { chyba: "Článek s touto adresou už existuje, zvolte jinou." } };
    return { status: 500, data: { chyba: "Uložení článku se nepovedlo." } };
  }
  return { status: 200, data: { ok: true, clanek: x.data && x.data[0] } };
}

// ---------- přehled (půjčování + návštěvnost) ----------
async function prehled(b) {
  const od = datumNeboNull(b.od), az = datumNeboNull(b.az);
  if (!od || !az || az < od) return { status: 400, data: { chyba: "Neplatné období." } };
  const [r, n] = await Promise.all([
    db("rezervace?select=karavan,datum_od,datum_do,cena,stav&stav=in.(poptavka,potvrzeno)&datum_od=lte." + az + "&datum_do=gt." + od + "&order=datum_od.asc&limit=5000"),
    db("rpc/navstevy_souhrn", { method: "POST", body: { od, az } })
  ]);
  if (!r.ok) return { status: 500, data: { chyba: "Načtení rezervací se nepovedlo." } };
  if (!n.ok) console.error("navstevy_souhrn", n.status, n.data);
  return { status: 200, data: { rezervace: r.data, navstevy: n.ok ? n.data : null } };
}

// ---------- Google Search Console ----------
async function hledaniGoogle(b) {
  const google = require("./_google");
  if (!google.nastaveno()) return { status: 200, data: { nastaveno: false } };
  let od = datumNeboNull(b.od), az = datumNeboNull(b.az);
  if (!od || !az || az < od) return { status: 400, data: { chyba: "Neplatné období." } };
  if (az > dnes()) az = dnes();
  if (od > az) return { status: 200, data: { nastaveno: true, dny: [], dotazy: [], stranky: [], celkem: { kliky: 0, zobrazeni: 0, pozice: 0 } } };
  try {
    const [h, v] = await Promise.all([google.hledani(od, az), b.vzhled ? google.vzhled().catch(() => null) : null]);
    return { status: 200, data: Object.assign({ nastaveno: true, vzhled: v }, h) };
  }
  catch (e) { return { status: 200, data: { nastaveno: true, chyba: e.message } }; }
}

// ---------- fotky (Supabase Storage, složka „fotky“) ----------
async function fotoNahraj(b) {
  const m = String(b.data || "").match(/^data:(image\/(jpeg|png|webp));base64,(.+)$/);
  if (!m) return { status: 400, data: { chyba: "Nahrát jde jen fotka (JPG, PNG nebo WEBP)." } };
  const bytes = Buffer.from(m[3], "base64");
  if (bytes.length > 3.5 * 1024 * 1024) return { status: 400, data: { chyba: "Fotka je moc velká." } };
  const nazev = (require("../js/clanek-format.js").slug(String(b.nazev || "foto").replace(/\.[a-z]+$/i, "")) || "foto") + "-" + Date.now().toString(36) + "." + (m[2] === "jpeg" ? "jpg" : m[2]);
  const base = env("SUPABASE_URL").replace(/\/$/, "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(base + "/storage/v1/object/fotky/clanky/" + nazev, {
    method: "POST",
    headers: { apikey: key, authorization: "Bearer " + key, "content-type": m[1], "cache-control": "31536000" },
    body: bytes
  });
  if (!r.ok) { console.error("storage", r.status, await r.text()); return { status: 500, data: { chyba: "Fotku se nepodařilo uložit." } }; }
  return { status: 200, data: { ok: true, url: base + "/storage/v1/object/public/fotky/clanky/" + nazev } };
}

module.exports = async (req, res) => {
  res.setHeader("cache-control", "no-store");
  if (req.method === "GET") {
    return res.status(200).json({
      nastaveno: nastaveno() && !!env("SUPABASE_ANON_KEY") && !!env("ADMIN_EMAILY"),
      supabaseUrl: env("SUPABASE_URL").replace(/\/$/, ""),
      anonKey: env("SUPABASE_ANON_KEY")
    });
  }
  if (req.method !== "POST") return chyba(res, 405, "Nepovolená metoda.");
  if (!nastaveno()) return chyba(res, 503, "Databáze není nastavená.");

  const admin = await overAdmina(req);
  if (!admin) return chyba(res, 401, "Nejste přihlášeni, nebo tento účet nemá přístup do administrace.");

  const b = req.body || {};
  const id = parseInt(b.id, 10);
  let out;
  switch (b.akce) {
    case "ja": out = { status: 200, data: { email: admin.email } }; break;
    case "rezervace.seznam": { const x = await rezervaceSeznam(b); out = { status: x.ok ? 200 : 500, data: x.ok ? { rezervace: x.data } : { chyba: "Načtení se nepovedlo." } }; break; }
    case "rezervace.uloz": out = await rezervaceUloz(b); break;
    case "rezervace.stav": out = await rezervaceStav(b); break;
    case "rezervace.smaz": { const x = await db("rezervace?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "akce.seznam": { const x = await db("akce?select=*&order=poradi.asc,id.asc"); out = { status: x.ok ? 200 : 500, data: { akce: x.data } }; break; }
    case "akce.uloz": out = await akceUloz(b); break;
    case "akce.smaz": { const x = await db("akce?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "clanky.seznam": { const x = await db("clanky?select=*&order=datum.desc,id.desc"); out = { status: x.ok ? 200 : 500, data: { clanky: x.data } }; break; }
    case "clanky.uloz": out = await clanekUloz(b); break;
    case "clanky.smaz": { const x = await db("clanky?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "recenze.seznam": { const x = await db("recenze?select=*&order=poradi.asc,id.asc"); out = x.ok ? { status: 200, data: { recenze: x.data } } : { status: 500, data: { chyba: x.status === 404 ? "V databázi chybí tabulka recenze. Spusťte v Supabase SQL z README (část Recenze)." : "Načtení recenzí se nepovedlo." } }; break; }
    case "recenze.uloz": out = await recenzeUloz(b); break;
    case "recenze.smaz": { const x = await db("recenze?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "foto.nahraj": out = await fotoNahraj(b); break;
    case "prehled": out = await prehled(b); break;
    case "hledani": out = await hledaniGoogle(b); break;
    case "vybaveni.volne": { const od = datumNeboNull(b.od), az = datumNeboNull(b.az); if (!od || !az || az <= od) { out = { status: 400, data: { chyba: "Neplatný termín." } }; break; } const v = await volneVybaveni(od, az, b.bez); out = v ? { status: 200, data: { volne: v } } : { status: 500, data: { chyba: "Nepodařilo se načíst." } }; break; }
    default: out = { status: 400, data: { chyba: "Neznámá akce." } };
  }
  res.status(out.status).json(out.data);
};
