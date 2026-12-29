// Atrapa databáze (Supabase REST), banky Fio, brány Comgate a pošty Resend pro testy. Nikam se nepřipojuje.
const crypto = require("crypto");
const DRZI = ["ceka_zaloha", "potvrzeno", "blokace"];
const stav = { tab: {}, maily: [], fio: { pohyby: [], status: 200, dotazu: 0 }, comgate: {}, cislo: 1 };

function vymaz() {
  stav.tab = { rezervace: [], platby: [], akce: [], clanky: [], recenze: [], kempy: [], stari_zakaznici: [], rozesilky: [], rozesilky_maily: [], neposilat: [], navstevy: [], kontrola: [{ klic: "platby", spusteno: "1970-01-01T00:00:00Z", posledni_ok: null, chyba: null, udaje: null }, { klic: "email", spusteno: "1970-01-01T00:00:00Z", posledni_ok: null, chyba: null, udaje: null }] };
  stav.maily.length = 0; stav.klice = {}; stav.udalosti = {}; stav.resend = 200; stav.fio = { pohyby: [], status: 200, dotazu: 0 }; stav.comgate = {}; stav.schranka = { zpravy: [], status: 200 }; stav.seznam = { status: 200, web: { documents: { index: { count: 2, urls: ["https://www.karavanyhelios.cz/", "https://www.karavanyhelios.cz/cenik.html"] }, error: { count: 1, urls: ["https://www.karavanyhelios.cz/stara", "javascript:alert(1)"] }, redirect: { count: 3, urls: [] }, content: { count: 5, urls: [] } }, history: [{ date: "2026-12-20", counts: { indexed: 1 } }, { date: "2026-12-21", counts: { indexed: 2 } }, { date: "2020-01-01", counts: { indexed: 9 } }] }, uvod: { title: "Půjčovna", isIndexed: true, downloadTimestamp: 1766300000, meta: { desc: "Popis" } } }; stav.cislo = 1;
}
function podminka(k, v) {
  const neg = v.startsWith("not."); if (neg) v = v.slice(4);
  const i = v.indexOf("."), op = v.slice(0, i), h = v.slice(i + 1);
  const f = {
    eq: (x) => String(x) === h, neq: (x) => String(x) !== h,
    lt: (x) => x != null && String(x) < h, lte: (x) => x != null && String(x) <= h, gt: (x) => x != null && String(x) > h, gte: (x) => x != null && String(x) >= h,
    in: (x) => h.slice(1, -1).split(",").includes(String(x)), is: (x) => (h === "null" ? x == null : String(x) === h)
  }[op];
  if (!f) throw new Error("atrapa: neznámý filtr " + k + "=" + v);
  return (r) => { if (!(k in r)) throw new Error("atrapa: neznámý sloupec " + k); return f(r[k]) !== neg; };
}
const kolize = (r) => DRZI.includes(r.stav) && stav.tab.rezervace.some((o) => o.id !== r.id && DRZI.includes(o.stav) && o.karavan === r.karavan && o.datum_od < r.datum_do && o.datum_do > r.datum_od);
const VYCHOZI = {
  rezervace: () => ({ kod: crypto.randomUUID(), stav: "poptavka", poznamka: null, prislusenstvi: [], pristaveni_km: 0, pristaveni_odvoz: false, jazyk: "cs", mail_majitel_odeslan: null, vecerni_prevzeti: false, cena: null, zaloha: null, mail_start_odeslan: null, mail_po_odeslan: null, vytvoreno: new Date().toISOString(), potvrzeno_v: null, splatnost: null, zaplaceno_v: null, zaplaceno_jak: null, mail_po_lhute: null, zruseno_proc: null, vraceno_v: null, vraceno_kc: null, od_externisty: false }),
  rozesilky: () => ({ duvod: null, povoleno_vracenych: 0, zamek: "1970-01-01T00:00:00Z", vytvoreno: new Date().toISOString(), dokonceno: null }),
  rozesilky_maily: () => ({ stav: "ceka", pokusy: 0, zkouseno_v: null, odeslano_v: null, kontrola_v: null, resend_id: null }),
  platby: () => ({ url: null, vytvoreno: new Date().toISOString() }),
  kempy: () => ({ fotky: [], tagy: [], publikovano: false, vytvoreno: new Date().toISOString() })
};
function rest(url, o) {
  const t = url.pathname.split("/").pop(), tab = stav.tab[t], prefer = (o.headers && o.headers.prefer) || "";
  if (!tab) return [404, { code: "chybí tabulka " + t }];
  const filtry = [...url.searchParams].filter(([k]) => !["select", "order", "limit", "offset", "on_conflict", "or"].includes(k)).map(([k, v]) => podminka(k, v));
  const sedi = tab.filter((r) => filtry.every((f) => f(r)));
  if (o.method === "POST" && Array.isArray(JSON.parse(o.body))) { // hromadné uložení (upsert podle id)
    for (const b of JSON.parse(o.body)) { const p = b.id && tab.find((r) => r.id === b.id); if (p) Object.assign(p, b); else tab.push(b.id ? b : Object.assign({ id: stav.cislo++ }, VYCHOZI[t] ? VYCHOZI[t]() : {}, b)); }
    return [201, null];
  }
  if (o.method === "POST") {
    const r = Object.assign({ id: stav.cislo++ }, VYCHOZI[t] ? VYCHOZI[t]() : {}, JSON.parse(o.body));
    if (t === "rezervace" && kolize(r)) return [409, { code: "23P01" }];
    if (t === "platby" && tab.some((p) => p.zdroj === r.zdroj && p.externi_id === r.externi_id)) return prefer.includes("ignore-duplicates") ? [200, []] : [409, { code: "23505" }];
    tab.push(r); return [201, prefer.includes("representation") ? [{ ...r }] : null];
  }
  if (o.method === "PATCH") {
    const b = JSON.parse(o.body);
    for (const r of sedi) { const po = Object.assign({}, r, b); if (t === "rezervace" && kolize(po)) return [409, { code: "23P01" }]; }
    sedi.forEach((r) => Object.assign(r, b));
    return [200, prefer.includes("representation") ? sedi.map((r) => ({ ...r })) : null];
  }
  if (o.method === "DELETE") { stav.tab[t] = tab.filter((r) => !sedi.includes(r)); return [204, null]; }
  const [klic, smer] = (url.searchParams.get("order") || "id.asc").split(",")[0].split(".");
  const od = +url.searchParams.get("offset") || 0, max = +url.searchParams.get("limit") || 1000;
  return [200, sedi.map((r) => ({ ...r })).sort((a, b) => (a[klic] < b[klic] ? -1 : a[klic] > b[klic] ? 1 : 0) * (smer === "desc" ? -1 : 1)).slice(od, od + max)];
}

