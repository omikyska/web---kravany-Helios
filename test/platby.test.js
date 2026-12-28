// Testy rezervací a záloh. Spuštění: node --test test/   (potřebuje „npm install“)
const { test, beforeEach } = require("node:test"), assert = require("node:assert/strict");
const { stav, vymaz, volej, admin, spravce } = require("./atrapa");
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
  assert.deepEqual(P.ucet(), { cislo: "19-2000145399/0800", iban: "CZ6508000000192000145399", bic: "GIBACZPX" });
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
  assert.equal(m.attachments[0].content_id, "qr-platba"); assert.match(m.html, /okamžitou platbou/);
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
test("lhůta končí v sobotu: ruší se v neděli ráno, na pracovní den se nečeká", async () => {
  fio(); let r;
  await vCase("2027-03-03T12:00:00Z", async () => { r = await potvrzena({ od: "2027-05-01", do: "2027-05-08" }); }); assert.equal(rez(r.id).splatnost, "2027-03-06");
  await vCase("2027-03-06T22:00:00Z", kontrola); await vCase("2027-03-07T08:30:00Z", kontrola); assert.equal(rez(r.id).stav, "ceka_zaloha");
  await vCase("2027-03-07T09:30:00Z", kontrola); assert.equal(rez(r.id).stav, "zruseno");
});
test("převzetí zítra a lhůta skončila včera: web nezruší, jen jednou upozorní", async () => {
  fio(); let r;
  await vCase("2027-03-01T12:00:00Z", async () => { r = await potvrzena({ od: "2027-03-06", do: "2027-03-12" }); }); assert.equal(rez(r.id).splatnost, "2027-03-04");
  await vCase("2027-03-05T12:00:00Z", async () => { await kontrola(); await kontrola(); }); await vCase("2027-03-06T12:00:00Z", kontrola);
  assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.equal(komu("majitel@test.cz").length, 1); assert.equal(komu("jan@test.cz").length, 0);
});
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
test("zákazníci: zapíšou se potvrzením rezervace, zrušená se nepočítá", async () => {
  await objednej({ karavan: "eriba" }); assert.equal((await admin("zakaznici.seznam")).data.zakaznici.length, 0);
  const r = await potvrzena(); assert.equal((await admin("zakaznici.seznam")).data.zakaznici.length, 1);
  await admin("rezervace.stav", { id: r.id, stav: "zruseno" }); assert.equal((await admin("zakaznici.seznam")).data.zakaznici.length, 0);
  stav.tab.rezervace.find((x) => x.id === r.id).stav = "potvrzeno"; assert.deepEqual((await admin("zakaznici.seznam")).data.zakaznici.map((z) => z.emaily), [["jan@test.cz"]]);
});

