// /api/admin – vše, co dělá administrace webu (admin.html).
// GET  /api/admin            → veřejné nastavení pro přihlášení (adresa Supabase a veřejný klíč)
// POST /api/admin  { akce: "...", ... } s hlavičkou Authorization: Bearer <token z přihlášení>
// Pustí jen přihlášené účty, jejichž e-mail je v proměnné ADMIN_EMAILY.
const { cenik, J, nastaveno, db, posliMail, dnes, sablony, env, overAdmina, volneVybaveni, chybiVybaveni, WEB } = require("./_lib");
const P = require("./_platby");
const BE = require("./_banka_email");
const Z = require("./_zakaznici");
const K = require("./_kempy");
const R = require("./_rozesilka");

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const STAVY = ["poptavka", "ceka_zaloha", "potvrzeno", "zruseno", "blokace"];
const txt = (s, max) => String(s == null ? "" : s).trim().slice(0, max);
const datumNeboNull = (s) => (ISO.test(String(s || "")) ? s : null);

function chyba(res, status, text) { return res.status(status).json({ chyba: text }); }

// ---------- rezervace ----------
async function rezervaceSeznam(b, jen) {
  const f = b.filtr || "aktualni";
  let q = "rezervace?select=*&order=datum_od.asc";
  if (f === "aktualni") q += "&datum_do=gte." + dnes() + "&stav=neq.zruseno";
  else if (f === "nove") q += "&stav=eq.poptavka&datum_do=gte." + dnes();
  else if (f === "zalohy") q += "&stav=eq.ceka_zaloha";
  else if (f === "probehle") q = "rezervace?select=*&order=datum_od.desc&datum_do=lt." + dnes() + "&stav=neq.zruseno&limit=200";
  else if (f === "obdobi" && ISO.test(b.od || "") && ISO.test(b.az || "")) q = "rezervace?select=*&order=datum_od.asc&stav=neq.zruseno&datum_od=lte." + b.az + "&datum_do=gt." + b.od + "&limit=1000";
  else if (f === "zrusene") q = "rezervace?select=*&order=datum_od.desc&stav=eq.zruseno&limit=200";
  else q = "rezervace?select=*&order=datum_od.desc&limit=500";
  const x = await db(q + (jen ? "&karavan=eq." + jen : ""));
  if (!x.ok) return x;
  // k_vraceni = kolik peněz od zákazníka má majitel, i když rezervace neplatí
  const v = await P.kVraceni(x.data).catch((e) => { console.error("k vrácení", e.message); return {}; });
  x.data.forEach((r) => { if (v[r.id]) r.k_vraceni = v[r.id]; });
  return oznacKolize(x);
}
// Zálohu už majitel má, takže by se o ni zákazníkovi nemělo psát znovu. Vrátí text chyby, nebo null.
async function uzZaplaceno(r) {
  const mam = (await P.kVraceni([r]))[r.id] || 0;
  return mam && mam >= (r.zaloha || 0) ? "Zálohu " + cenik.kc(mam) + " k této rezervaci už máte, zákazníkovi by odešla nová výzva k platbě. Když rezervace platí, klikněte v seznamu na „Záloha zaplacena“. Když jste peníze vrátili, klikněte nejdřív na „Záloha vrácena“." : null;
}

