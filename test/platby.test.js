// Testy rezervací a záloh. Spuštění: node --test test/   (potřebuje „npm install“)
const { test, beforeEach } = require("node:test"), assert = require("node:assert/strict");
const { stav, vymaz, volej, admin } = require("./atrapa");
const cenik = require("../js/cenik.js"), P = require("../api/_platby.js");
const { dnes } = require("../api/_lib.js");

const UCET = "2000145399/0800"; // platný testovací tvar čísla účtu
beforeEach(() => {
  vymaz();
  ["FIO_TOKEN", "COMGATE_ID", "COMGATE_SECRET", "COMGATE_TEST"].forEach((k) => delete process.env[k]);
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
