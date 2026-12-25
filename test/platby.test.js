// Testy rezervací a záloh. Spuštění: node --test test/   (potřebuje „npm install“)
const { test, beforeEach } = require("node:test"), assert = require("node:assert/strict");
const { stav, vymaz, volej, admin } = require("./atrapa");
const cenik = require("../js/cenik.js"), P = require("../api/_platby.js"), BE = require("../api/_banka_email.js");
const { dnes } = require("../api/_lib.js");

const UCET = "2000145399/0800"; // platný testovací tvar čísla účtu
beforeEach(() => {
  vymaz();
  ["FIO_TOKEN", "COMGATE_ID", "COMGATE_SECRET", "COMGATE_TEST", "BANKA_EMAIL"].forEach((k) => delete process.env[k]); BE.VZOR_OVEREN = false;
  process.env.BANKA_UCET = UCET;
});
const fio = () => { process.env.FIO_TOKEN = "tok"; };
const brana = () => { process.env.COMGATE_ID = "1"; process.env.COMGATE_SECRET = "s"; };
const objednej = async (o = {}) => volej("rezervace", { method: "POST", body: { karavan: "knaus", od: dnes(40), do: dnes(47), jmeno: "Jan Test", telefon: "777", email: "jan@test.cz", ...o } });
const potvrzena = async (o) => { const { data } = await objednej(o); const p = await admin("rezervace.stav", { id: data.id, stav: "ceka_zaloha" }); assert.equal(p.status, 200, JSON.stringify(p.data)); stav.maily.length = 0; return rez(data.id); };
const rez = (id) => stav.tab.rezervace.find((r) => r.id === id);
const kontrola = async () => { stav.tab.kontrola[0].spusteno = "1970-01-01T00:00:00Z"; const v = await volej("kontrola"); assert.equal(v.status, 200); };
const poLhute = (r) => { rez(r.id).splatnost = dnes(-2); };
const komu = (m) => stav.maily.filter((x) => x.to[0] === m).map((x) => x.subject);