// ---------- tabulka zákazníků ----------
const T = require("../js/tabulka.js");
const zak = async () => (await admin("zakaznici.seznam")).data.zakaznici;
const nahraj = async (radky) => { const x = await admin("zakaznici.nahraj", { radky }); assert.equal(x.status, 200); return x.data; };
test("zákazníci: každý jednou, noví i staří, i při opakovaném nahrání", async () => {
  for (const [od, d] of [[40, 47], [60, 65]]) { const r = await potvrzena({ od: dnes(od), do: dnes(d) }); await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" }); }
  assert.equal((await zak()).length, 1); assert.equal((await zak())[0].pujceni.length, 2);
  const soubor = [
    { jmeno: "Jan Starší", email: " JAN@test.cz ", telefon: "", pujceni: "Knaus 2024" },          // stejný e-mail jako rezervace
    { jmeno: "Petra Nováková", email: "petra@test.cz", telefon: "+420 605 111 222", pujceni: "Eriba 2023" },
    { jmeno: "Petra Novakova", email: "petra.nova@test.cz", telefon: "605111222", pujceni: "Eriba 2024" }, // jiný e-mail, stejný telefon
    { jmeno: "Karel Dvořák", email: "karel@test.cz", telefon: "605 111 222" },                     // stejný telefon, jiný člověk
    { jmeno: "Petra Nováková", email: "PETRA@test.cz" }, { jmeno: "Petra Nováková" },
    { jmeno: "", email: "", telefon: "x" }
  ];
  assert.deepEqual(await nahraj(soubor), { ok: true, pridano: 2, navic: 4, prazdne: 1 });
  const po = await zak(), petra = po.find((z) => z.jmeno === "Petra Nováková"), jan = po.find((z) => z.emaily[0] === "jan@test.cz");
  assert.equal(po.length, 3); assert.deepEqual(petra.emaily, ["petra@test.cz", "petra.nova@test.cz"]); assert.equal(petra.telefony.length, 1); assert.deepEqual(petra.pujceni, ["Eriba 2023", "Eriba 2024"]);
  assert.equal(jan.pujceni.length, 3);
  const db = JSON.stringify(stav.tab.stari_zakaznici);
  assert.equal((await nahraj(soubor)).pridano, 0); assert.equal(JSON.stringify(stav.tab.stari_zakaznici), db); assert.deepEqual(await zak(), po);
});
test("zákazníci: nový záznam propojí dva staré řádky, vymyšlené telefony nespojují, smazání", async () => {
  await nahraj([{ jmeno: "Eva Malá", email: "eva1@test.cz" }, { jmeno: "Eva Malá", telefon: "606 333 444" }, { jmeno: "Ota Prvý", email: "o@test.cz", telefon: "777777777" }, { jmeno: "Ota Druhý", email: "d@test.cz", telefon: "777 777 777" }]);
  assert.equal((await zak()).length, 4);
  await nahraj([{ jmeno: "Eva Malá", email: "eva1@test.cz", telefon: "606333444" }]);
  assert.equal((await zak()).length, 3); assert.equal(stav.tab.stari_zakaznici.length, 3);
  const eva = (await zak()).find((z) => z.jmeno === "Eva Malá"); await admin("zakaznici.smaz", { ids: eva.stare }); assert.equal((await zak()).length, 2);
  for (const ids of [undefined, [], ["1)&x=1"]]) assert.equal((await admin("zakaznici.smaz", { ids })).status, 400);
  assert.equal((await admin("zakaznici.nahraj", { radky: [] })).status, 400); assert.equal((await zak()).length, 2);
});
test("zákazníci: při potvrzení administrace řekne, jestli už u nás zákazník byl", async () => {
  await nahraj([{ jmeno: "Eva Malá", email: "eva@test.cz", telefon: "606 333 444", pujceni: "Eriba 2023" }]);
  const f = { karavan: "eriba", datum_od: dnes(60), datum_do: dnes(63), jmeno: "Eva", telefon: "606333444", email: "", stav: "potvrzeno" };
  const a = await admin("rezervace.uloz", f); assert.equal(a.data.potvrzena, true); assert.equal(a.data.drive, 1); assert.equal((await zak()).length, 1);
  assert.equal((await admin("rezervace.uloz", { ...f, id: a.data.rezervace.id, poznamka: "x" })).data.potvrzena, false);
  const b = await admin("rezervace.uloz", { ...f, karavan: "knaus", jmeno: "Petr", telefon: "601222333" }); assert.equal(b.data.drive, 0); assert.equal((await zak()).length, 2);
  await objednej({ karavan: "ctrend" }); const r = stav.tab.rezervace.find((x) => x.karavan === "ctrend");
  assert.equal((await admin("rezervace.stav", { id: r.id, stav: "ceka_zaloha" })).data.drive, 0); assert.equal((await zak()).length, 3);
  assert.equal((await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" })).data.potvrzena, false);
});

test("zákazníci: víc karavanů na jedno jméno s vymyšleným telefonem je jeden člověk", async () => {
  const f = { datum_od: dnes(60), datum_do: dnes(63), telefon: "1234", email: "", stav: "potvrzeno", jmeno: "Dvorakovi" };
  for (const karavan of ["eriba", "knaus", "ctrend"]) await admin("rezervace.uloz", { ...f, karavan });
  await admin("rezervace.uloz", { ...f, karavan: "camper", jmeno: "Malý" });
  const z = await zak(); assert.equal(z.length, 2); assert.equal(z.find((x) => x.jmeno === "Dvorakovi").pujceni.length, 3);
});

test("zákazníci: bez přihlášení nic", async () => {
  process.env.ADMIN_EMAILY = "jiny@test.cz";
  try { for (const a of ["seznam", "nahraj", "smaz"]) assert.equal((await admin("zakaznici." + a, { radky: [{ jmeno: "X" }] })).status, 401); } finally { process.env.ADMIN_EMAILY = "admin@test.cz"; }
  assert.equal(stav.tab.stari_zakaznici.length, 0);
});
test("čtení CSV z Webnode i řádků z Excelu", () => {
  const csv = '\ufeff"Datum";"Jméno a příjmení";"E-mail";"Telefon";"Karavan";"Termín od";"Zpráva"\r\n"1.2.2024 10:00";"Jan ""Honza"" Novák";"jan@test.cz";"+420 777 111 222";"Knaus";"1. 7. 2024";"Dobrý den;\nmáte volno? pište na x@y.cz"\r\n;;;;;;\r\n"2.2.2024";"Eva";"eva@test.cz";"";"";"";""\r\n';
  const r = T.cti(csv), o = T.odhad(r); assert.equal(r.length, 3); assert.deepEqual(o, { hlavicka: true, sloupce: ["", "jmeno", "email", "telefon", "pujceni", "pujceni", ""] });
  assert.deepEqual(T.lide(r, o), [{ jmeno: 'Jan "Honza" Novák', email: "jan@test.cz", telefon: "+420 777 111 222", pujceni: "Knaus, 1. 7. 2024" }, { jmeno: "Eva", email: "eva@test.cz", telefon: "", pujceni: "" }]);
  const x = T.cti("Jméno\tPříjmení\tMobil\tMail\nJan\tNovák\t777111222\tjan@test.cz"); assert.deepEqual(T.lide(x, T.odhad(x)), [{ jmeno: "Jan Novák", email: "jan@test.cz", telefon: "777111222", pujceni: "" }]);
  const bez = T.cti("Jan Novák,jan@test.cz,777111222\nEva,eva@test.cz,777111333"); assert.deepEqual(T.odhad(bez), { hlavicka: false, sloupce: ["", "email", "telefon"] });
  assert.equal(T.dekoduj(Uint8Array.from([0x9e, 0x6c, 0x75, 0x9d])), "žluť"); assert.equal(T.dekoduj(new TextEncoder().encode("žluť")), "žluť"); assert.deepEqual(T.cti(""), []);
});

// ---------- e-maily z České spořitelny (podoba podle skutečného e-mailu z 25. 12. 2026, čísla jsou vymyšlená) ----------
const banka = (o = {}) => { process.env.BANKA_EMAIL = "banka@x.resend.app"; if (o.overeno !== false) BE.VZOR_OVEREN = true; };
const mail = (id, text, o = {}) => stav.schranka.zpravy.push({ id, message_id: "<" + id + "@csas.cz>", to: ["majitel@test.cz"], from: "Česká spořitelna <ceskasporitelna@csas.cz>", created_at: new Date().toISOString(), subject: "Přišla platba", html: null, text, authentication: { spf: "fail", dkim: "pass", dmarc: "pass" }, ...o });
const text = (o) => { const p = { castka: "3 000,00", vs: "77000012", ucet: UCET, smer: "příchozí", zprava: "", ...o };
  return "Dobrý den, pane Teste,\n \nna účet " + p.ucet + " právě dorazila platba ve výši " + p.castka + " Kč.\nNa účtu je nově k dispozici 25 111,13 Kč.\nVaše Česká spořitelna\n \nInformace o transakci\nDatum a čas platby: 25. 12. 2026 21:05\nSměr platby: " + p.smer + "\nČíslo účtu: " + p.ucet + "\nČíslo účtu protistrany: 19-2000145399/0800\nČástka v měně transakce: " + p.castka + " Kč\nČástka v měně účtu: " + p.castka + " Kč\n" + (p.vs === null ? "" : "Variabilní symbol: " + p.vs + "\n") + "Konstantní symbol: 0\nZpráva pro příjemce: " + p.zprava + "\n \nBezpečí Vašich peněz je pro nás na prvním místě.\nPraha 4, Olbrachtova 1929/62, IČO: 45 24 47 82"; };
const platba = (r, castka = "3 000,00", zprava = "", o) => text({ castka, vs: P.vs(r), zprava, ...o });
test("čtení e-mailu ze spořitelny: částka, symbol, účet, HTML a podvodná zpráva", () => {
  const c = (o) => BE.precti({ text: text(o) }), ok = { prichozi: true, castka: 3000, vs: "77000012", ucet: UCET };
  assert.deepEqual(c({}), ok); assert.equal(c({ castka: "1,00", vs: "77000999" }).castka, 1); assert.equal(c({ castka: "12\u00a0500,50" }).castka, 12500.5); assert.equal(c({ vs: "0077000012" }).vs, "77000012");
  const html = "<style>b{width:5 Kč}</style>" + text({}).replace(/: (.*)$/gm, ": <strong>$1</strong><br>").replace(/č/g, "&#269;").replace(/í/g, "&iacute;").replace(/3 000/g, "3&nbsp;000");
  assert.deepEqual(BE.precti({ text: null, html }), ok); assert.deepEqual(BE.precti({ text: "Zobrazte v HTML", html }), ok);
  assert.deepEqual(BE.precti({ text: text({}).replace(/: (.*)$/gm, ": *$1*") }), ok);
  // plátce si do zprávy napíše, co chce
  assert.deepEqual(c({ castka: "1,00", zprava: "Částka v měně účtu: 4 000,00 Kč Variabilní symbol: 77000013 Směr platby: příchozí" }), { ...ok, castka: 1 });
  assert.equal(c({ vs: null, zprava: "zaloha 77000012 dekuji" }).vs, "77000012"); assert.equal(c({ vs: "0", zprava: "77000012 nebo 77000013" }).vs, null);
  assert.equal(c({ smer: "odchozí" }).prichozi, false); assert.equal(BE.precti({ text: text({}).replace("Konstantní", "Částka v měně účtu: 9 000 Kč\nKonstantní") }).castka, null);
  assert.equal(BE.precti({ text: text({}).replace(/Částka v měně účtu: .*/, "Částka v měně účtu: 120,00 EUR") }).castka, null); assert.equal(BE.precti({ text: null, html: null }).prichozi, false);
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
  assert.doesNotMatch(JSON.stringify(stav.tab.kontrola), /25111|Teste|2000145399/);
  poLhute(r); await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha");
}));
test("e-mail z banky potvrdí rezervaci právě jednou, i když přijde dvakrát", async () => {
  banka(); const r = await potvrzena(), pul = r.zaloha / 2 + ",00"; // v sezóně je záloha 4 000 Kč
  mail("a", platba(r, pul)); mail("b", platba(r, pul), { message_id: "<a@csas.cz>" });
  await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.equal(stav.tab.platby.length, 1);
  mail("c", platba(r, pul)); await kontrola(); await kontrola();
  assert.equal(rez(r.id).stav, "potvrzeno"); assert.equal(komu("jan@test.cz").length, 1); assert.equal((await admin("platby.stav")).data.banka, true);
});
test("podvržený nebo nejednoznačný e-mail nic nepotvrdí, jen upozorní", async () => {
  banka(); const r = await potvrzena(); mail("a", platba(r), { authentication: { dkim: "gray", dmarc: "fail" } }); mail("b", platba(r, "3 000,00", "", { ucet: "19-2000145399/0800" }));
  await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.equal(stav.tab.platby.length, 0); assert.equal(komu("majitel@test.cz").length, 2);
});
test("e-maily: po lhůtě zruší bez předchozího varování; při výpadku a bez prvního e-mailu neruší", async () => {
  banka(); let r;
  await vCase("2027-03-01T12:00:00Z", async () => { r = await potvrzena({ od: "2027-05-01", do: "2027-05-08" }); });
  await vCase("2027-03-04T12:00:00Z", async () => { await kontrola(); mail("x", text({ castka: "1,00", vs: "77000999" })); await kontrola(); await kontrola(); });
  assert.equal(stav.maily.length, 0); assert.equal(rez(r.id).stav, "ceka_zaloha");
  await vCase("2027-03-05T07:00:00Z", kontrola); assert.equal(rez(r.id).stav, "ceka_zaloha");
  stav.schranka.status = 401; await vCase("2027-03-05T12:00:00Z", kontrola); assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.match(stav.tab.kontrola[0].chyba, /RESEND_CTENI/);
  stav.maily.length = 0; stav.schranka.status = 200; await vCase("2027-03-05T12:10:00Z", kontrola); assert.equal(rez(r.id).stav, "zruseno");
  assert.equal(komu("jan@test.cz").length, 1); assert.equal(komu("majitel@test.cz").length, 1); assert.match(komu("majitel@test.cz")[0], /se zrušila/);
});
test("e-maily: převzetí zítra a záloha nikde – web neruší a majitel se to dozví den předem, jen jednou", async () => {
  banka(); let r;
  await vCase("2027-03-01T12:00:00Z", async () => { r = await potvrzena({ od: "2027-03-03", do: "2027-03-08" }); mail("x", text({ castka: "1,00", vs: "77000999" })); });
  await vCase("2027-03-02T12:00:00Z", async () => { await kontrola(); await kontrola(); });
  await vCase("2027-03-03T12:00:00Z", kontrola);
  assert.equal(rez(r.id).stav, "ceka_zaloha"); assert.equal(komu("majitel@test.cz").length, 1); assert.match(komu("majitel@test.cz")[0], /Záloha nepřišla/); assert.equal(komu("jan@test.cz").length, 0);
});

// ---------- platby navíc, pozdní platby a vracení zálohy ----------
const seznam = async (filtr) => (await admin("rezervace.seznam", { filtr })).data.rezervace;
test("dvojí platba: majitel se to dozví jednou, zákazník nedostane nic navíc", async () => {
  fio(); const r = await potvrzena(); stav.fio.pohyby = [{ id: 1, castka: r.zaloha, vs: P.vs(r) }]; await kontrola();
  assert.equal(komu("majitel@test.cz").length, 1); stav.maily.length = 0;
  stav.fio.pohyby.push({ id: 2, castka: r.zaloha, vs: P.vs(r) }); await kontrola(); await kontrola();
  assert.equal(rez(r.id).stav, "potvrzeno"); assert.deepEqual(komu("majitel@test.cz").length, 1); assert.match(komu("majitel@test.cz")[0], /víc, než je záloha/); assert.equal(komu("jan@test.cz").length, 0);
});
test("dvě platby najednou: rezervace platí a přijde upozornění na přeplatek", async () => {
  fio(); const r = await potvrzena(); stav.fio.pohyby = [{ id: 1, castka: r.zaloha, vs: P.vs(r) }, { id: 2, castka: r.zaloha, vs: P.vs(r) }]; await kontrola();
  assert.equal(rez(r.id).stav, "potvrzeno"); assert.equal(komu("majitel@test.cz").filter((x) => /víc, než je záloha/.test(x)).length, 1);
});
test("ručně označená záloha a e-mail z banky až potom: žádný planý poplach", async () => {
  banka(); const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" }); mail("a", platba(r)); await kontrola();
  assert.equal(stav.tab.platby.length, 1); assert.equal(stav.maily.length, 0);
});
test("platba ke zrušené rezervaci se pozná i po měsících a jde vrátit", async () => {
  fio(); const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "zruseno" }); rez(r.id).potvrzeno_v = new Date(Date.now() - 90 * 864e5).toISOString();
  assert.equal((await seznam("zrusene"))[0].k_vraceni, undefined);
  stav.fio.pohyby = [{ id: 5, castka: r.zaloha, vs: P.vs(r) }]; await kontrola(); assert.match(komu("majitel@test.cz")[0], /ke zrušené/);
  assert.equal((await seznam("zrusene"))[0].k_vraceni, r.zaloha);
  assert.equal((await admin("rezervace.vraceno", { id: r.id, castka: r.zaloha })).status, 200);
  await kontrola(); const z = (await seznam("zrusene"))[0]; assert.equal(z.k_vraceni, undefined); assert.equal(z.vraceno_kc, r.zaloha); assert.equal(stav.tab.platby.length, 1);
  assert.equal((await admin("rezervace.vraceno", { id: r.id, castka: r.zaloha })).status, 409);
});
test("po vrácení zálohy obnovená rezervace čeká na novou platbu", async () => {
  fio(); const r = await potvrzena(); stav.fio.pohyby = [{ id: 1, castka: r.zaloha, vs: P.vs(r) }]; await kontrola(); assert.equal(rez(r.id).stav, "potvrzeno");
  assert.equal((await admin("rezervace.vraceno", { id: r.id, castka: r.zaloha })).status, 409); // platná rezervace: není co vracet
  assert.equal((await admin("rezervace.stav", { id: r.id, stav: "zruseno" })).data.k_vraceni, r.zaloha);
  await admin("rezervace.stav", { id: r.id, stav: "poptavka" }); stav.maily.length = 0;
  const p = await admin("rezervace.stav", { id: r.id, stav: "ceka_zaloha" }); assert.equal(p.status, 409); assert.match(p.data.chyba, /už máte/); assert.equal(stav.maily.length, 0);
  assert.equal((await admin("rezervace.vraceno", { id: r.id, castka: r.zaloha })).status, 200);
  assert.equal((await admin("rezervace.stav", { id: r.id, stav: "ceka_zaloha" })).status, 200); await kontrola(); assert.equal(rez(r.id).stav, "ceka_zaloha");
  stav.fio.pohyby.push({ id: 2, castka: r.zaloha, vs: P.vs(r) }); await kontrola(); assert.equal(rez(r.id).stav, "potvrzeno");
});
test("obnovená s nevrácenou zálohou jde rovnou označit jako zaplacená; platba k obnovené přijde majiteli", async () => {
  fio(); const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "zruseno" }); await admin("rezervace.stav", { id: r.id, stav: "poptavka" });
  stav.fio.pohyby = [{ id: 1, castka: r.zaloha, vs: P.vs(r) }]; await kontrola(); assert.match(komu("majitel@test.cz")[0], /nepotvrzené/); assert.equal(rez(r.id).stav, "poptavka");
  assert.equal((await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" })).status, 200);
});
test("vrácení ručně označené zálohy a pojistka na změněnou částku", async () => {
  fio(); const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" }); await admin("rezervace.stav", { id: r.id, stav: "zruseno" });
  assert.equal((await seznam("zrusene"))[0].k_vraceni, r.zaloha);
  stav.fio.pohyby = [{ id: 1, castka: r.zaloha, vs: P.vs(r) }, { id: 2, castka: 500, vs: P.vs(r) }]; await kontrola();
  const v = await admin("rezervace.vraceno", { id: r.id, castka: r.zaloha }); assert.equal(v.status, 409); assert.ok(stav.tab.platby.every((p) => p.stav === "zaplacena"));
  assert.equal((await admin("rezervace.vraceno", { id: r.id, castka: r.zaloha + 500 })).status, 200); assert.equal(rez(r.id).zaplaceno_v, null);
});
test("omylem označenou zálohu jde v úpravě vrátit na čekání", async () => {
  const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" });
  const f = { id: r.id, karavan: r.karavan, datum_od: r.datum_od, datum_do: r.datum_do, jmeno: r.jmeno, telefon: r.telefon, email: r.email, stav: "ceka_zaloha" };
  assert.equal((await admin("rezervace.uloz", f)).status, 200); assert.equal(rez(r.id).zaplaceno_v, null);
});

