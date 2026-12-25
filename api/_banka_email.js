// Příchozí platby z e-mailů České spořitelny (George → Informační zprávy → Příchozí platby).
// Seznam přeposílá kopie na adresu BANKA_EMAIL u Resendu a web si je při kontrole plateb vyzvedne.
//   BANKA_EMAIL     adresa pro přeposílání, např. banka-x7k2@abcd.resend.app
//   RESEND_CTENI    (nepovinné) klíč Resend s oprávněním „Full access“, když RESEND_API_KEY umí jen odesílat (ve Vercelu je uložený jako RESEND_CTENTI, přejmenovat tajnou hodnotu nejde)
// Z e-mailu se ukládá jen částka, variabilní symbol a výsledek ověření, nikdy text ani jména.
const { db, env, dnes } = require("./_lib");

const M = {
  // Dokud není čtení ověřené na skutečném e-mailu ze spořitelny, web platby sám nepotvrzuje, jen píše majiteli.
  VZOR_OVEREN: false
};

const adresa = () => env("BANKA_EMAIL").trim();
M.nastaveno = () => /^[^\s@]+@[^\s@]+$/.test(adresa());

const ENTITY = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", yacute: "ý", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Yacute: "Ý", ccaron: "č", scaron: "š", rcaron: "ř", zcaron: "ž", ecaron: "ě", ncaron: "ň", uring: "ů", Ccaron: "Č", Scaron: "Š", Rcaron: "Ř", Zcaron: "Ž" };
function cistyText(m) {
  const t = m.text && m.text.trim() ? m.text : String(m.html || "").replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&(\w+);/g, (c, n) => ENTITY[n] || " ");
  return t.normalize("NFC").replace(/[\s\u00a0\u202f\u2009]+/g, " ");
}
function cislo(s) {
  s = s.replace(/\s/g, "");
  return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /\.\d{1,2}$/.test(s) ? s : s.replace(/\./g, ""));
}
const jedina = (a) => { const s = [...new Set(a)]; return s.length === 1 ? s[0] : null; };

// Přečte částku a symbol. Plátce může do zprávy pro příjemce napsat cokoli, proto platí jen jednoznačný e-mail:
// když je v něm víc různých částek nebo symbolů, vrátí null a rozhodne majitel.
M.precti = (m) => {
  const t = ((m.subject || "") + " \n " + cistyText(m)).normalize("NFC");
  const castky = [...t.matchAll(/([+\-−–]?)\s?(\d{1,3}(?:[ .]\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s?(?:Kč|CZK)(?![\p{L}])/giu)]
    .filter((x) => !/z[ůu]statek[^\d]{0,40}$/i.test(t.slice(Math.max(0, x.index - 60), x.index)))
    .map((x) => (/[\-−–]/.test(x[1]) ? -1 : 1) * cislo(x[2]));
  const stitky = [...t.matchAll(/(?:variabiln[íi]\s+symbol|(?<!\p{L})VS)\s*[:\-–]?\s*0*(\d{1,10})(?!\d)/giu)].map((x) => x[1]);
  const volne = [...t.matchAll(/(?<![\d\/\-])77\d{6}(?![\d\/\-])/g)].map((x) => x[0]);
  return {
    prichozi: /p[řr][íi]choz[íi]|p[řr]ips[áa]n|p[řr]ijat|dorazil/i.test(t) && !/odchoz[íi]|odeps[áa]n/i.test(t),
    castka: jedina(castky), vs: jedina(stitky.length ? stitky.concat(volne) : volne)
  };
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
M.nove = async () => {
  const k = await db("kontrola?select=udaje&klic=eq.email");
  if (!k.ok || !k.data[0]) throw new Error("E-maily z banky: v databázi chybí nastavení (supabase/schema.sql).");
  const u = k.data[0].udaje || {}, videne = u.videne || [];
  const s = await resend("?limit=100&to=" + encodeURIComponent(adresa()) + "&start_date=" + dnes(-5));
  const zpravy = [];
  for (const x of (s.data || []).filter((x) => !videne.includes(x.id)).reverse().slice(0, 15)) {
    const m = await resend("/" + encodeURIComponent(x.id));
    const p = M.precti(m);
    zpravy.push({ id: x.id, klic: "email:" + (m.message_id || x.id), kdy: m.created_at || x.created_at, overen: M.overOdesilatele(m), ...p });
  }
  return {
    zpravy, posledni: u.posledni || null,
    hotovo: async () => {
      if (!zpravy.length) return;
      const z = zpravy[zpravy.length - 1], o = zpravy.filter((x) => x.overen && x.prichozi && x.castka > 0).pop();
      const x = await db("kontrola?klic=eq.email", { method: "PATCH", body: { udaje: {
        videne: videne.concat(zpravy.map((x) => x.id)).slice(-500),
        posledni: { kdy: z.kdy, overen: z.overen, prichozi: z.prichozi, castka: z.castka, vs: z.vs },
        funguje: o ? o.kdy : u.funguje || null
      } } });
      if (!x.ok) throw new Error("E-maily z banky: stav se nepodařilo uložit.");
    },
    // aspoň jeden e-mail ze spořitelny už prokazatelně dorazil a šel přečíst
    funguje: !!u.funguje || zpravy.some((x) => x.overen && x.prichozi && x.castka > 0)
  };
};

module.exports = M;
