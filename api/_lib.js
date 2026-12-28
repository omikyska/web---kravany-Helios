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
//   PRIPOMENUTI_DNI            kolik dní před převzetím poslat připomínku (výchozí 3); ve stejný den dostane připomínku i majitel
//   RECENZE_PO_DNECH           kolik dní po vrácení poslat prosbu o recenzi (výchozí 3)
//   SUPABASE_ANON_KEY          veřejný klíč „anon“ (Supabase → Project Settings → API), používá ho přihlášení do administrace
//   ADMIN_EMAILY               e-maily, které smí do administrace, oddělené čárkou (např. "majitel@seznam.cz, pomocnik@gmail.com")
//   SPRAVCI_KARAVANU           nepovinné: kdo spravuje rezervace jen jednoho karavanu, např. "jan@seznam.cz:eriba"
//                              (burstner, ctrend, knaus, camper, eriba)
// Platby záloh (BANKA_UCET, FIO_TOKEN, COMGATE_…) jsou popsané v api/_platby.js.

const cenik = require("../js/cenik.js"), J = require("../js/jazyk.js");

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

// Odeslání přes Resend. klic = stejný e-mail se se stejným klíčem do 24 hodin nepošle dvakrát.
async function odesli(mail, klic) {
  if (!env("RESEND_API_KEY")) { console.log("E-mail neodeslán (chybí RESEND_API_KEY):", mail.subject); return { ok: false, status: 0 }; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + env("RESEND_API_KEY"), "content-type": "application/json", ...(klic ? { "idempotency-key": klic } : {}) },
    body: JSON.stringify({ from: env("MAIL_FROM", "Karavany Helios <onboarding@resend.dev>"), reply_to: MAJITEL(), ...mail })
  });
  if (!r.ok) { console.error("Resend chyba", r.status, await r.text()); return { ok: false, status: r.status }; }
  return { ok: true, status: r.status, id: ((await r.json().catch(() => null)) || {}).id };
}
const posliMail = async ({ to, subject, html, replyTo, prilohy }) => (await odesli({ to: [to], subject, html, reply_to: replyTo || MAJITEL(), attachments: prilohy })).ok;

// Brzda formulářů: nejvýš „kolik“ odeslání za 10 minut z jedné adresy (paměť jedné běžící funkce, stačí proti robotům).
function brzda(kolik) {
  const posledni = new Map();
  return (req) => {
    const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim(), ted = Date.now(), t = (posledni.get(ip) || []).filter((x) => ted - x < 600000);
    if (t.length >= kolik) return true;
    if (posledni.size > 500) posledni.clear();
    posledni.set(ip, t.concat(ted));
    return false;
  };
}

// Dnešní datum v Česku jako RRRR-MM-DD
function dnes(posun = 0) {
  const d = new Date(Date.now() + posun * 86400000);
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Prague" }).format(d);
}

