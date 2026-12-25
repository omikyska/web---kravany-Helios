// Zálohy: platební údaje, QR kód, párování plateb a rušení nezaplacených rezervací.
// Nastavení ve Vercelu (Settings → Environment Variables):
//   BANKA_UCET       číslo účtu pro převod, např. 123456789/2010 (nebo IBAN)
//   FIO_TOKEN        token z internetového bankovnictví Fio, oprávnění „Pouze monitorovat účet“ (párování převodů)
//   BANKA_EMAIL      párování převodů z e-mailů České spořitelny (viz _banka_email.js), když není FIO_TOKEN
//   COMGATE_ID       Merchant ID z klientského portálu Comgate (platba kartou)
//   COMGATE_SECRET   Secret z klientského portálu Comgate
//   COMGATE_TEST     "1" = platby na bráně jsou jen zkušební
const QRCode = require("qrcode");
const { cenik, db, posliMail, dnes, den, sablony, MAJITEL, env } = require("./_lib");
const BE = require("./_banka_email");

const DNI_NA_ZALOHU = 2;
const COMGATE = "https://payments.comgate.cz/v2.0/";

// ---------- platební údaje ----------
const mod97 = (s) => s.split("").reduce((z, c) => (z * 10 + +c) % 97, 0);
const kontrolniSoucet = (s) => s.padStart(10, "0").split("").reduce((z, c, i) => z + +c * [6, 3, 7, 9, 10, 5, 8, 4, 2, 1][i], 0) % 11 === 0;

// Číslo účtu z nastavení. Překlep pozná podle kontrolního součtu, aby peníze nešly jinam.
function ucet() {
  const x = env("BANKA_UCET").replace(/\s/g, "").toUpperCase();
  let m = x.match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
  const iban = x.match(/^CZ\d{2}(\d{4})(\d{6})(\d{10})$/);
  if (iban) {
    if (mod97(x.slice(4) + "1235" + x.slice(2, 4)) !== 1) return null;
    m = [null, iban[2].replace(/^0+/, ""), iban[3].replace(/^0+/, ""), iban[1]];
  }
  if (!m || !kontrolniSoucet(m[1] || "") || !kontrolniSoucet(m[2])) return null;
  const bban = m[3] + (m[1] || "").padStart(6, "0") + m[2].padStart(10, "0");
  const kontrola = String(98 - mod97(bban + "123500")).padStart(2, "0");
  return { cislo: (m[1] ? m[1] + "-" : "") + m[2] + "/" + m[3], iban: "CZ" + kontrola + bban };
}
const kartaNastavena = () => !!(env("COMGATE_ID") && env("COMGATE_SECRET"));
const lzePlatit = () => !!ucet() || kartaNastavena();

// Variabilní symbol se odvozuje z čísla rezervace, takže platbu jde vždy přiřadit.
const vs = (r) => String(77000000 + Number(r.id));

// Do kdy zaplatit: 2 dny od potvrzení, nejpozději den před převzetím.
function splatnost(datum_od) {
  const p = datum_od.split("-").map(Number);
  const predem = new Date(Date.UTC(p[0], p[1] - 1, p[2] - 1)).toISOString().slice(0, 10);
  const lhuta = dnes(DNI_NA_ZALOHU);
  return predem >= lhuta ? lhuta : predem > dnes() ? predem : dnes();
}