test("výše zálohy", () => {
  assert.equal(cenik.zaloha(9999), 3000); assert.equal(cenik.zaloha(10000), 3000); assert.equal(cenik.zaloha(10001), 4000); assert.equal(cenik.zaloha(2250), 2250);
});
test("číslo účtu: IBAN, předčíslí a překlep", () => {
  process.env.BANKA_UCET = "19-2000145399/0800"; // vzorový účet, jeho IBAN je veřejně známý
  assert.deepEqual(P.ucet(), { cislo: "19-2000145399/0800", iban: "CZ6508000000192000145399" });
  process.env.BANKA_UCET = "CZ65 0800 0000 1920 0014 5399"; assert.equal(P.ucet().cislo, "19-2000145399/0800");
  process.env.BANKA_UCET = "2000145398/0800"; assert.equal(P.ucet(), null);
  process.env.BANKA_UCET = "CZ66 0800 0000 1920 0014 5399"; assert.equal(P.ucet(), null);
});
test("nepotvrzená rezervace není v kalendáři a termín neblokuje", async () => {
  assert.equal((await objednej()).status, 200);
  assert.deepEqual((await volej("obsazenost")).data, { obsazeno: {}, ceka: {}, vybaveni: [] });
  assert.equal((await objednej({ email: "eva@test.cz" })).status, 200);
  assert.deepEqual(komu("jan@test.cz").length, 1);
  const s = (await admin("rezervace.seznam", { filtr: "nove" })).data.rezervace;
  assert.equal(s[0].soubeh, 1); assert.equal(s[0].kolize, false);
});
test("potvrzení: čeká na zálohu, e-mail s QR, termín blokovaný, druhou nejde potvrdit", async () => {
  const a = (await objednej()).data.id, b = (await objednej({ email: "eva@test.cz" })).data.id;
  stav.maily.length = 0;
  const p = await admin("rezervace.stav", { id: a, stav: "ceka_zaloha" });
  assert.equal(p.data.mail, true); assert.equal(rez(a).splatnost, dnes(3)); assert.equal(rez(a).zaloha, cenik.zaloha(rez(a).cena));
  const m = stav.maily[0];
  assert.match(m.html, /cid:qr-platba/); assert.match(m.html, new RegExp(UCET)); assert.match(m.html, new RegExp(P.vs(rez(a)))); assert.match(m.html, new RegExp("https://web.test/platba.html\\?kod=" + rez(a).kod));
  assert.equal(m.attachments[0].content_id, "qr-platba");
  assert.deepEqual((await volej("obsazenost")).data.ceka, { knaus: [[dnes(40), dnes(47), dnes(3)]] });
  assert.equal((await admin("rezervace.stav", { id: b, stav: "ceka_zaloha" })).status, 409);
  assert.equal(rez(b).stav, "poptavka");
  assert.equal((await admin("rezervace.seznam", { filtr: "nove" })).data.rezervace[0].kolize, true);
  assert.equal((await objednej({ email: "c@test.cz" })).status, 409);
});
test("bez účtu a brány nejde potvrdit", async () => {
  delete process.env.BANKA_UCET;
  const { data } = await objednej();
  assert.equal((await admin("rezervace.stav", { id: data.id, stav: "ceka_zaloha" })).status, 409);
  assert.equal(rez(data.id).stav, "poptavka");
});
test("blízký termín: lhůta je nejpozději den před převzetím", async () => {
  const r = await potvrzena({ od: dnes(2), do: dnes(6) }); assert.equal(r.splatnost, dnes(1));
});
test("převod na účet se spáruje právě jednou", async () => {
  fio(); const r = await potvrzena();
  stav.fio.pohyby = [{ id: 1, castka: -500, vs: P.vs(r) }, { id: 2, castka: r.zaloha, vs: "123" }, { id: 3, castka: r.zaloha, vs: P.vs(r) }];
  await kontrola(); await kontrola();
  assert.equal(rez(r.id).stav, "potvrzeno"); assert.equal(rez(r.id).zaplaceno_jak, "banka");
  assert.equal(komu("jan@test.cz").length, 1); assert.equal(komu("majitel@test.cz").length, 1); assert.equal(stav.tab.platby.length, 1);
  assert.deepEqual((await volej("obsazenost")).data.obsazeno, { knaus: [[dnes(40), dnes(47)]] });
});
test("symbol jen ve zprávě, cizí měna se nepočítá, dvě části se sečtou", async () => {
  fio(); const r = await potvrzena();
  stav.fio.pohyby = [{ id: 1, castka: r.zaloha, vs: P.vs(r), mena: "EUR" }, { id: 2, castka: 1000, vs: null, zprava: "zaloha " + P.vs(r) }];
  await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.match(komu("majitel@test.cz")[0], /část zálohy/);
  stav.fio.pohyby.push({ id: 3, castka: r.zaloha - 1000, vs: P.vs(r) });
  await kontrola(); assert.equal(rez(r.id).stav, "potvrzeno");
});
// po lhůtě se ruší až od 10 hodin ráno, testy běží v kteroukoli hodinu
const vCase = async (iso, fn) => { const D = Date, posun = new D(iso) - D.now(); global.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + posun); } static now() { return D.now() + posun; } }; try { await fn(); } finally { global.Date = D; } };
test("nezaplacená se po lhůtě zruší, ale až ráno", async () => {
  fio();
  await vCase("2027-03-01T12:00:00Z", async () => { var r = await potvrzena(); stav.r = r; });
  await vCase("2027-03-04T22:30:00Z", async () => { await kontrola(); assert.equal(rez(stav.r.id).stav, "ceka_zaloha"); });
  await vCase("2027-03-05T07:00:00Z", async () => { await kontrola(); assert.equal(rez(stav.r.id).stav, "ceka_zaloha"); });
  await vCase("2027-03-05T09:30:00Z", async () => { await kontrola(); await kontrola(); });
  assert.equal(rez(stav.r.id).stav, "zruseno"); assert.equal(rez(stav.r.id).zruseno_proc, "nezaplaceno");
  assert.equal(komu("jan@test.cz").length, 1); assert.equal(komu("majitel@test.cz").length, 1);
});
const POLEDNE = () => new Date().toISOString().slice(0, 10) + "T12:00:00Z";
test("neruší, když nejde ověřit banku, jen jednou upozorní", async () => vCase(POLEDNE(), async () => {
  const r = await potvrzena(); poLhute(r);
  await kontrola(); await kontrola(); // účet bez napojení na banku
  assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.deepEqual(komu("majitel@test.cz").length, 1); assert.equal(komu("jan@test.cz").length, 0);
  fio(); stav.fio.status = 500; await kontrola();
  assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.match(stav.tab.kontrola[0].chyba, /500/);
  stav.fio.status = 200; await kontrola();
  assert.equal(rez(r.id).stav, "zruseno"); assert.equal(stav.tab.kontrola[0].chyba, null);
}));
test("neruší při částečné platbě ani v den převzetí", async () => vCase(POLEDNE(), async () => {
  fio(); const a = await potvrzena(), b = await potvrzena({ karavan: "eriba" });
  poLhute(a); poLhute(b); rez(b.id).datum_od = dnes();
  stav.fio.pohyby = [{ id: 9, castka: 500, vs: P.vs(a) }];
  await kontrola(); assert.equal(rez(a.id).stav, "ceka_zaloha"); assert.equal(rez(b.id).stav, "ceka_zaloha");
}));
test("platba po zrušení: majitel dostane zprávu", async () => {
  fio(); const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "zruseno" });
  stav.fio.pohyby = [{ id: 5, castka: r.zaloha, vs: P.vs(r) }]; await kontrola();
  assert.equal(rez(r.id).stav, "zruseno"); assert.match(komu("majitel@test.cz")[0], /ke zrušené/);
});
test("karta: založení, znovupoužití, zaplacení přes zprávu z brány", async () => {
  brana(); const r = await potvrzena();
  const x = await volej("platba", { method: "POST", body: { kod: r.kod } }), y = await volej("platba", { method: "POST", body: { kod: r.kod } });
  assert.match(x.data.url, /^https:\/\/payments\.comgate\.cz/); assert.equal(x.data.url, y.data.url);
  const [id, p] = Object.entries(stav.comgate.platby)[0]; assert.equal(p.price, String(r.zaloha * 100));
  const zprava = () => volej("platba", { method: "POST", query: { comgate: "1" }, body: { transId: id, status: "PAID" } });
  await zprava(); assert.equal(rez(r.id).stav, "ceka_zaloha"); // podvržená zpráva, brána platbu nepotvrdila
  p.status = "PAID"; assert.equal((await zprava()).status, 200); await zprava();
  assert.equal(rez(r.id).stav, "potvrzeno"); assert.equal(rez(r.id).zaplaceno_jak, "karta"); assert.equal(komu("jan@test.cz").length, 1);
});
test("zkušební platba kartou v ostrém provozu neplatí", async () => {
  brana(); const r = await potvrzena(); await volej("platba", { method: "POST", body: { kod: r.kod } });
  Object.assign(Object.values(stav.comgate.platby)[0], { status: "PAID", test: "true" }); await kontrola();
  assert.equal(rez(r.id).stav, "ceka_zaloha");
});
test("rozdělaná karta se při zrušení i po zaplacení převodem stornuje; výpadek brány nic neruší", async () => vCase(POLEDNE(), async () => {
  brana(); fio(); const r = await potvrzena(); await volej("platba", { method: "POST", body: { kod: r.kod } }); poLhute(r);
  stav.comgate.vypadek = true; await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha");
  stav.comgate.vypadek = false; stav.fio.pohyby = [{ id: 7, castka: r.zaloha, vs: P.vs(r) }]; await kontrola();
  assert.equal(rez(r.id).stav, "potvrzeno"); assert.equal(Object.values(stav.comgate.platby)[0].status, "CANCELLED");
}));
test("platební stránka: bez osobních údajů, QR jen při čekání, cizí kód nic", async () => {
  const r = await potvrzena(); const v = await volej("platba", { query: { kod: r.kod } });
  assert.equal(v.data.stav, "ceka_zaloha"); assert.doesNotMatch(JSON.stringify(v.data), /Jan|777|jan@/);
  const q = await volej("platba", { query: { qr: r.kod } }); assert.equal(q.data.subarray(1, 4).toString(), "PNG");
  assert.equal((await volej("platba", { query: { kod: "1" } })).status, 404);
  await admin("rezervace.stav", { id: r.id, stav: "potvrzeno", poslatMail: true }); assert.equal(rez(r.id).stav, "potvrzeno"); assert.equal(komu("jan@test.cz").length, 1);
  assert.equal((await volej("platba", { query: { qr: r.kod } })).status, 404);
});
test("formulář v administraci: nová čekající pošle údaje, úprava zaplacené nemění zálohu", async () => {
  const f = { karavan: "eriba", datum_od: dnes(60), datum_do: dnes(63), jmeno: "Eva", telefon: "1", email: "eva@test.cz", stav: "ceka_zaloha" };
  const n = await admin("rezervace.uloz", f); assert.equal(n.data.mail, true); const id = n.data.rezervace.id;
  await admin("rezervace.uloz", { ...f, id, poznamka: "x" }); assert.equal(komu("eva@test.cz").length, 1);
  await admin("rezervace.uloz", { ...f, id, stav: "potvrzeno" }); assert.equal(rez(id).zaplaceno_jak, "rucne");
  await admin("rezervace.uloz", { ...f, id, stav: "potvrzeno", cena: 20000 }); assert.equal(rez(id).zaloha, 3000); assert.equal(rez(id).cena, 20000);
});
test("zákazníci: jen zaplacené", async () => {
  await objednej({ karavan: "eriba" }); const r = await potvrzena(); assert.equal((await admin("zakaznici.seznam")).data.zakaznici.length, 0);
  await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" }); assert.deepEqual((await admin("zakaznici.seznam")).data.zakaznici.map((z) => z.email), ["jan@test.cz"]);
});

