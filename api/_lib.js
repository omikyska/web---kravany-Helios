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
// Platby záloh (BANKA_UCET, FIO_TOKEN, COMGATE_…) jsou popsané v api/_platby.js.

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

async function posliMail({ to, subject, html, replyTo, prilohy }) {
  if (!env("RESEND_API_KEY")) { console.log("E-mail neodeslán (chybí RESEND_API_KEY):", subject, to); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env("RESEND_API_KEY"), "content-type": "application/json" },
    body: JSON.stringify({
      from: env("MAIL_FROM", "Karavany Helios <onboarding@resend.dev>"),
      to: [to],
      subject,
      html,
      reply_to: replyTo || MAJITEL(),
      attachments: prilohy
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

// kdy se něco stane, ve správném pádě: „v sobotu 10. 7. 2027“, „ve středu 14. 7. 2027“
function kdy(iso) {
  const tvary = { neděle: "v neděli", pondělí: "v pondělí", úterý: "v úterý", středa: "ve středu", čtvrtek: "ve čtvrtek", pátek: "v pátek", sobota: "v sobotu" };
  return datum(iso).replace(/^\S+/, (d) => tvary[d]);
}

// jen datum bez dne v týdnu: „28. 12. 2026“
const den = (iso) => { const [y, m, d] = iso.split("-").map(Number); return d + ". " + m + ". " + y; };

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function mistoPredani(karavan) {
  return karavan === "camper"
    ? "v Jindřichově Hradci (přesné místo vám upřesníme telefonem)"
    : "na letišti v Plané u Českých Budějovic";
}

// kolik zbývá doplatit hotově při převzetí (u ručně zapsaných rezervací bez ceny nic nepíšeme)
const doplatek = (r) => (r.cena && r.zaloha != null && r.cena > r.zaloha ? cenik.kc(r.cena - r.zaloha) : "");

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
    ${bezPodpisu ? "" : `    <p style="margin-top:28px">S pozdravem<br><strong>Jaroslav Mikyška</strong><br>Karavany Helios · <a href="tel:+420602432232" style="color:#1b659e">${TELEFON}</a></p>
`}
  </div>
  <p style="font-size:12px;color:#6b7c8a;text-align:center;margin-top:14px">Karavany Helios, Polní 360, 370 01 Litvínovice · <a href="${WEB()}" style="color:#6b7c8a">${WEB().replace(/^https?:\/\//, "")}</a></p>
</div></body></html>`;
}

function tabulkaCeny(v) {
  const radky = v.radky.map((r) => `<tr><td style="padding:4px 0">${esc(r.text)}</td><td style="padding:4px 0;text-align:right;white-space:nowrap">${r.castka < 0 ? "−" + cenik.kc(-r.castka) : cenik.kc(r.castka)}</td></tr>`).join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:12px 0">${radky}
    <tr><td style="padding:10px 0 0;border-top:1px solid #dbe9f4"><strong>Celkem</strong></td><td style="padding:10px 0 0;border-top:1px solid #dbe9f4;text-align:right"><strong style="font-size:18px;color:#1b659e">${cenik.kc(v.celkem)}</strong></td></tr></table>`;
}

const sablony = {
  // hned po odeslání rezervace – zákazníkovi
  prijato(r, v) {
    return {
      subject: `Počítáme s vámi: ${v.karavan}, ${datum(r.datum_od)}`,
      html: obal("Děkujeme, počítáme s vámi", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>vaši rezervaci jsme přijali: <strong>${esc(v.karavan)}</strong>, ${datum(r.datum_od)} až ${datum(r.datum_do)}.</p>
        ${tabulkaCeny(v)}
        <p><strong>Co bude dál:</strong></p>
        <ol style="padding-left:20px">
          <li>Rezervaci zkontrolujeme a do 24 hodin potvrdíme e-mailem. Od té chvíle vám termín držíme.</li>
          <li>V něm najdete údaje k platbě zálohy ${cenik.kc(v.zaloha)}. Zaplatit ji bude potřeba do 3 dnů <strong>okamžitou platbou</strong>.</li>
          <li>Jakmile záloha přijde, termín je závazně váš.${v.celkem > v.zaloha ? ` Zbytek ${cenik.kc(v.celkem - v.zaloha)} doplatíte hotově při převzetí karavanu.` : ""}</li>
        </ol>
        <p>Zatím prosím nic neplaťte. Podmínky rezervace a storna najdete v <a href="${WEB()}/podminky.html" style="color:#1b659e">obchodních podmínkách</a>.</p>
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
        <p style="font-size:13px;color:#6b7c8a">Na webu je termín zatím volný. Když rezervaci potvrdíte v <a href="${WEB()}/admin.html">administraci</a>, zákazníkovi odejdou údaje k záloze a termín se zablokuje.</p>`, true)
    };
  },
  // zpráva z formuláře na stránce Kontakt – majiteli
  dotaz(z) {
    return {
      subject: `Dotaz z webu: ${z.jmeno}`,
      html: obal("Dotaz z webu", `
        <p>${esc(z.zprava).replace(/\n/g, "<br>")}</p>
        <p>${esc(z.jmeno)}<br><a href="mailto:${esc(z.email)}">${esc(z.email)}</a>${z.telefon ? `<br><a href="tel:${esc(z.telefon)}">${esc(z.telefon)}</a>` : ""}</p>
        <p style="font-size:13px;color:#6b7c8a">Odpovědí na tento e-mail napíšete přímo zákazníkovi.</p>`, true)
    };
  },
  // po zrušení rezervace v administraci: předmět i text píše majitel (administrace mu ho předvyplní)
  zruseno(predmet, text) {
    const odstavce = String(text).replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((o) => o.trim()).filter(Boolean);
    return {
      subject: String(predmet).replace(/\s+/g, " "),
      html: obal("Rezervace je zrušená", odstavce.map((o) => `<p>${esc(o).replace(/\n/g, "<br>")}</p>`).join("\n        "))
    };
  },
  // po potvrzení v administraci: údaje k zaplacení zálohy (p = platební údaje z _platby.js, obrazek = je přiložený QR kód)
  zaloha(r, p, obrazek) {
    const k = cenik.CENIK.karavany[r.karavan];
    const radek = (a, b) => `<tr><td style="padding:5px 16px 5px 0;color:#6b7c8a">${a}</td><td style="padding:5px 0"><strong>${b}</strong></td></tr>`;
    return {
      subject: `Rezervace potvrzena, zaplaťte prosím zálohu do ${den(p.lhuta)}`,
      html: obal("Termín vám držíme, zbývá záloha", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>rezervaci jsme potvrdili: <strong>${esc(k ? k.nazev : r.karavan)}</strong>, ${datum(r.datum_od)} až ${datum(r.datum_do)}${r.cena ? `, cena celkem ${cenik.kc(r.cena)}` : ""}.</p>
        <p style="background:#f3f9fd;border-radius:12px;padding:16px 18px;margin:18px 0">Záloha <strong style="font-size:20px;color:#1b659e">${cenik.kc(p.castka)}</strong><br>zaplaťte prosím do <strong>${den(p.lhuta)}</strong></p>
        ${p.ucet ? `<p><strong>Převodem</strong></p>
        <div style="background:#fff3dc;border:2px solid #e8a33d;border-radius:12px;padding:16px 18px;margin:18px 0"><strong style="display:block;font-size:19px;color:#8a4b00;margin-bottom:6px">Plaťte prosím okamžitou platbou</strong>Peníze dorazí hned, i o víkendu a ve svátek. Běžný převod může jít i několik dní, a když nepřijde včas, <strong>o rezervaci přijdete</strong>.</div>
        ${obrazek ? '<p style="text-align:center"><img src="cid:qr-platba" width="200" height="200" alt="QR platba" style="width:200px;height:200px"><br><span style="font-size:13px;color:#6b7c8a">Naskenujte v bankovní aplikaci a před odesláním zkontrolujte, že je zapnutá okamžitá platba</span></p>' : ""}
        <table style="border-collapse:collapse;font-size:15px">${radek("Číslo účtu", p.ucet.cislo)}${radek("Částka", cenik.kc(p.castka))}${radek("Variabilní symbol", p.vs)}</table>` : ""}
        <p style="text-align:center;margin:26px 0"><a href="${p.odkaz}" style="background:#1b659e;color:#fff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:9px;display:inline-block">${p.karta ? "Zaplatit kartou online" : "Zobrazit platbu na webu"}</a></p>
        <p>Jakmile platba dorazí, pošleme vám potvrzení a termín je závazně váš. <strong>Když záloha do ${den(p.lhuta)} nepřijde, rezervace se automaticky zruší</strong> a termín uvolníme dalším zájemcům.</p>
        <p style="font-size:13px;color:#6b7c8a">Záloha je součástí ceny pronájmu.${doplatek({ ...r, zaloha: p.castka }) ? ` Zbytek ${doplatek({ ...r, zaloha: p.castka })} doplatíte hotově při převzetí karavanu.` : ""} Při převzetí se skládá také vratná kauce ${cenik.CENIK.kauce}. Zrušení rezervace a vrácení zálohy se řídí <a href="${WEB()}/podminky.html#storno" style="color:#1b659e">obchodními podmínkami</a>.</p>`)
    };
  },
  // záloha nepřišla do lhůty, rezervace se sama zrušila
  nezaplaceno(r) {
    const k = cenik.CENIK.karavany[r.karavan];
    return {
      subject: `Rezervace zrušena, záloha nepřišla: ${k ? k.nazev : r.karavan}, ${datum(r.datum_od)}`,
      html: obal("Rezervace se zrušila", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>záloha za karavan <strong>${esc(k ? k.nazev : r.karavan)}</strong> na termín ${datum(r.datum_od)} až ${datum(r.datum_do)} k nám do ${den(r.splatnost)} nedorazila, proto jsme rezervaci zrušili a termín uvolnili.</p>
        <p><strong>Už jste platili, nebo máte o termín pořád zájem?</strong> Odpovězte na tento e-mail nebo zavolejte na ${TELEFON}, domluvíme se.</p>`)
    };
  },
  // krátká zpráva majiteli o platbách
  zpravaMajiteli(nadpis, text, r) {
    const k = cenik.CENIK.karavany[r.karavan];
    return {
      subject: `${nadpis}: ${r.jmeno}, ${r.datum_od}`,
      html: obal(nadpis, `
        <p>${esc(text)}</p>
        <p><strong>${esc(k ? k.nazev : r.karavan)}</strong><br>${datum(r.datum_od)} až ${datum(r.datum_do)}</p>
        <p>${esc(r.jmeno)}<br><a href="tel:${esc(r.telefon)}">${esc(r.telefon)}</a>${r.email ? `<br><a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ""}</p>
        <p><a href="${WEB()}/admin.html">Otevřít administraci</a></p>`, true)
    };
  },
  // po zaplacení zálohy
  potvrzeno(r) {
    const k = cenik.CENIK.karavany[r.karavan];
    return {
      subject: `Záloha přijata, termín je váš: ${k ? k.nazev : r.karavan}, ${datum(r.datum_od)}`,
      html: obal("Záloha přišla, termín je váš", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>děkujeme, zálohu${r.zaloha ? ` ${cenik.kc(r.zaloha)}` : ""} jsme přijali a rezervace <strong>závazně platí</strong>.</p>
        <p><strong>${esc(k ? k.nazev : r.karavan)}</strong><br>převzetí ${datum(r.datum_od)}, vrácení ${datum(r.datum_do)}${r.cena ? `<br>cena celkem ${cenik.kc(r.cena)}` : ""}${doplatek(r) ? `<br>zbývá doplatit <strong>${doplatek(r)}</strong> hotově při převzetí` : ""}</p>
        <p>Při převzetí také složíte vratnou kauci ${cenik.CENIK.kauce}.</p>
        <p>Dva dny před převzetím vám pošleme připomínku s tím, co si vzít s sebou. Kdyby se cokoliv změnilo, stačí odpovědět na tento e-mail nebo zavolat.</p>`)
    };
  },
  // připomínka před převzetím
  start(r) {
    return {
      subject: `Připomínka: ${kdy(r.datum_od)} si přebíráte karavan`,
      html: obal("Brzy vyrážíte", `
        <p>Dobrý den, ${esc(r.jmeno)},</p>
        <p>připomínáme, že si u nás <strong>${kdy(r.datum_od)}</strong> přebíráte karavan <strong>${esc(cenik.CENIK.karavany[r.karavan] ? cenik.CENIK.karavany[r.karavan].nazev : r.karavan)}</strong>. Vracíte ho ${kdy(r.datum_do)}. Těšíme se na vás. Pro jistotu shrnujeme, co se bude hodit:</p>
        <ul style="padding-left:20px">
          <li><strong>Kde:</strong> ${r.pristaveni_km ? "karavan vám přivezeme na domluvené místo" : mistoPredani(r.karavan)}, v čase, na kterém jsme se domluvili. Kdyby se něco změnilo, zavolejte.</li>
          <li><strong>Na předání si vyhraďte asi 40 minut.</strong> Ukážeme vám obsluhu karavanu a podepíšeme smlouvu.</li>
          <li><strong>S sebou:</strong> občanský a řidičský průkaz, vratnou kauci ${cenik.CENIK.kauce}${doplatek(r) ? ` a doplatek <strong>${doplatek(r)}</strong> v hotovosti` : ""}.</li>
          <li><strong>Auto:</strong> aby lednička a světla fungovaly i za jízdy, musí mít funkční 13pólovou zásuvku.</li>
          <li><strong>Do karavanu si vezměte</strong> jen jídlo, oblečení a vlastní peřiny nebo spacáky. Nádobí, prostěradla i kabel na elektřinu v něm najdete.</li>
        </ul>
        <p>Tipy, kam vyrazit, najdete na <a href="${WEB()}/tipy.html" style="color:#1b659e">našem webu</a>. Kdyby cokoliv, volejte na ${TELEFON}.</p>`)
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
        <p style="text-align:center;margin:24px 0"><a href="${env("GOOGLE_RECENZE_URL")}" style="background:#1b659e;color:#fff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:9px;display:inline-block">Napsat recenzi na Googlu</a></p>
        <p>Připomínky, co bychom mohli zlepšit, nám klidně napište i v odpovědi na tento e-mail.</p>` : `<p>Moc by nám pomohlo, kdybyste nám napsali, jak jste byli spokojení a co bychom mohli zlepšit. Stačí <strong>odpovědět na tento e-mail</strong>.</p>`}
        <p>Budeme rádi, když s námi zase někdy vyrazíte.</p>`)
    };
  }
};

// Příslušenství: kolik kusů je v termínu volných (počítají se rezervace potvrzené majitelem, i ty, co čekají na zálohu).
// bezId = rezervace, která se právě upravuje/potvrzuje (sama sebe nepočítá).
async function volneVybaveni(od, doo, bezId) {
  let q = "rezervace?select=id,datum_od,datum_do,prislusenstvi&stav=in.(ceka_zaloha,potvrzeno)&datum_od=lt." + doo + "&datum_do=gt." + od;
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

module.exports = { cenik, nastaveno, db, posliMail, dnes, datum, den, sablony, MAJITEL, env, esc, WEB, overAdmina, volneVybaveni, chybiVybaveni };