// Data v jazyce zákazníka (j = cs / en / de).
const naDatum = (iso) => { const [y, m, d] = iso.split("-").map(Number); return { y, m, d, t: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }; };
// jen datum bez dne v týdnu: „28. 12. 2026“, „28 December 2026“, „28.12.2026“
function den(iso, j) {
  const { y, m, d } = naDatum(iso); j = J.jazyk(j);
  return j === "en" ? d + " " + J.MESICE("en")[m - 1] + " " + y : j === "de" ? d + "." + m + "." + y : d + ". " + m + ". " + y;
}
// „sobota 10. 7. 2027“, „Saturday 10 July 2027“, „Samstag, 10.7.2027“
const datum = (iso, j) => J.DNY(j)[naDatum(iso).t] + (J.jazyk(j) === "de" ? ", " : " ") + den(iso, j);
// kdy se něco stane, ve správném pádě: „v sobotu 10. 7. 2027“, „ve středu 14. 7. 2027“, „on Saturday 10 July 2027“, „am Samstag, 10.7.2027“
function kdy(iso, j) {
  if (J.jazyk(j) !== "cs") return (J.jazyk(j) === "en" ? "on " : "am ") + datum(iso, j);
  return ["v neděli", "v pondělí", "v úterý", "ve středu", "ve čtvrtek", "v pátek", "v sobotu"][naDatum(iso).t] + " " + den(iso);
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nazevKaravanu = (r) => (cenik.CENIK.karavany[r.karavan] ? cenik.CENIK.karavany[r.karavan].nazev : r.karavan);
const kauce = (j) => cenik.kc(cenik.CENIK.kauce, j);
const telefon = (j) => (J.jazyk(j) === "cs" ? "" : "+420 ") + TELEFON;
const odkazNaWeb = (cesta, j) => WEB() + (J.jazyk(j) === "cs" ? "" : "/" + J.jazyk(j)) + "/" + cesta;

// kolik zbývá doplatit hotově při převzetí (u ručně zapsaných rezervací bez ceny nic nepíšeme)
const doplatek = (r) => (r.cena && r.zaloha != null && r.cena > r.zaloha ? cenik.kc(r.cena - r.zaloha, r.jazyk) : "");
// jak se karavan dostane k zákazníkovi, pro majitele
const doprava = (r) => (!r.pristaveni_km ? "zákazník si ho vyzvedne" : (r.pristaveni_odvoz ? "přivézt i odvézt" : "přivézt") + ", " + r.pristaveni_km + " km jedním směrem");
// jméno a kontakty zákazníka, pro majitele (telefon ani e-mail nemusí být vyplněný)
const kontakt = (r) => [esc(r.jmeno), r.telefon && r.telefon !== "-" ? `<a href="tel:${esc(r.telefon.replace(/[^+\d]/g, ""))}">${esc(r.telefon)}</a>` : "", r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ""].filter(Boolean).join("<br>");
const RECI = { en: "anglicky", de: "německy" };

// Jednotný vzhled e-mailů
function obal(nadpis, obsah, { bezPodpisu, j } = {}) {
  return `<!doctype html><html lang="${J.jazyk(j)}"><body style="margin:0;background:#f3f9fd;font-family:Arial,Helvetica,sans-serif;color:#1f2d3a">
<div style="max-width:600px;margin:0 auto;padding:24px 16px">
  <div style="background:#1d4a6d;color:#fff;border-radius:14px 14px 0 0;padding:22px 28px">
    <div style="font-size:15px;font-weight:bold;color:#f6c66a">Karavany Helios</div>
    <div style="font-size:22px;font-weight:bold;margin-top:6px">${nadpis}</div>
  </div>
  <div style="background:#fff;border-radius:0 0 14px 14px;padding:26px 28px;line-height:1.6;font-size:15px">
    ${obsah}
    ${bezPodpisu ? "" : `    <p style="margin-top:28px">${J.P("S pozdravem", null, j)}<br><strong>Jaroslav Mikyška</strong><br>Karavany Helios, <a href="tel:+420602432232" style="color:#1b659e">${telefon(j)}</a></p>
`}
  </div>
  <p style="font-size:13px;color:#5b6b79;text-align:center;margin-top:14px">Karavany Helios, Jaroslav Mikyška, IČO 04887450, Polní 360, 370 01 Litvínovice, <a href="${WEB()}" style="color:#5b6b79">${WEB().replace(/^https?:\/\//, "")}</a></p>
</div></body></html>`;
}

function tabulkaCeny(v, j) {
  const radky = v.radky.map((r) => `<tr><td style="padding:4px 0">${esc(r.text)}</td><td style="padding:4px 0 4px 12px;text-align:right;white-space:nowrap;vertical-align:top">${r.castka < 0 ? "−" + cenik.kc(-r.castka, j) : cenik.kc(r.castka, j)}</td></tr>`).join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:15px;margin:12px 0">${radky}
    <tr><td style="padding:10px 0 0;border-top:1px solid #dbe9f4"><strong>${J.P("Celkem", null, j)}</strong></td><td style="padding:10px 0 0;border-top:1px solid #dbe9f4;text-align:right"><strong style="font-size:18px;color:#1b659e">${cenik.kc(v.celkem, j)}</strong></td></tr></table>`;
}

// E-maily zákazníkům jdou v jazyce, ve kterém si rezervovali (r.jazyk). Překlady vět jsou v js/slovnik-en.js a js/slovnik-de.js.
// {…} ve větách jsou hodnoty, už připravené pro HTML.
const sablony = {
  // hned po odeslání rezervace – zákazníkovi
  prijato(r, v) {
    const j = r.jazyk, t = (s, h) => J.P(s, h, j);
    return {
      subject: t("Rezervaci máme: {karavan}, {datum}", { karavan: v.karavan, datum: datum(r.datum_od, j) }),
      html: obal(t("Děkujeme, rezervaci máme"), `
        <p>${t("Dobrý den, {jmeno},", { jmeno: esc(r.jmeno) })}</p>
        <p>${t("vaši rezervaci jsme přijali: {karavan}, {od} až {do}.", { karavan: `<strong>${esc(v.karavan)}</strong>`, od: datum(r.datum_od, j), do: datum(r.datum_do, j) })}</p>
        ${tabulkaCeny(v, j)}
        <p><strong>${t("Co bude dál")}</strong></p>
        <ol style="padding-left:20px">
          <li>${t("Rezervaci zkontrolujeme a potvrdíme e-mailem. Od té chvíle vám termín držíme.")}</li>
          <li>${t("V e-mailu najdete údaje k platbě zálohy {zaloha}. Zaplatit ji bude potřeba do 3 dnů <strong>okamžitou platbou</strong>.", { zaloha: cenik.kc(v.zaloha, j) })}</li>
          <li>${t("Jakmile záloha přijde, termín je závazně váš.")}${v.celkem > v.zaloha ? " " + t("Zbytek {zbytek} doplatíte hotově při převzetí karavanu.", { zbytek: cenik.kc(v.celkem - v.zaloha, j) }) : ""}</li>
        </ol>
        <p>${t("Zatím prosím nic neplaťte. Podmínky rezervace a storna najdete v {odkaz}.", { odkaz: `<a href="${odkazNaWeb("podminky.html", j)}" style="color:#1b659e">${t("obchodních podmínkách")}</a>` })}</p>
        <p>${t("Pokud se vám něco změnilo, stačí odpovědět na tento e-mail nebo zavolat.")}</p>`, { j })
    };
  },
  // hned po odeslání rezervace – majiteli (v = spočítaná cena česky)
  majitel(r, v) {
    return {
      subject: `Nová rezervace: ${v.karavan}, ${den(r.datum_od)} až ${den(r.datum_do)}`,
      html: obal("Nová rezervace z webu", `
        <p><strong>${esc(v.karavan)}</strong><br>${datum(r.datum_od)} až ${datum(r.datum_do)}</p>
        <p>${kontakt(r)}</p>
        ${RECI[r.jazyk] ? `<p>Zákazník si rezervoval <strong>${RECI[r.jazyk]}</strong>. E-maily z webu mu chodí v jeho jazyce.</p>` : ""}
        ${r.poznamka ? `<p><em>Poznámka:</em> ${esc(r.poznamka).replace(/\n/g, "<br>")}</p>` : ""}
        ${tabulkaCeny(v)}
        <p style="font-size:14px;color:#5b6b79">Na webu je termín zatím volný. Když rezervaci potvrdíte v <a href="${WEB()}/admin.html">administraci</a>, zákazníkovi odejdou údaje k záloze a termín se zablokuje.</p>`, { bezPodpisu: true })
    };
  },
  // zpráva z formuláře na stránce Kontakt – majiteli
  dotaz(z) {
    return {
      subject: `Dotaz z webu: ${z.jmeno}`,
      html: obal("Dotaz z webu", `
        <p>${esc(z.zprava).replace(/\n/g, "<br>")}</p>
        <p>${kontakt(z)}</p>
        <p style="font-size:14px;color:#5b6b79">${RECI[z.jazyk] ? "Zpráva přišla z " + (z.jazyk === "en" ? "anglické" : "německé") + " verze webu. " : ""}Odpovědí na tento e-mail napíšete přímo zákazníkovi.</p>`, { bezPodpisu: true })
    };
  },
  // po zrušení rezervace v administraci: předmět i text píše majitel (administrace mu ho předvyplní)
  zruseno(predmet, text, j) {
    const odstavce = String(text).replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((o) => o.trim()).filter(Boolean);
    return {
      subject: String(predmet).replace(/\s+/g, " "),
      html: obal(J.P("Rezervace je zrušená", null, j), odstavce.map((o) => `<p>${esc(o).replace(/\n/g, "<br>")}</p>`).join("\n        "), { j })
    };
  },
  // po potvrzení v administraci: údaje k zaplacení zálohy (p = platební údaje z _platby.js, obrazek = je přiložený QR kód)
  zaloha(r, p, obrazek) {
    const j = r.jazyk, t = (s, h) => J.P(s, h, j), cizi = J.jazyk(j) !== "cs", zbytek = doplatek({ ...r, zaloha: p.castka });
    const radek = (a, b) => `<tr><td style="padding:5px 16px 5px 0;color:#5b6b79">${a}</td><td style="padding:5px 0"><strong>${b}</strong></td></tr>`;
    const lhuta = `<strong>${den(p.lhuta, j)}</strong>`;
    return {
      subject: t("Rezervace potvrzena, zaplaťte prosím zálohu do {datum}", { datum: den(p.lhuta, j) }),
      html: obal(t("Termín vám držíme, zbývá záloha"), `
        <p>${t("Dobrý den, {jmeno},", { jmeno: esc(r.jmeno) })}</p>
        <p>${t("rezervaci jsme potvrdili: {karavan}, {od} až {do}.", { karavan: `<strong>${esc(nazevKaravanu(r))}</strong>`, od: datum(r.datum_od, j), do: datum(r.datum_do, j) })}${r.cena ? " " + t("Cena celkem {cena}.", { cena: cenik.kc(r.cena, j) }) : ""}</p>
        <p style="background:#f3f9fd;border-radius:12px;padding:16px 18px;margin:18px 0">${t("Záloha {castka}", { castka: `<strong style="font-size:20px;color:#1b659e">${cenik.kc(p.castka, j)}</strong>` })}<br>${t("zaplaťte prosím do {datum}", { datum: lhuta })}</p>
        ${p.ucet ? `<p><strong>${t("Převodem")}</strong></p>
        <div style="background:#fff3dc;border:2px solid #e8a33d;border-radius:12px;padding:16px 18px;margin:18px 0"><strong style="display:block;font-size:19px;color:#8a4b00;margin-bottom:6px">${t("Plaťte prosím okamžitou platbou")}</strong>${t("Peníze dorazí hned, i o víkendu a ve svátek. Běžný převod může trvat i několik dní, a když nepřijde včas, <strong>o rezervaci přijdete</strong>.")}${cizi ? " " + t("Platíte z banky mimo Česko? Pošlete platbu hned a odpovězte na tento e-mail s potvrzením o platbě.") : ""}</div>
        ${obrazek ? `<p style="text-align:center"><img src="cid:qr-platba" width="200" height="200" alt="${t("QR platba")}" style="width:200px;height:200px"><br><span style="font-size:14px;color:#5b6b79">${t("Naskenujte v bankovní aplikaci a před odesláním zkontrolujte, že je zapnutá okamžitá platba")}</span></p>` : ""}
        <table style="border-collapse:collapse;font-size:15px">${cizi ? radek("IBAN", p.ucet.iban.replace(/(.{4})(?=.)/g, "$1 ")) + (p.ucet.bic ? radek("BIC", p.ucet.bic) : "") : radek("Číslo účtu", p.ucet.cislo)}${radek(t("Částka"), cenik.kc(p.castka, j))}${radek(t("Variabilní symbol"), p.vs)}</table>` : ""}
        <p style="text-align:center;margin:26px 0"><a href="${p.odkaz}" style="background:#1b659e;color:#fff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:9px;display:inline-block">${t(p.karta ? "Zaplatit kartou online" : "Zobrazit platbu na webu")}</a></p>
        <p>${t("Jakmile platba dorazí, pošleme vám potvrzení a termín je závazně váš. <strong>Když záloha do {datum} nepřijde, rezervace se automaticky zruší</strong> a termín uvolníme dalším zájemcům.", { datum: den(p.lhuta, j) })}</p>
        <p style="font-size:14px;color:#5b6b79">${t("Záloha je součástí ceny pronájmu.")}${zbytek ? " " + t("Zbytek {zbytek} doplatíte hotově při převzetí karavanu.", { zbytek }) : ""} ${t("Při převzetí se skládá také vratná kauce {kauce}.", { kauce: kauce(j) })} ${t("Když rezervaci po zaplacení zálohy zrušíte, záloha propadá. Podrobnosti jsou v {odkaz}.", { odkaz: `<a href="${odkazNaWeb("podminky.html#storno", j)}" style="color:#1b659e">${t("obchodních podmínkách")}</a>` })} ${t("Pronájem je na určitý termín, proto u něj podle § 1837 občanského zákoníku neplatí čtrnáctidenní lhůta pro odstoupení od smlouvy. Spory mimosoudně řeší Česká obchodní inspekce, coi.gov.cz/informace-o-adr.")}</p>`, { j })
    };
  },
  // záloha nepřišla do lhůty, rezervace se sama zrušila
  nezaplaceno(r) {
    const j = r.jazyk, t = (s, h) => J.P(s, h, j);
    return {
      subject: t("Rezervace zrušena, záloha nepřišla: {karavan}, {datum}", { karavan: nazevKaravanu(r), datum: datum(r.datum_od, j) }),
      html: obal(t("Rezervace se zrušila"), `
        <p>${t("Dobrý den, {jmeno},", { jmeno: esc(r.jmeno) })}</p>
        <p>${t("záloha za karavan {karavan} na termín {od} až {do} k nám do {lhuta} nedorazila, proto jsme rezervaci zrušili a termín uvolnili.", { karavan: `<strong>${esc(nazevKaravanu(r))}</strong>`, od: datum(r.datum_od, j), do: datum(r.datum_do, j), lhuta: den(r.splatnost, j) })}</p>
        <p>${t("<strong>Už jste platili, nebo máte o termín pořád zájem?</strong> Odpovězte na tento e-mail nebo zavolejte na {telefon}, domluvíme se.", { telefon: telefon(j) })}</p>`, { j })
    };
  },
  // krátká zpráva majiteli o platbách
  zpravaMajiteli(nadpis, text, r) {
    return {
      subject: `${nadpis}: ${r.jmeno}, ${den(r.datum_od)}`,
      html: obal(nadpis, `
        <p>${esc(text)}</p>
        <p><strong>${esc(nazevKaravanu(r))}</strong><br>${datum(r.datum_od)} až ${datum(r.datum_do)}</p>
        <p>${kontakt(r)}</p>
        <p><a href="${WEB()}/admin.html">Otevřít administraci</a></p>`, { bezPodpisu: true })
    };
  },
  // připomínka majiteli pár dní před převzetím: komu, co připravit a kolik vybrat
  startMajitel(r) {
    const doplatit = doplatek({ ...r, jazyk: "cs" }), veci = (r.prislusenstvi || []).map((id) => (cenik.CENIK.prislusenstvi.find((p) => p.id === id) || { nazev: id }).nazev);
    const radek = (a, b) => (b ? `<tr><td style="padding:6px 16px 6px 0;color:#5b6b79;vertical-align:top;white-space:nowrap">${a}</td><td style="padding:6px 0">${b}</td></tr>` : "");
    return {
      subject: `${kdy(r.datum_od).replace(/^v/, "V")} předáváte karavan: ${nazevKaravanu(r)}, ${r.jmeno}`,
      html: obal(`Předání ${kdy(r.datum_od)}`, `
        <table style="border-collapse:collapse;font-size:15px">
          ${radek("Karavan", `<strong>${esc(nazevKaravanu(r))}</strong>`)}
          ${radek("Zákazník", kontakt(r))}
          ${radek("Převzetí", datum(r.datum_od) + (r.vecerni_prevzeti ? ", až po 18:00" : ""))}
          ${radek("Vrácení", datum(r.datum_do))}
          ${radek("Doprava", doprava(r))}
          ${radek("Příslušenství", esc(veci.join(", ")))}
          ${radek("Vybrat hotově", (doplatit ? `doplatek <strong>${doplatit}</strong> a ` : "") + "vratnou kauci <strong>" + kauce() + "</strong>")}
          ${radek("Mluví", RECI[r.jazyk])}
          ${radek("Poznámka", esc(r.poznamka).replace(/\n/g, "<br>"))}
        </table>
        <p style="margin-top:20px">${r.email ? "Zákazník dnes dostal připomínku e-mailem." : "Zákazník nemá vyplněný e-mail, připomínku proto nedostal. Zavolejte mu."}</p>
        <p><a href="${WEB()}/admin.html">Otevřít administraci</a></p>`, { bezPodpisu: true })
    };
  },
  // po zaplacení zálohy
  potvrzeno(r) {
    const j = r.jazyk, t = (s, h) => J.P(s, h, j), zbytek = doplatek(r);
    return {
      subject: t("Záloha přijata, termín je váš: {karavan}, {datum}", { karavan: nazevKaravanu(r), datum: datum(r.datum_od, j) }),
      html: obal(t("Záloha přišla, termín je váš"), `
        <p>${t("Dobrý den, {jmeno},", { jmeno: esc(r.jmeno) })}</p>
        <p>${r.zaloha ? t("děkujeme, zálohu {zaloha} jsme přijali a rezervace <strong>závazně platí</strong>.", { zaloha: cenik.kc(r.zaloha, j) }) : t("děkujeme, zálohu jsme přijali a rezervace <strong>závazně platí</strong>.")}</p>
        <p><strong>${esc(nazevKaravanu(r))}</strong><br>${t("Převzetí: {datum}", { datum: datum(r.datum_od, j) })}<br>${t("Vrácení: {datum}", { datum: datum(r.datum_do, j) })}${r.cena ? "<br>" + t("Cena celkem: {cena}", { cena: cenik.kc(r.cena, j) }) : ""}${zbytek ? "<br>" + t("Hotově při převzetí zbývá doplatit: {zbytek}", { zbytek: `<strong>${zbytek}</strong>` }) : ""}</p>
        <p>${t("Při převzetí také složíte vratnou kauci {kauce}.", { kauce: kauce(j) })}</p>
        <p>${t("Tři dny před převzetím vám pošleme připomínku s tím, co si vzít s sebou. Kdyby se cokoliv změnilo, stačí odpovědět na tento e-mail nebo zavolat.")}</p>`, { j })
    };
  },
  // připomínka před převzetím
  start(r) {
    const j = r.jazyk, t = (s, h) => J.P(s, h, j), zbytek = doplatek(r);
    const kde = r.pristaveni_km ? (r.pristaveni_odvoz ? "karavan vám přivezeme na domluvené místo a po pobytu ho odvezeme" : "karavan vám přivezeme na domluvené místo") : r.karavan === "camper" ? "v Jindřichově Hradci (přesné místo vám upřesníme telefonem)" : "na letišti v Plané u Českých Budějovic";
    return {
      subject: t("Připomínka: {kdy} si přebíráte karavan", { kdy: kdy(r.datum_od, j) }),
      html: obal(t("Brzy vyrážíte"), `
        <p>${t("Dobrý den, {jmeno},", { jmeno: esc(r.jmeno) })}</p>
        <p>${t("připomínáme, že si u nás {kdy} přebíráte karavan {karavan}.", { kdy: `<strong>${kdy(r.datum_od, j)}</strong>`, karavan: `<strong>${esc(nazevKaravanu(r))}</strong>` })} ${t("Vracíte ho {kdy}.", { kdy: kdy(r.datum_do, j) })} ${t("Těšíme se na vás. Pro jistotu shrnujeme, co se bude hodit:")}</p>
        <ul style="padding-left:20px">
          <li>${t("<strong>Kde:</strong> {misto}, v čase, na kterém jsme se domluvili. Kdyby se něco změnilo, zavolejte.", { misto: t(kde) })}</li>
          <li>${t("<strong>Na předání si vyhraďte asi 40 minut.</strong> Ukážeme vám obsluhu karavanu a podepíšeme smlouvu.")}</li>
          <li>${zbytek ? t("<strong>S sebou:</strong> občanský a řidičský průkaz, vratnou kauci {kauce} a doplatek {zbytek} v hotovosti.", { kauce: kauce(j), zbytek: `<strong>${zbytek}</strong>` }) : t("<strong>S sebou:</strong> občanský a řidičský průkaz a vratnou kauci {kauce}.", { kauce: kauce(j) })}</li>
          <li>${t("<strong>Auto:</strong> aby lednička a světla fungovaly i za jízdy, musí mít funkční 13pólovou zásuvku.")}</li>
          <li>${t("<strong>Do karavanu si vezměte</strong> jen jídlo, oblečení a vlastní peřiny nebo spacáky. Nádobí, prostěradla i kabel na elektřinu v něm najdete.")}</li>
        </ul>
        <p>${t("Tipy, kam vyrazit, najdete na {odkaz}. Kdyby cokoliv, volejte na {telefon}.", { odkaz: `<a href="${odkazNaWeb("tipy.html", j)}" style="color:#1b659e">${t("našem webu")}</a>`, telefon: telefon(j) })}</p>`, { j })
    };
  },
  // pár dní po vrácení
  po(r) {
    const j = r.jazyk, t = (s, h) => J.P(s, h, j), google = env("GOOGLE_RECENZE_URL");
    return {
      subject: t("Jak se vám s karavanem líbilo?"),
      html: obal(t("Jak se vám líbilo?"), `
        <p>${t("Dobrý den, {jmeno},", { jmeno: esc(r.jmeno) })}</p>
        <p>${t("děkujeme, že jste vyrazili s naším karavanem. Doufáme, že se vám dovolená vydařila.")}</p>
        ${google ? `<p>${t("Moc by nám pomohlo, kdybyste o nás napsali pár slov na Googlu. Ostatním to usnadní výběr a nám udělá radost.")}</p>
        <p style="text-align:center;margin:24px 0"><a href="${google}" style="background:#1b659e;color:#fff;text-decoration:none;font-weight:bold;padding:13px 26px;border-radius:9px;display:inline-block">${t("Napsat recenzi na Googlu")}</a></p>
        <p>${t("Připomínky, co bychom mohli zlepšit, nám klidně napište i v odpovědi na tento e-mail.")}</p>` : `<p>${t("Moc by nám pomohlo, kdybyste nám napsali, jak jste byli spokojení a co bychom mohli zlepšit. Stačí <strong>odpovědět na tento e-mail</strong>.")}</p>`}
        <p>${t("Budeme rádi, když s námi zase někdy vyrazíte.")}</p>
        <p style="font-size:14px;color:#5b6b79">${t("Obchodní sdělení. Pokud podobné e-maily nechcete, stačí odpovědět „Neposílat“.")}</p>`, { j })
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

// Přihlášený administrátor: ověří přihlášení u Supabase a e-mail v seznamu ADMIN_EMAILY (vidí všechno)
// nebo SPRAVCI_KARAVANU (vidí a mění jen rezervace jednoho karavanu). Vrací { email, karavan }.
async function overAdmina(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || !nastaveno()) return null;
  const r = await fetch(env("SUPABASE_URL").replace(/\/$/, "") + "/auth/v1/user", {
    headers: { apikey: env("SUPABASE_ANON_KEY") || env("SUPABASE_SERVICE_ROLE_KEY"), authorization: "Bearer " + token }
  });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  const email = u && u.email ? u.email.toLowerCase() : "", seznam = (k) => env(k).toLowerCase().split(/[\s,;]+/).filter(Boolean);
  if (!email) return null;
  if (seznam("ADMIN_EMAILY").includes(email)) return { email: u.email, karavan: null };
  // správce jednoho karavanu: SPRAVCI_KARAVANU = "email:karavan", víc jich jde oddělit čárkou
  const spravce = seznam("SPRAVCI_KARAVANU").map((x) => x.split(":")).find((x) => x[0] === email && cenik.CENIK.karavany[x[1]]);
  return spravce ? { email: u.email, karavan: spravce[1] } : null;
}

module.exports = { brzda, cenik, J, nastaveno, db, posliMail, odesli, dnes, datum, den, sablony, MAJITEL, env, esc, WEB, overAdmina, volneVybaveni, chybiVybaveni };
