// Společné funkce pro serverové části webu (Vercel Functions).
// Nastavení se bere z proměnných prostředí ve Vercelu (Settings → Environment Variables):
//   SUPABASE_URL               adresa projektu Supabase
//   SUPABASE_SERVICE_ROLE_KEY  tajný klíč „service_role“ (nikdy nedávat do kódu webu!)
//   RESEND_API_KEY             klíč ze služby resend.com pro odesílání e-mailů
//   MAIL_FROM                  odesílatel, např. "Karavany Helios <rezervace@karavanyhelios.cz>"
//   MAIL_MAJITEL               kam chodí upozornění na nové rezervace (výchozí karavanyhelios@seznam.cz)
//   WEB_URL                    adresa webu, např. https://www.karavanyhelios.cz
//   CRON_SECRET                libovolné dlouhé heslo, chrání denní rozesílání e-mailů
//   GOOGLE_RECENZE_URL         odkaz na napsání recenze na Googlu (z Firemního profilu Google: „Požádat o recenze“)
//   PRIPOMENUTI_DNI            kolik dní před převzetím poslat připomínku (výchozí 2)
//   RECENZE_PO_DNECH           kolik dní po vrácení poslat prosbu o recenzi (výchozí 3)
//   SUPABASE_ANON_KEY          veřejný klíč „anon“ (Supabase → Project Settings → API), používá ho přihlášení do administrace
//   ADMIN_EMAILY               e-maily, které smí do administrace, oddělené čárkou (např. "majitel@seznam.cz, pomocnik@gmail.com")

const cenik = require("../js/cenik.js");

const env = (k, d) => process.env[k] || d || "";
const MAJITEL = () => env("MAIL_MAJITEL", "karavanyhelios@seznam.cz");
const WEB = () => env("WEB_URL", "https://www.karavanyhelios.cz").replace(/\/$/, "");
const TELEFON = "602 432 232";

function nastaveno() {
  return !!(env("SUPABASE_URL") && env("SUPABASE_SERVICE_ROLE_KEY"));
}