// Nepotvrzené rezervace neblokují termín, takže se můžou překrývat.
// kolize = termín už drží jiná rezervace, soubeh = o stejný termín má zájem i někdo další.
async function oznacKolize(x) {
  const cekaji = x.data.filter((r) => r.stav === "poptavka");
  if (!cekaji.length) return x;
  const od = cekaji.map((r) => r.datum_od).sort()[0], doo = cekaji.map((r) => r.datum_do).sort().pop();
  const y = await db("rezervace?select=id,karavan,datum_od,datum_do,stav&stav=neq.zruseno&datum_od=lt." + doo + "&datum_do=gt." + od);
  if (!y.ok) return x;
  cekaji.forEach((r) => {
    const jine = y.data.filter((o) => o.id !== r.id && o.karavan === r.karavan && o.datum_od < r.datum_do && o.datum_do > r.datum_od);
    r.kolize = jine.some((o) => o.stav !== "poptavka");
    r.soubeh = jine.filter((o) => o.stav === "poptavka").length;
  });
  return x;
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
    pristaveni_odvoz: !!b.pristaveni_odvoz && +b.pristaveni_km > 0,
    vecerni_prevzeti: !!b.vecerni_prevzeti,
    jazyk: J.jazyk(String(b.jazyk || "cs"))
  };
  if (!cenik.CENIK.karavany[r.karavan]) return { chyba: "Vyberte karavan." };
  if (!ISO.test(r.datum_od) || !ISO.test(r.datum_do) || r.datum_do <= r.datum_od) return { chyba: "Neplatný termín: vrácení musí být až po převzetí." };
  if (r.stav === "blokace") { if (!r.jmeno) r.jmeno = "Blokace termínu"; }
  else if (!r.jmeno) return { chyba: "Vyplňte jméno zákazníka." }; // telefon ani e-mail nejsou povinné
  if (r.email && !/^\S+@\S+\.\S+$/.test(r.email)) return { chyba: "E-mail nemá správný tvar." };
  // cena: zadaná ručně, jinak spočítaná podle ceníku
  const v = cenik.spocitej({ karavan: r.karavan, od: r.datum_od, do: r.datum_do, prislusenstvi: r.prislusenstvi, km: r.pristaveni_km, odvoz: r.pristaveni_odvoz, vecer: r.vecerni_prevzeti });
  r.cena = b.cena === "" || b.cena == null ? (r.stav === "blokace" ? null : v.celkem) : Math.max(0, Math.round(+b.cena || 0));
  r.zaloha = r.cena ? cenik.zaloha(r.cena) : null;
  return { r };
}

const NEJDE_PLATIT = "Zatím není nastavený účet ani platební brána, takže zákazníkovi není kam zálohu poslat. Doplňte ve Vercelu BANKA_UCET (postup je v README, část Platby). Když už záloha přišla jinak, použijte „Záloha zaplacena“.";
const OBSAZENO = "V tomto termínu už karavan drží jiná rezervace nebo blokace.";

const DRZENE = ["ceka_zaloha", "potvrzeno"];
async function rezervaceUloz(b, web, jen) {
  const { r, chyba: ch } = rezervaceZTela(b);
  if (ch) return { status: 400, data: { chyba: ch } };
  const id = parseInt(b.id, 10);
  let pred = null, puvodni = null;
  if (id) { const p = await db("rezervace?select=*&id=eq." + id); puvodni = p.ok && p.data[0]; pred = puvodni ? puvodni.stav : null; }
  // nově potvrzená rezervace: uložit lhůtu a poslat zákazníkovi údaje k záloze
  const poslat = r.stav === "ceka_zaloha" && pred !== "ceka_zaloha";
  if (poslat) {
    if (!P.lzePlatit()) return { status: 409, data: { chyba: NEJDE_PLATIT } };
    if (!r.cena) return { status: 400, data: { chyba: "Vyplňte cenu, podle ní se počítá záloha." } };
    const uz = puvodni && await uzZaplaceno(puvodni);
    if (uz) return { status: 409, data: { chyba: uz } };
    Object.assign(r, P.poleZalohy(r));
  }
  if (pred === "potvrzeno") delete r.zaloha; // už zaplacená záloha se úpravou nemění
  if (r.stav === "potvrzeno" && pred !== "potvrzeno") Object.assign(r, { zaplaceno_v: new Date().toISOString(), zaplaceno_jak: "rucne" });
  if (r.stav === "potvrzeno" || r.stav === "ceka_zaloha") {
    const chybi = await chybiVybaveni(r.prislusenstvi, r.datum_od, r.datum_do, id);
    if (chybi) return { status: 409, data: { chyba: "Příslušenství už je v tomto termínu rozpůjčené: " + chybi.join(", ") + ". Odeberte ho z rezervace, nebo nechte rezervaci nepotvrzenou." } };
  }
  if (!id && jen) r.od_externisty = true; // zapsal ji správce jednoho karavanu; úpravou se to už nemění
  const x = id
    ? await db("rezervace?id=eq." + id, { method: "PATCH", body: r, prefer: "return=representation" })
    : await db("rezervace", { method: "POST", body: r, prefer: "return=representation" });
  if (!x.ok) {
    if (x.data && x.data.code === "23P01") return { status: 409, data: { chyba: OBSAZENO } };
    console.error("rezervace", x.status, x.data);
    return { status: 500, data: { chyba: "Uložení se nepovedlo." } };
  }
  const ulozena = x.data && x.data[0];
  if (pred === "ceka_zaloha" && r.stav !== "ceka_zaloha") await P.zrusKarty(id).catch((e) => console.error(e.message));
  const mail = poslat && ulozena ? await P.posliZalohu(ulozena, web) : false;
  return { status: 200, data: { ok: true, rezervace: ulozena, poslano: poslat, mail, potvrzena: !!ulozena && DRZENE.includes(r.stav) && !DRZENE.includes(pred) } };
}