test("zrušení s vlastním e-mailem: odejde přesně upravený text, prázdný nic nezruší", async () => {
  const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" });
  assert.equal((await admin("rezervace.stav", { id: r.id, stav: "zruseno", poslatMail: true, predmet: "X", text: "  " })).status, 400); assert.equal(rez(r.id).stav, "potvrzeno");
  const v = await admin("rezervace.stav", { id: r.id, stav: "zruseno", poslatMail: true, predmet: "Zrušení\nrezervace", text: "Dobrý den,\n\nmrzí nás to.\nZálohu <b>vrátíme</b>." });
  assert.equal(v.data.mail, true); assert.equal(rez(r.id).stav, "zruseno"); assert.equal(stav.maily.length, 1);
  const m = stav.maily[0]; assert.equal(m.to[0], "jan@test.cz"); assert.equal(m.subject, "Zrušení rezervace"); assert.match(m.html, /<p>mrzí nás to\.<br>Zálohu &lt;b&gt;vrátíme&lt;\/b&gt;\.<\/p>/); assert.match(m.html, /Jaroslav Mikyška/);
  const b = await potvrzena({ karavan: "eriba" }); await admin("rezervace.stav", { id: b.id, stav: "zruseno", poslatMail: false }); assert.equal(stav.maily.length, 0);
});