// Dotaz na databázi přes REST rozhraní Supabase
async function db(cesta, { method = "GET", body, prefer } = {}) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(env("SUPABASE_URL").replace(/\/$/, "") + "/rest/v1/" + cesta, {
    method,
    headers: {
      apikey: key,
      authorization: "Bearer " + key,
      "content-type": "application/json",
      ...(prefer ? { prefer } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { ok: r.ok, status: r.status, data };
}

async function posliMail({ to, subject, html, replyTo }) {
  if (!env("RESEND_API_KEY")) { console.log("E-mail neodeslán (chybí RESEND_API_KEY):", subject, to); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env("RESEND_API_KEY"), "content-type": "application/json" },
    body: JSON.stringify({
      from: env("MAIL_FROM", "Karavany Helios <onboarding@resend.dev>"),
      to: [to],
      subject,
      html,
      reply_to: replyTo || MAJITEL()
    })
  });
  if (!r.ok) console.error("Resend chyba", r.status, await r.text());
  return r.ok;
}

// Dnešní datum v Česku jako RRRR-MM-DD
function dnes(posun = 0) {
  const d = new Date(Date.now() + posun * 86400000);
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" }).format(d);
}

function datum(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dny = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];
  return dny[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + " " + d + ". " + m + ". " + y;
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function mistoPredani(karavan) {
  return karavan === "camper"
    ? "v Jindřichově Hradci (přesné místo vám upřesníme telefonem)"
    : "na letišti v Plané u Českých Budějovic";
}

// Jednotný vzhled e-mailů
function obal(nadpis, obsah, bezPodpisu) {
  return `<!doctype html><html lang="cs"><body style="margin:0;background:#f3f9fd;font-family:Arial,Helvetica,sans-serif;color:#1f2d3a">
<div style="max-width:600px;margin:0 auto;padding:24px 16px">
  <div style="background:#1d4a6d;color:#fff;border-radius:14px 14px 0 0;padding:22px 28px">
    <div style="font-size:13px;letter-spacing:.1em;text-transform:uppercase;color:#f6c66a">Karavany Helios</div>
    <div style="font-size:22px;font-weight:bold;margin-top:6px">${nadpis}</div>
  </div>
  <div style="background:#fff;border-radius:0 0 14px 14px;padding:26px 28px;line-height:1.6;font-size:15px">
    ${obsah}
    ${bezPodpisu ? "" : `    <p style="margin-top:28px">S pozdravem<br><strong>Jaroslav Mikyška</strong><br>Karavany Helios · <a href="tel:+420602432232" style="color:#8b5e34">${TELEFON}</a></p>
`}
  </div>
  <p style="font-size:12px;color:#6b7c8a;text-align:center;margin-top:14px">Karavany Helios, Polní 360, 370 01 Litvínovice · <a href="${WEB()}" style="color:#6b7c8a">${WEB().replace(/^https?:\/\//, "")}</a></p>
</div></body></html>`;
}

function tabulkaCeny(v) {
  const radky = v.radky.map((r) => `<tr><td style="padding:4px 0">${esc(r.text)}</td><td style="padding:4px 0;text-align:right;white-space:nowrap">${r.castka < 0 ? "−" + cenik.kc(-r.castka) : cenik.kc(r.castka)}</td></tr>`).join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:12px 0">${radky}
    <tr><td style="padding:10px 0 0;border-top:1px solid #dbe9f4"><strong>Celkem</strong></td><td style="padding:10px 0 0;border-top:1px solid #dbe9f4;text-align:right"><strong style="font-size:18px;color:#8b5e34">${cenik.kc(v.celkem)}</strong></td></tr></table>`;
}

const sablony = {
  // hned po odeslání rezervace – zákazníkovi
  prijato(r, v) {
    return {
      subject: `Rezervaci jsme přijali (čeká na potvrzení): ${v.karavan}, ${datum(r.datum_od)}`,
      html: obal("Rezervaci jsme přijali, zatím není potvrzená", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>děkujeme za rezervaci. <strong>Zatím není potvrzená</strong>, potvrdíme ji co nejdříve. Karavan <strong>${esc(v.karavan)}</strong> vám držíme od <strong>${datum(r.datum_od)}</strong> do <strong>${datum(r.datum_do)}</strong>.</p>
        ${tabulkaCeny(v)}
        <p><strong>Co bude dál:</strong> do 24 hodin se vám ozveme a pošleme údaje k platbě zálohy (${cenik.kc(v.zaloha)}). Po zaplacení zálohy rezervaci potvrdíme a přijde vám e-mail „Rezervace potvrzena“. Do té doby je rezervace předběžná, termín vám držíme 14 dní.</p>
        <p>Pokud se vám něco změnilo, stačí odpovědět na tento e-mail nebo zavolat.</p>`)
    };
  },
  // hned po odeslání rezervace – majiteli
  majitel(r, v) {
    return {
      subject: `Nová rezervace: ${v.karavan}, ${r.datum_od} až ${r.datum_do}`,
      html: obal("Nová rezervace z webu", `
        <p><strong>${esc(v.karavan)}</strong><br>${datum(r.datum_od)} až ${datum(r.datum_do)}</p>
        <p>${esc(r.jmeno)}<br><a href="tel:${esc(r.telefon)}">${esc(r.telefon)}</a><br><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></p>
        ${r.poznamka ? `<p><em>Poznámka:</em> ${esc(r.poznamka)}</p>` : ""}
        ${tabulkaCeny(v)}
        <p style="font-size:13px;color:#6b7c8a">Termín je v kalendáři na webu zablokovaný. Po zaplacení zálohy rezervaci potvrďte v <a href="${WEB()}/admin.html">administraci webu</a>. Jen potvrzeným rezervacím chodí připomínka před převzetím a e-mail po návratu. Zrušením rezervace se termín uvolní.</p>`, true)
    };
  },
  // po zrušení rezervace v administraci (když správce zaškrtne poslání e-mailu)
  zruseno(r, zprava) {
    const k = cenik.CENIK.karavany[r.karavan];
    return {
      subject: `Rezervace zrušena: ${k ? k.nazev : r.karavan}, ${datum(r.datum_od)}`,
      html: obal("Rezervace je zrušená", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>vaše rezervace karavanu <strong>${esc(k ? k.nazev : r.karavan)}</strong> na termín <strong>${datum(r.datum_od)} až ${datum(r.datum_do)}</strong> byla zrušena.</p>
        ${zprava ? `<p style="background:#f3f9fd;border-left:4px solid #1d4a6d;padding:10px 14px;border-radius:6px">${esc(zprava).replace(/\n/g, "<br>")}</p>` : ""}
        <p>Pokud jde o omyl, máte dotaz, nebo jste už platili zálohu, stačí odpovědět na tento e-mail nebo zavolat a domluvíme se.</p>
        <p>Budeme rádi, když si u nás vyberete jiný termín: <a href="${WEB()}/obsazenost.html" style="color:#8b5e34">volné termíny a cena</a>.</p>`)
    };
  },
  // po potvrzení v administraci (zaplacená záloha)
  potvrzeno(r) {
    const k = cenik.CENIK.karavany[r.karavan];
    return {
      subject: `Rezervace potvrzena: ${k ? k.nazev : r.karavan}, ${datum(r.datum_od)}`,
      html: obal("Rezervace je potvrzená", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>děkujeme, zálohu jsme přijali a rezervace je <strong>závazně potvrzená</strong>.</p>
        <p><strong>${esc(k ? k.nazev : r.karavan)}</strong><br>převzetí ${datum(r.datum_od)}, vrácení ${datum(r.datum_do)}${r.cena ? `<br>cena celkem ${cenik.kc(r.cena)}` : ""}</p>
        <p>Dva dny před převzetím vám pošleme připomínku s tím, co si vzít s sebou. Kdyby se cokoliv změnilo, stačí odpovědět na tento e-mail nebo zavolat.</p>`)
    };
  },
  // připomínka před převzetím
  start(r) {
    return {
      subject: `Připomínka: ${datum(r.datum_od)} si přebíráte karavan`,
      html: obal("Brzy vyrážíte", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>připomínáme, že si u nás <strong>${datum(r.datum_od)}</strong> přebíráte karavan <strong>${esc(cenik.CENIK.karavany[r.karavan] ? cenik.CENIK.karavany[r.karavan].nazev : r.karavan)}</strong>. Vracíte ho ${datum(r.datum_do)}. Těšíme se na vás. Pro jistotu shrnujeme, co se bude hodit:</p>
        <ul style="padding-left:20px">
          <li><strong>Kde:</strong> ${r.pristaveni_km ? "karavan vám přivezeme na domluvené místo" : mistoPredani(r.karavan)}, v čase, na kterém jsme se domluvili. Kdyby se něco změnilo, zavolejte.</li>
          <li><strong>Na předání si vyhraďte asi 40 minut.</strong> Ukážeme vám obsluhu karavanu a podepíšeme smlouvu.</li>
          <li><strong>S sebou:</strong> občanský a řidičský průkaz a vratnou kauci (10 000 nebo 15 000 Kč podle karavanu).</li>
          <li><strong>Auto:</strong> aby lednička a světla fungovaly i za jízdy, musí mít funkční 13pólovou zásuvku.</li>
          <li><strong>Do karavanu si vezměte</strong> jen jídlo, oblečení a vlastní peřiny nebo spacáky. Nádobí, prostěradla i kabel na elektřinu v něm najdete.</li>
        </ul>
        <p>Tipy, kam vyrazit, najdete na <a href="${WEB()}/tipy.html" style="color:#8b5e34">našem webu</a>. Kdyby cokoliv, volejte na ${TELEFON}.</p>`)
    };
  },
  // den po vrácení
  po(r) {
    return {
      subject: "Jak se vám s karavanem líbilo?",
      html: obal("Jak se vám líbilo?", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>děkujeme, že jste vyrazili s naším karavanem. Doufáme, že se vám dovolená vydařila.</p>
        ${env("GOOGLE_RECENZE_URL") ? `<p>Moc by nám pomohlo, kdybyste o nás napsali pár slov na Googlu. Ostatním to usnadní výběr a nám udělá radost.</p>
        <p style="text-align:center;margin:24px 0"><a href="${env("GOOGLE_RECENZE_URL")}" style="background:#8b5e34;color:#fff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:999px;display:inline-block">Napsat recenzi na Googlu</a></p>
        <p>Připomínky, co bychom mohli zlepšit, nám klidně napište i v odpovědi na tento e-mail.</p>` : `<p>Moc by nám pomohlo, kdybyste nám napsali, jak jste byli spokojení a co bychom mohli zlepšit. Stačí <strong>odpovědět na tento e-mail</strong>.</p>`}
        <p>Budeme rádi, když s námi zase někdy vyrazíte.</p>`)
    };
  }
};