// ---------- e-maily z České spořitelny (podoba textu je vymyšlená, doladí se podle skutečného) ----------
const banka = (o = {}) => { process.env.BANKA_EMAIL = "banka@x.resend.app"; if (o.overeno !== false) BE.VZOR_OVEREN = true; };
const mail = (id, text, o = {}) => stav.schranka.zpravy.push({ id, message_id: "<" + id + "@csas.cz>", to: ["banka@x.resend.app"], from: "Česká spořitelna <info@csas.cz>", created_at: new Date().toISOString(), subject: "Příchozí platba", html: null, text, authentication: { spf: "fail", dkim: "pass", dmarc: "pass" }, ...o });
const platba = (r, castka = "3 000,00", navic = "") => "Na váš účet byla připsána platba " + castka + " Kč. Variabilní symbol: " + P.vs(r) + " " + navic + " Disponibilní zůstatek: 45 210,50 Kč";
test("čtení e-mailu: tvary částek, HTML, nejednoznačnost", () => {
  const c = (text, html) => BE.precti({ subject: "Příchozí platba", text, html });
  assert.deepEqual(c("Částka: +3 000,00 CZK, VS: 0077000012, zůstatek na účtu 9 999 Kč"), { prichozi: true, castka: 3000, vs: "77000012" });
  assert.equal(c("4.000,00 Kč").castka, 4000); assert.equal(c("4000.00 CZK").castka, 4000); assert.equal(c("1 Kč").castka, 1); assert.equal(c("12\u00a0500,50 Kč").castka, 12500.5);
  assert.deepEqual(c(null, "<style>p{width:5 Kč}</style><td>&#268;&aacute;stka</td><td>3&nbsp;000,00&nbsp;K&#269;</td><td>Variabiln&iacute; symbol</td><td>77000012</td>"), { prichozi: true, castka: 3000, vs: "77000012" });
  assert.equal(c("1,00 Kč VS 77000012 Zpráva: 4 000 Kč").castka, null); assert.equal(c("VS: 123 zpráva 77000012").vs, null);
  assert.equal(c("odchozí platba 3000 Kč").prichozi, false); assert.equal(c("-3 000 Kč").castka, -3000); assert.equal(c("z účtu 77000012/0800, 5 Kč").vs, null);
});
test("odesílatel musí být ověřená spořitelna", () => {
  const o = (from, authentication) => BE.overOdesilatele({ from, authentication }), ok = { dkim: "pass" };
  assert.equal(o("ČS <info@csas.cz>", ok), true); assert.equal(o("info@mail.csas.cz", { dmarc: "pass" }), true);
  assert.equal(o("info@csas.cz", { spf: "pass", dkim: "gray", dmarc: "fail" }), false); assert.equal(o("info@csas.cz", null), false);
  for (const f of ["info@evilcsas.cz", "info@csas.cz.evil.com", "info@csas.cz <x@evil.com>", "a@evil.com, info@csas.cz"]) assert.equal(o(f, ok), false, f);
});
test("e-mail z banky: před ověřením vzoru jen napíše majiteli a nic neruší", async () => vCase(POLEDNE(), async () => {
  banka({ overeno: false }); const r = await potvrzena(); mail("a", platba(r)); await kontrola(); await kontrola();
  assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.equal(stav.tab.platby.length, 0); assert.deepEqual(komu("majitel@test.cz").length, 1); assert.match(komu("majitel@test.cz")[0], /Nejspíš/);
  const s = (await admin("platby.stav")).data; assert.equal(s.banka, false); assert.equal(s.email.posledni.castka, 3000); assert.equal(s.email.posledni.overen, true);
  assert.doesNotMatch(JSON.stringify(stav.tab.kontrola), /45|připsána/);
  poLhute(r); await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha");
}));
test("e-mail z banky potvrdí rezervaci právě jednou, i když přijde dvakrát", async () => {
  banka(); const r = await potvrzena(); mail("a", platba(r, "1 500,00")); mail("b", platba(r, "1 500,00"), { message_id: "<a@csas.cz>" });
  await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.equal(stav.tab.platby.length, 1);
  mail("c", platba(r, "1 500,00")); await kontrola(); await kontrola();
  assert.equal(rez(r.id).stav, "potvrzeno"); assert.equal(komu("jan@test.cz").length, 1); assert.equal((await admin("platby.stav")).data.banka, true);
});
test("podvržený nebo nejednoznačný e-mail nic nepotvrdí, jen upozorní", async () => {
  banka(); const r = await potvrzena(); mail("a", platba(r), { authentication: { dkim: "gray", dmarc: "fail" } }); mail("b", platba(r, "1,00", "zpráva: 3 000,00 Kč"));
  await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.equal(stav.tab.platby.length, 0); assert.equal(komu("majitel@test.cz").length, 2);
});
test("e-maily: den předem varuje, zruší až další den; při výpadku a bez prvního e-mailu neruší", async () => {
  banka(); let r;
  await vCase("2027-03-01T12:00:00Z", async () => { r = await potvrzena({ od: "2027-05-01", do: "2027-05-08" }); });
  await vCase("2027-03-04T12:00:00Z", async () => { await kontrola(); assert.deepEqual(stav.maily.length, 0); mail("x", "Příchozí platba 1,00 Kč VS 77000999"); await kontrola(); await kontrola(); });
  assert.equal(komu("majitel@test.cz").length, 1); assert.match(komu("majitel@test.cz")[0], /Zítra se zruší/); assert.equal(rez(r.id).stav, "ceka_zaloha");
  stav.schranka.status = 401; await vCase("2027-03-05T12:00:00Z", kontrola); assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.match(stav.tab.kontrola[0].chyba, /RESEND_CTENI/);
  stav.schranka.status = 200; await vCase("2027-03-05T12:10:00Z", kontrola); assert.equal(rez(r.id).stav, "zruseno"); assert.equal(komu("jan@test.cz").length, 1);
});