async function rezervaceStav(b, web) {
  const id = parseInt(b.id, 10);
  if (!id || !STAVY.includes(b.stav)) return { status: 400, data: { chyba: "Chybí rezervace nebo stav." } };
  const mailem = b.stav === "zruseno" && b.poslatMail, predmet = txt(b.predmet, 200), text = txt(b.text, 5000);
  if (mailem && (!predmet || !text)) return { status: 400, data: { chyba: "Vyplňte předmět i text e-mailu, nebo jeho poslání vypněte." } };
  let zmena = { stav: b.stav }, pred = null;
  if (b.stav === "poptavka") zmena.zruseno_proc = null;
  if (b.stav === "zruseno") zmena.zruseno_proc = b.duvod === "zakaznik" ? "zakaznik" : null; // zákazníkovi záloha propadá
  if (b.stav === "potvrzeno" || b.stav === "ceka_zaloha") {
    const p = await db("rezervace?select=*&id=eq." + id);
    const rr = p.ok && p.data[0];
    if (!rr) return { status: 404, data: { chyba: "Rezervace nebyla nalezena." } };
    pred = rr.stav;
    if (b.stav === "ceka_zaloha") {
      if (rr.stav === "ceka_zaloha" || rr.stav === "potvrzeno") return { status: 409, data: { chyba: "Rezervace už je potvrzená. Načtěte stránku znovu." } };
      if (!P.lzePlatit()) return { status: 409, data: { chyba: NEJDE_PLATIT } };
      if (!rr.cena) return { status: 400, data: { chyba: "Rezervace nemá cenu. Otevřete ji přes „Upravit“ a doplňte ji." } };
      const uz = await uzZaplaceno(rr);
      if (uz) return { status: 409, data: { chyba: uz } };
      zmena = P.poleZalohy(rr);
    }
    const chybi = await chybiVybaveni(rr.prislusenstvi, rr.datum_od, rr.datum_do, id);
    if (chybi) return { status: 409, data: { chyba: "Nejde potvrdit: v tomto termínu už je rozpůjčené " + chybi.join(", ") + " (všechny kusy mají potvrzené jiné rezervace). Otevřete rezervaci přes „Upravit“ a příslušenství odeberte, nebo se domluvte se zákazníkem." } };
  }
  if (b.stav === "potvrzeno") {
    const v = await P.oznacZaplaceno(id, "rucne", { mail: !!b.poslatMail });
    if (v.chyba) return v.chyba.data && v.chyba.data.code === "23P01" ? { status: 409, data: { chyba: OBSAZENO } } : { status: 500, data: { chyba: "Změna stavu se nepovedla." } };
    if (!v.r) return { status: 409, data: { chyba: "Rezervace už mezitím změnila stav. Načtěte stránku znovu." } };
    return { status: 200, data: { ok: true, rezervace: v.r, mail: v.mail, potvrzena: pred !== "ceka_zaloha" } };
  }
  const x = await db("rezervace?id=eq." + id, { method: "PATCH", body: zmena, prefer: "return=representation" });
  if (!x.ok) {
    if (x.data && x.data.code === "23P01") return { status: 409, data: { chyba: OBSAZENO } };
    return { status: 500, data: { chyba: "Změna stavu se nepovedla." } };
  }
  const r = x.data && x.data[0];
  let mail = false;
  if (r && b.stav === "ceka_zaloha") mail = await P.posliZalohu(r, web);
  if (r && b.stav === "zruseno") await P.zrusKarty(id).catch((e) => console.error(e.message));
  if (r && mailem && r.email) {
    const m = sablony.zruseno(predmet, text, r.jazyk);
    mail = await posliMail({ to: r.email, subject: m.subject, html: m.html });
  }
  const vratit = r && b.stav === "zruseno" ? (await P.kVraceni([r]).catch(() => ({})))[r.id] : 0;
  return { status: 200, data: { ok: true, rezervace: r, mail, k_vraceni: vratit || 0, potvrzena: !!r && b.stav === "ceka_zaloha" } };
}

async function zalohaVracena(b) {
  const id = parseInt(b.id, 10);
  if (!id) return { status: 400, data: { chyba: "Chybí rezervace." } };
  try { const v = await P.oznacVraceno(id, +b.castka); return v.chyba ? { status: 409, data: { chyba: v.chyba } } : { status: 200, data: { ok: true, rezervace: v.r } }; }
  catch (e) { console.error(e.message); return { status: 500, data: { chyba: "Uložení se nepovedlo. Zkuste to prosím znovu." } }; }
}