const skutecny = global.fetch;
global.fetch = async (adresa, o = {}) => {
  const url = new URL(adresa), odp = (s, d) => new Response(d == null || s === 204 ? null : JSON.stringify(d), { status: s });
  o = { method: "GET", ...o };
  if (url.host === "db.test") {
    if (url.pathname === "/auth/v1/user") return odp(200, { email: /spravce/.test(o.headers.authorization) ? "spravce@test.cz" : "admin@test.cz" });
    if (url.pathname === "/auth/v1/token") return odp(200, { access_token: "t", refresh_token: "r", expires_in: 36000 });
    if (url.pathname.includes("/rpc/")) return odp(200, { dny: [], stranky: [], zdroje: [], zarizeni: [], udalosti: {} });
    return odp(...rest(url, o));
  }
  if (url.host === "api.resend.com" && url.pathname.startsWith("/emails/receiving")) {
    const s = stav.schranka, id = url.pathname.split("/")[3];
    if (s.status !== 200) return odp(s.status, { name: "restricted_api_key" });
    if (id) return odp(200, s.zpravy.find((m) => m.id === id));
    return odp(200, { data: s.zpravy.map(({ id, to, from, created_at, message_id }) => ({ id, to, from, created_at, message_id })).reverse() });
  }
  if (url.host === "api.resend.com" && o.method === "GET") return odp(200, { last_event: stav.udalosti[url.pathname.split("/")[2]] || "sent" });
  if (url.host === "api.resend.com") {
    const m = JSON.parse(o.body), k = o.headers["idempotency-key"];
    if (stav.resend !== 200) return odp(stav.resend, { name: "chyba" });
    if (k && stav.klice[k]) return odp(200, { id: stav.klice[k] });
    stav.maily.push(m); const id = "m" + stav.maily.length; if (k) stav.klice[k] = id; return odp(200, { id });
  }
  if (url.host === "reporter.seznam.cz") {
    const s = stav.seznam;
    if (s.status !== 200) return odp(s.status, { title: "chyba", description: "key=" + url.searchParams.get("key") });
    return odp(200, url.pathname.endsWith("/document") ? s.uvod : s.web);
  }
  if (url.host === "fioapi.fio.cz") {
    stav.fio.dotazu++;
    if (stav.fio.status !== 200) return odp(stav.fio.status, {});
    const c = (id, value) => (value == null ? null : { value, name: "", id });
    return odp(200, { accountStatement: { info: {}, transactionList: { transaction: stav.fio.pohyby.map((p) => ({ column22: c(22, p.id), column0: c(0, "2026-12-25+0100"), column1: c(1, p.castka), column14: c(14, p.mena || "CZK"), column5: c(5, p.vs), column16: c(16, p.zprava), column25: null, column7: null })) } } });
  }
  if (url.host === "payments.comgate.cz") {
    if (stav.comgate.vypadek) return odp(500, { code: 1500, message: "chyba" });
    const id = (url.pathname.match(/transId\/(.+)\.json/) || [])[1], P = (stav.comgate.platby = stav.comgate.platby || {});
    if (o.method === "POST") { const b = JSON.parse(o.body), n = "AAAA-BBBB-000" + (Object.keys(P).length + 1); P[n] = { ...b, test: String(b.test), price: String(b.price), status: "PENDING" }; return odp(201, { code: 0, message: "OK", transId: n, redirect: "https://payments.comgate.cz/client/" + n }); }
    if (!P[id]) return odp(200, { code: 1400, message: "nenalezeno" });
    if (o.method === "DELETE") { if (P[id].status !== "PENDING") return odp(200, { code: 1400, message: "není pending" }); P[id].status = "CANCELLED"; return odp(200, { code: 0, message: "OK" }); }
    return odp(200, { code: 0, message: "OK", transId: id, ...P[id] });
  }
  return skutecny(adresa, o);
};
Object.assign(process.env, { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "k", SUPABASE_ANON_KEY: "a", ADMIN_EMAILY: "admin@test.cz", RESEND_API_KEY: "r", MAIL_MAJITEL: "majitel@test.cz", WEB_URL: "https://web.test" });
vymaz();

// zavolá serverovou funkci stejně jako Vercel
async function volej(fce, { method = "GET", query = {}, body, headers = {} } = {}) {
  const v = { status: 200, hlavicky: {}, data: undefined };
  const res = { setHeader: (k, h) => { v.hlavicky[k] = h; return res; }, status: (s) => { v.status = s; return res; }, json: (d) => { v.data = JSON.parse(JSON.stringify(d)); return res; }, send: (d) => { v.data = d; return res; }, end: () => res };
  await require("../api/" + fce)({ method, query, body, headers: { host: "zkusebni.test", ...headers } }, res);
  return v;
}
const admin = (akce, data, token = "t") => volej("admin", { method: "POST", body: { akce, ...data }, headers: { authorization: "Bearer " + token } });
const spravce = (akce, data) => admin(akce, data, "spravce"); // správce jednoho karavanu
module.exports = { stav, vymaz, volej, admin, spravce };
