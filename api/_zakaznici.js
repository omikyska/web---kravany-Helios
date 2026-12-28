// Tabulka zákazníků: noví z potvrzených rezervací + staří nahraní z Webnode. Každý člověk je v ní jednou.
const { randomUUID } = require("crypto");
const { db } = require("./_lib");

const txt = (s, max) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);
const bezHacku = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const cislice = (t) => String(t || "").replace(/\D/g, "").slice(-9);
// telefon bez mezer a předvolby; vymyšlená čísla (777777777) nikoho nespojují
const klicTel = (t) => { const c = cislice(t); return c.length === 9 && !/^(\d)\1+$/.test(c) && c !== "123456789" ? c : ""; };
const bezOpakovani = (pole, klic = (x) => x) => { const uz = new Set(); return pole.filter((x) => { const k = klic(x); return uz.has(k) ? false : uz.add(k); }); };
// Novák / Nováková / Jan Novák: stačí společný začátek jednoho slova. Prázdné jméno sedí ke každému.
function podobneJmeno(a, b) {
  const slova = (s) => bezHacku(s).split(/[^a-z0-9]+/).filter((x) => x.length > 3).map((x) => x.slice(0, 4));
  if (!bezHacku(a) || !bezHacku(b) || bezHacku(a) === bezHacku(b)) return true;
  // jen křestní jméno nebo jen příjmení (Eva a Eva Malá)
  const cela = (s) => bezHacku(s).split(/[^a-z0-9]+/).filter((x) => x.length > 2), [x, y] = [cela(a), cela(b)], [m, v] = x.length < y.length ? [x, y] : [y, x];
  if (m.length && m.every((s) => v.includes(s))) return true;
  const B = slova(b); return slova(a).some((s) => B.includes(s));
}

// Spojí záznamy stejného člověka: stejný e-mail, nebo stejný telefon a podobné jméno
// (jiné jméno na stejném telefonu je jiný člověk, třeba z jedné rodiny). Kdo má jen jméno (nebo místo telefonu vymyšlené číslo), spojí se podle celého jména.
function spoj(seznam) {
  const otec = seznam.map((_, i) => i);
  const koren = (i) => { while (otec[i] !== i) i = otec[i] = otec[otec[i]]; return i; };
  const spojit = (a, b) => { a = koren(a); b = koren(b); otec[Math.max(a, b)] = Math.min(a, b); };
  const maily = new Map(), telefony = new Map(), jmena = new Map();
  seznam.forEach((z, i) => {
    z.emaily.forEach((e) => { if (maily.has(e)) spojit(maily.get(e), i); else maily.set(e, i); });
    z.telefony.map(klicTel).filter(Boolean).forEach((t) => {
      const s = telefony.get(t) || []; s.forEach((j) => { if (podobneJmeno(seznam[j].jmeno, z.jmeno)) spojit(j, i); }); telefony.set(t, s.concat(i));
    });
    const j = bezHacku(z.jmeno); if (j && !jmena.has(j)) jmena.set(j, i);
  });
  seznam.forEach((z, i) => { if (!z.emaily.length && !z.telefony.some(klicTel)) { const j = jmena.get(bezHacku(z.jmeno)); if (j != null) spojit(j, i); } });
  const lide = new Map();
  seznam.forEach((z, i) => { const k = koren(i); lide.set(k, (lide.get(k) || []).concat(z)); });
  return [...lide.values()].map((s) => ({
    jmeno: (s.find((z) => z.jmeno) || {}).jmeno || "",
    emaily: bezOpakovani(s.flatMap((z) => z.emaily)),
    telefony: bezOpakovani(s.flatMap((z) => z.telefony), (t) => klicTel(t) || t),
    pujceni: bezOpakovani(s.flatMap((z) => z.pujceni), (p) => JSON.stringify(p)),
    stare: s.flatMap((z) => z.stare || [])
  }));
}

