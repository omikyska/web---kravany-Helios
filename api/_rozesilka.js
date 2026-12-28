// E-mail všem zákazníkům z tabulky (PF, přání). Každý dostane vlastní e-mail, nikdo nevidí cizí adresy.
// Neposílá se najednou: databáze volá každých 10 minut /api/kontrola a ta odešle jen pár kusů (krok()).
// Důvod: Resend zdarma pošle 100 e-mailů denně i s těmi k rezervacím a nová doména by hromadným odesláním spadla do spamu.
//   ROZESILKA_DENNE   nepovinné: kolik e-mailů denně (výchozí 80, zbytek limitu je pro rezervace; zvýšit jen s placeným Resendem)
const dns = require("dns").promises;
const { db, odesli, env, esc, MAJITEL } = require("./_lib");
const Z = require("./_zakaznici");

const DAVKA = 3, OD = 8, DO = 20; // kusů na jedno zavolání, hodiny v Česku
const denne = () => Math.max(1, parseInt(env("ROZESILKA_DENNE", "80"), 10) || 80);
const hodina = (d) => +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", hour: "2-digit", hourCycle: "h23" }).format(d);
const PLATNY = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/i;
const PRILOHY = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const MAX_PRILOHA = 3 * 1024 * 1024;
const cekej = (ms) => new Promise((ok) => setTimeout(ok, ms));
const chybaDb = (co, x) => new Error("Rozesílka, " + co + ": databáze " + x.status);

// Vypadá jako obyčejný dopis: žádná hlavička s barvami ani tlačítka, obrázek je součástí e-mailu.
function dopis({ predmet, text, priloha }) {
  const obrazek = priloha && priloha.typ.startsWith("image/");
  // I přání k svátkům bere Úřad pro ochranu osobních údajů jako obchodní sdělení (zákon č. 480/2004 Sb.), musí tak být označené.
  const konec = ["Karavany Helios, Jaroslav Mikyška, IČO 04887450, Polní 360, 370 01 Litvínovice, tel. 602 432 232",
    "Obchodní sdělení. Píšeme vám, protože jste u nás měli rezervaci karavanu. Pokud už od nás podobné e-maily nechcete, stačí odpovědět „Neposílat“."];
  const odstavce = text.trim().split(/\n\s*\n/).map((o) => `<p style="margin:0 0 16px">${esc(o.trim()).replace(/\n/g, "<br>")}</p>`).join("\n");
  return {
    subject: predmet,
    text: text.trim() + "\n\n--\n" + konec.join("\n"),
    html: `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>${esc(predmet)}</title></head><body style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#1f2d3a"><div style="max-width:600px;padding:16px">
${odstavce}
${obrazek ? `<p style="margin:0 0 16px"><img src="cid:priloha" alt="${esc(predmet)}" width="568" style="display:block;width:100%;max-width:568px;height:auto"></p>` : ""}
<p style="margin:24px 0 0;font-size:14px;color:#55636f">${konec.map(esc).join("<br>")}</p>
</div></body></html>`,
    attachments: priloha ? [{ filename: priloha.nazev, content: priloha.data, ...(obrazek ? { content_id: "priloha" } : {}) }] : undefined
  };
}