// ---------- zákazníci (každý jednou: noví z rezervací + staří nahraní z Webnode) ----------
async function zakaznici(b) {
  try {
    if (b.akce === "zakaznici.nahraj") {
      if (!Array.isArray(b.radky) || !b.radky.length) return { status: 400, data: { chyba: "V tabulce nejsou žádní zákazníci." } };
      if (b.radky.length > 5000) return { status: 400, data: { chyba: "Najednou jde nahrát nejvýš 5000 řádků. Rozdělte tabulku na víc částí." } };
      return { status: 200, data: { ok: true, ...(await Z.nahraj(b.radky)) } };
    }
    if (b.akce === "zakaznici.neposilat") {
      const emaily = (Array.isArray(b.emaily) ? b.emaily : []).map((e) => String(e).trim().toLowerCase());
      if (!emaily.length || emaily.length > 20 || !emaily.every((e) => R.PLATNY.test(e))) return { status: 400, data: { chyba: "Chybí e-mail zákazníka." } };
      await R.nastavNeposilat(emaily, !!b.ano);
      return { status: 200, data: { ok: true } };
    }
    if (b.akce === "zakaznici.smaz") {
      const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
      if (!ids.length || !ids.every((i) => /^[0-9a-f-]{36}$/i.test(i))) return { status: 400, data: { chyba: "Chybí zákazník." } };
      await Z.smaz(ids);
      return { status: 200, data: { ok: true } };
    }
    const [lide, ne] = await Promise.all([Z.seznam(), R.neposilat()]);
    return { status: 200, data: { zakaznici: lide, neposilat: ne } };
  } catch (e) { console.error(e.message); return { status: 500, data: { chyba: "Tabulka zákazníků se nepovedla načíst nebo uložit. Zkuste to prosím znovu." } }; }
}

// ---------- e-mail všem zákazníkům (PF) ----------
async function rozesilka(b) {
  const id = parseInt(b.id, 10), co = { "rozesilka.pauza": "pauza", "rozesilka.pokracuj": "bezi", "rozesilka.zrus": "zruseno" }[b.akce];
  try {
    if (b.akce === "rozesilka.stav") return { status: 200, data: await R.prehled() };
    if (co && !id) return { status: 400, data: { chyba: "Chybí rozesílka." } };
    const v = co ? await R.zmen(id, co) : b.akce === "rozesilka.start" ? await R.start(b) : await R.zkusebni(b);
    return { status: v.chyba ? 400 : 200, data: v.chyba ? v : { ok: true, ...v } };
  } catch (e) { console.error(e.message); return { status: 500, data: { chyba: "Rozesílka se nepovedla načíst nebo uložit. Zkuste to prosím znovu." } }; }
}