// Supabase vrací nejvýš 1000 řádků najednou
async function vsechny(dotaz) {
  let vse = [];
  for (let i = 0; ; i += 1000) {
    const x = await db(dotaz + "&limit=1000&offset=" + i);
    if (!x.ok) throw new Error("Zákazníci: databáze " + x.status);
    vse = vse.concat(x.data);
    if (x.data.length < 1000) return vse;
  }
}
const stari = async () => (await vsechny("stari_zakaznici?select=id,jmeno,emaily,telefony,pujceni&order=id.asc")).map(({ id, ...z }) => ({ ...z, stare: [id] }));

// Potvrzená rezervace (čeká na zálohu i zaplacená) zapíše zákazníka sama. Zrušené se nepočítají.
async function seznam() {
  const [r, s] = await Promise.all([vsechny("rezervace?select=id,jmeno,email,telefon,karavan,datum_od,datum_do,cena&stav=in.(ceka_zaloha,potvrzeno)&order=datum_od.desc,id.desc"), stari()]);
  const novi = r.map((x) => ({ jmeno: x.jmeno || "", emaily: x.email ? [x.email.trim().toLowerCase()] : [], telefony: x.telefon ? [x.telefon] : [], pujceni: [{ id: x.id, karavan: x.karavan, od: x.datum_od, do: x.datum_do, cena: x.cena || 0 }] }));
  return spoj(novi.concat(s));
}

// Kolikrát už u nás zákazník byl před touhle rezervací (0 = poprvé). null = rezervace v tabulce není.
async function drive(id) {
  const z = (await seznam()).find((x) => x.pujceni.some((p) => p.id === id));
  return z ? z.pujceni.length - 1 : null;
}

// Staří zákazníci z nahraného souboru. Stejný soubor jde nahrát znovu, nikdo se nezdvojí.
async function nahraj(radky) {
  const platne = radky.map((r) => ({
    jmeno: txt(r && r.jmeno, 160),
    emaily: bezOpakovani((String((r && r.email) || "").toLowerCase().match(/[^\s,;<>()"']+@[^\s,;<>()"']+\.[^\s,;<>()"']+/g) || []).map((e) => e.slice(0, 160))),
    telefony: bezOpakovani(String((r && r.telefon) || "").split(/[,;/]| a /).map((t) => txt(t, 40)).filter((t) => cislice(t).length >= 6), (t) => klicTel(t) || t),
    pujceni: [txt(r && r.pujceni, 300)].filter(Boolean)
  })).filter((z) => z.jmeno || z.emaily.length || z.telefony.length);
  const predtim = (await seznam()).length;
  const puvodni = await stari(), podle = new Map(puvodni.map((z) => [z.stare[0], z]));
  const ulozit = [], smazat = [];
  for (const { stare, ...z } of spoj(puvodni.concat(platne))) {
    const p = podle.get(stare[0]);
    if (p && stare.length === 1 && ["jmeno", "emaily", "telefony", "pujceni"].every((k) => JSON.stringify(p[k]) === JSON.stringify(z[k]))) continue;
    ulozit.push({ id: stare[0] || randomUUID(), ...z }); smazat.push(...stare.slice(1));
  }
  if (ulozit.length) {
    const x = await db("stari_zakaznici?on_conflict=id", { method: "POST", body: ulozit, prefer: "resolution=merge-duplicates,return=minimal" });
    if (!x.ok) throw new Error("Zákazníci: uložení " + x.status);
  }
  if (smazat.length) await smaz(smazat);
  const pridano = Math.max(0, (await seznam()).length - predtim);
  return { pridano, navic: platne.length - pridano, prazdne: radky.length - platne.length };
}
async function smaz(ids) {
  for (let i = 0; i < ids.length; i += 100) {
    const x = await db("stari_zakaznici?id=in.(" + ids.slice(i, i + 100).join(",") + ")", { method: "DELETE" });
    if (!x.ok) throw new Error("Zákazníci: smazání " + x.status);
  }
}

module.exports = { spoj, vsechny, drive, seznam, nahraj, smaz };