// Příslušenství: kolik kusů je v termínu volných (počítají se jen potvrzené rezervace).
// bezId = rezervace, která se právě upravuje/potvrzuje (sama sebe nepočítá).
async function volneVybaveni(od, doo, bezId) {
  let q = "rezervace?select=id,datum_od,datum_do,prislusenstvi&stav=eq.potvrzeno&datum_od=lt." + doo + "&datum_do=gt." + od;
  if (bezId) q += "&id=neq." + parseInt(bezId, 10);
  const x = await db(q);
  if (!x.ok) return null;
  return cenik.volneVybaveni(x.data.map((r) => ({ od: r.datum_od, do: r.datum_do, prislusenstvi: r.prislusenstvi })), od, doo);
}
// Vrátí text chyby, pokud některé vybrané příslušenství v termínu už není volné, jinak null.
async function chybiVybaveni(ids, od, doo, bezId) {
  if (!ids || !ids.length) return null;
  const volne = await volneVybaveni(od, doo, bezId);
  if (!volne) return null;
  const chybi = ids.filter((id) => volne[id] < 1).map((id) => (cenik.CENIK.prislusenstvi.find((p) => p.id === id) || { nazev: id }).nazev);
  return chybi.length ? chybi : null;
}

// Přihlášený administrátor: ověří přihlášení u Supabase a e-mail v seznamu ADMIN_EMAILY.
async function overAdmina(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || !nastaveno()) return null;
  const r = await fetch(env("SUPABASE_URL").replace(/\/$/, "") + "/auth/v1/user", {
    headers: { apikey: env("SUPABASE_ANON_KEY") || env("SUPABASE_SERVICE_ROLE_KEY"), authorization: "Bearer " + token }
  });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  const povoleni = env("ADMIN_EMAILY").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  return u && u.email && povoleni.includes(u.email.toLowerCase()) ? u : null;
}

module.exports = { cenik, nastaveno, db, posliMail, dnes, datum, sablony, MAJITEL, env, esc, WEB, overAdmina, volneVybaveni, chybiVybaveni };
