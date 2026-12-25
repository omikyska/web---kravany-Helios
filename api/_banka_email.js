// Příchozí platby z e-mailů České spořitelny (George → Informační zprávy → Příchozí platby).
// Seznam přeposílá kopie na adresu BANKA_EMAIL u Resendu a web si je při kontrole plateb vyzvedne.
//   BANKA_EMAIL     adresa pro přeposílání, např. banka-x7k2@abcd.resend.app
//   RESEND_CTENI    (nepovinné) klíč Resend s oprávněním „Full access“, když RESEND_API_KEY umí jen odesílat (ve Vercelu je uložený jako RESEND_CTENTI, přejmenovat tajnou hodnotu nejde)
// Z e-mailu se ukládá jen částka, variabilní symbol a výsledek ověření, nikdy text ani jména.
const { db, env, dnes } = require("./_lib");

const M = {
  // Čtení je ověřené na skutečném přeposlaném e-mailu (25. 12. 2026). Kdyby spořitelna změnila podobu e-mailů,
  // přepněte na false: web pak platby sám nepotvrzuje ani nic neruší, jen píše majiteli.
  VZOR_OVEREN: true
};

const adresa = () => env("BANKA_EMAIL").trim();
M.nastaveno = () => /^[^\s@]+@[^\s@]+$/.test(adresa());

const ENTITY = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", yacute: "ý", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Yacute: "Ý", ccaron: "č", scaron: "š", rcaron: "ř", zcaron: "ž", ecaron: "ě", ncaron: "ň", uring: "ů", Ccaron: "Č", Scaron: "Š", Rcaron: "Ř", Zcaron: "Ž" };
function zHtml(html) {
  return String(html || "").replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&(\w+);/g, (c, n) => ENTITY[n] || " ");
}
const uprav = (t) => String(t || "").normalize("NFC").replace(/[\s\u00a0\u202f\u2009*]+/g, " ");
function cislo(s) {
  s = s.replace(/\s/g, "");
  return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /\.\d{1,2}$/.test(s) ? s : s.replace(/\./g, ""));
}
const jedina = (a) => { const s = [...new Set(a)]; return s.length === 1 ? s[0] : null; };

// Čte e-mail „Přišla platba“ podle popisků v části Informace o transakci:
//   Směr platby: příchozí / Číslo účtu: … / Částka v měně účtu: 1,00 Kč / Variabilní symbol: … / Zpráva pro příjemce: …
// Zprávu pro příjemce píše plátce a může v ní být cokoli, proto se údaje berou jen z textu před ní
// a každý popisek tam smí být jen jednou. Ze zprávy se bere nanejvýš symbol, když ho plátce nevyplnil do své kolonky.
function zTextu(text) {
  const [t, ...zbytek] = uprav(text).split(/Zpráva pro příjemce ?:/i), zprava = zbytek.join(" ");
  const pole = (popisek, hodnota) => {
    const a = [...t.matchAll(new RegExp("(?<!\\p{L})" + popisek + " ?: ?(" + hodnota + ")?", "giu"))];
    return a.length === 1 && a[0][1] ? a[0][1] : null;
  };
  const castka = pole("Částka v měně účtu", "-?\\d[\\d .]*(?:,\\d{1,2})? ?(?:Kč|CZK)(?!\\p{L})");
  const ucet = pole("Číslo účtu", "(?:\\d{1,6}-)?\\d{2,10}/\\d{4}(?!\\d)");
  let vs = (pole("Variabilní symbol", "\\d{1,10}(?!\\d)") || "").replace(/^0+/, "") || null;
  if (!/^77\d{6}$/.test(vs || "")) vs = jedina([...zprava.matchAll(/(?<![\d\/\-])77\d{6}(?![\d\/\-])/g)].map((x) => x[0])) || vs;
  return {
    prichozi: /^příchozí$/i.test(pole("Směr platby", "\\p{L}+") || ""),
    castka: castka ? cislo(castka.replace(/Kč|CZK/i, "")) : null, vs, ucet: ucet ? ucet.replace(/^0+-/, "").replace(/(^|-)0+/g, "$1") : null
  };
}
M.precti = (m) => {
  const a = zTextu(m.text);
  return a.prichozi && a.castka && a.ucet ? a : zTextu(m.html ? zHtml(m.html) : m.text);
};

