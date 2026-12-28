// E-mail všem zákazníkům: posílá se po pár kusech, nikomu dvakrát. Spuštění: node --test test/rozesilka.test.js
const { test, beforeEach } = require("node:test"), assert = require("node:assert/strict");
const { stav, vymaz, admin, spravce, volej } = require("./atrapa.js");
const R = require("../api/_rozesilka.js");
R.rozestup = 0; R.domenaMaPostu = async (d) => d !== "neni.test";
beforeEach(vymaz);

const PO = Date.parse("2027-01-04T09:00:00Z"); // 10 hodin v Česku
const kolem = async (od, n) => { let s = 0; for (let i = 0; i < n; i++) s += (await R.krok(od + i * 600000)).odeslano; return s; };
const lide = (n) => admin("zakaznici.nahraj", { radky: Array.from({ length: n }, (_, i) => ({ jmeno: "Zákazník " + i, email: "z" + i + "@test.cz", pujceni: "Eriba " + (2018 + (i % 9)) })) });
const PF = { predmet: "PF 2027", text: "Milí zákazníci,\nděkujeme.\n\nKrásný rok <3" };
const prehled = async () => (await admin("rozesilka.stav")).data;

test("každý dostane vlastní e-mail jednou, nejvýš 80 za den, a pak je hotovo", async () => {
  await lide(100);
  assert.equal((await admin("rozesilka.start", PF)).data.pocet, 100);
  assert.equal((await admin("rozesilka.start", PF)).status, 400); // druhá naráz nejde
  assert.equal(await kolem(PO, 1), 3);
  assert.equal(await kolem(PO + 600000, 50), 77); assert.equal(stav.maily.length, 80);
  assert.equal(await kolem(PO + 864e5, 12), 20);
  assert.ok(stav.maily.every((m) => m.to.length === 1 && !m.bcc && !m.cc)); assert.equal(new Set(stav.maily.map((m) => m.to[0])).size, 100);
  const p = (await prehled()).posledni; assert.equal(p.stav, "hotovo"); assert.equal(p.pocty.odeslano, 100); assert.equal(p.pocty.ceka, 0);
  assert.equal((await admin("rozesilka.start", PF)).status, 200); // příští rok jde znovu
});
test("první jdou poslední zákazníci, dopis má text i podpis a nic nerozbije", async () => {
  await admin("zakaznici.nahraj", { radky: [{ jmeno: "Dávný", email: "d@test.cz", pujceni: "Knaus 2018" }, { jmeno: "Nový", email: "n@test.cz", pujceni: "Eriba 2026" }] });
  await admin("rozesilka.start", { ...PF, priloha: { nazev: "pf 2027.png", typ: "image/png", data: "iVBORw0KGgo=" } }); await R.krok(PO);
  const m = stav.maily[0]; assert.equal(m.to[0], "n@test.cz"); assert.equal(m.subject, "PF 2027"); assert.match(m.html, /Krásný rok &lt;3/); assert.match(m.html, /cid:priloha/); assert.match(m.text, /Neposílat/);
  assert.equal(m.attachments[0].filename, "pf 2027.png"); assert.equal(m.attachments[0].content_id, "priloha"); assert.equal(m.reply_to, "majitel@test.cz");
});
test("v noci se neposílá a dvě zavolání naráz nepošlou dvakrát", async () => {
  await lide(10); await admin("rozesilka.start", PF);
  assert.equal((await R.krok(Date.parse("2027-01-04T02:00:00Z"))).odeslano, 0); assert.equal((await R.krok(Date.parse("2027-01-04T20:00:00Z"))).odeslano, 0);
  const v = await Promise.all([R.krok(PO), R.krok(PO)]); assert.equal(v[0].odeslano + v[1].odeslano, 3); assert.equal(stav.maily.length, 3);
});
test("pozastavit, pokračovat, zrušit", async () => {
  await lide(10); await admin("rozesilka.start", PF); const id = (await prehled()).posledni.id;
  await admin("rozesilka.pauza", { id }); assert.equal(await kolem(PO, 3), 0);
  await admin("rozesilka.pokracuj", { id }); assert.equal(await kolem(PO + 36e5, 1), 3);
  await admin("rozesilka.zrus", { id }); assert.equal(await kolem(PO + 72e5, 3), 0); assert.equal((await admin("rozesilka.pokracuj", { id })).status, 400);
});
test("vrácené e-maily: adresa se příště vynechá, při větším počtu se rozesílka sama zastaví", async () => {
  await lide(40); await admin("rozesilka.start", PF); await kolem(PO, 2);
  ["m1", "m2", "m3", "m4"].forEach((i) => (stav.udalosti[i] = "bounced")); ["m5", "m6"].forEach((i) => (stav.udalosti[i] = "delivered"));
  await kolem(PO + 24e5, 2); const p = await prehled();
  assert.equal(p.posledni.stav, "pauza"); assert.match(p.posledni.duvod, /Vrátilo se 4/); assert.equal(p.posledni.pocty.vraceno, 4); assert.equal(p.posledni.pocty.doruceno, 2);
  assert.equal(p.vynechano, 4); assert.equal(p.adres, 36);
  await admin("rozesilka.pokracuj", { id: p.posledni.id }); assert.ok((await kolem(PO + 72e5, 2)) > 0);
});
test("kdo nechce, nedostane; adresa s neexistující doménou se přeskočí", async () => {
  await lide(3); await admin("zakaznici.nahraj", { radky: [{ jmeno: "Překlep", email: "x@neni.test" }] });
  assert.equal((await admin("zakaznici.neposilat", { emaily: ["z1@test.cz"], ano: true })).status, 200);
  assert.equal((await admin("zakaznici.seznam")).data.neposilat[0].email, "z1@test.cz");
  assert.equal((await admin("rozesilka.start", PF)).data.pocet, 3); await admin("zakaznici.neposilat", { emaily: ["z2@test.cz"], ano: true });
  await kolem(PO, 3); assert.deepEqual(stav.maily.map((m) => m.to[0]), ["z0@test.cz"]); assert.equal((await prehled()).posledni.pocty.vynechano, 2);
  await admin("zakaznici.neposilat", { emaily: ["z1@test.cz"], ano: false }); assert.equal(stav.tab.neposilat.some((x) => x.email === "z1@test.cz"), false);
});
test("výpadek nebo limit u Resendu: nic se neztratí a nepošle dvakrát", async () => {
  await lide(5); await admin("rozesilka.start", PF);
  stav.resend = 429; assert.equal(await kolem(PO, 2), 0); stav.resend = 200;
  assert.equal(await kolem(PO + 36e5, 1), 3);
  // spadlo to po odeslání, ale před zápisem: klíč zabrání druhému e-mailu
  Object.assign(stav.tab.rozesilky_maily.find((m) => m.stav === "odeslano"), { stav: "odesila", zkouseno_v: "2027-01-04T09:00:00.000Z" });
  await kolem(PO + 72e5, 3); assert.equal(stav.maily.length, 5); assert.equal((await prehled()).posledni.stav, "hotovo");
});
test("zkušební e-mail jde jen na zadanou adresu; špatné zadání a cizí přístup neprojdou", async () => {
  await lide(3);
  assert.equal((await admin("rozesilka.zkusebni", { ...PF, email: "ja@test.cz" })).status, 200); assert.deepEqual(stav.maily.map((m) => m.to), [["ja@test.cz"]]);
  for (const x of [{ ...PF, predmet: "" }, { ...PF, text: " " }, { ...PF, priloha: { nazev: "a.exe", typ: "application/x-msdownload", data: "AAAA" } }, { ...PF, priloha: { nazev: "a.png", typ: "image/png", data: "A".repeat(4300000) } }]) assert.equal((await admin("rozesilka.start", x)).status, 400);
  assert.equal((await admin("rozesilka.zkusebni", { ...PF, email: "a,b@test.cz" })).status, 400);
  process.env.SPRAVCI_KARAVANU = "spravce@test.cz:eriba";
  try { for (const a of ["rozesilka.stav", "rozesilka.start", "zakaznici.neposilat"]) assert.equal((await spravce(a, PF)).status, 403); } finally { delete process.env.SPRAVCI_KARAVANU; }
  assert.equal(stav.tab.rozesilky.length, 0); assert.equal(stav.maily.length, 1);
});
test("/api/kontrola posílá i při výpadku plateb", async () => {
  await lide(3); await admin("rozesilka.start", PF); stav.tab.kontrola = undefined;
  const k = R.krok; assert.equal((await volej("kontrola")).status, 500); assert.equal(typeof k, "function");
  const h = +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Prague", hour: "2-digit", hourCycle: "h23" }).format(new Date());
  assert.equal(stav.maily.length, h >= 8 && h < 20 ? 3 : 0);
});