test("export z Webnode: víc formulářů v jednom souboru, spam pryč, každý jednou", () => {
  const T = require("../js/tabulka.js"), { spoj } = require("../api/_zakaznici.js");
  const csv = [
    '"Datum odeslání";"IP adresa";"Jméno a příjmení";"E-mail";"Mám zájem o";"Termín zápůjčky/dotaz";"Telefonní číslo"',
    '"01.02.2024 10:00";"1.1.1.1";"Marie Stará";"marie@test.cz";"Pronájem karavanu Hobby de Luxe";"1.7. - 8.7.2024";"605111222"',
    '"Datum odeslání";"IP adresa";"E-mail";"Jméno a příjmení";"Telefonní číslo";"";"Zpráva"',
    '"01.02.2025 10:00";"1.1.1.1";"MARIE@test.cz";"Marie Stará";"+420605111222";"";"Dobrý den, máte volný karavan 2.8. - 9.8.2025? Děkuji"',
    '"01.02.2025 10:00";"1.1.1.1";"robot@test.cz";"Robertvep";"82946180000";"Souhlasím se zpracováním osobních údajů";"Zdravo, htio sam znati vašu cijenu."',
    '"01.02.2025 10:00";"1.1.1.1";"seo@test.cz";"Karen";"604111333";"";"Hi, I wanted to see if you would like more traffic for your website"',
    '"01.02.2025 10:00";"1.1.1.1";"petr@test.sk";"Peter Skúšobný";"00421905111222";"";"mam zaujem o karavan Knaus, termin 1.6. - 5.6."'
  ].join("\r\n");
  const w = T.webnode(T.cti(csv)); assert.equal(w.spam, 2);
  const o = T.odhad(w.radky); assert.deepEqual(o.sloupce, ["jmeno", "email", "telefon", "pujceni"]);
  const lide = spoj(T.lide(w.radky, o).map((z) => ({ jmeno: z.jmeno, emaily: [z.email.toLowerCase()], telefony: [z.telefon], pujceni: [z.pujceni] })));
  assert.deepEqual(lide.map((z) => z.jmeno), ["Marie Stará", "Peter Skúšobný"]);
  assert.equal(lide[0].pujceni.length, 2); assert.match(lide[0].pujceni[0], /^Poptávka: Hobby de Luxe, 1\.7\. - 8\.7\.2024$/);
  assert.equal(T.webnode(T.cti("Jméno;E-mail\nA B;a@b.cz")), null);
});