// Zkontroluje, co přišlo z administrace. Vrací { d } nebo { chyba }.
function zpracuj(b) {
  const d = { predmet: String(b.predmet || "").replace(/\s+/g, " ").trim().slice(0, 150), text: String(b.text || "").replace(/\r\n/g, "\n").trim().slice(0, 8000), priloha: null };
  if (!d.predmet) return { chyba: "Vyplňte předmět e-mailu." };
  if (!d.text) return { chyba: "Napište text e-mailu. Samotný obrázek bez textu často končí ve spamu." };
  if (b.priloha) {
    const { typ, data } = b.priloha, pripona = PRILOHY[typ];
    if (!pripona || typeof data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { chyba: "Přiložit jde jen obrázek (JPG, PNG) nebo PDF." };
    if (data.length * 0.75 > MAX_PRILOHA) return { chyba: "Příloha je moc velká, vejdou se 3 MB. Zmenšete ji prosím." };
    const jmeno = String(b.priloha.nazev || "").replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "priloha";
    d.priloha = { nazev: jmeno + "." + pripona, typ, data };
  }
  return { d };
}

const neposilat = async () => (await Z.vsechny("neposilat?select=email,duvod&order=email.asc"));
// Všechny adresy z tabulky, každá jednou. Kdo jel naposledy, je první: ty adresy nejspíš fungují a doméně dělají dobré jméno.
async function adresy() {
  const [lide, ne] = await Promise.all([Z.seznam(), neposilat()]), zakaz = new Set(ne.map((x) => x.email)), rok = new Map();
  for (const z of lide) {
    const r = Math.max(0, ...z.pujceni.map((p) => (typeof p === "string" ? Math.max(0, ...(p.match(/(?<!\d)20[0-3]\d(?!\d)/g) || []).map(Number)) : +p.od.slice(0, 4))));
    for (const e of z.emaily) if (PLATNY.test(e)) rok.set(e, Math.max(r, rok.get(e) || 0));
  }
  const vse = [...rok.keys()].sort((a, b) => rok.get(b) - rok.get(a));
  return { posilat: vse.filter((e) => !zakaz.has(e)), vynechano: vse.filter((e) => zakaz.has(e)).length };
}

async function pocty(id) {
  const n = { celkem: 0, ceka: 0, odeslano: 0, doruceno: 0, vraceno: 0, vynechano: 0 };
  for (const m of await Z.vsechny("rozesilky_maily?select=id,stav&order=id.asc&rozesilka_id=eq." + id)) {
    n.celkem++;
    if (m.stav === "ceka" || m.stav === "odesila") n.ceka++;
    else if (m.stav === "vynechano") n.vynechano++;
    else { n.odeslano++; if (m.stav === "doruceno") n.doruceno++; if (m.stav === "vraceno") n.vraceno++; }
  }
  return n;
}

async function prehled() {
  const [x, a] = await Promise.all([db("rozesilky?select=id,predmet,stav,duvod,vytvoreno,dokonceno&order=id.desc&limit=1"), adresy()]);
  if (!x.ok) throw chybaDb("přehled", x);
  const r = x.data[0];
  return { posledni: r ? { ...r, pocty: await pocty(r.id) } : null, adres: a.posilat.length, vynechano: a.vynechano, denne: denne(), od: OD, do: DO };
}

async function start(b) {
  const { d, chyba } = zpracuj(b); if (chyba) return { chyba };
  const bezi = await db("rozesilky?select=id&stav=in.(bezi,pauza)"); if (!bezi.ok) throw chybaDb("start", bezi);
  if (bezi.data.length) return { chyba: "Jeden e-mail se ještě rozesílá. Počkejte, až bude hotový, nebo ho zrušte." };
  const { posilat } = await adresy(); if (!posilat.length) return { chyba: "V tabulce není žádná e-mailová adresa." };
  // nejdřív pozastavená, ať se nezačne posílat, dokud nejsou uložené všechny adresy
  const x = await db("rozesilky", { method: "POST", body: { ...d, stav: "pauza" }, prefer: "return=representation" });
  if (!x.ok) { if (x.data && x.data.code === "23505") return { chyba: "Jeden e-mail se už rozesílá." }; throw chybaDb("start", x); }
  const id = x.data[0].id;
  try {
    const m = await db("rozesilky_maily", { method: "POST", body: posilat.map((email) => ({ rozesilka_id: id, email })), prefer: "return=minimal" }); if (!m.ok) throw chybaDb("adresy", m);
    const s = await db("rozesilky?id=eq." + id, { method: "PATCH", body: { stav: "bezi" } }); if (!s.ok) throw chybaDb("spuštění", s);
  } catch (e) { await db("rozesilky?id=eq." + id, { method: "DELETE" }); throw e; }
  return { pocet: posilat.length };
}

async function zkusebni(b) {
  const { d, chyba } = zpracuj(b); if (chyba) return { chyba };
  const email = String(b.email || "").trim().toLowerCase(); if (!PLATNY.test(email)) return { chyba: "Napište e-mail, na který má zkouška přijít." };
  const v = await odesli({ to: [email], ...dopis(d) });
  return v.ok ? {} : { chyba: v.status === 429 ? "Dnešní limit e-mailů je vyčerpaný, zkuste to zítra." : "Zkušební e-mail se nepodařilo odeslat." };
}

// stav: „pauza“, „bezi“ (pokračovat), „zruseno“. Pokračování po zastavení dovolí dalších pár vrácených e-mailů.
async function zmen(id, stav) {
  const z = { stav, duvod: null };
  if (stav === "zruseno") z.priloha = null;
  if (stav === "bezi") z.povoleno_vracenych = (await pocty(id)).vraceno + 5;
  const x = await db("rozesilky?id=eq." + id + "&stav=in.(bezi,pauza)", { method: "PATCH", body: z, prefer: "return=representation" });
  if (!x.ok) throw chybaDb("změna", x);
  return x.data.length ? {} : { chyba: "Tenhle e-mail už se nerozesílá. Načtěte stránku znovu." };
}

async function nastavNeposilat(emaily, ano, duvod = "zadost") {
  for (const email of emaily) {
    await db("neposilat?email=eq." + encodeURIComponent(email), { method: "DELETE" });
    if (ano) { const x = await db("neposilat", { method: "POST", body: { email, duvod }, prefer: "return=minimal" }); if (!x.ok) throw chybaDb("neposílat", x); }
  }
}

// Doména bez pošty (překlep, zrušená firma): e-mail by se vrátil, tak se vůbec neposílá.
const nic = (e) => e && (e.code === "ENOTFOUND" || e.code === "ENODATA");
async function domenaMaPostu(domena) {
  try { const mx = await dns.resolveMx(domena); return mx.some((m) => m.exchange); }
  catch (e) { if (!nic(e)) return true; }
  try { await dns.resolve4(domena); return true; } catch (e) { return !nic(e); }
}

// Zjistí u odeslaných, jestli dorazily. Vrácené adresy se příště vynechají.
async function dorucenky(ted) {
  const x = await db("rozesilky_maily?select=id,email,resend_id&stav=eq.odeslano&resend_id=not.is.null&odeslano_v=lt." + new Date(ted - 600000).toISOString() + "&odeslano_v=gt." + new Date(ted - 4 * 864e5).toISOString() + "&order=kontrola_v.asc.nullsfirst&limit=8");
  if (!x.ok) throw chybaDb("doručenky", x);
  for (const m of x.data) {
    const r = await fetch("https://api.resend.com/emails/" + encodeURIComponent(m.resend_id), { headers: { authorization: "Bearer " + (env("RESEND_CTENI") || env("RESEND_CTENTI") || env("RESEND_API_KEY")) } });
    if (!r.ok) { if (r.status !== 404) console.error("Rozesílka, doručenky: Resend " + r.status); if (r.status !== 404) return; }
    const u = r.ok ? (await r.json()).last_event : "", zmena = { kontrola_v: new Date(ted).toISOString() };
    if (["delivered", "opened", "clicked"].includes(u)) zmena.stav = "doruceno";
    if (["bounced", "suppressed", "failed", "complained"].includes(u)) { zmena.stav = "vraceno"; await nastavNeposilat([m.email], true, u === "complained" ? "spam" : "nedoruceno"); }
    await db("rozesilky_maily?id=eq." + m.id, { method: "PATCH", body: zmena });
  }
}

// Jedno zavolání z /api/kontrola.
async function krok(ted = Date.now()) {
  await dorucenky(ted);
  const h = hodina(new Date(ted)); if (h < OD || h >= DO) return { odeslano: 0 };
  // zámek: dvě zavolání naráz by poslala dvojnásobek
  const z = await db("rozesilky?stav=eq.bezi&zamek=lt." + new Date(ted - 240000).toISOString(), { method: "PATCH", body: { zamek: new Date(ted).toISOString() }, prefer: "return=representation" });
  if (!z.ok) throw chybaDb("zámek", z);
  const r = z.data[0]; if (!r) return { odeslano: 0 };
  const uprav = (id, body, navic = "") => db("rozesilky_maily?id=eq." + id + navic, { method: "PATCH", body, prefer: "return=representation" });

  const n = await pocty(r.id);
  if (n.vraceno >= 4 && n.vraceno > n.odeslano * 0.05 && n.vraceno > r.povoleno_vracenych) {
    await db("rozesilky?id=eq." + r.id + "&stav=eq.bezi", { method: "PATCH", body: { stav: "pauza", duvod: "Vrátilo se " + n.vraceno + " z " + n.odeslano + " odeslaných e-mailů, protože adresy nefungují. Kdyby se jich vracelo moc, mohly by přestat chodit i e-maily k rezervacím." } });
    return { odeslano: 0, pauza: true };
  }
  // nedokončené odeslání (výpadek uprostřed) se zkusí znovu; díky klíči u Resendu nepřijde dvakrát
  await db("rozesilky_maily?rozesilka_id=eq." + r.id + "&stav=eq.odesila&zkouseno_v=lt." + new Date(ted - 1800000).toISOString(), { method: "PATCH", body: { stav: "ceka" } });
  if (!n.ceka) { await db("rozesilky?id=eq." + r.id + "&stav=eq.bezi", { method: "PATCH", body: { stav: "hotovo", dokonceno: new Date(ted).toISOString(), priloha: null } }); return { odeslano: 0, hotovo: true }; }

  // limit Resendu se počítá po dnech v UTC
  const dnes = await db("rozesilky_maily?select=id&odeslano_v=gte." + new Date(ted).toISOString().slice(0, 10) + "T00:00:00Z&limit=1000"); if (!dnes.ok) throw chybaDb("limit", dnes);
  const kolik = Math.min(DAVKA, denne() - dnes.data.length); if (kolik <= 0) return { odeslano: 0, limit: true };
  const fronta = await db("rozesilky_maily?select=id,email,pokusy&stav=eq.ceka&rozesilka_id=eq." + r.id + "&order=id.asc&limit=" + (kolik + 10)); if (!fronta.ok) throw chybaDb("fronta", fronta);
  const zakaz = new Set((await neposilat()).map((x) => x.email)), d = dopis(r);
  let odeslano = 0;
  for (const m of fronta.data) {
    if (odeslano >= kolik) break;
    if (zakaz.has(m.email)) { await uprav(m.id, { stav: "vynechano" }); continue; }
    if (!(await module.exports.domenaMaPostu(m.email.split("@")[1]))) { await uprav(m.id, { stav: "vynechano" }); await nastavNeposilat([m.email], true, "nedoruceno"); continue; }
    const muj = await uprav(m.id, { stav: "odesila", zkouseno_v: new Date(ted).toISOString(), pokusy: m.pokusy + 1 }, "&stav=eq.ceka");
    if (!muj.ok || !muj.data.length) continue;
    if (odeslano) await cekej(module.exports.rozestup);
    const v = await odesli({ to: [m.email], ...d }, "rozesilka/" + r.id + "/" + m.id);
    if (v.ok) { odeslano++; await uprav(m.id, { stav: "odeslano", odeslano_v: new Date(ted).toISOString(), resend_id: v.id || null }); continue; }
    // špatná adresa se přeskočí, při limitu nebo výpadku se zbytek zkusí příště
    await uprav(m.id, { stav: v.status === 422 || m.pokusy >= 4 ? "vynechano" : "ceka" });
    if (v.status !== 422) break;
  }
  return { odeslano };
}

module.exports = { prehled, start, zkusebni, zmen, nastavNeposilat, neposilat, krok, dopis, domenaMaPostu, rozestup: 3000, PLATNY };