// Jak je nastavené placení záloh (jen ano/ne, žádné tajné údaje).
async function platbyStav() {
  const x = await db("kontrola?select=klic,posledni_ok,chyba,udaje");
  const radek = (n) => (x.ok && x.data.find((r) => r.klic === n)) || {};
  const k = radek("platby"), e = radek("email").udaje || {};
  return { status: 200, data: { ucet: !!P.ucet(), ucetSpatne: !!env("BANKA_UCET") && !P.ucet(), banka: !!env("FIO_TOKEN") || (BE.nastaveno() && BE.VZOR_OVEREN && !!e.funguje), email: BE.nastaveno() ? { posledni: e.posledni || null } : null, karta: P.kartaNastavena(), posledni: k.posledni_ok || null, chyba: k.chyba || null } };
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
    db("rezervace?select=karavan,datum_od,datum_do,cena,stav&stav=in.(ceka_zaloha,potvrzeno)&datum_od=lte." + az + "&datum_do=gt." + od + "&order=datum_od.asc&limit=5000"),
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

// ---------- Seznam Webmaster ----------
async function hledaniSeznam(b) {
  const seznam = require("./_seznam");
  if (!seznam.nastaveno()) return { status: 200, data: { nastaveno: false } };
  const od = datumNeboNull(b.od), az = datumNeboNull(b.az);
  if (!od || !az || az < od) return { status: 400, data: { chyba: "Neplatné období." } };
  try { return { status: 200, data: Object.assign({ nastaveno: true }, await seznam.stav(od, az)) }; }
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
  // správce jednoho karavanu: jen rezervace svého karavanu, nic jiného
  const jen = admin.karavan;
  if (jen) {
    if (!["ja", "rezervace.seznam", "rezervace.uloz", "rezervace.stav", "vybaveni.volne"].includes(b.akce)) return chyba(res, 403, "Tohle váš účet nemůže.");
    if (b.akce === "rezervace.uloz" && b.karavan !== jen) return chyba(res, 403, "Můžete upravovat jen rezervace svého karavanu.");
    if (id && /^rezervace\./.test(b.akce)) {
      const x = await db("rezervace?select=karavan&id=eq." + id);
      if (!x.ok) return chyba(res, 500, "Načtení se nepovedlo.");
      if (!x.data[0] || x.data[0].karavan !== jen) return chyba(res, 403, "Můžete upravovat jen rezervace svého karavanu.");
    }
  }
  const web = WEB(); // odkaz na platbu vede vždy na hlavní adresu, i když je administrace otevřená přes zkušební
  let out;
  switch (b.akce) {
    case "ja": out = { status: 200, data: { email: admin.email, karavan: jen } }; break;
    case "rezervace.seznam": { const x = await rezervaceSeznam(b, jen); out = { status: x.ok ? 200 : 500, data: x.ok ? { rezervace: x.data } : { chyba: "Načtení se nepovedlo." } }; break; }
    case "rezervace.uloz": out = await rezervaceUloz(b, web, jen); break;
    case "rezervace.stav": out = await rezervaceStav(b, web); break;
    case "rezervace.vraceno": out = await zalohaVracena(b); break;
    case "zakaznici.seznam": case "zakaznici.nahraj": case "zakaznici.smaz": case "zakaznici.neposilat": out = await zakaznici(b); break;
    case "rozesilka.stav": case "rozesilka.start": case "rozesilka.zkusebni": case "rozesilka.pauza": case "rozesilka.pokracuj": case "rozesilka.zrus": out = await rozesilka(b); break;
    case "platby.stav": out = await platbyStav(); break;
    case "rezervace.smaz": { const x = await db("rezervace?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "akce.seznam": { const x = await db("akce?select=*&order=poradi.asc,id.asc"); out = { status: x.ok ? 200 : 500, data: { akce: x.data } }; break; }
    case "akce.uloz": out = await akceUloz(b); break;
    case "akce.smaz": { const x = await db("akce?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "clanky.seznam": { const x = await db("clanky?select=*&order=datum.desc,id.desc"); out = { status: x.ok ? 200 : 500, data: { clanky: x.data } }; break; }
    case "clanky.uloz": out = await clanekUloz(b); break;
    case "clanky.smaz": { const x = await db("clanky?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "kempy.seznam": case "kempy.uloz": case "kempy.smaz": case "kempy.hledej": case "kempy.priprav": case "kempy.foto": out = await K.akce(b); break;
    case "recenze.seznam": { const x = await db("recenze?select=*&order=poradi.asc,id.asc"); out = x.ok ? { status: 200, data: { recenze: x.data } } : { status: 500, data: { chyba: x.status === 404 ? "V databázi chybí tabulka recenze. Spusťte v Supabase SQL z README (část Recenze)." : "Načtení recenzí se nepovedlo." } }; break; }
    case "recenze.uloz": out = await recenzeUloz(b); break;
    case "recenze.smaz": { const x = await db("recenze?id=eq." + id, { method: "DELETE" }); out = { status: x.ok ? 200 : 500, data: { ok: x.ok } }; break; }
    case "foto.nahraj": out = await fotoNahraj(b); break;
    case "prehled": out = await prehled(b); break;
    case "hledani": out = await hledaniGoogle(b); break;
    case "seznam": out = await hledaniSeznam(b); break;
    case "vybaveni.volne": { const od = datumNeboNull(b.od), az = datumNeboNull(b.az); if (!od || !az || az <= od) { out = { status: 400, data: { chyba: "Neplatný termín." } }; break; } const v = await volneVybaveni(od, az, b.bez); out = v ? { status: 200, data: { volne: v } } : { status: 500, data: { chyba: "Nepodařilo se načíst." } }; break; }
    default: out = { status: 400, data: { chyba: "Neznámá akce." } };
  }
  // nově potvrzená rezervace: byl u nás zákazník už někdy? (správce jednoho karavanu do tabulky nevidí)
  if (out.data && out.data.potvrzena && !jen) out.data.drive = await Z.drive(out.data.rezervace.id).catch((e) => { console.error(e.message); return null; });
  res.status(out.status).json(out.data);
};