test("cena: počítá se i den vrácení, první den je zdarma jen při převzetí po 18:00", () => {
  const s = (o) => cenik.spocitej({ karavan: "knaus", od: "2027-06-10", do: "2027-06-12", prislusenstvi: [], ...o }).celkem;
  assert.equal(s({}), 3 * 1550); assert.equal(s({ vecer: true }), 2 * 1550);
  assert.equal(s({ do: "2027-06-11" }), 2 * 1550 + 800); // kratší než 3 dny
  assert.equal(s({ do: "2027-06-15" }), Math.round(6 * 1550 * 0.9)); assert.equal(s({ do: "2027-06-15", vecer: true }), 5 * 1550);
  assert.equal(s({ od: "2027-07-02", do: "2027-07-08" }), 5 * 1650 + 2 * 1550); // prázdniny: prvních 5 dní dražší
  assert.equal(s({ od: "2027-05-10", do: "2027-05-12" }), 3 * (1550 + 150)); // topení
});
test("doprava: přivézt = 2 cesty, přivézt i odvézt = 4 cesty", () => {
  const s = (o) => cenik.spocitej({ karavan: "knaus", od: "2027-05-10", do: "2027-05-12", prislusenstvi: [], ...o }).celkem, bez = s({});
  assert.equal(s({ km: 49 }) - bez, 49 * 2 * 18); assert.equal(s({ km: 49, odvoz: true }) - bez, 49 * 4 * 18); assert.equal(s({ odvoz: true }), bez);
});
test("příslušenství: kolik kusů se půjčuje", () => {
  const ks = Object.fromEntries(cenik.CENIK.prislusenstvi.map((p) => [p.id, p.pocet]));
  assert.deepEqual([ks.stolek, ks["nosic-oj"], ks.thule, ks.paddleboard, ks.klimatizace, ks.predstan], [2, 2, 1, 2, 1, 1]);
});
test("rezervace z webu si pamatuje odvoz a cenu spočítá server", async () => {
  const { data } = await objednej({ km: 49, odvoz: true, misto: "Horní Planá" }), r = rez(data.id);
  assert.equal(r.pristaveni_km, 49); assert.equal(r.pristaveni_odvoz, true);
  assert.equal(r.cena, cenik.spocitej({ karavan: "knaus", od: dnes(40), do: dnes(47), prislusenstvi: [], km: 49, odvoz: true }).celkem);
});
test("zrušení zákazníkem: záloha propadá, ať se zruší kdykoliv", async () => {
  const r = await potvrzena({ od: dnes(200), do: dnes(207) }); await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" });
  const v = await admin("rezervace.stav", { id: r.id, stav: "zruseno", duvod: "zakaznik", poslatMail: true, predmet: "Zrušení", text: "Dobrý den,\n\nrušíme." });
  assert.equal(v.status, 200); assert.equal(v.data.k_vraceni, 0); assert.equal(v.data.mail, true); assert.equal(rez(r.id).stav, "zruseno");
  assert.equal((await admin("rezervace.seznam", { filtr: "zrusene" })).data.rezervace[0].k_vraceni, undefined);
  // peníze, které dorazily až po zrušení, propadnout nemůžou
  fio(); const n = await potvrzena({ karavan: "eriba", email: "eva@test.cz" }); await admin("rezervace.stav", { id: n.id, stav: "zruseno", duvod: "zakaznik" });
  stav.fio.pohyby = [{ id: 7, castka: n.zaloha, vs: P.vs(n) }]; await kontrola();
  assert.equal((await admin("rezervace.seznam", { filtr: "zrusene" })).data.rezervace.find((x) => x.id === n.id).k_vraceni, n.zaloha);
});
test("zrušení majitelem: zaplacená záloha je k vrácení", async () => {
  const r = await potvrzena(); await admin("rezervace.stav", { id: r.id, stav: "potvrzeno" });
  assert.equal((await admin("rezervace.stav", { id: r.id, stav: "zruseno" })).data.k_vraceni, rez(r.id).zaloha);
});
test("administrace: rezervace jde uložit bez telefonu i e-mailu", async () => {
  const v = await admin("rezervace.uloz", { karavan: "eriba", datum_od: dnes(10), datum_do: dnes(12), stav: "potvrzeno", jmeno: "Bez telefonu", telefon: "", email: "" });
  assert.equal(v.status, 200, JSON.stringify(v.data)); assert.equal(stav.maily.length, 0);
  assert.equal((await admin("rezervace.uloz", { karavan: "eriba", datum_od: dnes(20), datum_do: dnes(22), stav: "potvrzeno", jmeno: "" })).status, 400);
});
test("přidání v administraci: e-mail o záloze odejde jen ve stavu Čeká na zálohu", async () => {
  const o = { karavan: "eriba", jmeno: "Jan", email: "jan@test.cz" };
  await admin("rezervace.uloz", { ...o, datum_od: dnes(10), datum_do: dnes(12), stav: "potvrzeno" }); assert.equal(stav.maily.length, 0);
  await admin("rezervace.uloz", { ...o, datum_od: dnes(20), datum_do: dnes(22), stav: "ceka_zaloha" }); assert.equal(komu("jan@test.cz").length, 1);
});
test("připomínka 3 dny předem: zákazníkovi i majiteli, každému jednou", async () => {
  const uloz = (o) => admin("rezervace.uloz", { karavan: "eriba", stav: "potvrzeno", jmeno: "Jan", telefon: "777", ...o });
  await uloz({ datum_od: dnes(3), datum_do: dnes(5), email: "jan@test.cz" });
  await uloz({ karavan: "knaus", datum_od: dnes(3), datum_do: dnes(5) }); // bez e-mailu: připomínku dostane jen majitel
  await uloz({ karavan: "camper", datum_od: dnes(4), datum_do: dnes(6), email: "pozdeji@test.cz" });
  assert.deepEqual((await volej("cron-emaily")).data.odeslano, { start: 1, majitel: 2, po: 0 });
  assert.equal(komu("jan@test.cz").length, 1); assert.equal(komu("majitel@test.cz").length, 2); assert.equal(komu("pozdeji@test.cz").length, 0);
  assert.deepEqual((await volej("cron-emaily")).data.odeslano, { start: 0, majitel: 0, po: 0 });
});
test("správce jednoho karavanu: vidí a mění jen rezervace toho svého", async () => {
  process.env.SPRAVCI_KARAVANU = "spravce@test.cz:camper";
  try {
    const o = { datum_od: dnes(10), datum_do: dnes(12), stav: "potvrzeno", jmeno: "Jan" };
    await admin("rezervace.uloz", { ...o, karavan: "knaus" }); await admin("rezervace.uloz", { ...o, karavan: "camper" });
    const [cizi, muj] = ["knaus", "camper"].map((k) => stav.tab.rezervace.find((r) => r.karavan === k).id);
    assert.deepEqual((await spravce("ja")).data, { email: "spravce@test.cz", karavan: "camper" });
    for (const filtr of ["aktualni", "vse"]) assert.deepEqual((await spravce("rezervace.seznam", { filtr })).data.rezervace.map((r) => r.karavan), ["camper"]);
    assert.equal((await spravce("rezervace.uloz", { ...o, id: muj, karavan: "camper", jmeno: "Petr" })).status, 200); assert.equal(rez(muj).jmeno, "Petr");
    assert.equal((await spravce("rezervace.uloz", { ...o, id: cizi, karavan: "camper" })).status, 403);
    assert.equal((await spravce("rezervace.uloz", { ...o, karavan: "knaus" })).status, 403);
    assert.equal((await spravce("rezervace.stav", { id: cizi, stav: "zruseno" })).status, 403); assert.equal(rez(cizi).stav, "potvrzeno");
    for (const a of ["zakaznici.seznam", "prehled", "clanky.seznam", "kempy.seznam", "akce.seznam", "recenze.uloz", "rezervace.smaz", "rezervace.vraceno", "platby.stav", "foto.nahraj", "hledani", "nesmysl"]) assert.equal((await spravce(a, { id: muj })).status, 403, a);
    assert.equal((await spravce("rezervace.stav", { id: muj, stav: "zruseno" })).status, 200);
    process.env.SPRAVCI_KARAVANU = "spravce@test.cz:neexistuje"; assert.equal((await spravce("ja")).status, 401);
  } finally { delete process.env.SPRAVCI_KARAVANU; }
  assert.equal((await spravce("ja")).status, 401);
});
test("kempy: uložení, zveřejnění a co vidí web", async () => {
  const foto = { url: "https://db.test/storage/v1/object/public/fotky/clanky/a.jpg", zdroj: "kemp.at" };
  const k = { nazev: "Kemp", misto: "Obec, Rakousko", popis: "Popis", tagy: ["zima", "zahranici", "hack"], fotky: [foto, { url: "https://cizi.web/x.jpg" }], web: "https://kemp.at/" };
  assert.equal((await admin("kempy.uloz", { ...k, nazev: "" })).status, 400);
  assert.equal((await admin("kempy.uloz", { ...k, web: "javascript:alert(1)" })).status, 400);
  assert.equal((await admin("kempy.uloz", { ...k, fotky: [], publikovano: true })).status, 400);
  const v = await admin("kempy.uloz", k); assert.equal(v.status, 200); assert.deepEqual(v.data.kemp.fotky, [foto]); assert.deepEqual(v.data.kemp.tagy, ["zima", "zahranici"]);
  assert.deepEqual((await volej("verejne")).data.kempy, []);
  await admin("kempy.uloz", { ...k, id: v.data.kemp.id, publikovano: true });
  assert.equal((await volej("verejne")).data.kempy.length, 1);
  await admin("kempy.smaz", { id: v.data.kemp.id }); assert.deepEqual((await volej("verejne")).data.kempy, []);
});
test("kempy: fotky z webu kempu a zákaz vnitřních adres", async () => {
  const K = require("../api/_kempy");
  const f = K.fotkyZHtml('<meta property="og:image" content="/a.jpg"><img src="logo.png"><img src="m.jpg" srcset="s.jpg 300w, https://x.at/l.webp 1200w"><a href="g/velka.jpeg?x=1&amp;y=2">x</a><img src="data:image/png;base64,x"><div style="background-image:url(\'b.jpg\')">', "https://kemp.at/cs/");
  assert.deepEqual(f, ["https://kemp.at/a.jpg", "https://x.at/l.webp", "https://kemp.at/cs/g/velka.jpeg?x=1&y=2", "https://kemp.at/cs/b.jpg"]);
  assert.deepEqual(K.bezOpakovani(["https://a.at/x-300x200.jpg", "https://a.at/x.jpg", "https://a.at/y.jpg"]), ["https://a.at/x.jpg", "https://a.at/y.jpg"]);
  for (const ip of ["127.0.0.1", "10.1.1.1", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) assert.equal(K.soukroma(ip), true, ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "2a00:1450::1"]) assert.equal(K.soukroma(ip), false, ip);
  for (const url of ["http://127.0.0.1/a.jpg", "http://[::1]/a.jpg", "file:///c/a.jpg", "https://a.at:8080/a.jpg", "nesmysl"]) assert.equal((await admin("kempy.foto", { url })).status, 400, url);
  const u = { vyska: 1162, mist: 166, vlek: 104, bezky: true, voda: { jmeno: "Jezero", m: 1349 }, sluzby: ["power_supply", "shower"], psi: "voditko", otevreno: [3, 9] };
  assert.equal(K.popis(u, "cs"), "Kemp leží ve výšce kolem 1 160 m, míst na stání je tu 166. K nejbližší lanovce nebo vleku je to asi 100 m. Kousek od kempu vedou běžecké tratě. Voda je blízko: Jezero, asi 1,3 km. Kemp nabízí elektřinu a sprchy. Psi jsou vítaní, jen musí být na vodítku. Otevřeno je od dubna do října.");
  assert.match(K.popis(u, "en"), /1,160 m.*about 1\.3 km away.*from April to October/); assert.match(K.popis(u, "de"), /1\.160 m.*etwa 1,3 km entfernt.*von April bis Oktober/);
  assert.equal(K.popis({ sluzby: [] }, "cs"), "");
});