// První pracovní den po zadaném datu (RRRR-MM-DD). O víkendech a svátcích běžné převody mezi bankami nechodí.
const SVATKY = ["01-01", "05-01", "05-08", "07-05", "07-06", "09-28", "10-28", "11-17", "12-24", "12-25", "12-26"];
function velikonocniNedele(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
function pracovniDenPo(iso) {
  let t = Date.parse(iso + "T00:00:00Z");
  for (;;) {
    t += 864e5;
    const d = new Date(t), odVelikonoc = (t - velikonocniNedele(d.getUTCFullYear())) / 864e5;
    if (d.getUTCDay() % 6 && !SVATKY.includes(d.toISOString().slice(5, 10)) && odVelikonoc !== -2 && odVelikonoc !== 1) return d.toISOString().slice(0, 10);
  }
}

function udaje(r, web) {
  return { castka: r.zaloha, vs: vs(r), ucet: ucet(), karta: kartaNastavena(), lhuta: r.splatnost, odkaz: web + "/platba.html?kod=" + r.kod };
}

function qr(r) {
  const u = ucet();
  if (!u) return Promise.resolve(null);
  // formát „QR Platba“, který umí načíst všechny české bankovní aplikace
  // PT:IP = okamžitá platba; banka, která ji neumí, pošle běžný převod
  const spayd = "SPD*1.0*ACC:" + u.iban + "*AM:" + Number(r.zaloha).toFixed(2) + "*CC:CZK*PT:IP*X-VS:" + vs(r) + "*MSG:ZALOHA KARAVAN " + r.datum_od;
  return QRCode.toBuffer(spayd, { width: 320, margin: 2, errorCorrectionLevel: "M" });
}

// ---------- potvrzení rezervace: pošle zákazníkovi údaje k záloze ----------
// Pole, která se uloží při potvrzení (stav „čeká na zálohu“).
function poleZalohy(r) {
  return { stav: "ceka_zaloha", zaloha: cenik.zaloha(r.cena), potvrzeno_v: new Date().toISOString(), splatnost: splatnost(r.datum_od), mail_po_lhute: null, zruseno_proc: null, zaplaceno_v: null, zaplaceno_jak: null };
}
async function posliZalohu(r, web) {
  if (!r.email) return false;
  const obrazek = await qr(r);
  const m = sablony.zaloha(r, udaje(r, web), !!obrazek);
  return posliMail({
    to: r.email, subject: m.subject, html: m.html,
    prilohy: obrazek ? [{ filename: "qr-platba.png", content: obrazek.toString("base64"), content_id: "qr-platba" }] : undefined
  });
}

async function napisMajiteli(nadpis, text, r) {
  const m = sablony.zpravaMajiteli(nadpis, text, r);
  return posliMail({ to: MAJITEL(), subject: m.subject, html: m.html, replyTo: r.email || undefined });
}

// ---------- záloha zaplacená ----------
// Stav se mění podmíněně, takže i když přijde stejná zpráva dvakrát, e-mail odejde jen jednou.
async function oznacZaplaceno(id, jak, { mail = true } = {}) {
  const x = await db("rezervace?id=eq." + id + "&stav=in.(ceka_zaloha,poptavka)", {
    method: "PATCH", prefer: "return=representation",
    body: { stav: "potvrzeno", zaplaceno_v: new Date().toISOString(), zaplaceno_jak: jak }
  });
  if (!x.ok) return { chyba: x };
  const r = x.data && x.data[0];
  if (!r) return { r: null };
  await zrusKarty(id).catch((e) => console.error(e.message)); // ať nejde zaplatit podruhé kartou
  let odeslano = false;
  if (mail && r.email) {
    const m = sablony.potvrzeno(r);
    odeslano = await posliMail({ to: r.email, subject: m.subject, html: m.html });
  }
  if (jak !== "rucne") await napisMajiteli("Záloha je zaplacená", "Záloha " + cenik.kc(r.zaloha) + " přišla " + (jak === "karta" ? "přes platební bránu" : "převodem na účet") + ". Rezervace platí a zákazník dostal potvrzení.", r);
  return { r, mail: odeslano };
}

async function uhrazeno(ids) {
  const soucty = {};
  if (!ids.length) return soucty;
  const x = await db("platby?select=rezervace_id,castka,zdroj&stav=eq.zaplacena&rezervace_id=in.(" + ids.join(",") + ")");
  if (!x.ok) throw new Error("Platby se nepodařilo načíst.");
  x.data.forEach((p) => { const s = (soucty[p.rezervace_id] = soucty[p.rezervace_id] || { castka: 0, jak: p.zdroj }); s.castka += p.castka; s.jak = p.zdroj; });
  return soucty;
}

// ---------- vrácení zálohy ----------
// Kolik peněz od zákazníka má majitel u rezervace, která neplatí (zrušená, nebo obnovená a zatím nepotvrzená).
// Ručně označená záloha nemá záznam v platbách, bere se proto z rezervace.
async function kVraceni(seznam) {
  const l = seznam.filter((r) => r.stav === "zruseno" || r.stav === "poptavka"), soucty = await uhrazeno(l.map((r) => r.id)), v = {};
  l.forEach((r) => { v[r.id] = Math.max((soucty[r.id] || { castka: 0 }).castka, r.zaplaceno_v ? r.zaloha || 0 : 0); });
  return v;
}
// Majitel peníze vrátil (web sám nic neposílá). Vrácené platby se už nikdy nepočítají jako záloha.
// castka = kolik měl majitel na obrazovce; když se liší, mezitím přišla další platba a nic se neoznačí.
async function oznacVraceno(id, castka) {
  const x = await db("rezervace?select=*&id=eq." + id), r = x.ok && x.data[0];
  if (!x.ok) throw new Error("Rezervaci se nepodařilo načíst.");
  const mam = r ? (await kVraceni([r]))[r.id] : 0;
  if (!mam) return { chyba: "U téhle rezervace není co vracet. Načtěte stránku znovu." };
  if (mam !== castka) return { chyba: "Částka se mezitím změnila na " + cenik.kc(mam) + ", nejspíš přišla další platba. Načtěte stránku znovu." };
  const p = await db("platby?stav=eq.zaplacena&rezervace_id=eq." + id, { method: "PATCH", body: { stav: "vracena" } });
  const y = p.ok && await db("rezervace?id=eq." + id + "&stav=in.(zruseno,poptavka)", { method: "PATCH", body: { zaplaceno_v: null, zaplaceno_jak: null, vraceno_v: new Date().toISOString(), vraceno_kc: mam }, prefer: "return=representation" });
  if (!y || !y.ok || !y.data.length) throw new Error("Vrácení zálohy se nepodařilo uložit.");
  return { r: y.data[0] };
}

// ---------- platební brána Comgate ----------
async function comgate(cesta, method = "GET", body) {
  const r = await fetch(COMGATE + cesta, {
    method,
    headers: { authorization: "Basic " + Buffer.from(env("COMGATE_ID") + ":" + env("COMGATE_SECRET")).toString("base64"), "content-type": "application/json", accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => null);
  if (!j || Number(j.code) !== 0) throw new Error("Comgate " + r.status + ": " + (j ? j.code + " " + j.message : "bez odpovědi"));
  return j;
}

// Zeptá se brány, jak platba dopadla (nikdy se nevěří jen zprávě z prohlížeče).
async function overKartu(p) {
  const j = await comgate("payment/transId/" + encodeURIComponent(p.externi_id) + ".json");
  const zkusebni = String(j.test) === "true";
  if (j.status === "PAID" && Number(j.price) === p.castka * 100 && j.curr === "CZK" && zkusebni === (env("COMGATE_TEST") === "1")) {
    const x = await db("platby?id=eq." + p.id + "&stav=eq.zalozena", { method: "PATCH", body: { stav: "zaplacena" }, prefer: "return=representation" });
    if (!x.ok) throw new Error("Platbu se nepodařilo uložit.");
    return { stav: "zaplacena", nova: x.data.length > 0 };
  }
  if (j.status === "CANCELLED") { await db("platby?id=eq." + p.id, { method: "PATCH", body: { stav: "zrusena" } }); return { stav: "zrusena" }; }
  return { stav: "zalozena" };
}

const otevreneKarty = async (ids) => {
  if (!ids.length) return [];
  const x = await db("platby?select=*&zdroj=eq.karta&stav=eq.zalozena&rezervace_id=in.(" + ids.join(",") + ")");
  if (!x.ok) throw new Error("Platby se nepodařilo načíst.");
  return x.data;
};

// Vrátí adresu platební brány pro zákazníka. Rozdělanou platbu použije znovu.
async function zaplatKartou(r, web) {
  for (const p of await otevreneKarty([r.id])) {
    const v = await overKartu(p);
    if (v.stav === "zaplacena") { await vyhodnot(r); return { zaplaceno: true }; }
    if (v.stav === "zalozena" && p.castka === r.zaloha) return { url: p.url };
  }
  const zpet = web + "/platba.html?kod=" + r.kod + "&zpet=1";
  const j = await comgate("payment.json", "POST", {
    test: env("COMGATE_TEST") === "1", country: "CZ", curr: "CZK", price: r.zaloha * 100, label: "Zaloha karavan", refId: vs(r), method: "ALL",
    email: r.email || MAJITEL(), fullName: r.jmeno, lang: "cs", category: "OTHER", expirationTime: "1d",
    url_paid: zpet, url_cancelled: zpet, url_pending: zpet
  });
  const x = await db("platby", { method: "POST", body: { rezervace_id: r.id, zdroj: "karta", externi_id: j.transId, castka: r.zaloha, stav: "zalozena", url: j.redirect } });
  if (!x.ok) throw new Error("Platbu se nepodařilo uložit.");
  return { url: j.redirect };
}

// Zruší rozdělané platby kartou, aby nešlo zaplatit zrušenou rezervaci. false = některou zrušit nejde.
async function zrusKarty(id) {
  if (!kartaNastavena()) return true;
  let ok = true;
  for (const p of await otevreneKarty([id])) {
    try { await comgate("payment/transId/" + encodeURIComponent(p.externi_id) + ".json", "DELETE"); await db("platby?id=eq." + p.id, { method: "PATCH", body: { stav: "zrusena" } }); }
    catch (e) { console.error("Zrušení platby", e.message); ok = false; }
  }
  return ok;
}

// Když je zaplaceno dost, rezervaci potvrdí.
async function vyhodnot(r) {
  const s = (await uhrazeno([r.id]))[r.id];
  return s && s.castka >= r.zaloha ? oznacZaplaceno(r.id, s.jak) : null;
}

// ---------- převody na účet (Fio) ----------
async function pohybyFio(od, doo) {
  const r = await fetch("https://fioapi.fio.cz/v1/rest/periods/" + env("FIO_TOKEN") + "/" + od + "/" + doo + "/transactions.json");
  if (!r.ok) throw new Error("Banka vrátila chybu " + r.status + (r.status === 409 ? " (dotaz moc brzy po předchozím)" : r.status === 500 ? " (neplatný nebo prošlý token)" : ""));
  const j = await r.json();
  const pohyby = (j.accountStatement && j.accountStatement.transactionList && j.accountStatement.transactionList.transaction) || [];
  const h = (p, n) => { const c = p["column" + n]; return c && c.value != null ? String(c.value).trim() : ""; };
  return pohyby.map((p) => {
    const vzkaz = [h(p, 16), h(p, 25), h(p, 7)].join(" ").match(/\b77\d{6}\b/);
    return { id: h(p, 22), castka: Number(h(p, 1)), mena: h(p, 14), vs: h(p, 5).replace(/^0+/, "") || (vzkaz ? vzkaz[0] : "") };
  }).filter((p) => p.id && p.castka > 0 && p.mena === "CZK");
}

// ---------- převody na účet (e-maily České spořitelny) ----------
// Vrátí true, když se e-maily podařilo načíst a už někdy prokazatelně fungovaly.
async function zpracujEmaily(podleVs, nove) {
  const e = await BE.nove((ucet() || {}).cislo);
  for (const z of e.zpravy) {
    const r = podleVs[z.vs]; if (!r || !z.prichozi) continue;
    const jiste = z.overen && z.nasUcet && z.castka > 0;
    if (jiste && BE.VZOR_OVEREN) {
      const x = await db("platby?on_conflict=zdroj,externi_id", { method: "POST", prefer: "resolution=ignore-duplicates,return=representation", body: { rezervace_id: r.id, zdroj: "banka", externi_id: z.klic, castka: Math.floor(z.castka), stav: "zaplacena" } });
      if (!x.ok) throw new Error("Platbu z e-mailu se nepodařilo uložit.");
      if (x.data.length) nove.push({ r, castka: z.castka });
    } else if (r.stav === "ceka_zaloha") {
      await napisMajiteli("Nejspíš přišla záloha", "Přišel e-mail o platbě s variabilním symbolem této rezervace" + (z.castka > 0 ? " (" + cenik.kc(z.castka) + ", záloha je " + cenik.kc(r.zaloha) + ")" : "") + ". " +
        (z.overen ? "" : "Nepodařilo se ale ověřit, že ho poslala banka. ") + (z.nasUcet ? "" : "Číslo účtu v e-mailu navíc nesouhlasí s účtem v nastavení webu. ") + "Podívejte se na účet, a když tam peníze jsou, klikněte v administraci na „Záloha zaplacena“.", r);
    }
  }
  await e.hotovo();
  return e.funguje;
}

const hodina = () => +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", hour: "2-digit", hour12: false }).format(new Date());

// Pravidelná kontrola (každých 10 minut): stáhne platby, zaplacené rezervace potvrdí, nezaplacené po lhůtě zruší.
// Nic nezruší, když se nepodařilo ověřit účet nebo bránu. V tom případě jen napíše majiteli.
async function zkontrolujPlatby() {
  const ted = new Date();
  const zamek = await db("kontrola?klic=eq.platby&spusteno=lt." + new Date(ted - 120000).toISOString(), { method: "PATCH", body: { spusteno: ted.toISOString() }, prefer: "return=representation" });
  if (!zamek.ok) throw new Error("Kontrola plateb: databáze " + zamek.status);
  if (!zamek.data.length) return { preskoceno: true };

  const [c, z] = await Promise.all([
    db("rezervace?select=*&stav=eq.ceka_zaloha"),
    // i zrušené, zaplacené a obnovené: zákazník od nich má platební údaje a může poslat peníze pozdě nebo podruhé
    db("rezervace?select=*&stav=in.(zruseno,potvrzeno,poptavka)&order=potvrzeno_v.desc&potvrzeno_v=gte." + new Date(ted - 365 * 864e5).toISOString())
  ]);
  if (!c.ok || !z.ok) throw new Error("Kontrola plateb: rezervace se nepodařilo načíst.");
  const sledovane = c.data.concat(z.data), podleVs = {}, podleId = {};
  sledovane.forEach((r) => { podleVs[vs(r)] = r; podleId[r.id] = r; });
  const chyby = [], nove = [];

  // převody
  let bankaOk = !ucet() && !env("FIO_TOKEN");
  if (env("FIO_TOKEN") && sledovane.length) {
    try {
      for (const p of await pohybyFio(dnes(-20), dnes())) {
        const r = podleVs[p.vs]; if (!r) continue;
        const x = await db("platby?on_conflict=zdroj,externi_id", { method: "POST", prefer: "resolution=ignore-duplicates,return=representation", body: { rezervace_id: r.id, zdroj: "banka", externi_id: p.id, castka: Math.floor(p.castka), stav: "zaplacena" } });
        if (!x.ok) throw new Error("Platbu z banky se nepodařilo uložit.");
        if (x.data.length) nove.push({ r, castka: p.castka });
      }
      bankaOk = true;
    } catch (e) { chyby.push(e.message); }
  }
  // převody z e-mailů České spořitelny
  const zEmailu = !env("FIO_TOKEN") && BE.nastaveno();
  if (zEmailu) {
    try { bankaOk = (await zpracujEmaily(podleVs, nove)) && BE.VZOR_OVEREN; }
    catch (e) { bankaOk = false; chyby.push(e.message); }
  }
  // karty
  let kartyOk = true;
  if (kartaNastavena()) {
    for (const p of await otevreneKarty(sledovane.map((r) => r.id))) {
      try { const v = await overKartu(p); if (v.nova) nove.push({ r: podleId[p.rezervace_id], castka: p.castka }); }
      catch (e) { kartyOk = false; chyby.push(e.message); }
    }
  }

  const soucty = await uhrazeno([...new Set(c.data.concat(nove.map((n) => n.r)).map((r) => r.id))]);
  let potvrzeno = 0, zruseno = 0;
  for (const r of c.data) {
    const s = soucty[r.id];
    if (s && s.castka >= r.zaloha) { if ((await oznacZaplaceno(r.id, s.jak)).r) potvrzeno++; continue; }
    const muzeRusit = lzePlatit() && bankaOk && kartyOk && !s;
    if (hodina() < 10) continue;
    const blizko = r.datum_od <= dnes(1);
    // Převod odeslaný poslední den lhůty může dorazit až další pracovní den, proto se rozhoduje až ráno po něm.
    const docekano = dnes() > pracovniDenPo(r.splatnost);
    if (muzeRusit && blizko) {
      // Převzetí je nejpozději zítra: takovou rezervaci web sám neruší, majitel musí rozhodnout hned.
      if (r.splatnost <= dnes() && !r.mail_po_lhute && await napisMajiteli("Záloha nepřišla", "Záloha " + cenik.kc(r.zaloha) + " (variabilní symbol " + vs(r) + ") zatím nedorazila a převzetí se blíží. Web rezervaci sám nezruší, rozhodnutí je na vás. Podívejte se prosím na účet, a když tam záloha je, klikněte v administraci na „Záloha zaplacena“.", r))
        await db("rezervace?id=eq." + r.id, { method: "PATCH", body: { mail_po_lhute: ted.toISOString() } });
      continue;
    }
    if (!docekano && !(blizko && r.splatnost < dnes())) continue;
    if (muzeRusit) {
      if (!(await zrusKarty(r.id))) continue;
      const x = await db("rezervace?id=eq." + r.id + "&stav=eq.ceka_zaloha", { method: "PATCH", body: { stav: "zruseno", zruseno_proc: "nezaplaceno" }, prefer: "return=representation" });
      if (!x.ok || !x.data.length) continue;
      zruseno++;
      if (r.email) { const m = sablony.nezaplaceno(r); await posliMail({ to: r.email, subject: m.subject, html: m.html }); }
      await napisMajiteli("Nezaplacená rezervace se zrušila", "Záloha nepřišla do " + den(r.splatnost) + " a termín je na webu znovu volný. Zákazníkovi jsme to napsali. Kdyby peníze (variabilní symbol " + vs(r) + ") na účtu přece jen byly, klikněte v administraci v Seznam → Zrušené na „Obnovit“ a potom na „Záloha zaplacena“.", r);
    } else if (!r.mail_po_lhute) {
      await db("rezervace?id=eq." + r.id, { method: "PATCH", body: { mail_po_lhute: ted.toISOString() } });
      await napisMajiteli("Zkontrolujte zálohu", s
        ? "Přišlo jen " + cenik.kc(s.castka) + " z " + cenik.kc(r.zaloha) + " a lhůta skončila. Rezervaci jsme nezrušili, rozhodněte v administraci."
        : "Lhůta pro zálohu skončila " + den(r.splatnost) + ". Web nemůže sám ověřit, jestli peníze přišly, proto rezervaci nezrušil. Podívejte se na účet a v administraci klikněte na „Záloha zaplacena“ nebo „Zrušit“.", r);
    }
  }
  // platby, které nestačí, přišly pozdě nebo jsou navíc (na jednu rezervaci jen jedna zpráva)
  const prislo = {};
  nove.forEach((n) => { (prislo[n.r.id] = prislo[n.r.id] || { r: n.r, castka: 0 }).castka += n.castka; });
  for (const { r, castka } of Object.values(prislo)) {
    const celkem = (soucty[r.id] || { castka: 0 }).castka, kolik = "Dorazilo " + cenik.kc(castka);
    if (r.stav === "zruseno") await napisMajiteli("Přišla platba ke zrušené rezervaci", kolik + ", rezervace je ale už zrušená. Když je termín volný a zákazník o něj stojí, klikněte v administraci na „Obnovit“ a potom na „Záloha zaplacena“. Jinak peníze vraťte a u rezervace klikněte na „Záloha vrácena“. Zákazníkovi se prosím ozvěte, web mu nic neposlal.", r);
    else if (r.stav === "poptavka") await napisMajiteli("Přišla platba k nepotvrzené rezervaci", kolik + ", rezervace ale není potvrzená. Když termín platí, klikněte v administraci na „Záloha zaplacena“. Jinak rezervaci zrušte a peníze vraťte.", r);
    else if (celkem > r.zaloha) await napisMajiteli("Přišlo víc, než je záloha", kolik + ", celkem už na rezervaci přišlo " + cenik.kc(celkem) + ", záloha je ale jen " + cenik.kc(r.zaloha) + ". Zákazník možná zaplatil dvakrát, nebo rovnou poslal i doplatek. Domluvte se s ním a případný přeplatek vraťte.", r);
    else if (r.stav === "ceka_zaloha" && celkem < r.zaloha) await napisMajiteli("Přišla jen část zálohy", kolik + ", záloha je " + cenik.kc(r.zaloha) + ". Rezervace dál čeká na doplacení.", r);
  }
  await db("kontrola?klic=eq.platby", { method: "PATCH", body: Object.assign({ chyba: chyby.join(" ") || null }, chyby.length ? {} : { posledni_ok: new Date().toISOString() }) });
  return { potvrzeno, zruseno, chyby };
}

module.exports = { ucet, kartaNastavena, lzePlatit, udaje, vs, qr, poleZalohy, posliZalohu, pracovniDenPo, oznacZaplaceno, kVraceni, oznacVraceno, zaplatKartou, zrusKarty, overKartu, otevreneKarty, vyhodnot, zkontrolujPlatby };