// Odesílatel: doména spořitelny a ověření, které spočítal přijímací server (z hlaviček zprávy se nebere).
M.overOdesilatele = (m) => {
  const od = String(m.from || "").trim(), a = (od.match(/<([^<>]+)>$/) || [null, od])[1].toLowerCase(), o = m.authentication || {};
  return /^[^\s@<>,;]+@(?:[a-z0-9-]+\.)*csas\.cz$/.test(a) && (o.dkim === "pass" || o.dmarc === "pass");
};

async function resend(cesta) {
  const r = await fetch("https://api.resend.com/emails/receiving" + cesta, { headers: { authorization: "Bearer " + (env("RESEND_CTENI") || env("RESEND_CTENTI") || env("RESEND_API_KEY")) } });
  if (r.ok) return r.json();
  const j = await r.json().catch(() => ({}));
  throw new Error(r.status === 401 || r.status === 403 ? "E-maily z banky nejde číst: klíč Resend umí jen odesílat. Doplňte RESEND_CTENI (README, část Platby)." : "E-maily z banky se nepodařilo načíst (" + r.status + " " + (j.name || "") + ").");
}

// Vrátí nové e-maily. Po zpracování je potřeba zavolat hotovo(), jinak přijdou příště znovu.
// nasUcet = číslo účtu z nastavení; e-mail o platbě na jiný účet se nebere jako záloha.
M.nove = async (nasUcet) => {
  const k = await db("kontrola?select=udaje&klic=eq.email");
  if (!k.ok || !k.data[0]) throw new Error("E-maily z banky: v databázi chybí nastavení (supabase/schema.sql).");
  const u = k.data[0].udaje || {}, videne = u.videne || [];
  // bez filtru na adresáta: přeposlaný e-mail může mít v kolonce Komu původní adresu ze Seznamu
  const s = await resend("?limit=100&start_date=" + dnes(-5));
  const zpravy = [];
  for (const x of (s.data || []).filter((x) => !videne.includes(x.id)).reverse().slice(0, 15)) {
    const m = await resend("/" + encodeURIComponent(x.id));
    const { ucet, ...p } = M.precti(m);
    zpravy.push({ id: x.id, klic: "email:" + (m.message_id || x.id), kdy: m.created_at || x.created_at, overen: M.overOdesilatele(m), nasUcet: !!ucet && ucet === nasUcet, ...p });
  }
  return {
    zpravy, posledni: u.posledni || null,
    hotovo: async () => {
      if (!zpravy.length) return;
      const z = zpravy[zpravy.length - 1], o = zpravy.filter((x) => x.overen && x.nasUcet && x.prichozi && x.castka > 0).pop();
      const x = await db("kontrola?klic=eq.email", { method: "PATCH", body: { udaje: {
        videne: videne.concat(zpravy.map((x) => x.id)).slice(-500),
        posledni: { kdy: z.kdy, overen: z.overen, nasUcet: z.nasUcet, prichozi: z.prichozi, castka: z.castka, vs: z.vs },
        funguje: o ? o.kdy : u.funguje || null
      } } });
      if (!x.ok) throw new Error("E-maily z banky: stav se nepodařilo uložit.");
    },
    // aspoň jeden e-mail ze spořitelny už prokazatelně dorazil a šel přečíst
    funguje: !!u.funguje || zpravy.some((x) => x.overen && x.nasUcet && x.prichozi && x.castka > 0)
  };
};

module.exports = M;