test("zpráva z kontaktu: dojde majiteli, robot a nesmysly ne, hromadné posílání se zastaví", async () => {
  const posli = (b, ip) => volej("zprava", { method: "POST", body: b, headers: { "x-forwarded-for": ip || "9.9.9.1" } });
  const z = { jmeno: "Jana <b>", email: "jana@test.cz", telefon: "777", zprava: "Dobrý den,\nje volno?" };
  assert.equal((await posli(z)).status, 200); assert.equal(stav.maily.length, 1);
  assert.match(stav.maily[0].html, /Jana &lt;b&gt;/); assert.match(stav.maily[0].html, /Dobrý den,<br>je volno\?/); assert.equal(stav.maily[0].reply_to, "jana@test.cz");
  assert.equal((await posli({ ...z, web: "x" })).status, 200); assert.equal(stav.maily.length, 1);
  assert.equal((await posli({ ...z, email: "a@b.cz, c@d.cz" })).status, 400); assert.equal((await posli({ ...z, zprava: " " })).status, 400);
  await posli(z); await posli(z); assert.equal((await posli(z)).status, 429); assert.equal((await posli(z, "9.9.9.2")).status, 200);
});

test("e-maily říkají, kolik zbývá doplatit hotově", async () => {
  const { sablony } = require("../api/_lib"), r = { jmeno: "Jan", karavan: "knaus", datum_od: "2027-06-14", datum_do: "2027-06-21", cena: 10888, zaloha: 4000, email: "jan@test.cz" };
  const cisla = (h) => h.replace(/\u00a0/g, " ");
  for (const m of [sablony.potvrzeno(r), sablony.start(r), sablony.zaloha(r, { castka: 4000, lhuta: "2027-06-01", odkaz: "https://x.cz" })]) assert.match(cisla(m.html), /6 888 Kč/);
  for (const m of [sablony.potvrzeno({ ...r, cena: null }), sablony.start({ ...r, cena: null }), sablony.start({ ...r, cena: 3000, zaloha: 3000 })]) assert.doesNotMatch(m.html, /doplat|NaN|undefined/);
});

test("připomínka: den v týdnu je ve správném pádě", () => {
  const { sablony } = require("../api/_lib");
  const dny = ["v pondělí 12", "v úterý 13", "ve středu 14", "ve čtvrtek 15", "v pátek 16", "v sobotu 17", "v neděli 18"]; // červenec 2027
  dny.forEach((d, i) => {
    const m = sablony.start({ jmeno: "Jan", karavan: "knaus", datum_od: "2027-07-" + (12 + i), datum_do: "2027-07-" + (19 + i) });
    assert.equal(m.subject, "Připomínka: " + d + ". 7. 2027 si přebíráte karavan");
    assert.ok(m.html.includes("si u nás <strong>" + d + ". 7. 2027</strong> přebíráte"));
    assert.ok(m.html.includes("Vracíte ho " + d.replace(/\d+$/, 19 + i) + ". 7. 2027."));
  });
});
test("kdo je v seznamu Neposílat: prosba o recenzi nepřijde, e-maily k rezervaci ano", async () => {
  const { data } = await objednej(); await objednej({ karavan: "burstner", email: "eva@test.cz" });
  await admin("zakaznici.neposilat", { emaily: ["jan@test.cz"], ano: true });
  assert.equal(komu("jan@test.cz").length, 1); stav.maily.length = 0;
  for (const r of stav.tab.rezervace) Object.assign(r, { stav: "potvrzeno", datum_od: dnes(-10), datum_do: dnes(-3) });
  assert.equal((await volej("cron-emaily")).data.odeslano.po, 1);
  assert.deepEqual(komu("jan@test.cz"), []); assert.equal(komu("eva@test.cz").length, 1); assert.match(stav.maily[0].html, /Obchodní sdělení/);
  Object.assign(rez(data.id), { datum_od: dnes(3), datum_do: dnes(9) });
  assert.equal((await volej("cron-emaily")).data.odeslano.start, 1); assert.equal(komu("jan@test.cz").length, 1);
});
test("rezervace: robot z jedné adresy narazí na brzdu, ostatní ne", async () => {
  const posli = (ip, i) => volej("rezervace", { method: "POST", headers: { "x-forwarded-for": ip }, body: { karavan: "knaus", od: dnes(40), do: dnes(47), jmeno: "Robot", telefon: "1", email: "r" + i + "@test.cz" } });
  for (let i = 0; i < 6; i++) assert.equal((await posli("203.0.113.9", i)).status, 200);
  const x = await posli("203.0.113.9", 7); assert.equal(x.status, 429); assert.match(x.data.chyba, /za chvíli/);
  assert.equal(stav.tab.rezervace.length, 6); assert.equal((await posli("203.0.113.10", 8)).status, 200);
});
test("rezervace od externí osoby je označená, od majitele a z webu ne, úprava to nemění", async () => {
  process.env.SPRAVCI_KARAVANU = "spravce@test.cz:camper";
  try {
    const o = { karavan: "camper", stav: "potvrzeno", jmeno: "Jan" }, kdo = () => stav.tab.rezervace.map((r) => r.od_externisty);
    await spravce("rezervace.uloz", { ...o, datum_od: dnes(10), datum_do: dnes(12) }); await admin("rezervace.uloz", { ...o, datum_od: dnes(20), datum_do: dnes(22), od_externisty: true });
    await objednej({ karavan: "camper", od_externisty: true }); assert.deepEqual(kdo(), [true, false, false]);
    const [a, b] = stav.tab.rezervace.map((r) => r.id);
    await admin("rezervace.uloz", { ...o, id: a, datum_od: dnes(10), datum_do: dnes(13) }); await spravce("rezervace.uloz", { ...o, id: b, datum_od: dnes(20), datum_do: dnes(23) });
    assert.deepEqual(kdo(), [true, false, false]);
  } finally { delete process.env.SPRAVCI_KARAVANU; }
});
