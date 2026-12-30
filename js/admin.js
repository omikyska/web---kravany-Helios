// Administrace webu Karavany Helios (admin.html).
// Přihlášení přes Supabase (e-mail a heslo), data přes /api/admin, které pustí jen e-maily z ADMIN_EMAILY.
(function () {
  var C = window.HeliosCenik, F = window.HeliosClanek, J = window.HeliosJazyk;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return [].slice.call((el || document).querySelectorAll(s)); };
  var esc = F.esc;
  var KLIC = "helios-admin";
  var CFG = null, S = null;

  // ---------- drobnosti ----------
  function ukaz(id) { ["v-login", "v-heslo", "v-nenastaveno", "v-app"].forEach(function (v) { $("#" + v).hidden = v !== id; }); }
  function zprava(el, text, chyba) { el.textContent = text || ""; el.hidden = !text; el.classList.toggle("adm-msg--err", !!chyba); }
  var toastT;
  function toast(t, chyba) {
    var el = $("#toast"); el.textContent = t; el.hidden = false; el.classList.toggle("err", !!chyba);
    clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; }, Math.max(3500, t.length * 60));
  }
  function cz(iso) { if (!iso) return ""; var p = iso.split("-").map(Number); return p[2] + ". " + p[1] + ". " + p[0]; }
  function czKratce(iso) { var p = iso.split("-").map(Number); return p[2] + ". " + p[1] + "."; }
  function dnesIso() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function nazev(k) { return C.CENIK.karavany[k] ? C.CENIK.karavany[k].nazev : k; }
  function hodnoty(form) {
    var o = {};
    $$("input, select, textarea", form).forEach(function (el) {
      if (!el.name) return;
      if (el.type === "checkbox") { if (el.name !== "prislusenstvi") o[el.name] = el.checked; }
      else o[el.name] = el.value;
    });
    o.prislusenstvi = $$('input[name="prislusenstvi"]:checked', form).map(function (x) { return x.value; });
    return o;
  }
  function vypln(form, data) {
    $$("input, select, textarea", form).forEach(function (el) {
      if (!el.name || !(el.name in data)) return;
      var v = data[el.name];
      if (el.type === "checkbox") el.checked = el.name === "prislusenstvi" ? (v || []).indexOf(el.value) !== -1 : !!v;
      else el.value = v == null ? "" : v;
    });
  }

  // telefon ani e-mail nemusí být vyplněný
  function maTel(r) { return !!r.telefon && r.telefon !== "-"; }
  function telOdkaz(r) { return maTel(r) ? '<a href="tel:' + esc(r.telefon.replace(/[^\d+]/g, "")) + '">' + esc(r.telefon) + "</a>" : ""; }
  function kontakt(r, sMailem) { return ["<strong>" + esc(r.jmeno) + "</strong>", telOdkaz(r), sMailem && r.email ? '<a href="mailto:' + esc(r.email) + '">' + esc(r.email) + "</a>" : ""].filter(Boolean).join(", "); }
  function dniRezervace(r) { return C.dny(C.pocetDni(C.parse(r.datum_od), C.parse(r.datum_do))); }
  // správce jednoho karavanu vidí jen ten svůj
  var MUJ = null;
  function mojeKaravany() { return MUJ ? [MUJ] : KARAVANY; }

  // ---------- přihlášení (Supabase Auth) ----------
  function auth(cesta, body, method, token) {
    return fetch(CFG.supabaseUrl + "/auth/v1/" + cesta, {
      method: method || "POST",
      headers: Object.assign({ apikey: CFG.anonKey, "content-type": "application/json" }, token ? { authorization: "Bearer " + token } : {}),
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); });
  }
  function ulozSession(j) {
    S = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600) };
    localStorage.setItem(KLIC, JSON.stringify(S));
  }
  function odhlas(text) {
    S = null; localStorage.removeItem(KLIC);
    $("#ucet").hidden = $(".adm-tabs").hidden = true; document.body.classList.remove("prihlaseny"); $("#adm-titul").textContent = "Karavany Helios";
    $$("dialog[open]").forEach(function (d) { d.close(); });
    ukaz("v-login"); zprava($("#login-msg"), text || "", !!text);
  }
  function token() {
    if (!S) return Promise.resolve(null);
    if (Date.now() / 1000 < S.expires_at - 60) return Promise.resolve(S.access_token);
    return auth("token?grant_type=refresh_token", { refresh_token: S.refresh_token }).then(function (x) {
      if (!x.ok) { odhlas("Přihlášení vypršelo, přihlaste se prosím znovu."); return null; }
      ulozSession(x.j); return S.access_token;
    });
  }
  function api(akce, data) {
    return token().then(function (t) {
      if (!t) throw new Error("neprihlasen");
      return fetch("/api/admin", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + t },
        body: JSON.stringify(Object.assign({ akce: akce }, data || {}))
      });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { odhlas(j.chyba || "Tento účet nemá přístup do administrace."); throw new Error("401"); }
        if (!r.ok) { var e = new Error(j.chyba || "Něco se nepovedlo (chyba " + r.status + ")."); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  $("#f-login").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, msg = $("#login-msg"), btn = $("button[type=submit]", f);
    btn.disabled = true; zprava(msg, "");
    auth("token?grant_type=password", { email: f.email.value.trim(), password: f.heslo.value })
      .then(function (x) {
        if (!x.ok) throw new Error(/invalid/i.test(x.j.error_description || x.j.msg || x.j.error || "") ? "Špatný e-mail nebo heslo." : (x.j.error_description || x.j.msg || "Přihlášení se nepovedlo."));
        ulozSession(x.j); f.heslo.value = "";
        return start();
      })
      .catch(function (err) { if (err.message !== "401") zprava(msg, err.message, true); })
      .then(function () { btn.disabled = false; });
  });
  $("#zapomenute").addEventListener("click", function () {
    var email = $("#f-login").email.value.trim(), msg = $("#login-msg");
    if (!email) return zprava(msg, "Napište nahoře svůj e-mail a klikněte znovu na „Zapomenuté heslo“.", true);
    auth("recover?redirect_to=" + encodeURIComponent(location.origin + "/admin.html"), { email: email })
      .then(function () { zprava(msg, "Pokud účet existuje, poslali jsme na " + email + " odkaz pro nastavení nového hesla."); });
  });
  $("#f-heslo").addEventListener("submit", function (e) {
    e.preventDefault();
    var msg = $("#heslo-msg");
    auth("user", { password: e.target.heslo.value }, "PUT", S && S.access_token).then(function (x) {
      if (!x.ok) return zprava(msg, x.j.msg || x.j.error_description || "Heslo se nepodařilo uložit.", true);
      zprava(msg, "Heslo je uložené."); e.target.heslo.value = "";
      setTimeout(start, 800);
    });
  });
  var ucetEmail = "";
  function odhlasit() {
    var t = S && S.access_token;
    if (t) auth("logout", null, "POST", t).catch(function () {});
    odhlas();
  }

  // ---------- nabídky a dotazy (na telefonu vyjedou zdola, na počítači u tlačítka) ----------
  function telefon() { return matchMedia("(max-width: 760px)").matches; }
  function ikona(n) { return '<svg class="ik" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }
  var dMenu = $("#d-menu"), menuPolozky = [];
  // položka: { t: text, i: ikona, fn | href, zvoleno, zle } nebo { nadpis } nebo { html }
  function otevriMenu(btn, polozky) {
    menuPolozky = polozky.filter(Boolean);
    $("#menu-obsah").innerHTML = menuPolozky.map(function (p, n) {
      if (p.nadpis) return '<p class="menu-nadpis">' + esc(p.nadpis) + "</p>";
      if (p.html) return p.html;
      var uvnitr = (p.i ? ikona(p.i) : "") + "<span>" + esc(p.t) + "</span>" + (p.zvoleno ? ikona("fajfka") : "");
      return p.href ? '<a href="' + esc(p.href) + '" target="_blank" rel="noopener" data-m="' + n + '">' + uvnitr + "</a>"
        : '<button type="button" data-m="' + n + '"' + (p.zle ? ' class="adm-danger"' : "") + (p.zvoleno != null ? ' aria-pressed="' + !!p.zvoleno + '"' : "") + ">" + uvnitr + "</button>";
    }).join("");
    dMenu.style.cssText = ""; dMenu.showModal();
    if (telefon()) return;
    var b = btn.getBoundingClientRect(), v = dMenu.offsetHeight, dole = b.bottom + 6;
    dMenu.style.left = Math.max(12, Math.min(b.right - dMenu.offsetWidth, document.documentElement.clientWidth - dMenu.offsetWidth - 12)) + "px";
    dMenu.style.top = Math.max(12, dole + v > innerHeight - 12 ? b.top - v - 6 : dole) + "px";
  }
  dMenu.addEventListener("click", function (e) {
    var b = e.target.closest("[data-m]"); if (!b) return;
    dMenu.close(); var p = menuPolozky[b.dataset.m]; if (p.fn) p.fn();
  });
  // místo okna prohlížeče: první odstavec je otázka, zbytek vysvětlení
  var dDotaz = $("#d-dotaz");
  function zeptej(text, ano, zle) {
    var c = text.split("\n\n");
    $("#dotaz-nadpis").textContent = c.shift(); $("#dotaz-text").textContent = c.join("\n\n"); $("#dotaz-text").hidden = !c.length;
    $("#dotaz-ano").textContent = ano; $("#dotaz-ano").classList.toggle("adm-btn-danger", !!zle);
    dDotaz.returnValue = ""; dDotaz.showModal(); $(zle ? "#dotaz-ne" : "#dotaz-ano").focus();
    return new Promise(function (ok) { dDotaz.addEventListener("close", function () { ok(dDotaz.returnValue === "ano"); }, { once: true }); });
  }
  $$("dialog [data-zavrit]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });
  // okna, ve kterých se nic nevyplňuje, zavře i klepnutí vedle
  $$("dialog.adm-lehky").forEach(function (d) { d.addEventListener("click", function (e) { if (e.target === d) d.close(); }); });

  // ---------- sekce ----------
  var sekce = "rezervace", SEKCE = { rezervace: "Rezervace", kalendar: "Kalendář", zakaznici: "Zákazníci", akce: "Akce", clanky: "Články a kempy", recenze: "Recenze", prehled: "Přehled", google: "Návštěvnost" };
  function jdiNa(s) {
    sekce = s; document.body.dataset.sekce = s; $("#adm-titul").textContent = SEKCE[s];
    $$("[data-tab]").forEach(function (x) { var ano = x.dataset.tab === s; x.classList.toggle("active", ano); if (ano) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    $("#dole-vice").classList.toggle("active", !$('.adm-dole [data-tab="' + s + '"]'));
    $$(".adm-panel").forEach(function (p) { p.hidden = p.id !== "p-" + s; });
    window.scrollTo({ top: 0, behavior: "instant" });
    if (s === "rezervace") { nastavZalozku("cekaji"); nactiRezervace(); }
    if (s === "kalendar") { kresliKalendar(); nactiRezervace(); }
    if (s === "akce") nactiAkce();
    if (s === "zakaznici") { nactiZakazniky(); nactiRozesilku(); }
    if (s === "recenze") nactiRecenze();
    if (s === "clanky") { zavriEditor(); zavriKemp(); nactiClanky(); nactiKempy(); }
    if (s === "prehled") nactiPrehled();
    if (s === "google") nactiGoogle();
  }
  $$("[data-tab]").forEach(function (b) { b.addEventListener("click", function () { odejit(function () { jdiNa(b.dataset.tab); }); }); });
  // rozepsaný článek nebo kemp se neztratí bez zeptání
  function odejit(pak) {
    if (!(zmeneno && !fCl.hidden) && !(kZmeneno && !fKe.hidden)) return pak();
    zeptej("Odejít bez uložení?\n\nMáte neuložené změny, ztratí se.", "Odejít", true).then(function (ano) { if (ano) { zmeneno = kZmeneno = false; pak(); } });
  }
  function polozkyUctu() { return [{ t: "Zobrazit web", i: "ven", href: "/" }, { t: "Odhlásit", i: "odejit", fn: odhlasit }]; }
  $("#ucet").addEventListener("click", function () { otevriMenu(this, [{ nadpis: ucetEmail }].concat(polozkyUctu())); });
  $("#dole-vice").addEventListener("click", function () {
    var dalsi = MUJ ? [] : ["akce", "clanky", "recenze", "prehled", "google"].map(function (s) { return { t: SEKCE[s], i: s, zvoleno: sekce === s, fn: function () { odejit(function () { jdiNa(s); }); } }; });
    otevriMenu(this, dalsi.concat({ nadpis: ucetEmail }, polozkyUctu()));
  });
  $$("[data-nova]").forEach(function (b) { b.addEventListener("click", function () { otevriRezervaci(null, b.dataset.nova === "blokace"); }); });
  $("#plus").addEventListener("click", function () {
    otevriMenu(this, [{ t: "Přidat rezervaci", i: "plus", fn: function () { otevriRezervaci(null); } }, { t: "Zablokovat termín", i: "zamek", fn: function () { otevriRezervaci(null, true); } }]);
  });

  // ---------- rezervace ----------
  // budouci = všechno, co ještě neskončilo a není zrušené; historie se načítá, až když ji někdo otevře
  var budouci = [], zalohy = [], historie = [], nacteno = false, zalozka = "cekaji", histFiltr = "probehle";
  var STAV = { poptavka: "Čeká na potvrzení", ceka_zaloha: "Čeká na zálohu", potvrzeno: "Záloha zaplacena", zruseno: "Zrušeno", blokace: "Blokace" };
  var MES_2P = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
  var DNY_TYDNE = ["ne", "po", "út", "st", "čt", "pá", "so"], DNY_CELE = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];
  function denTydne(iso) { return new Date(iso + "T12:00:00Z").getUTCDay(); }
  // „8. – 15. ledna 2027“, „28. ledna – 2. února 2027“
  function termin(r, bezRoku) {
    var a = r.datum_od.split("-").map(Number), b = r.datum_do.split("-").map(Number), n = "\u00a0", jinyRok = a[0] !== b[0];
    return a[2] + "." + (a[1] === b[1] && !jinyRok ? "" : n + MES_2P[a[1] - 1] + (jinyRok ? n + a[0] : "")) + n + "– " + b[2] + "." + n + MES_2P[b[1] - 1] + (bezRoku && !jinyRok ? "" : n + b[0]);
  }
  function kdyDny(r) { return DNY_TYDNE[denTydne(r.datum_od)] + " až " + DNY_TYDNE[denTydne(r.datum_do)] + ", " + dniRezervace(r); }
  function najdi(id) { return kalData.concat(historie || [], budouci, zalohy).filter(function (r) { return String(r.id) === String(id); }).pop(); }

  // majitel potvrdil → zákazníkovi odejdou údaje k záloze; záloha zaplacená → rezervace platí
  function kdo(r) { return r.jmeno + " (" + czKratce(r.datum_od) + " – " + cz(r.datum_do) + ")"; }
  function potvrd(r) {
    zeptej("Potvrdit rezervaci " + kdo(r) + "?\n\n" + (r.email ? "Zákazníkovi odejde e-mail s údaji k záloze" : "Zákazník nemá e-mail, údaje k záloze mu řekněte telefonem") + ". Na zaplacení má 3 dny, termín se na webu ukáže jako „čeká na zálohu“.", "Potvrdit").then(function (ano) { if (ano) zmenStav(r.id, "ceka_zaloha"); });
  }
  function zaplaceno(r) {
    zeptej("Přišla záloha od " + kdo(r) + "?\n\nRezervace začne závazně platit" + (r.email ? " a zákazníkovi odejde potvrzení." : "."), "Ano, přišla").then(function (ano) { if (ano) zmenStav(r.id, "potvrzeno", !!r.email); });
  }
  // peníze, které majitel od zákazníka má, i když rezervace neplatí (web je sám nevrací)
  function vratitBox(r) {
    if (r.k_vraceni) {
      var zrusena = r.stav === "zruseno";
      if (zrusena && r.zruseno_proc === "zakaznik") return '<p class="adm-muted">Zrušil zákazník, záloha ' + C.kc(r.k_vraceni) + ' propadla. Kdybyste ji přesto vrátili, <button type="button" class="btn-link" data-a="vraceno">zapište to tady</button>.</p>';
      return '<div class="adm-msg adm-msg--info adm-vratit"><strong>' + (zrusena ? "Vrátit zálohu " : "Zálohu už máte: ") + C.kc(r.k_vraceni) + "</strong><p>" +
        (zrusena ? "Web peníze sám neposílá. Pošlete je z banky na účet, ze kterého přišly" + (r.zaplaceno_jak === "rucne" ? "" : " (platba s variabilním symbolem " + (77000000 + r.id) + ")") + ", a pak klikněte sem. "
          : "Když rezervace platí, klikněte na „Záloha zaplacena“. Když jste peníze vrátili, klikněte sem.") +
        '</p><button type="button" class="btn btn-light btn-sm" data-a="vraceno">Záloha vrácena</button></div>';
    }
    return r.vraceno_v && r.stav === "zruseno" ? '<p class="adm-muted">Vráceno ' + C.kc(r.vraceno_kc) + ", " + new Date(r.vraceno_v).toLocaleDateString("cs-CZ") + ".</p>" : "";
  }
  function vraceno(r) {
    zeptej("Už jste vrátili zálohu " + C.kc(r.k_vraceni) + "?\n\n" + kdo(r) + "\n\nWeb peníze neposílá, jen si zapamatuje, že jsou vrácené. Zákazníkovi nic neodejde.", "Ano, vráceno").then(function (ano) {
      if (ano) api("rezervace.vraceno", { id: r.id, castka: r.k_vraceni }).then(function () { dDetail.close(); toast("Zapsáno, záloha je vrácená."); nactiRezervace(); }).catch(chybaToast);
    });
  }
  function smaz(r) {
    zeptej("Smazat rezervaci natrvalo?\n\n" + kdo(r) + "\n\n" + (r.k_vraceni ? "Pozor, u této rezervace není zapsané vrácení zálohy " + C.kc(r.k_vraceni) + ". Smazáním o ní přijdete o přehled. " : "") + "Tohle nejde vrátit.", "Smazat natrvalo", true).then(function (ano) {
      if (ano) api("rezervace.smaz", { id: r.id }).then(function () { dDetail.close(); toast("Smazáno."); nactiRezervace(); }).catch(chybaToast);
    });
  }
  function chybaToast(e) { if (e.message !== "401") toast(e.message, true); }
  function lhutaText(r) { return !r.splatnost ? "" : r.splatnost < dnesIso() ? "lhůta skončila " + cz(r.splatnost) : "zaplatit do " + cz(r.splatnost); }
  function kolizeText(r) {
    return r.stav !== "poptavka" ? "" : r.kolize ? '<p class="rez-volno rez-volno--ne">' + ikona("zavrit") + "Termín už drží jiná rezervace, tahle nejde potvrdit</p>" :
      r.soubeh ? '<p class="rez-volno rez-volno--pozor">' + ikona("lide") + "O termín má zájem ještě " + (r.soubeh === 1 ? "někdo další" : r.soubeh + " další") + ", potvrdit jde jen jednu rezervaci</p>" :
      '<p class="rez-volno">' + ikona("fajfka") + "Termín je volný</p>";
  }
  // co web přečetl z posledního e-mailu z banky (podle toho se pozná, jestli přeposílání funguje)
  function emailZBanky(p) {
    if (!p) return "E-maily z banky: zatím žádný nepřišel.";
    return "Poslední e-mail z banky přišel " + new Date(p.kdy).toLocaleString("cs-CZ", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) + ": částka " +
      (p.castka == null ? "nepřečtena" : C.kc(p.castka)) + ", variabilní symbol " + (p.vs || "nepřečten") + ", odesílatel " + (p.overen ? "ověřen" : "neověřen") + (p.nasUcet ? "" : ", číslo účtu nesouhlasí s nastavením") + (p.prichozi ? "" : ", není to příchozí platba") + ".";
  }
  // Co je potřeba opravit, je vidět vždycky. Jak se zálohy párují, stačí vědět u záloh.
  var platby = { chyba: "", info: "" };
  function nactiPlatby() {
    if (MUJ) return;
    api("platby.stav").then(function (s) {
      platby.chyba = s.ucetSpatne ? "Číslo účtu v nastavení (BANKA_UCET) má překlep, zákazníkům ho neposíláme. Opravte ho ve Vercelu."
        : !s.ucet && !s.karta ? "Zálohy zatím nejde platit: chybí číslo účtu nebo platební brána. Bez toho nejde potvrdit rezervaci. Postup je v README, část Platby."
        : s.chyba ? "Kontrola plateb hlásí chybu, nezaplacené rezervace se teď samy neruší. " + s.chyba : "";
      platby.info = !platby.chyba && s.ucet && !s.banka ? (s.email ? "Párování převodů z e-mailů z banky se teprve zkouší." : "Převody na účet web sám nevidí.") + " Až záloha přijde, klikněte na „Záloha zaplacena“. Po lhůtě se rezervace sama nezruší, jen vám přijde upozornění." + (s.email ? " " + emailZBanky(s.email.posledni) : "") : "";
      kresliPlatby();
    }).catch(function () {});
  }
  function kresliPlatby() {
    zprava($("#platby-stav"), platby.chyba, true);
    $("#platby-info").hidden = !platby.info || zalozka !== "zalohy"; $("#platby-info-text").textContent = platby.info;
  }

  function nastavZalozku(z) {
    zalozka = z;
    $$("#rez-zalozky button").forEach(function (b) { var ano = b.dataset.z === z; b.classList.toggle("active", ano); b.setAttribute("aria-pressed", ano); });
    $("#rez-historie").hidden = z !== "historie";
    kresliPlatby(); kresliRezervace();
  }
  $("#rez-zalozky").addEventListener("click", function (e) {
    var b = e.target.closest("[data-z]"); if (!b) return;
    if (b.dataset.z === "historie") { historie = null; nactiHistorii(); }
    nastavZalozku(b.dataset.z);
  });
  $("#rez-historie").addEventListener("click", function (e) {
    var b = e.target.closest("[data-h]"); if (!b) return;
    histFiltr = b.dataset.h; $$("#rez-historie button").forEach(function (x) { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b); });
    historie = null; kresliRezervace(); nactiHistorii();
  });
  function nactiHistorii() {
    var f = histFiltr;
    return api("rezervace.seznam", { filtr: f }).then(function (j) { if (f === histFiltr) { historie = j.rezervace || []; kresliRezervace(); } }).catch(function (e) { historie = historie || []; kresliRezervace(); chybaToast(e); });
  }
  function nactiRezervace() {
    nactiPlatby();
    if (sekce === "kalendar") nactiKalendar();
    if (zalozka === "historie") nactiHistorii();
    return Promise.all([api("rezervace.seznam", { filtr: "aktualni" }), api("rezervace.seznam", { filtr: "zalohy" })]).then(function (v) {
      budouci = v[0].rezervace || []; zalohy = v[1].rezervace || []; nacteno = true;
      var n = cekajici().length;
      $$(".pocet-novych").forEach(function (el) { el.textContent = n; el.hidden = !n; });
      [["cekaji", n], ["zalohy", zalohy.length], ["budouci", budouci.length]].forEach(function (x) { $('[data-z="' + x[0] + '"] b').textContent = x[1]; });
      kresliRezervace();
    }).catch(function (e) {
      if (e.message === "401") return;
      if (nacteno) toast(e.message, true); else $("#rez-seznam").innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>";
    });
  }
  // nejnovější nahoře
  function cekajici() { return budouci.filter(function (r) { return r.stav === "poptavka"; }).sort(function (a, b) { return String(b.vytvoreno).localeCompare(String(a.vytvoreno)); }); }
  function kdyPrislo(ts) {
    var d = new Date(ts), dnes = new Date(), vcera = new Date(); vcera.setDate(vcera.getDate() - 1);
    var cas = d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
    return (d.toDateString() === dnes.toDateString() ? "dnes" : d.toDateString() === vcera.toDateString() ? "včera" : d.getDate() + ". " + (d.getMonth() + 1) + ".") + " v " + cas;
  }
  function doplnky(r) {
    var ext = (r.prislusenstvi || []).map(function (id) { var p = C.CENIK.prislusenstvi.filter(function (x) { return x.id === id; })[0]; return p ? p.nazev : id; });
    return [ext.length ? "Příslušenství: " + ext.join(", ") : "", r.pristaveni_km ? (r.pristaveni_odvoz ? "Přivézt i odvézt " : "Přivézt ") + r.pristaveni_km + " km" : "",
      r.vecerni_prevzeti ? "Převzetí po 18:00" : "", r.jazyk === "en" ? "Mluví anglicky" : r.jazyk === "de" ? "Mluví německy" : ""].filter(Boolean);
  }
  function stavHtml(r) { return '<span class="stav stav--' + r.stav + '">' + STAV[r.stav] + "</span>"; }
  // hlavní krok, který u rezervace zbývá udělat
  function hlavniKrok(r) {
    // zálohu už majitel má: potvrzení by zákazníkovi poslalo novou výzvu k platbě
    return r.stav === "ceka_zaloha" || (r.stav === "poptavka" && r.k_vraceni) ? ["zaplaceno", "Záloha zaplacena"] : r.stav === "poptavka" ? ["potvrdit", "Potvrdit"] : r.stav === "zruseno" ? ["obnovit", "Obnovit"] : null;
  }
  // zbytek kroků pod třemi tečkami
  function dalsiKroky(r, sUpravit) {
    var a = function (co) { return function () { akceRez(co, r); }; };
    return [sUpravit && { t: "Upravit", i: "tuzka", fn: a("upravit") },
      r.stav === "poptavka" && !r.k_vraceni && { t: "Záloha už je zaplacená", i: "karta", fn: a("zaplaceno") },
      r.stav === "ceka_zaloha" && { t: "Platební údaje", i: "karta", href: "platba.html?kod=" + r.kod },
      r.stav !== "zruseno" && { t: "Ukázat v kalendáři", i: "kalendar", fn: a("kalendar") },
      r.stav !== "zruseno" ? { t: r.stav === "blokace" ? "Uvolnit termín" : "Zrušit rezervaci", i: "zavrit", zle: true, fn: a("zrusit") } : !MUJ && { t: "Smazat natrvalo", i: "kos", zle: true, fn: a("smazat") }];
  }
  function telTlacitko(r) { return maTel(r) && r.stav !== "blokace" ? '<a class="btn btn-light btn-sm rez-volat" href="tel:' + esc(r.telefon.replace(/[^\d+]/g, "")) + '">' + ikona("telefon") + "Zavolat</a>" : ""; }
  function radekRez(r, sRokem) {
    var blok = r.stav === "blokace", krok = hlavniKrok(r), info = doplnky(r);
    return '<article class="rez" data-id="' + r.id + '">' +
      '<div class="rez-kdy"><strong>' + termin(r, !sRokem) + "</strong><span>" + kdyDny(r) + "</span></div>" +
      '<div class="rez-kdo"><button type="button" class="rez-jmeno" data-a="detail">' + (esc(r.jmeno) || "Bez jména") + "</button>" +
      '<p class="rez-karavan">' + esc(nazev(r.karavan)) + "</p>" +
      (zalozka === "cekaji" || zalozka === "zalohy" ? "" : stavHtml(r)) +
      (blok ? "" : '<p class="rez-kontakt">' + [telOdkaz(r), r.email ? '<a href="mailto:' + esc(r.email) + '">' + esc(r.email) + "</a>" : ""].filter(Boolean).join(" ") + "</p>") +
      (r.stav === "ceka_zaloha" ? '<p class="' + (r.splatnost < dnesIso() ? "adm-danger" : "adm-muted") + '">Záloha ' + C.kc(r.zaloha) + ", " + lhutaText(r) + "</p>" : "") +
      (r.zruseno_proc === "nezaplaceno" && r.stav === "zruseno" ? '<p class="adm-muted">Zrušeno automaticky, záloha nepřišla včas.</p>' : "") +
      (info.length ? '<p class="adm-muted">' + esc(info.join(", ")) + "</p>" : "") +
      (r.poznamka ? '<p class="rez-pozn">„' + esc(r.poznamka) + "“</p>" : "") +
      kolizeText(r) + vratitBox(r) +
      (r.stav === "poptavka" && r.vytvoreno ? '<p class="adm-muted">Přišla ' + kdyPrislo(r.vytvoreno) + "</p>" : "") + "</div>" +
      '<div class="rez-cena">' + (r.cena ? "<strong>" + C.kc(r.cena) + "</strong>" : "") + "</div>" +
      '<div class="rez-akce">' + (krok ? '<button type="button" class="btn ' + (r.stav === "zruseno" ? "btn-light" : "btn-primary") + ' btn-sm" data-a="' + krok[0] + '"' + (r.kolize && r.stav === "poptavka" ? " disabled" : "") + ">" + krok[1] + "</button>" : "") +
      telTlacitko(r) + '<button type="button" class="btn btn-light btn-sm rez-upravit" data-a="upravit">Upravit</button>' +
      '<button type="button" class="btn btn-light btn-sm btn-ik" data-a="menu" aria-label="Další možnosti: ' + esc(r.jmeno) + '">' + ikona("vice") + "</button></div></article>";
  }
  var PRAZDNO = { cekaji: ["Nic nečeká na potvrzení", "Nové rezervace z webu se ukážou tady."], zalohy: ["Na žádnou zálohu se nečeká", "Sem se rezervace přesune, jakmile ji potvrdíte."],
    budouci: ["Žádné nadcházející rezervace", "Přidejte první, nebo počkejte na rezervaci z webu."], historie: ["Nic tu není", ""] };
  function kresliRezervace() {
    var box = $("#rez-seznam"), dnes = dnesIso();
    var pole = zalozka === "cekaji" ? cekajici() : zalozka === "zalohy" ? zalohy : zalozka === "budouci" ? budouci : historie;
    if (!pole || !nacteno) { box.innerHTML = '<p class="adm-prazdno" role="status">Načítám…</p>'; return; }
    if (!pole.length) {
      box.innerHTML = '<div class="adm-prazdno"><strong>' + PRAZDNO[zalozka][0] + "</strong><p>" + PRAZDNO[zalozka][1] + "</p>" +
        (zalozka === "cekaji" && budouci.length ? '<button type="button" class="btn btn-light btn-sm" data-ukaz="budouci">Zobrazit nadcházející</button>' : "") + "</div>";
      return;
    }
    if (zalozka === "cekaji" || zalozka === "zalohy") { box.innerHTML = pole.map(function (r) { return radekRez(r, true); }).join(""); return; }
    var minula = "";
    box.innerHTML = pole.map(function (r) {
      var sk = zalozka === "budouci" && r.datum_od <= dnes ? "Právě probíhá" : mesicNazev(r.datum_od.slice(0, 7)), h = sk === minula ? "" : '<h2 class="rez-mesic">' + sk + "</h2>";
      minula = sk; return h + radekRez(r);
    }).join("");
  }
  $("#rez-seznam").addEventListener("click", function (e) { var b = e.target.closest("[data-ukaz]"); if (b) nastavZalozku(b.dataset.ukaz); });

  // jedno místo pro všechna tlačítka u rezervací (seznam, detail, den v kalendáři)
  function akceRez(co, r, btn) {
    if (!r) return;
    if (co === "potvrdit") return potvrd(r);
    if (co === "zaplaceno") return zaplaceno(r);
    if (co === "vraceno") return vraceno(r);
    if (co === "smazat") return smaz(r);
    if (co === "menu") return otevriMenu(btn, dalsiKroky(r, telefon() && !dDetail.open));
    if (dDetail.open) dDetail.close(); if (dDen.open) dDen.close();
    if (co === "detail") otevriDetail(r);
    if (co === "upravit") otevriRezervaci(r);
    if (co === "kalendar") ukazVKalendari(r);
    if (co === "zrusit") zrus(r);
    if (co === "obnovit") zmenStav(r.id, "poptavka", false);
  }
  var dDetail = $("#d-detail"), dDen = $("#d-den");
  ["#rez-seznam", "#d-detail", "#d-den"].forEach(function (s) {
    $(s).addEventListener("click", function (e) {
      var b = e.target.closest("[data-a]"); if (!b) return;
      akceRez(b.dataset.a, najdi(b.closest("[data-id]").dataset.id), b);
    });
  });
  function otevriDetail(r) {
    var blok = r.stav === "blokace", krok = hlavniKrok(r), radky = [["Karavan", esc(nazev(r.karavan))], ["Termín", termin(r) + "<br><span>" + kdyDny(r) + "</span>"],
      !blok && maTel(r) && ["Telefon", telOdkaz(r)], !blok && r.email && ["E-mail", '<a href="mailto:' + esc(r.email) + '">' + esc(r.email) + "</a>"],
      r.cena && ["Cena", C.kc(r.cena) + (r.zaloha ? "<br><span>záloha " + C.kc(r.zaloha) + (r.stav === "ceka_zaloha" ? ", " + lhutaText(r) : r.stav === "potvrzeno" ? ", zaplacená" : "") + "</span>" : "")],
      doplnky(r).length && ["Domluveno", doplnky(r).map(esc).join("<br>")], r.poznamka && ["Poznámka", esc(r.poznamka)],
      ["Číslo", r.id + (r.vytvoreno ? "<br><span>zapsáno " + kdyPrislo(r.vytvoreno) + (r.od_externisty && !MUJ ? ", zapsala externí osoba" : "") + "</span>" : "")]].filter(Boolean);
    $("#detail-obsah").innerHTML = '<div data-id="' + r.id + '"><h2>' + (esc(r.jmeno) || "Bez jména") + "</h2>" + stavHtml(r) + kolizeText(r) + "<dl>" +
      radky.map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + x[1] + "</dd></div>"; }).join("") + "</dl>" + vratitBox(r) + '<div class="detail-akce">' +
      (krok ? '<button type="button" class="btn btn-primary btn-sm" data-a="' + krok[0] + '"' + (r.kolize && r.stav === "poptavka" ? " disabled" : "") + ">" + krok[1] + "</button>" : "") + telTlacitko(r) +
      '<button type="button" class="btn btn-light btn-sm" data-a="upravit">Upravit</button><button type="button" class="btn btn-light btn-sm btn-ik" data-a="menu" aria-label="Další možnosti">' + ikona("vice") + "</button></div></div>";
    dDetail.showModal(); dDetail.scrollTop = 0;
  }
  // tabulka zákazníků si nového zapíše sama, tady jen řekne, jestli už u nás byl
  function hlaskaDrive(j) { return j.drive == null ? "" : j.drive ? " Zákazník už u nás byl, v tabulce je." : " Je tu poprvé, zapsal se mezi zákazníky."; }
  function hlaskaZaloha(j) {
    return j.mail ? "Potvrzeno, zákazníkovi odešly údaje k záloze." : j.rezervace && j.rezervace.email ? "Potvrzeno, ale e-mail se nepodařilo odeslat. Pošlete zákazníkovi odkaz „Platební údaje“ (tři tečky u rezervace)." : "Potvrzeno. Údaje pro zákazníka jsou pod třemi tečkami u rezervace, „Platební údaje“.";
  }
  function zmenStav(id, stav, poslatMail) {
    api("rezervace.stav", { id: id, stav: stav, poslatMail: poslatMail }).then(function (j) {
      dDetail.close();
      toast((stav === "ceka_zaloha" ? hlaskaZaloha(j) : stav === "potvrzeno" ? (j.mail ? "Záloha zaplacená, zákazníkovi odešlo potvrzení." : "Záloha zaplacená.") : "Obnoveno, čeká na potvrzení.") + hlaskaDrive(j));
      nactiRezervace();
    }).catch(chybaToast);
  }
  // po návratu do aplikace (třeba z telefonátu) se rezervace načtou znovu samy
  var naposled = Date.now();
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { naposled = Date.now(); return; }
    if (S && !$("#v-app").hidden && (sekce === "rezervace" || sekce === "kalendar") && Date.now() - naposled > 60000 && !$("dialog[open]")) nactiRezervace();
  });

  // zrušení rezervace: předvyplněný e-mail zákazníkovi, majitel ho může upravit nebo neposlat
  var zrusR = null, fZrus = $("#f-zrus"), zrusVzor = "";
  // text v jazyce zákazníka (j); české věty jsou zároveň klíče do slovníku
  function zrusText(r, duvod, j) {
    var h = { karavan: nazev(r.karavan), od: J.datum(C.parse(r.datum_od), j), do: J.datum(C.parse(r.datum_do), j), zaloha: C.kc(r.zaloha || 0, j) };
    var t = function (s) { return J.P(s, h, j); };
    var uvod = duvod === "zakaznik" ? t("na vaši žádost jsme zrušili rezervaci karavanu {karavan} na termín {od} až {do}.")
      : duvod === "servis" ? t("moc nás to mrzí, ale musíme zrušit vaši rezervaci karavanu {karavan} na termín {od} až {do}. Karavan není v pořádku a do vašeho termínu ho nestihneme opravit.")
      : t("moc nás to mrzí, ale z osobních důvodů musíme zrušit vaši rezervaci karavanu {karavan} na termín {od} až {do}.");
    var zaloha = "";
    if (r.stav === "potvrzeno" && r.zaloha) zaloha = duvod === "zakaznik" ? t("Zaplacená záloha {zaloha} podle obchodních podmínek propadá.")
      : r.zaplaceno_jak === "banka" ? t("Zaplacenou zálohu {zaloha} vám vrátíme v plné výši na účet, ze kterého přišla.") : t("Zaplacenou zálohu {zaloha} vám vrátíme v plné výši.");
    else if (r.stav === "ceka_zaloha") zaloha = t("Zálohu už prosím neplaťte. Pokud jste ji mezitím poslali, dejte nám vědět a vrátíme vám ji.");
    var zaver = duvod === "zakaznik" ? t("Budeme rádi, když s námi vyrazíte někdy jindy. Volné termíny najdete na našem webu.")
      : t("Omlouváme se za komplikace. Jestli budete chtít, rádi vám najdeme jiný termín nebo jiný karavan. Stačí odpovědět na tento e-mail nebo zavolat.");
    return [t("Dobrý den,"), uvod, zaloha, zaver].filter(Boolean).join("\n\n");
  }
  function zrusPredvypln() {
    var d = fZrus.duvod.value, j = J.jazyk(zrusR.jazyk || "cs");
    $("#zrus-zaloha").textContent = "Záloha" + (zrusR.zaloha ? " " + C.kc(zrusR.zaloha) : "") + " je zaplacená. " + (d === "zakaznik" ? "Ruší zákazník, záloha proto propadá a nic se nevrací."
      : "Zákazníkovi se vrací celá. Web peníze neposílá, pošlete je z banky a potom v Rezervace → Historie → Zrušené klikněte na „Záloha vrácena“.");
    zrusVzor = fZrus.text.value = zrusText(zrusR, d, j);
    $("#zrus-cesky").hidden = j === "cs"; $("#zrus-cesky-text").textContent = zrusText(zrusR, d, "cs");
    $("#zrus-jazyk").textContent = j === "en" ? "Zákazník si rezervoval anglicky, e-mail je proto anglicky." : j === "de" ? "Zákazník si rezervoval německy, e-mail je proto německy." : "";
  }
  function zrusTlacitko() {
    var posle = !$("#zrus-mail-box").hidden && fZrus.poslat.checked;
    $("#zrus-mail").hidden = !posle; fZrus.predmet.required = fZrus.text.required = posle;
    $("#zrus-ok").textContent = zrusR.stav === "blokace" ? "Uvolnit termín" : posle ? "Zrušit a odeslat e-mail" : "Zrušit rezervaci";
  }
  function zrus(r) {
    if (!r) return;
    zrusR = r; fZrus.reset(); zprava($("#zrus-msg"), "");
    var blok = r.stav === "blokace";
    $("#zrus-co").textContent = blok
      ? "Blokace " + nazev(r.karavan) + ", " + czKratce(r.datum_od) + " – " + cz(r.datum_do) + "."
      : r.jmeno + ", " + nazev(r.karavan) + ", " + czKratce(r.datum_od) + " – " + cz(r.datum_do) + ".";
    $("#zrus-tel").hidden = blok || !maTel(r); $("#zrus-duvod").hidden = blok;
    $("#zrus-tel-cislo").textContent = r.telefon || ""; $("#zrus-tel-cislo").href = "tel:" + String(r.telefon || "").replace(/[^\d+]/g, "");
    var sMailem = !blok && !!r.email;
    $("#zrus-zaloha").hidden = r.stav !== "potvrzeno";
    $("#zrus-mail-box").hidden = !sMailem;
    $("#zrus-bez-mailu").hidden = sMailem || blok;
    fZrus.poslat.checked = sMailem;
    fZrus.predmet.value = J.P("Zrušení rezervace: {karavan}, {datum}", { karavan: nazev(r.karavan), datum: J.datum(C.parse(r.datum_od), r.jazyk || "cs") }, r.jazyk || "cs");
    $("#zrus-komu").textContent = "na " + (r.email || "");
    zrusPredvypln(); zrusTlacitko();
    $("#d-zrus").showModal();
  }
  fZrus.poslat.addEventListener("change", zrusTlacitko);
  var zrusDuvod = "osobni";
  fZrus.duvod.addEventListener("focus", function () { zrusDuvod = fZrus.duvod.value; });
  fZrus.duvod.addEventListener("change", function () {
    // vlastní úpravy textu se nepřepíšou bez zeptání
    var hotovo = function () { zrusDuvod = fZrus.duvod.value; zrusPredvypln(); };
    if (fZrus.text.value === zrusVzor) return hotovo();
    zeptej("Nahradit text e-mailu novým?\n\nText jste upravili, vaše změny se ztratí.", "Nahradit").then(function (ano) { if (ano) hotovo(); else fZrus.duvod.value = zrusDuvod; });
  });
  fZrus.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!zrusR || $("#zrus-ok").disabled) return;
    var r = zrusR; r.duvodZruseni = fZrus.duvod.value;
    var poslat = !$("#zrus-mail-box").hidden && fZrus.poslat.checked, ok = $("#zrus-ok");
    ok.disabled = true; zprava($("#zrus-msg"), ""); // druhé kliknutí by poslalo e-mail dvakrát
    api("rezervace.stav", { id: r.id, stav: "zruseno", duvod: fZrus.duvod.value, poslatMail: poslat, predmet: fZrus.predmet.value.trim(), text: fZrus.text.value.trim() }).then(function (j) {
      nactiRezervace();
      if (poslat && !j.mail) return zprava($("#zrus-msg"), "Rezervace je zrušená, ale e-mail se nepodařilo odeslat. Zkuste to tlačítkem znovu, nebo zákazníkovi zavolejte" + (maTel(r) ? ": " + r.telefon : "") + ".", true);
      $("#d-zrus").close(); zrusR = null;
      toast((poslat ? "Zrušeno, e-mail zákazníkovi odešel." : "Zrušeno.") + " Termín je volný." + (j.k_vraceni && r.duvodZruseni !== "zakaznik" ? " Nezapomeňte vrátit zálohu " + C.kc(j.k_vraceni) + " (Historie → Zrušené)." : ""));
    }).catch(function (err) { if (err.message !== "401") zprava($("#zrus-msg"), err.message, true); })
      .then(function () { ok.disabled = false; });
  });

  // ---------- kalendář rezervací ----------
  // Dva pohledy: „mesic“ (týdny pod sebou jako v Google Kalendáři, na telefonu výchozí) a „karavany“ (co řádek, to karavan).
  var KRATKE = { burstner: "Bürstner", ctrend: "C'Trend", knaus: "Knaus", camper: "Camper Life", eriba: "Eriba" };
  function kratky(k) { return KRATKE[k] || nazev(k); }
  var kalMesic = dnesIso().slice(0, 7), kalData = [], kalKar = "", kalZvyraznit = null, kalPohled = telefon() ? "mesic" : "karavany";
  try { kalPohled = localStorage.getItem("helios-kal") || kalPohled; } catch (e) {}
  var okno = $("#kal-okno"), pas = $("#kal-pas"), mrizka = $("#kal-mrizka");
  function jinyMesic(mesic, n) {
    var d = new Date(Date.UTC(+mesic.slice(0, 4), +mesic.slice(5, 7) - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  }
  function velke(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function mesicNazev(mesic) { return velke(MES_CELE[+mesic.slice(5, 7) - 1]) + " " + mesic.slice(0, 4); }
  function mesicRozsah(mesic) {
    var n = new Date(Date.UTC(+mesic.slice(0, 4), +mesic.slice(5, 7), 0)).getUTCDate();
    return { od: mesic + "-01", az: mesic + "-" + n, n: n };
  }
  function rozdilDni(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }
  function nastavPohled(p) { kalPohled = p; try { localStorage.setItem("helios-kal", p); } catch (e) {} kalSkok = true; kresliKalendar(); }
  function nastavKaravan(k) { kalKar = k; $("#kal-karavan").value = k; kresliKalendar(); }
  $$("#kal-pohled button").forEach(function (b) { b.addEventListener("click", function () { nastavPohled(b.dataset.p); }); });
  $("#kal-karavan").addEventListener("change", function () { nastavKaravan(this.value); });
  $("#kal-pred").addEventListener("click", function () { posunMesic(-1); });
  $("#kal-dalsi").addEventListener("click", function () { posunMesic(1); });
  $("#kal-dnes").addEventListener("click", function () { naMesic(dnesIso().slice(0, 7)); });
  $("#kal-dnes-c").textContent = +dnesIso().slice(8);
  $("#kal-nastav").addEventListener("click", function () {
    var kar = mojeKaravany().length > 1 ? [{ nadpis: "Karavany" }, { t: "Všechny", zvoleno: !kalKar, fn: function () { nastavKaravan(""); } }].concat(mojeKaravany().map(function (k) { return { t: nazev(k), zvoleno: kalKar === k, fn: function () { nastavKaravan(k); } }; })) : [];
    otevriMenu(this, [{ nadpis: "Zobrazení" }, { t: "Měsíc", zvoleno: kalPohled === "mesic", fn: function () { nastavPohled("mesic"); } }, { t: "Po karavanech", zvoleno: kalPohled === "karavany", fn: function () { nastavPohled("karavany"); } }]
      .concat(kar, { nadpis: "Co znamenají barvy" }, { html: '<div class="kal-leg">' + $("#kal-leg").innerHTML + "</div>" }));
  });

  // skok na měsíc: rok nahoře, dvanáct měsíců pod ním
  var dMesic = $("#d-mesic"), mesRok = 0;
  function kresliVyberMesice() {
    $("#mes-rok").textContent = mesRok; var ted = dnesIso().slice(0, 7);
    $("#mes-mrizka").innerHTML = MES_CELE.map(function (n, i) {
      var m = mesRok + "-" + String(i + 1).padStart(2, "0");
      return '<button type="button" data-mes="' + m + '" class="' + (m === kalMesic ? "active" : "") + (m === ted ? " dnes" : "") + '"' + (m === kalMesic ? ' aria-current="true"' : "") + ">" + velke(n) + "</button>";
    }).join("");
  }
  $("#kal-mesic").addEventListener("click", function () { mesRok = +kalMesic.slice(0, 4); kresliVyberMesice(); dMesic.showModal(); });
  $("#mes-pred").addEventListener("click", function () { mesRok--; kresliVyberMesice(); });
  $("#mes-dalsi").addEventListener("click", function () { mesRok++; kresliVyberMesice(); });
  $("#mes-mrizka").addEventListener("click", function (e) { var b = e.target.closest("[data-mes]"); if (b) { dMesic.close(); naMesic(b.dataset.mes); } });

  var kalSkok = true, kalDotaz = 0, animace = null; // kalSkok: pohled po karavanech na telefonu posunout na dnešek
  function naMesic(m) { dokonciAnimaci(); kalMesic = m; kalSkok = true; kresliKalendar(); nactiKalendar(); }
  function dokonciAnimaci() { if (!animace) return; clearTimeout(animace); animace = null; kresliKalendar(); }
  function posunMesic(n) {
    dokonciAnimaci(); kalMesic = jinyMesic(kalMesic, n);
    if (kalPohled === "mesic" && telefon() && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      $("#kal-mesic-t").textContent = mesicNazev(kalMesic);
      pas.style.transition = "transform .26s cubic-bezier(.2, .75, .25, 1)"; pas.style.transform = "translateX(" + (-(1 + n) * 100 / 3) + "%)";
      animace = setTimeout(dokonciAnimaci, 270);
    } else kresliKalendar();
    nactiKalendar();
  }
  // načte se měsíc před i po, ať je při přejetí prstem hned co ukázat
  function nactiKalendar() {
    var d = ++kalDotaz;
    return api("rezervace.seznam", { filtr: "obdobi", od: isoPlus(jinyMesic(kalMesic, -1) + "-01", -7), az: isoPlus(mesicRozsah(jinyMesic(kalMesic, 1)).az, 14) }).then(function (j) {
      if (d !== kalDotaz) return; // mezitím se přepnulo jinam
      kalData = j.rezervace || [];
      if (!animace && !gesto) kresliKalendar();
      zvyrazniVKalendari();
    }).catch(chybaToast);
  }
  function kalVidet() { return kalData.filter(function (r) { return !kalKar || r.karavan === kalKar; }); }
  function kresliKalendar() {
    var mes = kalPohled === "mesic";
    $("#kal-mesic-t").textContent = mesicNazev(kalMesic);
    $$("#kal-pohled button").forEach(function (x) { var ano = x.dataset.p === kalPohled; x.classList.toggle("active", ano); x.setAttribute("aria-pressed", ano); });
    okno.hidden = $("#kal-tyden").hidden = !mes; $(".kal-wrap").hidden = mes;
    $("#kal-nastav").classList.toggle("active", !!kalKar);
    if (sekce !== "kalendar") return;
    if (mes) kresliMesic(); else kresliRadky();
  }
  function pruhTrida(r) { return "kal-b kal-b--" + r.stav + (r.id === kalZvyraznit ? " kal-b--hl" : ""); }
  function pruhPopis(r) {
    return (r.stav === "blokace" ? "Blokace: " : "") + r.jmeno + "\n" + nazev(r.karavan) + "\n" + cz(r.datum_od) + " – " + cz(r.datum_do) + "\n" + STAV[r.stav] +
      (maTel(r) && r.stav !== "blokace" ? "\n" + r.telefon : "") + (r.cena ? "\n" + C.kc(r.cena) : "") + (r.od_externisty && !MUJ ? "\nZapsala externí osoba" : "");
  }
  // značku vidí jen ten, kdo spravuje všechny karavany
  function eZnacka(r) { return r.od_externisty && !MUJ ? '<span class="kal-e" aria-hidden="true">e</span>' : ""; }

  // ---------- pohled Měsíc ----------
  // Pruh začíná a končí v půlce dne: dopoledne se karavan vrací, odpoledne si ho může vzít další.
  function kresliMesic() {
    var tel = telefon();
    pas.style.transition = ""; pas.style.transform = "";
    pas.innerHTML = (tel ? [-1, 0, 1] : [0]).map(function (n) { return '<div class="kal-list"' + (n ? " inert" : "") + ">" + mesicHtml(jinyMesic(kalMesic, n), tel) + "</div>"; }).join("");
  }
  function mesicHtml(m, tel) {
    var R = mesicRozsah(m), posun = (denTydne(R.od) + 6) % 7, tydnu = Math.ceil((posun + R.n) / 7), dnes = dnesIso(), h = "";
    var krok = tel ? 18 : 26, hlava = tel ? 23 : 34, vejde = tel ? Math.max(1, Math.floor((okno.clientHeight / tydnu - hlava) / krok)) : 99;
    for (var t = 0; t < tydnu; t++) {
      var po = isoPlus(R.od, 7 * t - posun), ne = isoPlus(po, 6), radek = 0, pruhy = [];
      // každý karavan má v týdnu svůj řádek, proto se dá očima sledovat
      mojeKaravany().forEach(function (k) {
        var od = radek, konce = [];
        kalVidet().filter(function (r) { return r.karavan === k && r.datum_od <= ne && r.datum_do >= po; }).forEach(function (r) {
          var a = Math.max(0, rozdilDni(po, r.datum_od) + .5), b = Math.min(7, rozdilDni(po, r.datum_do) + .5), i = 0;
          while (konce[i] > a) i++;
          konce[i] = b; pruhy.push({ r: r, a: a, b: b, y: od + i, l: r.datum_od < po, p: r.datum_do > ne }); radek = Math.max(radek, od + i + 1);
        });
      });
      var videt = radek > vejde ? vejde - 1 : vejde;
      h += '<div class="m-tyden"' + (tel ? "" : ' style="min-height:' + Math.max(112, hlava + radek * krok + 8) + 'px"') + ">";
      for (var d = 0; d < 7; d++) {
        var iso = isoPlus(po, d), vDen = pruhy.filter(function (p) { return p.r.datum_od <= iso && p.r.datum_do >= iso; }), skryto = vDen.filter(function (p) { return p.y >= videt; }).length;
        h += '<button type="button" class="m-den' + (iso.slice(0, 7) !== m ? " jiny" : "") + (d > 4 ? " we" : "") + (iso === dnes ? " dnes" : "") + '" data-den="' + iso + '" aria-label="' + velke(DNY_CELE[(d + 1) % 7]) + " " + cz(iso) + (iso === dnes ? ", dnes" : "") + ", rezervací: " + vDen.length + '"><span>' + +iso.slice(8) + "</span>" + (skryto ? "<small>+" + skryto + "</small>" : "") + "</button>";
      }
      h += pruhy.filter(function (p) { return p.y < videt; }).map(function (p) {
        var r = p.r, popisek = kalKar ? r.jmeno : kratky(r.karavan) + " " + r.jmeno;
        return '<button type="button" class="' + pruhTrida(r) + (p.l ? " l" : "") + (p.p ? " p" : "") + '" data-rez="' + r.id + '" style="left:' + p.a / 7 * 100 + "%;width:" + (p.b - p.a) / 7 * 100 + "%;top:" + (hlava + p.y * krok) + 'px" title="' + esc(pruhPopis(r)) + '" aria-label="' + esc(pruhPopis(r).replace(/\n/g, ", ")) + '">' + (p.b - p.a >= 1 ? "<span>" + esc(popisek) + "</span>" : "") + (p.p ? "" : eZnacka(r)) + "</button>";
      }).join("") + "</div>";
    }
    return h;
  }

  // ---------- jeden den: každý karavan, kdo ho má a jestli je volný ----------
  var denIso = "";
  function otevriDen(iso) {
    denIso = iso;
    $("#den-nadpis").textContent = velke(DNY_CELE[denTydne(iso)]) + " " + +iso.slice(8) + ". " + MES_2P[+iso.slice(5, 7) - 1] + " " + iso.slice(0, 4);
    $("#den-obsah").innerHTML = mojeKaravany().filter(function (k) { return !kalKar || k === kalKar; }).map(function (k) {
      var dne = kalData.filter(function (r) { return r.karavan === k && r.datum_od <= iso && r.datum_do >= iso; });
      // celý den obsazený: někdo uprostřed pobytu, nebo si ho dnes někdo bere (čekající žádosti termín nedrží)
      var plno = dne.some(function (r) { return r.stav !== "poptavka" && r.datum_do > iso; });
      return '<section class="den-k"><div class="den-hlava"><h3>' + esc(nazev(k)) + "</h3>" + (plno ? "" : '<button type="button" class="btn btn-light btn-sm" data-novy="' + k + '" aria-label="Přidat rezervaci: ' + esc(nazev(k)) + '">' + ikona("plus") + "Volný</button>") + "</div>" +
        dne.map(function (r) {
          return '<div data-id="' + r.id + '"><button type="button" class="den-rez" data-a="detail"><i class="kal-b--' + r.stav + '"></i><span><strong>' + (esc(r.jmeno) || "Bez jména") + "</strong><small>" +
            (r.datum_od === iso ? (r.stav === "blokace" ? "začíná, do " : "přebírá, vrátí ") + czKratce(r.datum_do) : r.datum_do === iso ? (r.stav === "blokace" ? "končí" : "vrací") : czKratce(r.datum_od) + " – " + czKratce(r.datum_do)) + (r.stav === "potvrzeno" || r.stav === "blokace" ? "" : ", " + STAV[r.stav].toLowerCase()) + "</small></span>" + ikona("vpravo") + "</button></div>";
        }).join("") + "</section>";
    }).join("");
    dDen.showModal(); dDen.scrollTop = 0;
  }
  $("#den-obsah").addEventListener("click", function (e) { var b = e.target.closest("[data-novy]"); if (b) { dDen.close(); novaOdDne(b.dataset.novy, denIso); } });

  // ---------- přejetí prstem, označení termínu tažením ----------
  // prst: do strany = další měsíc, podržet a táhnout = nová rezervace; myš: táhnout = nová rezervace
  var gesto = null, bezKliku = 0;
  function denNaBode(x, y) {
    var t = $$(".kal-list:not([inert]) .m-tyden", pas).filter(function (el) { var b = el.getBoundingClientRect(); return y >= b.top && y < b.bottom; })[0]; if (!t) return null;
    var b = t.getBoundingClientRect(), d = $$(".m-den", t)[Math.max(0, Math.min(6, Math.floor((x - b.left) / b.width * 7)))];
    return d.dataset.den;
  }
  function kresliVyber() {
    var a = gesto && gesto.vyber ? [gesto.den, gesto.az].sort() : null;
    $$(".kal-list:not([inert]) .m-den", pas).forEach(function (d) { d.classList.toggle("vyber", !!a && d.dataset.den >= a[0] && d.dataset.den <= a[1]); });
  }
  function zacniVyber() { gesto.vyber = true; gesto.az = gesto.den; kresliVyber(); if (gesto.prst && navigator.vibrate) navigator.vibrate(15); }
  okno.addEventListener("pointerdown", function (e) {
    if (e.button || gesto) return; dokonciAnimaci();
    gesto = { id: e.pointerId, prst: e.pointerType !== "mouse", x: e.clientX, y: e.clientY, dx: 0, kdy: Date.now(), den: denNaBode(e.clientX, e.clientY), naPruhu: !!e.target.closest("[data-rez]") };
    if (gesto.prst && gesto.den) gesto.podrzeni = setTimeout(zacniVyber, 380);
  });
  document.addEventListener("pointermove", function (e) {
    if (!gesto || e.pointerId !== gesto.id) return;
    var dx = e.clientX - gesto.x, dy = e.clientY - gesto.y;
    if (gesto.vyber) { var d = denNaBode(e.clientX, e.clientY); if (d && d !== gesto.az) { gesto.az = d; kresliVyber(); } return; }
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearTimeout(gesto.podrzeni);
    if (!gesto.prst) { if (!gesto.naPruhu && gesto.den && Math.abs(dx) + Math.abs(dy) > 6) zacniVyber(); return; }
    if (gesto.tah || (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy))) {
      gesto.tah = true; gesto.dx = dx;
      if (telefon()) { pas.style.transition = "none"; pas.style.transform = "translateX(calc(-33.3333% + " + dx + "px))"; }
    }
  });
  function konecGesta(e, zruseno) {
    if (!gesto || e.pointerId !== gesto.id) return;
    var g = gesto; clearTimeout(g.podrzeni); kresliVyberPryc();
    if (g.vyber) { bezKliku = Date.now(); if (!zruseno && (g.prst || g.az !== g.den)) { var o = [g.den, g.az].sort(); novaOdDne("", o[0], o[1] > o[0] ? o[1] : ""); } return; }
    if (!g.tah) return;
    bezKliku = Date.now();
    var rychle = Math.abs(g.dx) / Math.max(1, Date.now() - g.kdy) > .35 && Math.abs(g.dx) > 24;
    if (!zruseno && (rychle || Math.abs(g.dx) > okno.clientWidth * .28)) posunMesic(g.dx < 0 ? 1 : -1);
    else if (telefon()) { pas.style.transition = "transform .2s ease-out"; pas.style.transform = "translateX(-33.3333%)"; }
  }
  function kresliVyberPryc() { gesto = null; kresliVyber(); }
  document.addEventListener("pointerup", function (e) { konecGesta(e); });
  document.addEventListener("pointercancel", function (e) { konecGesta(e, true); });
  okno.addEventListener("contextmenu", function (e) { if (gesto && gesto.prst) e.preventDefault(); });
  okno.addEventListener("click", function (e) {
    if (Date.now() - bezKliku < 350) return;
    var b = e.target.closest("[data-rez]"), d = e.target.closest("[data-den]");
    if (b) otevriDetail(najdi(b.dataset.rez)); else if (d) otevriDen(d.dataset.den);
  });
  window.addEventListener("resize", function () { if (sekce === "kalendar" && S && !gesto && !animace) kresliKalendar(); });

  // ---------- pohled Po karavanech (měsíc × karavany) ----------
  function kresliRadky() {
    var R = mesicRozsah(kalMesic), N = R.n, dnes = dnesIso(), dny = [];
    for (var i = 0; i < N; i++) {
      var iso = isoPlus(R.od, i), wd = denTydne(iso);
      dny.push({ iso: iso, d: i + 1, wd: wd, tr: (wd === 0 || wd === 6 ? " we" : "") + (iso === dnes ? " today" : "") });
    }
    var h = '<div class="kal-row kal-head"><div class="kal-name"></div><div class="kal-days">' +
      dny.map(function (x) { return '<div class="kal-d' + x.tr + '"><small>' + DNY_TYDNE[x.wd] + "</small><span>" + x.d + "</span></div>"; }).join("") + "</div></div>";
    mojeKaravany().filter(function (k) { return !kalKar || k === kalKar; }).forEach(function (k) {
      var konce = [], pruhy = kalData.filter(function (r) { return r.karavan === k && r.datum_od <= R.az && r.datum_do >= R.od; }).map(function (r) {
        var a = Math.max(rozdilDni(R.od, r.datum_od) + .5, 0), b = Math.min(rozdilDni(R.od, r.datum_do) + .5, N), y = 0;
        while (konce[y] > a) y++; // dvě žádosti o stejný termín pod sebe
        konce[y] = b; return { r: r, a: a, b: b, y: y, l: r.datum_od < R.od, p: r.datum_do > R.az };
      });
      h += '<div class="kal-row"><div class="kal-name">' + esc(nazev(k)) + '</div><div class="kal-days" data-karavan="' + k + '" style="min-height:' + (16 + Math.max(1, konce.length) * 36) + 'px">' +
        dny.map(function (x) { return '<button type="button" class="kal-c' + x.tr + '" data-k="' + k + '" data-den="' + x.iso + '" aria-label="' + esc(nazev(k) + ", " + cz(x.iso) + ": nová rezervace") + '"></button>'; }).join("") + '<span class="kal-vyber" hidden></span>' +
        pruhy.map(function (p) {
          return '<button type="button" class="' + pruhTrida(p.r) + (p.l ? " l" : "") + (p.p ? " p" : "") + '" style="left:' + p.a / N * 100 + "%;width:" + (p.b - p.a) / N * 100 + "%;top:" + (10 + p.y * 36) + 'px" data-rez="' + p.r.id + '" title="' + esc(pruhPopis(p.r)) + '" aria-label="' + esc(pruhPopis(p.r).replace(/\n/g, ", ")) + '">' + (p.b - p.a < 1.6 && eZnacka(p.r) ? "" : "<span>" + esc(p.r.jmeno) + "</span>") + eZnacka(p.r) + "</button>";
        }).join("") + "</div></div>";
    });
    var w = $(".kal-wrap"), kde = w.scrollLeft; mrizka.innerHTML = h; mrizka.style.setProperty("--n", N);
    var dnesni = $(".kal-d.today", mrizka);
    w.scrollLeft = kalSkok ? (dnesni && !kalZvyraznit ? dnesni.offsetLeft - w.clientWidth / 3 : 0) : kde;
    kalSkok = false;
  }
  mrizka.addEventListener("click", function (e) {
    var b = e.target.closest("[data-rez]");
    if (b) return otevriDetail(najdi(b.dataset.rez));
    var c = e.target.closest("[data-den]"); if (!c) return;
    if (tahHotov) { tahHotov = false; return; } // termín se právě označil tažením
    novaOdDne(c.dataset.k, c.dataset.den);
  });
  // karavan nevybraný → první, který v termínu nic nedrží
  function novaOdDne(karavan, od, doo) {
    var volny = mojeKaravany().filter(function (k) { return !kalData.some(function (r) { return r.karavan === k && r.stav !== "poptavka" && r.datum_od < (doo || isoPlus(od, 1)) && r.datum_do > od; }); })[0];
    otevriRezervaci(null);
    fRez.karavan.value = karavan || kalKar || volny || mojeKaravany()[0]; fRez.datum_od.value = od; fRez.datum_do.value = doo || "";
    minikalNaTermin(); if (!doo) mkZacatek = od; prepocitej();
  }
  function ukazVKalendari(r) {
    kalZvyraznit = r.id; if (kalKar && kalKar !== r.karavan) { kalKar = ""; $("#kal-karavan").value = ""; }
    kalMesic = r.datum_od.slice(0, 7); jdiNa("kalendar");
  }
  function zvyrazniVKalendari() {
    if (!kalZvyraznit) return;
    var id = kalZvyraznit, b = $((kalPohled === "mesic" ? "#kal-pas .kal-list:not([inert])" : "#kal-mrizka") + ' [data-rez="' + id + '"]'), w = $(".kal-wrap");
    if (b && kalPohled !== "mesic") w.scrollLeft += b.getBoundingClientRect().left - w.getBoundingClientRect().left - w.clientWidth / 2 + b.offsetWidth / 2;
    setTimeout(function () { if (kalZvyraznit === id) kalZvyraznit = null; $$(".kal-b--hl").forEach(function (x) { x.classList.remove("kal-b--hl"); }); }, 5000);
  }

  // Označení termínu tažením přes volné dny. Myší hned; na telefonu nejdřív prst chvíli podržet,
  // jinak by nešlo kalendář posouvat do strany.
  var tah = null, tahHotov = false;
  function tahDen(x) {
    var b = tah.box.getBoundingClientRect(), n = $$(".kal-c", tah.box).length;
    return Math.max(0, Math.min(n - 1, Math.floor((x - b.left) / b.width * n)));
  }
  function tahKresli(x) {
    tah.b = tahDen(x);
    var n = $$(".kal-c", tah.box).length, od = Math.min(tah.a, tah.b), doo = Math.max(tah.a, tah.b), v = $(".kal-vyber", tah.box);
    v.hidden = false; v.style.left = od / n * 100 + "%"; v.style.width = (doo - od + 1) / n * 100 + "%";
    v.textContent = doo > od ? C.dny(doo - od + 1) : "";
  }
  function tahZacni(bunka) {
    tah = { box: bunka.closest(".kal-days"), a: $$(".kal-c", bunka.parentNode).indexOf(bunka) };
    tahHotov = false;
  }
  function tahKonec(ulozit) {
    if (!tah) return;
    var t = tah, bunky = $$(".kal-c", t.box); tah = null;
    $(".kal-vyber", t.box).hidden = true;
    if (!ulozit || t.b == null || t.b === t.a) return;
    tahHotov = true; setTimeout(function () { tahHotov = false; }, 400);
    novaOdDne(t.box.dataset.karavan, bunky[Math.min(t.a, t.b)].dataset.den, bunky[Math.max(t.a, t.b)].dataset.den);
  }
  mrizka.addEventListener("mousedown", function (e) {
    var c = e.button === 0 && e.target.closest(".kal-c"); if (!c) return;
    e.preventDefault(); tahZacni(c);
  });
  document.addEventListener("mousemove", function (e) { if (tah && !tah.prst) tahKresli(e.clientX); });
  document.addEventListener("mouseup", function () { if (tah && !tah.prst) tahKonec(true); });
  var podrzeni, prstX = 0, prstY = 0;
  mrizka.addEventListener("touchstart", function (e) {
    clearTimeout(podrzeni);
    var c = e.touches.length === 1 && e.target.closest(".kal-c"); if (!c) return;
    prstX = e.touches[0].clientX; prstY = e.touches[0].clientY;
    podrzeni = setTimeout(function () { tahZacni(c); tah.prst = true; tahKresli(prstX); if (navigator.vibrate) navigator.vibrate(15); }, 350);
  }, { passive: true });
  mrizka.addEventListener("touchmove", function (e) {
    var t = e.touches[0];
    if (tah && tah.prst) { e.preventDefault(); tahKresli(t.clientX); }
    else if (Math.abs(t.clientX - prstX) > 8 || Math.abs(t.clientY - prstY) > 8) clearTimeout(podrzeni);
  }, { passive: false });
  mrizka.addEventListener("touchend", function (e) { clearTimeout(podrzeni); if (tah && tah.prst) { e.preventDefault(); tahKonec(true); } });
  mrizka.addEventListener("touchcancel", function () { clearTimeout(podrzeni); tahKonec(false); });
  mrizka.addEventListener("contextmenu", function (e) { if (tah || (e.pointerType === "touch" && e.target.closest(".kal-c"))) e.preventDefault(); });

  // formulář rezervace
  var fRez = $("#f-rez"), cenaRucne = false;
  function karavanyDoVyberu() { fRez.karavan.innerHTML = mojeKaravany().map(function (k) { return '<option value="' + k + '">' + esc(nazev(k)) + "</option>"; }).join(""); }
  $("#rez-extras").innerHTML = C.CENIK.prislusenstvi.map(function (p) {
    return '<label class="adm-check"><input type="checkbox" name="prislusenstvi" value="' + p.id + '"> ' + esc(p.nazev) + ' <small class="adm-volne" data-v="' + p.id + '"></small></label>';
  }).join("");
  // kolik kusů příslušenství je v termínu volných (podle potvrzených rezervací)
  var volneT, volneKlic = "";
  function nactiVolne(o) {
    var klic = o.datum_od + o.datum_do + fRez.id.value;
    if (!o.datum_od || !o.datum_do || o.datum_do <= o.datum_od) { volneKlic = ""; $$(".adm-volne", fRez).forEach(function (s) { s.textContent = ""; }); return; }
    if (klic === volneKlic) return ukazVolne();
    volneKlic = klic; clearTimeout(volneT);
    volneT = setTimeout(function () {
      api("vybaveni.volne", { od: o.datum_od, az: o.datum_do, bez: fRez.id.value }).then(function (j) { if (volneKlic === klic) { fRez._volne = j.volne; ukazVolne(); } }).catch(function () {});
    }, 250);
  }
  function ukazVolne() {
    var v = fRez._volne || {};
    $$(".adm-volne", fRez).forEach(function (s) {
      var id = s.dataset.v, p = C.CENIK.prislusenstvi.filter(function (x) { return x.id === id; })[0], n = v[id];
      if (n == null) { s.textContent = ""; return; }
      var vybrano = $('input[value="' + id + '"]', fRez).checked;
      s.textContent = n ? "volné " + n + " z " + p.pocet : "vše půjčené";
      s.classList.toggle("adm-volne--ne", !n && vybrano);
      s.classList.toggle("adm-volne--malo", !n && !vybrano);
    });
  }
  function prepocitej() {
    var o = hodnoty(fRez), hint = $("#rez-cena-hint");
    nactiVolne(o); kresliMinikal();
    // co se po uložení pošle zákazníkovi
    var mail = o.stav === "ceka_zaloha" && fRez._stav !== "ceka_zaloha" ? (o.email ? "Po uložení odejde zákazníkovi e-mail s údaji k záloze. Na zaplacení má 3 dny." : "Zákazník nemá e-mail, údaje k záloze mu řekněte telefonem. Na zaplacení má 3 dny.")
      : o.stav === "potvrzeno" && fRez._stav !== "potvrzeno" ? "Po uložení zákazníkovi nic neodejde." + (o.email ? " Připomínka mu přijde 3 dny před převzetím." : "") : "";
    $("#rez-stav-hint").textContent = mail; $("#rez-stav-hint").hidden = !mail;
    $(".adm-zakaznik", fRez).hidden = o.stav === "blokace";
    if (o.stav === "blokace") { fRez.cena.value = ""; $("#rez-cena-hint").textContent = ""; return; }
    if (!o.datum_od || !o.datum_do || o.datum_do <= o.datum_od) { hint.textContent = o.datum_od && o.datum_do ? "Vrácení musí být až po převzetí." : ""; return; }
    var v = C.spocitej({ karavan: o.karavan, od: o.datum_od, do: o.datum_do, prislusenstvi: o.prislusenstvi, km: +o.pristaveni_km || 0, odvoz: o.pristaveni_odvoz, vecer: o.vecerni_prevzeti });
    if (!v) return;
    hint.textContent = "Podle ceníku: " + C.kc(v.celkem) + " za " + C.dny(v.dni) + (v.dni < C.pocetDni(C.parse(o.datum_od), C.parse(o.datum_do)) ? " (první den se neplatí)" : "") + ". Cenu můžete přepsat.";
    if (!cenaRucne) fRez.cena.value = v.celkem;
  }
  fRez.addEventListener("input", function (e) { if (e.target.name === "cena") cenaRucne = true; prepocitej(); });
  fRez.addEventListener("change", prepocitej);
  function otevriRezervaci(r, blokace) {
    fRez.reset(); volneKlic = ""; fRez.datum_do.min = ""; doVychozi = ""; fRez._volne = null; zprava($("#rez-msg"), "");
    $("#d-rez-nadpis").textContent = r ? "Upravit rezervaci" : blokace ? "Zablokovat termín" : "Nová rezervace";
    var d = r || { id: "", stav: blokace ? "blokace" : "ceka_zaloha", karavan: mojeKaravany()[0], datum_od: "", datum_do: "", pristaveni_km: 0, jazyk: "cs", prislusenstvi: [], jmeno: blokace ? "Servis" : "" };
    fRez._stav = r ? r.stav : "";
    vypln(fRez, d);
    cenaRucne = !!r; // cena domluvené rezervace se sama nepřepočítá
    $("#rez-zrusit").hidden = !r || r.stav === "zruseno"; $("#rez-zrusit").textContent = r && r.stav === "blokace" ? "Uvolnit termín" : "Zrušit rezervaci";
    fRez._r = r; minikalNaTermin(); prepocitej();
    $("#d-rez").showModal();
  }
  $("#rez-zrusit").addEventListener("click", function () { var r = fRez._r; $("#d-rez").close(); zrus(r); });

  // malý kalendář ve formuláři: termín se označí tažením, nebo klepnutím na první a na poslední den
  var mkMesic = "", mkData = {}, mkZacatek = null, mkTah = false;
  function minikalNaTermin() { mkZacatek = null; mkMesic = (fRez.datum_od.value || dnesIso()).slice(0, 7); mkData = {}; }
  function mkNacti(mesic) {
    if (mkData[mesic]) return;
    mkData[mesic] = [];
    var od = isoPlus(mesic + "-01", -7), az = isoPlus(mesicRozsah(mesic).az, 7), kam = mkData;
    api("rezervace.seznam", { filtr: "obdobi", od: od, az: az }).then(function (j) { if (kam !== mkData) return; mkData[mesic] = j.rezervace || []; kresliMinikal(); }).catch(function () {});
  }
  function kresliMinikal() {
    if (!mkMesic) return;
    mkNacti(mkMesic);
    var R = mesicRozsah(mkMesic), od = fRez.datum_od.value, doo = fRez.datum_do.value, dnes = dnesIso(), h = "";
    var cizi = mkData[mkMesic].filter(function (r) { return r.karavan === fRez.karavan.value && String(r.id) !== String(fRez.id.value) && r.stav !== "poptavka"; });
    $("#mk-mesic").textContent = mesicNazev(mkMesic);
    var posun = (new Date(R.od + "T12:00:00Z").getUTCDay() + 6) % 7;
    for (var i = 0; i < posun; i++) h += "<span></span>";
    for (i = 0; i < R.n; i++) {
      var iso = isoPlus(R.od, i), obs = cizi.filter(function (r) { return r.datum_od <= iso && r.datum_do >= iso; })[0];
      var plne = cizi.some(function (r) { return r.datum_od < iso && r.datum_do > iso; }) || cizi.filter(function (r) { return r.datum_od === iso || r.datum_do === iso; }).length > 1;
      var v = od && (iso === od || (doo && iso >= od && iso <= doo));
      h += '<button type="button" data-mk="' + iso + '" class="' + (v ? "mk-v" : "") + (iso === od ? " mk-od" : "") + (iso === (doo || od) ? " mk-do" : "") + (plne ? " mk-plne" : obs ? " mk-pul" : "") + (iso === dnes ? " mk-dnes" : "") + '" aria-pressed="' + !!v + '" aria-label="' + cz(iso) + (plne ? ", obsazeno" : "") + '"' + (obs ? ' title="' + esc(obs.jmeno + ", " + czKratce(obs.datum_od) + " – " + cz(obs.datum_do)) + '"' : "") + ">" + (i + 1) + "</button>";
    }
    $("#mk-dny").innerHTML = h;
    // překryv s rezervací, která termín drží (den vrácení a den převzetí se sejít můžou)
    var k = od && doo && cizi.filter(function (r) { return r.datum_od < doo && r.datum_do > od; })[0];
    $("#rez-kolize").hidden = !k;
    if (k) $("#rez-kolize").textContent = "Termín se kryje s jinou rezervací: " + k.jmeno + ", " + czKratce(k.datum_od) + " – " + cz(k.datum_do) + ".";
  }
  function mkNastav(a, b) {
    fRez.datum_od.value = a < b ? a : b; fRez.datum_do.value = a === b ? "" : a < b ? b : a;
    prepocitej();
  }
  function mkDen(x, y) { var el = document.elementFromPoint(x, y); el = el && el.closest("[data-mk]"); return el ? el.dataset.mk : null; }
  $("#mk-pred").addEventListener("click", function () { mkMesic = jinyMesic(mkMesic, -1); kresliMinikal(); });
  $("#mk-dalsi").addEventListener("click", function () { mkMesic = jinyMesic(mkMesic, 1); kresliMinikal(); });
  $("#mk-dny").addEventListener("pointerdown", function (e) {
    var b = e.target.closest("[data-mk]"); if (!b || e.button) return;
    e.preventDefault(); mkTah = true;
    var den = b.dataset.mk;
    // druhé klepnutí ukončí termín, který má zatím jen začátek
    if (mkZacatek && !fRez.datum_do.value && den > mkZacatek) { mkNastav(mkZacatek, den); mkTah = false; mkZacatek = null; return; }
    mkZacatek = den; mkNastav(den, den);
  });
  document.addEventListener("pointermove", function (e) {
    if (!mkTah) return;
    var den = mkDen(e.clientX, e.clientY);
    if (den && (den !== (fRez.datum_do.value || fRez.datum_od.value))) mkNastav(mkZacatek, den);
  });
  ["pointerup", "pointercancel"].forEach(function (u) { document.addEventListener(u, function () { if (!mkTah) return; mkTah = false; if (fRez.datum_do.value) mkZacatek = null; }); });
  $("#mk-dny").addEventListener("keydown", function (e) {
    var b = e.target.closest("[data-mk]"); if (!b || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    var den = b.dataset.mk;
    if (mkZacatek && !fRez.datum_do.value && den > mkZacatek) { mkNastav(mkZacatek, den); mkZacatek = null; } else { mkZacatek = den; mkNastav(den, den); }
    var novy = $('[data-mk="' + den + '"]'); if (novy) novy.focus();
  });
  // výběr dne vrácení se otevře na měsíci převzetí: prázdné pole dostane na chvíli den po převzetí
  fRez.datum_od.addEventListener("change", function () {
    if (!fRez.datum_od.value) return;
    fRez.datum_do.min = isoPlus(fRez.datum_od.value, 1);
    if (fRez.datum_do.value && fRez.datum_do.value <= fRez.datum_od.value) fRez.datum_do.value = "";
    mkMesic = fRez.datum_od.value.slice(0, 7); mkZacatek = fRez.datum_do.value ? null : fRez.datum_od.value; kresliMinikal();
  });
  var doVychozi = "";
  function doPredvypln() { if (!fRez.datum_do.value && fRez.datum_od.value) { doVychozi = isoPlus(fRez.datum_od.value, 1); fRez.datum_do.value = doVychozi; } }
  fRez.datum_do.addEventListener("pointerdown", doPredvypln);
  fRez.datum_do.addEventListener("focus", doPredvypln);
  fRez.datum_do.addEventListener("input", function () { doVychozi = ""; });
  fRez.datum_do.addEventListener("blur", function () { if (doVychozi && fRez.datum_do.value === doVychozi) { fRez.datum_do.value = ""; } doVychozi = ""; prepocitej(); });
  fRez.addEventListener("submit", function (e) {
    e.preventDefault();
    var o = hodnoty(fRez), btn = $("button[type=submit]", fRez);
    btn.disabled = true;
    api("rezervace.uloz", o).then(function (j) {
      $("#d-rez").close(); toast((j.poslano ? hlaskaZaloha(j) : "Rezervace uložena.") + hlaskaDrive(j)); nactiRezervace();
    }).catch(function (err) { if (err.message !== "401") zprava($("#rez-msg"), err.message, true); })
      .then(function () { btn.disabled = false; });
  });

  // ---------- zákazníci po letech ----------
  var zakaznici = [], zakRok = "", zakHledat = "", neposilat = {};
  function bezHacku(s) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); }
  // hledá se ve jménu, e-mailu i telefonu (telefon bez mezer)
  function zakSedi(z) { var c = zakHledat.replace(/[\s+]/g, ""); return !zakHledat || bezHacku(z.jmeno + " " + z.emaily.join(" ")).indexOf(zakHledat) >= 0 || (/^\d{3,}$/.test(c) && z.telefony.join(" ").replace(/[^\d]/g, "").indexOf(c) >= 0); }
  var ZAK_SLOUPCE = ["Jméno", "E-mail", "Telefon", "Půjčení", "Celkem Kč"];
  // půjčení z webu je { karavan, od, do, cena }, ze staré tabulky jen text
  function pujceniRoky(p) { return typeof p === "string" ? (p.match(/(^|\D)20[0-3]\d(?!\d)/g) || []).map(function (x) { return x.slice(-4); }) : [p.od.slice(0, 4)]; }
  function pujceniText(p) { return typeof p === "string" ? p : nazev(p.karavan) + " " + czKratce(p.od) + " – " + cz(p.do); }
  // jeden řádek = jeden člověk; při zvoleném roce jen to, co si půjčil v tom roce
  function zakRadky() {
    return zakaznici.map(function (z) {
      var p = z.pujceni.filter(function (x) { return !zakRok || pujceniRoky(x).indexOf(zakRok) >= 0; });
      return (zakRok && !p.length) || !zakSedi(z) ? null : { z: z, pujceni: p.map(pujceniText), cena: p.reduce(function (s, x) { return s + (x.cena || 0); }, 0) };
    }).filter(Boolean);
  }
  function nactiZakazniky() {
    var box = $("#zak-tabulka");
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    return api("zakaznici.seznam").then(function (j) {
      neposilat = {}; (j.neposilat || []).forEach(function (x) { neposilat[x.email] = x.duvod; });
      zakaznici = (j.zakaznici || []).sort(function (a, b) { return a.jmeno.localeCompare(b.jmeno, "cs"); });
      kresliZakazniky();
    }).catch(function (e) { if (e.message !== "401") box.innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; });
  }
  function kresliZakazniky() {
    var roky = {};
    zakaznici.forEach(function (z) { var j = {}; z.pujceni.forEach(function (p) { pujceniRoky(p).forEach(function (r) { j[r] = 1; }); }); Object.keys(j).forEach(function (r) { roky[r] = (roky[r] || 0) + 1; }); });
    if (!roky[zakRok]) zakRok = "";
    var lide = zakRadky();
    $("#zak-roky").innerHTML = [""].concat(Object.keys(roky).sort().reverse()).map(function (r) { return '<option value="' + r + '"' + (r === zakRok ? " selected" : "") + ">" + (r ? "Rok " + r + " (" + roky[r] + ")" : "Všechny roky (" + zakaznici.length + ")") + "</option>"; }).join("");
    $("#zak-tabulka").innerHTML = !lide.length ? '<p class="adm-empty">' + (zakaznici.length ? "Nikdo takový v tabulce není." : "Zatím tu nikdo není. Nový zákazník se přidá sám, jakmile jeho rezervaci potvrdíte. Staré nahrajete nahoře pod třemi tečkami.") + "</p>" :
      '<div class="pr-box"><div class="pr-tab-wrap"><table class="pr-tab zak-tab"><thead><tr>' + ZAK_SLOUPCE.map(function (s) { return "<th>" + s + "</th>"; }).join("") + "</tr></thead><tbody>" +
      lide.map(function (l) {
        var z = l.z, jenStary = z.stare.length && z.pujceni.every(function (p) { return typeof p === "string"; });
        return "<tr><td>" + (esc(z.jmeno) || "–") + (jenStary ? '<br><small class="adm-muted">ze starého webu, <button type="button" class="btn-link adm-danger" data-smaz-zak="' + zakaznici.indexOf(z) + '">Smazat</button></small>' : "") + "</td><td>" +
          (z.emaily.map(function (m) { return '<a href="mailto:' + esc(m) + '">' + esc(m) + "</a>"; }).join("<br>") || "–") + neposilatText(z) + "</td><td>" + (z.telefony.map(esc).join("<br>") || "–") + '</td><td class="zak-pujceni">' + (l.pujceni.map(function (p) { return esc(p).replace(/(\d\.) (?=\d)/g, "$1\u00a0").replace(/ – /g, "\u00a0–\u00a0"); }).join("<br>") || "–") + "</td><td>" + (l.cena ? C.kc(l.cena) : "–") + "</td></tr>";
      }).join("") + '</tbody></table></div></div><p class="adm-muted">Každý zákazník je tu jen jednou, pozná se podle e-mailu nebo telefonu. Noví se přidají sami, jakmile jejich rezervaci potvrdíte.</p>';
  }
  var NEPOSILAT = { zadost: "Hromadné e-maily nechce", nedoruceno: "E-mail nefunguje", spam: "Označil e-mail jako spam" };
  function neposilatText(z) {
    if (!z.emaily.length) return "";
    var ne = z.emaily.filter(function (m) { return neposilat[m]; }), i = zakaznici.indexOf(z);
    return '<br><small class="adm-muted">' + (ne.length ? NEPOSILAT[neposilat[ne[0]]] + (ne.length < z.emaily.length ? " (" + esc(ne[0]) + ")" : "") + ", " : "") + '<button type="button" class="btn-link" data-nepos="' + i + '" data-ano="' + (ne.length ? "" : "1") + '">' + (ne.length ? "Znovu posílat" : "Neposílat hromadné") + "</button></small>";
  }
  $("#zak-tabulka").addEventListener("click", function (e) {
    var b = e.target.closest("[data-nepos]"), z = b && zakaznici[b.dataset.nepos]; if (!z) return;
    var ano = !!b.dataset.ano; b.disabled = true;
    api("zakaznici.neposilat", { emaily: z.emaily, ano: ano }).then(function () {
      z.emaily.forEach(function (m) { if (ano) neposilat[m] = "zadost"; else delete neposilat[m]; });
      kresliZakazniky(); toast(ano ? "Hromadné e-maily už nedostane. E-maily k rezervacím ano." : "Hromadné e-maily bude zase dostávat.");
    }).catch(function (x) { b.disabled = false; if (x.message !== "401") toast(x.message, true); });
  });

  // ---------- e-mail všem zákazníkům ----------
  var fRoz = $("#f-roz"), dRoz = $("#d-roz"), roz = null, rozPriloha = null, rozZkouska = "";
  function dni(n) { return n + (n === 1 ? " den" : n < 5 ? " dny" : " dní"); }
  function adres(n) { return n + (n === 1 ? " adresu" : n > 1 && n < 5 ? " adresy" : " adres"); }
  function rozDni(n) { return Math.max(1, Math.ceil(n / roz.denne)); }
  function nactiRozesilku() {
    return api("rozesilka.stav").then(function (j) { roz = j; kresliRozesilku(); }).catch(function (e) {
      if (e.message !== "401") { $("#roz-stav").hidden = false; $("#roz-stav").innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; }
    });
  }
  function kresliRozesilku() {
    var r = roz.posledni, box = $("#roz-stav"), p = r && r.pocty, bezi = r && (r.stav === "bezi" || r.stav === "pauza");
    $("#zak-mail").disabled = !!bezi; box.hidden = !r || (!bezi && Date.now() - new Date(r.dokonceno || r.vytvoreno) > 30 * 864e5);
    if (box.hidden) return;
    var hotovo = p.celkem ? Math.round(100 * (p.celkem - p.ceka) / p.celkem) : 100;
    var nadpis = { bezi: "Rozesílá se", pauza: "Pozastaveno", hotovo: "Rozesláno", zruseno: "Zastaveno natrvalo" }[r.stav];
    box.innerHTML = "<h3>" + nadpis + ": " + esc(r.predmet) + "</h3>" +
      '<div class="roz-pruh" role="progressbar" aria-label="Odesláno" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + hotovo + '"><span style="width:' + hotovo + '%"></span></div>' +
      "<p>Odesláno <strong>" + p.odeslano + "</strong> z " + p.celkem + ", z toho doručeno " + p.doruceno + "." + (p.vraceno ? " Vrácených: " + p.vraceno + "." : "") + (p.vynechano ? " Vynechaných: " + p.vynechano + "." : "") + (r.stav === "bezi" && p.ceka ? " Zbývá asi " + dni(rozDni(p.ceka)) + "." : "") + "</p>" +
      (r.duvod ? '<p class="adm-msg adm-msg--info">' + esc(r.duvod) + "</p>" : "") +
      (bezi ? '<p class="adm-muted">Posílá se samo, nejvýš ' + roz.denne + " denně od " + roz.od + " do " + roz.do + ' hodin. Počítač můžete vypnout.</p><div class="adm-actions"><button type="button" class="btn btn-light btn-sm" data-roz="' + (r.stav === "bezi" ? "pauza" : "pokracuj") + '">' + (r.stav === "bezi" ? "Pozastavit" : "Pokračovat") + '</button><button type="button" class="btn-link adm-danger" data-roz="zrus">Zrušit</button></div>' : "");
  }
  $("#roz-stav").addEventListener("click", function (e) {
    var b = e.target.closest("[data-roz]"); if (!b) return;
    var proved = function () { b.disabled = true; api("rozesilka." + b.dataset.roz, { id: roz.posledni.id }).catch(chybaToast).then(nactiRozesilku); };
    if (b.dataset.roz !== "zrus") return proved();
    zeptej("Zrušit rozesílání?\n\nZbylým " + roz.posledni.pocty.ceka + " zákazníkům e-mail nepřijde a nejde to vzít zpět.", "Zrušit rozesílání", true).then(function (ano) { if (ano) proved(); });
  });
  $("#zak-mail").addEventListener("click", function () {
    if (!roz) { toast("Ještě se načítá, zkuste to za chvilku."); return nactiRozesilku(); }
    var d = new Date(); if (!fRoz.predmet.value && d.getMonth() >= 10) fRoz.predmet.value = "PF " + (d.getFullYear() + 1);
    $("#roz-kolik").textContent = "Odejde na " + adres(roz.adres) + " z tabulky, každému zvlášť, nikdo neuvidí ostatní. Aby neskončil ve spamu, posílá se postupně, nejvýš " + roz.denne + " denně. Potrvá to asi " + dni(rozDni(roz.adres)) + "." + (roz.vynechano ? " Vynechaných adres (nechtějí nebo nefungují): " + roz.vynechano + "." : "");
    $("#roz-ok").textContent = "Rozeslat všem (" + roz.adres + ")"; $("#roz-ok").disabled = !roz.adres;
    zprava($("#roz-msg"), ""); dRoz.showModal();
  });
  // obrázek se zmenší, ať je e-mail lehký; PDF zůstane, jak je
  function rozNacti(f) {
    return new Promise(function (ok, ne) {
      var c = new FileReader(); c.onerror = function () { ne(new Error("Soubor se nepovedlo přečíst.")); };
      c.onload = function () {
        if (f.type === "application/pdf") return f.size > 3 * 1024 * 1024 ? ne(new Error("PDF je moc velké, vejdou se 3 MB.")) : ok({ nazev: f.name, typ: f.type, url: c.result });
        var i = new Image(); i.onerror = function () { ne(new Error("Tenhle soubor nejde poslat. Vyberte obrázek JPG nebo PNG, nebo PDF.")); };
        i.onload = function () {
          var k = Math.min(1, 1400 / Math.max(i.naturalWidth, i.naturalHeight)), p = document.createElement("canvas"); p.width = Math.round(i.naturalWidth * k); p.height = Math.round(i.naturalHeight * k);
          var x = p.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, p.width, p.height); x.drawImage(i, 0, 0, p.width, p.height);
          ok({ nazev: f.name, typ: "image/jpeg", url: p.toDataURL("image/jpeg", 0.86) });
        };
        i.src = c.result;
      };
      c.readAsDataURL(f);
    });
  }
  function rozUkaz(p) {
    rozPriloha = p; if (!p) $("#roz-soubor").value = "";
    $("#roz-priloha").hidden = !p; $("#roz-obr").hidden = !p || p.typ === "application/pdf";
    if (p) { if (p.typ !== "application/pdf") $("#roz-obr").src = p.url; $("#roz-priloha-text").textContent = p.nazev; }
  }
  $("#roz-soubor").addEventListener("change", function () {
    var f = this.files[0]; if (!f) return rozUkaz(null);
    zprava($("#roz-msg"), ""); rozNacti(f).then(rozUkaz).catch(function (e) { rozUkaz(null); zprava($("#roz-msg"), e.message, true); });
  });
  $("#roz-odebrat").addEventListener("click", function () { rozUkaz(null); $("#roz-soubor").focus(); });
  function rozData() { return { predmet: fRoz.predmet.value.trim(), text: fRoz.text.value.trim(), priloha: rozPriloha && { nazev: rozPriloha.nazev, typ: rozPriloha.typ, data: rozPriloha.url.split(",")[1] } }; }
  $("#roz-zkus").addEventListener("click", function () {
    var b = this, d = rozData(); d.email = fRoz.email.value.trim();
    if (!d.email || !fRoz.email.checkValidity()) { zprava($("#roz-msg"), "Napište svůj e-mail, na který má zkouška přijít.", true); return fRoz.email.focus(); }
    b.disabled = true; zprava($("#roz-msg"), "");
    api("rozesilka.zkusebni", d).then(function () { rozZkouska = JSON.stringify(rozData()); zprava($("#roz-msg"), "Zkouška odešla na " + d.email + ". Podívejte se, jak vypadá a kam přišla."); })
      .catch(function (x) { if (x.message !== "401") zprava($("#roz-msg"), x.message, true); }).then(function () { b.disabled = false; });
  });
  fRoz.addEventListener("submit", function (e) {
    e.preventDefault();
    var ok = $("#roz-ok"), d = rozData(); if (ok.disabled) return;
    zeptej("Rozeslat „" + d.predmet + "“ na " + adres(roz.adres) + "?\n\n" + (rozZkouska === JSON.stringify(d) ? "" : "Tuhle podobu e-mailu jste si ještě neposlali na zkoušku. ") + "Co už odejde, nejde vzít zpět.", "Rozeslat").then(function (ano) {
    if (!ano) return;
    ok.disabled = true; zprava($("#roz-msg"), "");
    api("rozesilka.start", d).then(function (j) { dRoz.close(); fRoz.reset(); rozUkaz(null); toast("Rozesílání začalo. První odejdou do 10 minut, v noci až ráno."); return nactiRozesilku(); })
      .catch(function (x) { if (x.message !== "401") zprava($("#roz-msg"), x.message, true); }).then(function () { ok.disabled = false; });
    });
  });

  $("#zak-roky").addEventListener("change", function () { zakRok = this.value; kresliZakazniky(); });
  $("#zak-hledat").addEventListener("input", function () { zakHledat = bezHacku(this.value); kresliZakazniky(); });
  $("#zak-tabulka").addEventListener("click", function (e) {
    var b = e.target.closest("[data-smaz-zak]"), z = b && zakaznici[b.dataset.smazZak]; if (!z) return;
    zeptej("Smazat z tabulky zákazníka " + (z.jmeno || z.emaily[0] || z.telefony[0]) + "?\n\nNejde to vzít zpět.", "Smazat", true).then(function (ano) {
    if (!ano) return;
    b.disabled = true;
    api("zakaznici.smaz", { ids: z.stare }).then(function () { toast("Smazáno."); return nactiZakazniky(); }).catch(function (x) { b.disabled = false; if (x.message !== "401") toast(x.message, true); });
    });
  });
  function zakKopie() {
    var maily = zakRadky().reduce(function (s, l) { return s.concat(l.z.emaily); }, []);
    navigator.clipboard.writeText(maily.join(", ")).then(function () { toast("Zkopírováno e-mailů: " + maily.length + (zakRok ? " (rok " + zakRok + ")." : ".")); }, function () { toast("Kopírování se nepovedlo.", true); });
  }
  function zakExcel() {
    window.HeliosExcel.stahni("zakaznici-karavany-helios" + (zakRok ? "-" + zakRok : "") + ".xlsx", [{ nazev: zakRok || "Zákazníci", sirky: [26, 32, 18, 48, 12], radky: [ZAK_SLOUPCE].concat(zakRadky().map(function (l) { return [l.z.jmeno, l.z.emaily.join("; "), l.z.telefony.join("; "), l.pujceni.join("; "), l.cena || ""]; })) }]);
  }
  $("#zak-dalsi").addEventListener("click", function () {
    var kolik = zakRadky().length;
    otevriMenu(this, [{ t: "Nahrát staré zákazníky", i: "nahrat", fn: zakStari }, kolik && { t: "Zkopírovat e-maily", i: "mail", fn: zakKopie }, kolik && { t: "Stáhnout Excel", i: "stahnout", fn: zakExcel }]);
  });

  // nahrání starých zákazníků: soubor z Webnode nebo vložené řádky → náhled → uložit
  var T = window.HeliosTabulka, dStari = $("#d-stari"), fStari = $("form", dStari), stariRadky = [], stariOdhad = null;
  var STARI_TYPY = [["", "Nepoužít"], ["jmeno", "Jméno"], ["prijmeni", "Příjmení"], ["email", "E-mail"], ["telefon", "Telefon"], ["pujceni", "Půjčení"]];
  function stariNahled() {
    var lide = stariOdhad ? T.lide(stariRadky, stariOdhad) : [], n = lide.length;
    $("#stari-nahled").hidden = !stariRadky.length; $("#stari-ok").disabled = !n;
    $("#stari-ok").textContent = n ? "Uložit (řádků: " + n + ")" : "Uložit";
    if (!stariRadky.length) return;
    var od = stariOdhad.hlavicka ? 1 : 0;
    $("#stari-tab").innerHTML = "<thead><tr>" + stariOdhad.sloupce.map(function (t, i) {
      return "<th>" + (od ? esc(stariRadky[0][i]) || "&nbsp;" : "Sloupec " + (i + 1)) + '<br><select data-sl="' + i + '" aria-label="Co je ve sloupci ' + (i + 1) + '">' + STARI_TYPY.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === t ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select></th>";
    }).join("") + "</tr></thead><tbody>" + stariRadky.slice(od, od + 5).map(function (r) {
      return "<tr>" + r.map(function (b, i) { return "<td" + (stariOdhad.sloupce[i] ? "" : ' class="stari-ne"') + ">" + esc(b.length > 60 ? b.slice(0, 60) + "…" : b) + "</td>"; }).join("") + "</tr>";
    }).join("") + "</tbody>";
    zprava($("#stari-msg"), n ? "" : "Vyberte nahoře, ve kterém sloupci je jméno, e-mail nebo telefon.", true);
  }
  function stariText(text) {
    stariRadky = T.cti(text); var w = T.webnode(stariRadky); if (w) stariRadky = w.radky;
    stariOdhad = T.odhad(stariRadky); zprava($("#stari-msg"), ""); stariNahled();
    if (w && w.spam) zprava($("#stari-msg"), "Vynechaný spam a zkušební zprávy: " + w.spam + ".");
  }
  function zakStari() { fStari.reset(); stariText(""); dStari.showModal(); }
  $("#stari-soubor").addEventListener("change", function () {
    var f = this.files[0]; if (!f) return;
    fStari.elements.text.value = "";
    if (/\.xlsx?$/i.test(f.name)) { stariText(""); return zprava($("#stari-msg"), "Tohle je soubor Excelu. Otevřete ho, označte celou tabulku, zkopírujte ji a vložte do pole níže.", true); }
    f.arrayBuffer().then(function (b) { stariText(T.dekoduj(b)); if (!stariRadky.length) zprava($("#stari-msg"), "Soubor je prázdný.", true); }).catch(function () { zprava($("#stari-msg"), "Soubor se nepovedlo přečíst.", true); });
  });
  fStari.elements.text.addEventListener("input", function () { $("#stari-soubor").value = ""; stariText(this.value); });
  $("#stari-tab").addEventListener("change", function (e) { var i = e.target.dataset.sl; if (i != null) { stariOdhad.sloupce[i] = e.target.value; stariNahled(); } });
  fStari.addEventListener("submit", function (e) {
    e.preventDefault();
    var ok = $("#stari-ok"), radky = T.lide(stariRadky, stariOdhad); if (ok.disabled || !radky.length) return;
    ok.disabled = true; ok.textContent = "Ukládám…"; zprava($("#stari-msg"), "");
    api("zakaznici.nahraj", { radky: radky }).then(function (j) {
      dStari.close();
      toast("Nově přidaných zákazníků: " + j.pridano + "." + (j.navic ? " Opakovaných řádků, které se spojily: " + j.navic + "." : "") + (j.prazdne ? " Přeskočeno bez údajů: " + j.prazdne + "." : ""));
      zakRok = ""; nactiRozesilku(); return nactiZakazniky();
    }).catch(function (x) { stariNahled(); if (x.message !== "401") zprava($("#stari-msg"), x.message, true); });
  });

  // ---------- akce ----------
  var akce = [], fAkce = $("#f-akce");
  function nactiAkce() {
    var box = $("#akce-seznam");
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    api("akce.seznam").then(function (j) {
      akce = j.akce || [];
      var dnes = dnesIso();
      box.innerHTML = akce.length ? akce.map(function (a) {
        var prosla = a.plati_do && a.plati_do < dnes;
        var stav = !a.aktivni ? "Skrytá" : prosla ? "Skončila " + cz(a.plati_do) : a.plati_do ? "Na webu do " + cz(a.plati_do) : "Na webu";
        return '<article class="offer adm-offer' + (!a.aktivni || prosla ? " adm-off" : "") + '">' +
          '<span class="adm-badge">' + esc(stav) + "</span>" +
          (a.stitek ? '<span class="offer-tag">' + esc(a.stitek) + "</span>" : "") +
          "<h3>" + esc(a.nadpis) + "</h3><p>" + esc(a.text || "") + "</p>" +
          '<div class="adm-rez-btns"><button type="button" class="btn btn-light btn-sm" data-upravit="' + a.id + '">Upravit</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-prepnout="' + a.id + '">' + (a.aktivni ? "Skrýt" : "Zobrazit") + "</button>" +
          '<button type="button" class="btn-link adm-danger" data-smazat="' + a.id + '">Smazat</button></div></article>';
      }).join("") : '<p class="adm-empty">Zatím žádné akce. Na webu se sekce akcí nezobrazí.</p>';
    }).catch(function (e) { if (e.message !== "401") box.innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; });
  }
  function ulozAkci(a, hlaska) {
    return api("akce.uloz", a).then(function () { toast(hlaska || "Akce uložena."); nactiAkce(); });
  }
  $("#akce-seznam").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    var id = b.dataset.upravit || b.dataset.prepnout || b.dataset.smazat;
    var a = akce.filter(function (x) { return String(x.id) === String(id); })[0];
    if (b.dataset.upravit) otevriAkci(a);
    else if (b.dataset.prepnout) ulozAkci(Object.assign({}, a, { aktivni: !a.aktivni }), a.aktivni ? "Akce je skrytá." : "Akce je na webu.").catch(function (e) { if (e.message !== "401") toast(e.message, true); });
    else if (b.dataset.smazat) zeptej("Smazat akci „" + a.nadpis + "“?", "Smazat", true).then(function (ano) { if (ano) api("akce.smaz", { id: id }).then(function () { toast("Smazáno."); nactiAkce(); }).catch(chybaToast); });
  });
  function otevriAkci(a) {
    fAkce.reset(); zprava($("#akce-msg"), "");
    vypln(fAkce, a || { id: "", aktivni: true, odkaz: "obsazenost.html#rezervace", poradi: akce.length + 1 });
    if (a && a.odkaz && !$('option[value="' + CSS.escape(a.odkaz) + '"]', fAkce.odkaz)) {
      var o = document.createElement("option"); o.value = a.odkaz; o.textContent = a.odkaz; fAkce.odkaz.appendChild(o); fAkce.odkaz.value = a.odkaz;
    }
    $("#d-akce").showModal();
  }
  $("#nova-akce").addEventListener("click", function () { otevriAkci(null); });
  fAkce.addEventListener("submit", function (e) {
    e.preventDefault();
    var o = hodnoty(fAkce); o.aktivni = fAkce.aktivni.checked;
    ulozAkci(o).then(function () { $("#d-akce").close(); }).catch(function (err) { if (err.message !== "401") zprava($("#akce-msg"), err.message, true); });
  });

  // ---------- recenze ----------
  var recenze = [], fRec = $("#f-recenze");
  var hvezdicky = function (n) { n = +n || 5; return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n); };
  function nactiRecenze() {
    var box = $("#recenze-seznam");
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    api("recenze.seznam").then(function (j) {
      recenze = j.recenze || [];
      box.innerHTML = recenze.length ? recenze.map(function (r) {
        return '<article class="review adm-review' + (!r.aktivni ? " adm-off" : "") + '">' +
          '<span class="adm-badge">' + (r.aktivni ? "Na webu" : "Skrytá") + "</span>" +
          '<div class="stars">' + hvezdicky(r.hvezdy) + "</div>" +
          "<p>„" + esc(r.text) + "“</p>" +
          "<cite>" + esc(r.jmeno) + (r.zdroj || r.datum ? ' <small>' + esc([r.zdroj, r.datum ? cz(r.datum) : ""].filter(Boolean).join(", ")) + "</small>" : "") + "</cite>" +
          '<div class="adm-rez-btns"><button type="button" class="btn btn-light btn-sm" data-upravit="' + r.id + '">Upravit</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-prepnout="' + r.id + '">' + (r.aktivni ? "Skrýt" : "Zobrazit") + "</button>" +
          '<button type="button" class="btn-link adm-danger" data-smazat="' + r.id + '">Smazat</button></div></article>';
      }).join("") : '<p class="adm-empty">Zatím žádné recenze. Na webu zůstanou původní tři recenze ze starého webu.</p>';
    }).catch(function (e) { if (e.message !== "401") box.innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; });
  }
  function ulozRecenzi(r, hlaska) {
    return api("recenze.uloz", r).then(function () { toast(hlaska || "Recenze uložena."); nactiRecenze(); });
  }
  $("#recenze-seznam").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    var id = b.dataset.upravit || b.dataset.prepnout || b.dataset.smazat;
    var r = recenze.filter(function (x) { return String(x.id) === String(id); })[0]; if (!r) return;
    if (b.dataset.upravit) otevriRecenzi(r);
    else if (b.dataset.prepnout) ulozRecenzi(Object.assign({}, r, { aktivni: !r.aktivni }), r.aktivni ? "Recenze je skrytá." : "Recenze je na webu.").catch(function (e) { if (e.message !== "401") toast(e.message, true); });
    else if (b.dataset.smazat) zeptej("Smazat recenzi od " + r.jmeno + "?", "Smazat", true).then(function (ano) { if (ano) api("recenze.smaz", { id: id }).then(function () { toast("Smazáno."); nactiRecenze(); }).catch(chybaToast); });
  });
  function otevriRecenzi(r) {
    fRec.reset(); zprava($("#recenze-msg"), "");
    vypln(fRec, r || { id: "", aktivni: true, hvezdy: 5, zdroj: "Google", poradi: recenze.length + 1 });
    if (r && !r.zdroj) fRec.zdroj.value = "";
    $("#d-recenze").showModal();
  }
  $("#nova-recenze").addEventListener("click", function () { otevriRecenzi(null); });
  fRec.addEventListener("submit", function (e) {
    e.preventDefault();
    var o = hodnoty(fRec); o.aktivni = fRec.aktivni.checked;
    ulozRecenzi(o).then(function () { $("#d-recenze").close(); }).catch(function (err) { if (err.message !== "401") zprava($("#recenze-msg"), err.message, true); });
  });

  // ---------- články ----------
  var clanky = [], fCl = $("#f-clanek"), slugRucne = false, zmeneno = false;
  function nactiClanky() {
    var box = $("#clanky-seznam");
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    api("clanky.seznam").then(function (j) {
      clanky = j.clanky || [];
      box.innerHTML = clanky.length ? clanky.map(function (c) {
        return '<article class="adm-cl">' +
          (c.foto ? '<img src="' + esc(c.foto) + '" alt="">' : '<span class="adm-cl-nofoto"></span>') +
          '<div><strong>' + esc(c.nadpis) + '</strong><small>' + cz(c.datum) + ", " +
          (c.publikovano ? '<span class="adm-badge adm-badge--potvrzeno">Na webu</span>' : '<span class="adm-badge">Koncept</span>') + "</small>" +
          (c.perex ? '<p class="adm-muted">' + esc(c.perex) + "</p>" : "") + "</div>" +
          '<div class="adm-rez-btns"><button type="button" class="btn btn-light btn-sm" data-upravit="' + c.id + '">Upravit</button>' +
          (c.publikovano ? '<button type="button" class="btn btn-ghost btn-sm adm-fb" data-sdilet="' + esc(c.slug) + '">Sdílet na Facebook</button>' : "") +
          (c.publikovano ? '<a class="btn btn-ghost btn-sm" href="clanky/' + esc(c.slug) + '" target="_blank" rel="noopener">Zobrazit ↗</a>' : "") + "</div></article>";
      }).join("") : '<p class="adm-empty">Zatím žádné články. Začněte tlačítkem „Nový článek“.</p>';
    }).catch(function (e) { if (e.message !== "401") box.innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; });
  }
  function nahled() { $("#clanek-nahled").innerHTML = (fCl.perex.value ? '<p class="clanek-perex">' + esc(fCl.perex.value) + "</p>" : "") + F.naHtml(fCl.obsah.value); }
  function nastavFoto(url) {
    fCl.foto.value = url || "";
    var img = $("#clanek-foto-nahled"); img.src = url || ""; img.hidden = !url;
    $("#clanek-foto-pryc").hidden = !url;
  }
  function otevriClanek(c) {
    fCl.reset();
    var d = c || { id: "", nadpis: "", slug: "", perex: "", obsah: "", foto: "", publikovano: false, datum: dnesIso() };
    vypln(fCl, d);
    fCl.id.value = d.id || "";
    slugRucne = !!c; zmeneno = false;
    nastavFoto(d.foto);
    $("#clanek-smaz").hidden = !c;
    var odk = $("#clanek-odkaz"); odk.hidden = !(c && c.publikovano); if (c) odk.href = "clanky/" + c.slug; $("#clanek-sdilet").hidden = odk.hidden;
    nahled();
    $("#clanky-prehled").hidden = true; fKe.hidden = true; fCl.hidden = false;
    window.scrollTo(0, 0);
  }
  function zavriEditor() { fCl.hidden = true; $("#clanky-prehled").hidden = false; }
  $("#novy-clanek").addEventListener("click", function () { otevriClanek(null); });
  function sdilej(slug) {
    var url = location.origin + "/clanky/" + slug;
    window.open("https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(url), "fb", "width=640,height=640,noopener");
  }
  $("#clanek-sdilet").addEventListener("click", function () { sdilej(fCl.slug.value); });
  $("#clanky-seznam").addEventListener("click", function (e) {
    var s = e.target.closest("[data-sdilet]"); if (s) return sdilej(s.dataset.sdilet);
    var b = e.target.closest("[data-upravit]"); if (!b) return;
    otevriClanek(clanky.filter(function (c) { return String(c.id) === b.dataset.upravit; })[0]);
  });
  $("#clanek-zpet").addEventListener("click", function () {
    odejit(function () { zavriEditor(); nactiClanky(); });
  });
  fCl.addEventListener("input", function (e) {
    zmeneno = true;
    if (e.target.name === "slug") slugRucne = true;
    if (e.target.name === "nadpis" && !slugRucne) fCl.slug.value = F.slug(fCl.nadpis.value);
    if (e.target.name === "obsah" || e.target.name === "perex") nahled();
  });
  fCl.addEventListener("submit", function (e) {
    e.preventDefault();
    var o = hodnoty(fCl), btn = $("button[type=submit]", fCl);
    btn.disabled = true;
    api("clanky.uloz", o).then(function (j) {
      zmeneno = false;
      var c = j.clanek;
      if (c) { fCl.id.value = c.id; $("#clanek-smaz").hidden = false; var odk = $("#clanek-odkaz"); odk.hidden = !c.publikovano; odk.href = "clanky/" + c.slug; $("#clanek-sdilet").hidden = odk.hidden; }
      slugRucne = true;
      toast(o.publikovano ? "Uloženo a zveřejněno na webu." : "Uloženo jako koncept (na webu zatím není).");
    }).catch(function (err) { if (err.message !== "401") toast(err.message, true); })
      .then(function () { btn.disabled = false; });
  });
  $("#clanek-smaz").addEventListener("click", function () {
    zeptej("Smazat článek natrvalo?\n\nZmizí i z webu a nejde to vrátit.", "Smazat natrvalo", true).then(function (ano) {
      if (ano) api("clanky.smaz", { id: fCl.id.value }).then(function () { zmeneno = false; toast("Článek smazán."); zavriEditor(); nactiClanky(); }).catch(chybaToast);
    });
  });

  // formátovací tlačítka
  function vloz(pred, po, vychozi) {
    var t = fCl.obsah, a = t.selectionStart, b = t.selectionEnd, sel = t.value.slice(a, b) || vychozi || "";
    t.value = t.value.slice(0, a) + pred + sel + po + t.value.slice(b);
    t.focus(); t.selectionStart = a + pred.length; t.selectionEnd = a + pred.length + sel.length;
    zmeneno = true; nahled();
  }
  function novyRadek() { var t = fCl.obsah, a = t.selectionStart; return a === 0 || t.value[a - 1] === "\n" ? "" : "\n\n"; }
  $$(".adm-toolbar button").forEach(function (b) {
    b.addEventListener("click", function () {
      var f = b.dataset.fmt;
      if (f === "h") vloz(novyRadek() + "## ", "\n\n", "Mezititulek");
      else if (f === "b") vloz("**", "**", "tučný text");
      else if (f === "li") vloz(novyRadek() + "- ", "\n- \n", "první položka");
      else if (f === "a") { var url = prompt("Adresa odkazu (např. https://www.kemp.cz):", "https://"); if (url && url !== "https://") vloz("[", "](" + url.trim() + ")", "text odkazu"); }
      else if (f === "img") vyberFoto(function (u) { var popis = prompt("Popisek fotky (nepovinné):", "") || ""; vloz(novyRadek() + "![" + popis.replace(/[\[\]]/g, "") + "](" + u + ")", "\n\n", ""); });
    });
  });

  // nahrání fotky: zmenší se v prohlížeči na max. 1600 px a pošle na server
  var fotoCil = null;
  function vyberFoto(cb) { fotoCil = cb; $("#foto-input").value = ""; $("#foto-input").click(); }
  // zmenší fotku (adresa blob: nebo data:) a uloží ji, vrátí adresu na webu
  function ulozFoto(src, nazevFotky) {
    return new Promise(function (ok, ne) {
      var img = new Image();
      img.onload = function () {
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
        var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        api("foto.nahraj", { nazev: nazevFotky, data: c.toDataURL("image/jpeg", 0.82) }).then(function (j) { ok(j.url); }, ne);
      };
      img.onerror = function () { ne(new Error("Tenhle soubor nejde otevřít jako fotka.")); };
      img.src = src;
    });
  }
  $("#foto-input").addEventListener("change", function () {
    var file = this.files[0]; if (!file || !fotoCil) return;
    var cb = fotoCil, url = URL.createObjectURL(file);
    toast("Nahrávám fotku…");
    ulozFoto(url, file.name).then(function (u) { toast("Fotka nahraná."); cb(u); })
      .catch(function (e) { if (e.message !== "401") toast(e.message, true); })
      .then(function () { URL.revokeObjectURL(url); });
  });
  $("#clanek-foto-btn").addEventListener("click", function () { vyberFoto(function (u) { nastavFoto(u); zmeneno = true; }); });
  $("#clanek-foto-pryc").addEventListener("click", function () { nastavFoto(""); zmeneno = true; });

  window.addEventListener("beforeunload", function (e) { if ((zmeneno && !fCl.hidden) || (kZmeneno && !fKe.hidden)) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- kempy na stránku Kam vyrazit ----------
  // Najde se konkrétní kemp, server k němu složí popis a najde fotky na jeho webu, zbytek jde upravit.
  // kFotky = vybrané fotky { url, zdroj, cizi }; cizi = zatím jen na webu kempu, uloží se až s kempem
  var kempy = [], fKe = $("#f-kemp"), kFotky = [], kNabidka = [], kZmeneno = false, kPokus = 0;
  var K_MAX = 6;
  function nactiKempy() {
    var box = $("#kempy-seznam");
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    api("kempy.seznam").then(function (j) {
      kempy = j.kempy || [];
      box.innerHTML = kempy.length ? kempy.map(function (k) {
        var f = (k.fotky || [])[0];
        return '<article class="adm-cl">' + (f ? '<img src="' + esc(f.url) + '" alt="">' : '<span class="adm-cl-nofoto"></span>') +
          "<div><strong>" + esc(k.nazev) + "</strong><small>" + esc(k.misto || "") + (k.misto ? ", " : "") +
          (k.publikovano ? '<span class="adm-badge adm-badge--potvrzeno">Na webu</span>' : '<span class="adm-badge">Zatím není na webu</span>') + "</small></div>" +
          '<div class="adm-rez-btns"><button type="button" class="btn btn-light btn-sm" data-kemp="' + k.id + '">Upravit</button>' +
          (k.publikovano ? '<a class="btn btn-ghost btn-sm" href="tipy.html#mista" target="_blank" rel="noopener">Zobrazit ↗</a>' : "") + "</div></article>";
      }).join("") : '<p class="adm-empty">Zatím jste žádný kemp nepřidali. Začněte tlačítkem „Přidat kemp“. Kempy, které byly na webu od začátku, tu nejsou.</p>';
    }).catch(function (e) { if (e.message !== "401") box.innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; });
  }
  function kTagy() { return $$("[data-tag]:checked", fKe).map(function (x) { return x.value; }); }
  function kNahled() {
    var k = hodnoty(fKe); k.fotky = kFotky; k.tagy = [];
    $("#kemp-nahled").innerHTML = window.HeliosKemp.karta(k, "cs");
    window.HeliosKemp.sipky($("#kemp-nahled"), "cs");
  }
  function kKresliFotky() {
    $("#kemp-fotky").innerHTML = kFotky.map(function (f, i) {
      return '<div class="adm-foto-k"><img src="' + esc(f.url) + '" alt="Fotka ' + (i + 1) + '" referrerpolicy="no-referrer"><button type="button" data-pryc="' + i + '" aria-label="Odebrat fotku ' + (i + 1) + '">Odebrat</button>' +
        (i ? '<button type="button" data-prvni="' + i + '" aria-label="Dát fotku ' + (i + 1) + ' na začátek">Na začátek</button>' : "<span>První fotka</span>") + "</div>";
    }).join("");
    $("#kemp-fotky-info").textContent = kFotky.length ? "První fotka se ukáže hned, ostatní po kliknutí na šipku. Nejvýš " + K_MAX + "." : "Zatím žádná fotka.";
    var zbyva = kNabidka.filter(function (u) { return !kFotky.some(function (f) { return f.url === u; }); });
    $("#kemp-nabidka-box").hidden = !zbyva.length;
    $("#kemp-nabidka").innerHTML = zbyva.map(function (u) { return '<button type="button" class="adm-foto-n" data-pridat="' + esc(u) + '" aria-label="Přidat fotku"><img src="' + esc(u) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></button>'; }).join("");
    kNahled();
  }
  // z nalezených fotek nechá jen ty, které jdou otevřít a nejsou malé
  function proberFotky(adresy) {
    return Promise.all(adresy.map(function (u) {
      return new Promise(function (ok) {
        var img = new Image(), konec = setTimeout(function () { ok(null); }, 12000);
        img.referrerPolicy = "no-referrer";
        img.onload = function () { clearTimeout(konec); var w = img.naturalWidth, h = img.naturalHeight; ok(w >= 560 && h >= 330 && w / h < 3 ? { u: u, lezi: w >= h } : null); };
        img.onerror = function () { clearTimeout(konec); ok(null); };
        img.src = u;
      });
    })).then(function (x) { return x.filter(Boolean); });
  }
  function hodi(u) {
    var n = decodeURIComponent(u.split("/").slice(-1)[0].split("?")[0]).toLowerCase();
    if (/sanit|wasch|\bwc|toilet|dusch|shower|bath|\bbad(ezimmer)?[-_ .\d]|k[uü]che|kitchen|fitness|gym|innen|indoor|interior|raum|zimmer|room|umyv|koupel|sprch|wc[-_.\d]|plan|mapa|map[-_.]/.test(n)) return -1;
    return /winter|sommer|summer|zima|leto|luft|drohn|drone|dji|aerial|panorama|platz|camping|kemp|see|lake|berg|mountain|aussen|outdoor/.test(n) ? 1 : 0;
  }
  function zdrojFotky(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
  function kUkazPole(je) { $("#kemp-pole").hidden = !je; $("#kemp-ulozeni").hidden = !je; $("#kemp-hledat").hidden = je; }
  function otevriKemp(k) {
    kPokus++; fKe.reset(); zprava($("#kemp-msg"), "");
    vypln(fKe, k || {}); fKe.id.value = k ? k.id : "";
    $$("[data-tag]", fKe).forEach(function (x) { x.checked = !!k && (k.tagy || []).indexOf(x.value) >= 0; });
    kFotky = k ? (k.fotky || []).map(function (f) { return { url: f.url, zdroj: f.zdroj || "" }; }) : []; kNabidka = [];
    $("#kemp-zwebu").hidden = true; $("#kemp-smaz").hidden = !k; $("#kemp-vysledky").innerHTML = "";
    $("#kemp-stav").textContent = "Vyberete konkrétní kemp a popis i fotky z jeho webu se předvyplní. Všechno pak můžete upravit.";
    kKresliFotky(); kUkazPole(!!k); kZmeneno = false;
    $("#clanky-prehled").hidden = true; fCl.hidden = true; fKe.hidden = false;
    window.scrollTo(0, 0);
    if (!k) $("#kemp-q").focus({ preventScroll: true });
  }
  function zavriKemp() { kPokus++; fKe.hidden = true; $("#clanky-prehled").hidden = false; }
  $("#novy-kemp").addEventListener("click", function () { otevriKemp(null); });
  $("#kemp-zpet").addEventListener("click", function () {
    odejit(function () { zavriKemp(); nactiKempy(); });
  });
  $("#kempy-seznam").addEventListener("click", function (e) {
    var b = e.target.closest("[data-kemp]"); if (b) otevriKemp(kempy.filter(function (k) { return String(k.id) === b.dataset.kemp; })[0]);
  });
  function kHledej() {
    var q = $("#kemp-q").value.trim(), stav = $("#kemp-stav"), box = $("#kemp-vysledky"), pokus = ++kPokus;
    if (q.length < 2) { stav.textContent = "Napište název kempu nebo místo, kde je."; return; }
    stav.textContent = "Hledám…"; box.innerHTML = "";
    api("kempy.hledej", { q: q }).then(function (j) {
      if (pokus !== kPokus) return;
      stav.textContent = j.kempy.length ? "Vyberte ten správný:" : "Nic jsem nenašel. Zkuste jiný název nebo jméno obce, případně kemp vyplňte sami.";
      box.innerHTML = j.kempy.map(function (k) { return '<button type="button" data-osm="' + esc(k.osm) + '"><strong>' + esc(k.nazev) + "</strong><span>" + esc(k.misto) + "</span></button>"; }).join("");
    }).catch(function (e) { if (pokus === kPokus && e.message !== "401") stav.textContent = e.message; });
  }
  $("#kemp-najit").addEventListener("click", kHledej);
  $("#kemp-q").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); kHledej(); } });
  $("#kemp-rucne").addEventListener("click", function () { kUkazPole(true); fKe.nazev.value = $("#kemp-q").value.trim(); kNahled(); fKe.nazev.focus(); });
  // doplní fotky z webu; vybrat = rovnou zvolit první čtyři
  function kNabidni(j, vybrat, pokus) {
    var w = $("#kemp-zwebu"); w.hidden = !j.popisWebu; $("p", w).textContent = j.popisWebu || "";
    if (!j.fotky.length) { zprava($("#kemp-msg"), j.upozorneni, true); return null; }
    zprava($("#kemp-msg"), "Vybírám fotky z webu kempu…");
    return proberFotky(j.fotky).then(function (f) {
      if (pokus !== kPokus) return;
      // napřed fotky na šířku a venku; umývárny a kuchyňky podle názvu souboru až na konec
      f.sort(function (a, b) { return b.lezi - a.lezi || hodi(b.u) - hodi(a.u); });
      kNabidka = f.map(function (x) { return x.u; });
      if (vybrat) kFotky = kNabidka.slice(0, 4).map(function (u) { return { url: u, zdroj: zdrojFotky(u), cizi: true }; });
      zprava($("#kemp-msg"), f.length ? (vybrat ? "Předvyplněno. Zkontrolujte popis a vyberte fotky, které se vám líbí." : "Fotky jsou dole, kliknutím je přidáte.") : "Na webu kempu jsou jen malé fotky, které by nevypadaly dobře. Můžete nahrát vlastní.", !f.length);
      kKresliFotky();
    });
  }
  $("#kemp-vysledky").addEventListener("click", function (e) {
    var b = e.target.closest("[data-osm]"); if (!b) return;
    var pokus = ++kPokus, vse = $$("button", $("#kemp-vysledky"));
    $("#kemp-stav").textContent = "Připravuju popis a hledám fotky. Trvá to pár vteřin…";
    vse.forEach(function (x) { x.disabled = true; });
    api("kempy.priprav", { osm: b.dataset.osm }).then(function (j) {
      if (pokus !== kPokus) return;
      vypln(fKe, j.kemp);
      $$("[data-tag]", fKe).forEach(function (x) { x.checked = (j.kemp.tagy || []).indexOf(x.value) >= 0; });
      kZmeneno = true; kUkazPole(true); kKresliFotky();
      return kNabidni(j, true, pokus);
    }).catch(function (err) {
      if (pokus !== kPokus || err.message === "401") return;
      $("#kemp-stav").textContent = err.message; vse.forEach(function (x) { x.disabled = false; });
    });
  });
  $("#kemp-zfotit").addEventListener("click", function () {
    var pokus = ++kPokus, btn = this;
    if (!fKe.web.value.trim()) return zprava($("#kemp-msg"), "Napište nejdřív adresu webu kempu.", true);
    btn.disabled = true; zprava($("#kemp-msg"), "Hledám fotky na webu kempu…");
    api("kempy.priprav", { web: fKe.web.value }).then(function (j) { if (pokus === kPokus) { fKe.web.value = j.kemp.web; return kNabidni(j, !kFotky.length, pokus); } })
      .catch(function (e) { if (e.message !== "401") zprava($("#kemp-msg"), e.message, true); })
      .then(function () { btn.disabled = false; });
  });
  function kPlno() { if (kFotky.length < K_MAX) return false; toast("Víc než " + K_MAX + " fotek ke kempu nejde dát. Nejdřív některou odeberte.", true); return true; }
  $("#kemp-nabidka").addEventListener("click", function (e) {
    var b = e.target.closest("[data-pridat]"); if (!b || kPlno()) return;
    kFotky.push({ url: b.dataset.pridat, zdroj: zdrojFotky(b.dataset.pridat), cizi: true }); kZmeneno = true; kKresliFotky();
  });
  $("#kemp-fotky").addEventListener("click", function (e) {
    var p = e.target.closest("[data-pryc]"), n = e.target.closest("[data-prvni]"); if (!p && !n) return;
    if (p) kFotky.splice(+p.dataset.pryc, 1); else kFotky.unshift(kFotky.splice(+n.dataset.prvni, 1)[0]);
    kZmeneno = true; kKresliFotky();
  });
  $("#kemp-foto-btn").addEventListener("click", function () {
    if (kPlno()) return;
    vyberFoto(function (u) { kFotky.push({ url: u, zdroj: "Karavany Helios" }); kZmeneno = true; kKresliFotky(); });
  });
  fKe.addEventListener("input", function (e) { if (e.target.id === "kemp-q") return; kZmeneno = true; kNahled(); });
  fKe.addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("#kemp-pole").hidden) return;
    var btn = $("button[type=submit]", fKe), msg = $("#kemp-msg"), pokus = kPokus;
    btn.disabled = true; zprava(msg, kFotky.some(function (f) { return f.cizi; }) ? "Ukládám fotky…" : "");
    // fotky z webu kempu uložit k nám, ať nezmizí, když je kemp ze svého webu smaže
    var nejde = 0;
    Promise.all(kFotky.map(function (f) {
      if (!f.cizi) return f;
      return api("kempy.foto", { url: f.url }).then(function (j) { return ulozFoto(j.data, fKe.nazev.value || "kemp"); })
        .then(function (u) { return { url: u, zdroj: f.zdroj }; }, function (err) { if (err.message === "401") throw err; nejde++; return null; });
    })).then(function (f) {
      if (pokus !== kPokus) throw new Error("401");
      kFotky = f.filter(Boolean); kKresliFotky();
      var o = hodnoty(fKe); o.tagy = kTagy(); o.fotky = kFotky;
      return api("kempy.uloz", o).then(function (j) {
        kZmeneno = false; if (j.kemp) { fKe.id.value = j.kemp.id; $("#kemp-smaz").hidden = false; }
        zprava(msg, nejde ? (nejde === 1 ? "Kemp je uložený, ale jednu fotku se nepodařilo stáhnout. Vyberte místo ní jinou." : "Kemp je uložený, ale některé fotky (" + nejde + ") se nepodařilo stáhnout. Vyberte místo nich jiné.") : "", true);
        toast(o.publikovano ? "Uloženo, kemp je na webu. Ukáže se do minuty." : "Uloženo, na webu zatím není.");
      });
    }).catch(function (err) { if (err.message !== "401") { zprava(msg, err.message, true); msg.scrollIntoView({ block: "center" }); } })
      .then(function () { btn.disabled = false; });
  });
  $("#kemp-smaz").addEventListener("click", function () {
    zeptej("Smazat kemp natrvalo?\n\nZmizí i z webu a nejde to vrátit.", "Smazat natrvalo", true).then(function (ano) {
      if (ano) api("kempy.smaz", { id: fKe.id.value }).then(function () { kZmeneno = false; toast("Kemp smazán."); zavriKemp(); nactiKempy(); }).catch(chybaToast);
    });
  });

  // ---------- přehled: půjčování a návštěvnost ----------
  var BARVY = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
  var MES = ["led", "úno", "bře", "dub", "kvě", "čvn", "čvc", "srp", "zář", "říj", "lis", "pro"];
  var MES_CELE = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
  var KARAVANY = Object.keys(C.CENIK.karavany);
  var STRANKY = { "/": "Úvod", "/karavany.html": "Naše karavany", "/prislusenstvi.html": "Příslušenství", "/cenik.html": "Ceník",
    "/obsazenost.html": "Rezervace a obsazenost", "/tipy.html": "Kam vyrazit", "/karavan-lipno-cesky-krumlov.html": "Lipno a Český Krumlov", "/kontakt.html": "Kontakt", "/podminky.html": "Obchodní podmínky" };
  var obdobi = "rok", prData = null, prMetrika = "dni";
  $("#pr-karavan").innerHTML += KARAVANY.map(function (k) { return '<option value="' + k + '">' + esc(nazev(k)) + "</option>"; }).join("");

  function isoPlus(iso, n) { var d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function rozsah() {
    var dnes = dnesIso(), y = +dnes.slice(0, 4);
    if (obdobi === "rok") return [y + "-01-01", y + "-12-31"];
    if (obdobi === "minuly") return [(y - 1) + "-01-01", (y - 1) + "-12-31"];
    if (obdobi === "12m") return [isoPlus(dnes, -364), dnes];
    if (obdobi === "30d") return [isoPlus(dnes, -29), dnes];
    return [$("#pr-od").value, $("#pr-az").value];
  }
  function pocetDni(od, az) { return Math.round((Date.parse(az) - Date.parse(od)) / 864e5) + 1; }
  function kusy(od, az) { // sloupce grafu: dny (krátké období) nebo měsíce
    var out = [], poDnech = pocetDni(od, az) <= 62;
    if (poDnech) for (var d = od; d <= az; d = isoPlus(d, 1)) out.push({ k: d, nazev: czKratce(d), cely: cz(d), dni: 1 });
    else {
      var m = od.slice(0, 7);
      while (m <= az.slice(0, 7)) {
        var y = +m.slice(0, 4), mm = +m.slice(5, 7), zac = m + "-01", kon = isoPlus(mm === 12 ? (y + 1) + "-01-01" : y + "-" + String(mm + 1).padStart(2, "0") + "-01", -1);
        var a = zac < od ? od : zac, b = kon > az ? az : kon;
        out.push({ k: m, nazev: MES[mm - 1] + (od.slice(0, 4) !== az.slice(0, 4) ? " " + String(y).slice(2) : ""), cely: MES_CELE[mm - 1] + " " + y, dni: pocetDni(a, b) });
        m = mm === 12 ? (y + 1) + "-01" : y + "-" + String(mm + 1).padStart(2, "0");
      }
    }
    return { poDnech: poDnech, seznam: out };
  }
  function klic(iso, poDnech) { return poDnech ? iso : iso.slice(0, 7); }
  function cislo(n) { return Math.round(n).toLocaleString("cs-CZ"); }
  function dnu(n) { n = Math.round(n); return n + (n === 1 ? " den" : n > 1 && n < 5 ? " dny" : " dní"); }
  function proc(a, b) { return b ? Math.round(a / b * 100) + " %" : "–"; }
  function strankaNazev(s) {
    var j = s.match(/^\/(en|de)(\/.*)$/); if (j) return strankaNazev(j[2]) + (j[1] === "en" ? " (anglicky)" : " (německy)");
    if (STRANKY[s]) return STRANKY[s];
    var m = s.match(/^\/karavany\/([^/]+)/); if (m) return "Karavan: " + m[1].replace(/-/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    m = s.match(/^\/clanky\/([^/]+)/); if (m) return "Článek: " + m[1].replace(/-/g, " ");
    return s;
  }

  // sloupcový graf (SVG); řady se skládají na sebe
  function graf(k, rady, format) {
    var W = 760, H = 240, L = 54, R = 8, T = 12, B = 28, n = k.length;
    var soucty = k.map(function (_, i) { return rady.reduce(function (s, r) { return s + r.hodnoty[i]; }, 0); });
    var max = Math.max.apply(null, soucty.concat([0]));
    if (!max) return '<p class="adm-empty adm-empty--sm">V tomto období zatím nic.</p>';
    var krok = Math.pow(10, Math.floor(Math.log10(max / 4))), nas = [1, 2, 2.5, 5, 10].filter(function (x) { return x * krok * 4 >= max; })[0] * krok;
    var vrch = nas * Math.ceil(max / nas), y = function (v) { return T + (H - T - B) * (1 - v / vrch); };
    var sirka = (W - L - R) / n, bw = Math.max(2, Math.min(36, sirka * 0.7)), s = "";
    for (var g = 0; g <= vrch + 1e-9; g += nas) {
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g) + '" y2="' + y(g) + '" class="' + (g ? "gr-grid" : "gr-base") + '"/>' +
        '<text x="' + (L - 8) + '" y="' + (y(g) + 4) + '" class="gr-osa" text-anchor="end">' + format(g, true) + "</text>";
    }
    var kazdy = Math.ceil(n / 14);
    k.forEach(function (sl, i) {
      var x = L + sirka * i + (sirka - bw) / 2, zaklad = H - B, tip = "<strong>" + esc(sl.cely) + "</strong>";
      var vidit = rady.filter(function (r) { return r.hodnoty[i] > 0; });
      vidit.forEach(function (r, j) {
        var v = r.hodnoty[i], h = (H - T - B) * v / vrch, top = zaklad - h, mezera = j ? 2 : 0, hh = Math.max(0, h - mezera);
        var horni = j === vidit.length - 1, rr = Math.min(4, bw / 2, hh);
        s += horni
          ? '<path fill="' + r.barva + '" d="M' + x + "," + zaklad + "V" + (top + rr) + "Q" + x + "," + top + " " + (x + rr) + "," + top + "H" + (x + bw - rr) + "Q" + (x + bw) + "," + top + " " + (x + bw) + "," + (top + rr) + "V" + zaklad + 'Z" transform="translate(0,-' + mezera + ')"/>'
          : '<rect fill="' + r.barva + '" x="' + x + '" y="' + top + '" width="' + bw + '" height="' + hh + '"/>';
        zaklad = top;
      });
      rady.forEach(function (r) { if (rady.length === 1 || r.hodnoty[i]) tip += "<br>" + (rady.length > 1 ? '<i style="background:' + r.barva + '"></i>' + esc(r.nazev) + ": " : "") + format(r.hodnoty[i]); });
      if (rady.length > 1) tip += "<br><b>Celkem: " + format(soucty[i]) + "</b>";
      s += '<rect class="gr-hit" x="' + (L + sirka * i) + '" y="' + T + '" width="' + sirka + '" height="' + (H - T - B) + '" data-tip="' + esc(tip) + '"/>';
      if (i % kazdy === 0) s += '<text x="' + (L + sirka * i + sirka / 2) + '" y="' + (H - 9) + '" class="gr-osa" text-anchor="middle">' + esc(sl.nazev) + "</text>";
    });
    var leg = rady.length > 1 ? '<div class="gr-leg">' + rady.map(function (r) { return '<span><i style="background:' + r.barva + '"></i>' + esc(r.nazev) + "</span>"; }).join("") + "</div>" : "";
    return leg + '<svg class="gr" viewBox="0 0 ' + W + " " + H + '" role="img">' + s + "</svg>";
  }
  // na telefonu se řádky tabulek skládají pod sebe a každá buňka potřebuje název svého sloupce
  function popisBunky() {
    $$(".pr-tab").forEach(function (t) {
      var n = [].map.call(t.querySelectorAll("thead th"), function (x) { return x.textContent; });
      t.querySelectorAll("tbody tr").forEach(function (r) { [].forEach.call(r.children, function (x, i) { if (x.dataset.l !== (n[i] || "")) x.dataset.l = n[i] || ""; }); });
    });
  }
  new MutationObserver(popisBunky).observe(document.body, { childList: true, subtree: true });

  // vodorovné pruhy (nejčtenější stránky, zdroje návštěv)
  function pruhy(polozky, celkem) {
    if (!polozky.length) return '<p class="adm-empty adm-empty--sm">Zatím žádná data.</p>';
    var max = polozky[0].pocet;
    return '<div class="gr-pruhy">' + polozky.map(function (p) {
      return '<div class="gr-pruh" data-tip="' + esc("<strong>" + esc(p.nazev) + "</strong><br>" + cislo(p.pocet) + (celkem ? " (" + proc(p.pocet, celkem) + ")" : "")) + '">' +
        '<span class="gr-pruh-n">' + esc(p.nazev) + '</span><span class="gr-pruh-b"><i style="width:' + Math.max(1, p.pocet / max * 100) + '%"></i></span><b>' + cislo(p.pocet) + "</b></div>";
    }).join("") + "</div>";
  }
  function dlazdice(t, h, pozn) { return '<div class="pr-tile"><span>' + t + "</span><strong>" + h + "</strong>" + (pozn ? "<small>" + pozn + "</small>" : "") + "</div>"; }

  // ---------- záložka Google (Search Console) ----------
  var gDni = 28, gData = null, gVzhled = null, gHledat = "";
  try { gDni = +localStorage.getItem("helios-g-dni") || 28; } catch (e) {}
  $$("#g-obdobi button").forEach(function (b) { b.classList.toggle("active", +b.dataset.d === gDni); });
  var ZEME = { cze: "Česko", svk: "Slovensko", deu: "Německo", aut: "Rakousko", pol: "Polsko", hun: "Maďarsko", gbr: "Velká Británie", usa: "USA", nld: "Nizozemsko", ita: "Itálie", hrv: "Chorvatsko", ukr: "Ukrajina", fra: "Francie", esp: "Španělsko", che: "Švýcarsko" };
  var ZARIZENI = { MOBILE: "Mobil", DESKTOP: "Počítač", TABLET: "Tablet" };
  function rozdil(ted, pred, mensiLepsi) {
    if (!pred) return "";
    var p = Math.round((ted - pred) / pred * 100);
    if (!p) return '<span class="g-diff">stejně jako předtím</span>';
    var dobre = mensiLepsi ? p < 0 : p > 0;
    return '<span class="g-diff ' + (dobre ? "g-diff--ok" : "g-diff--zle") + '">' + (p > 0 ? "▲ +" : "▼ ") + p + " % oproti předchozím " + gDni + " dnům</span>";
  }
  function kresliVzhled() {
    var v = gVzhled; if (!v) return "";
    var u = v.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
    var h = '<section class="pr-box"><h3>Náhled ve výsledcích hledání</h3><p class="adm-muted">Takhle zhruba vypadá úvodní stránka ve výsledcích hledání. Nadpis a popis bere Google ze stránky, občas si je ale upraví podle toho, co kdo hledá.</p>' +
      '<div class="g-serp"><div class="g-serp-site"><span class="g-serp-ico"><img src="images/logo.svg" alt=""></span><span><b>Karavany Helios</b><small>' + esc(v.url.replace(/\/$/, "")) + "</small></span></div>" +
      '<a class="g-serp-t" href="' + esc(v.url) + '" target="_blank" rel="noopener">' + esc(v.nadpis || u) + "</a>" +
      '<p class="g-serp-d">' + (v.popis ? esc(v.popis.length > 160 ? v.popis.slice(0, 157) + "…" : v.popis) : '<i>Stránka nemá popis (meta description), Google si vybere kus textu sám.</i>') + "</p></div>";
    var x = v.index, radky = [];
    if (x) {
      radky.push(x.verdikt === "PASS" ? "V pořádku: Úvodní stránka je v Googlu zaindexovaná." : "Pozor: Úvodní stránka: " + esc(x.stav || x.verdikt));
      if (x.prochazeno) radky.push("Google ji naposledy prošel " + cz(x.prochazeno.slice(0, 10)) + ".");
    }
    if (v.mapy) radky.push(v.mapy.length ? "Mapa stránek (sitemap): " + v.mapy.map(function (m) { return esc(m.adresa) + (m.chyby ? " – chyby: " + m.chyby : ""); }).join(", ") : "Mapa stránek (sitemap) v Search Console zatím není. Pošleme ji po přepnutí domény na nový web.");
    if (radky.length) h += '<ul class="g-stav">' + radky.map(function (r) { return "<li>" + r + "</li>"; }).join("") + "</ul>";
    return h + "</section>";
  }
  function nactiGoogle(znovu) {
    var box = $("#g-obsah"), az = dnesIso(), od = isoPlus(az, -(gDni - 1));
    if (znovu) gVzhled = null;
    var d = gData = { od: od, az: az, j: null, nav: undefined, sez: null };
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    api("hledani", { od: od, az: az, vzhled: !gVzhled }).then(function (j) {
      if (j.vzhled) gVzhled = j.vzhled;
      if (gData === d) { d.j = j; kresliGoogle(); }
    }).catch(function (e) { if (e.message !== "401" && gData === d) { d.j = { nastaveno: true, chyba: e.message }; kresliGoogle(); } });
    api("seznam", { od: od, az: az }).then(function (j) {
      if (gData === d) { d.sez = j; kresliGoogle(); }
    }).catch(function (e) { if (e.message !== "401" && gData === d) { d.sez = { nastaveno: true, chyba: e.message }; kresliGoogle(); } });
    api("prehled", { od: od, az: az }).then(function (j) {
      if (gData === d) { d.nav = j.navstevy || null; kresliGoogle(); }
    }).catch(function (e) { if (e.message !== "401" && gData === d) { d.nav = { chyba: e.message }; kresliGoogle(); } });
  }
  function kresliGoogle() {
    var box = $("#g-obsah"); if (!gData) return;
    var j = gData.j, K = kusy(gData.od, gData.az), h = "";
    h += '<nav class="g-skoky"><a href="#g-s-vzhled">Jak vás vidí Google</a><a href="#g-s-hledani">Co lidé hledají</a><a href="#g-s-seznam">Seznam</a><a href="#g-s-web">Návštěvnost webu</a></nav>';

    // 1) jak se web zobrazuje na Googlu
    h += '<h2 class="pr-h2" id="g-s-vzhled">Jak se web zobrazuje na Googlu</h2>';
    if (!j) h += '<p class="adm-muted">Načítám data z Googlu…</p>';
    else if (!j.nastaveno) h += '<p class="adm-muted">Propojení s Google Search Console zatím není nastavené. Postup je v README v části „Google Search Console“.</p>';
    else if (j.chyba) h += '<p class="adm-msg adm-msg--err">' + esc(j.chyba) + "</p>";
    else h += kresliVzhled() || '<p class="adm-muted">Náhled se nepodařilo načíst. Zkuste „Načíst znovu“.</p>';

    // 2) přes co lidé web na Googlu hledají
    h += '<h2 class="pr-h2" id="g-s-hledani">Co lidé hledají na Googlu</h2>' +
      '<p class="adm-muted">Data z Google Search Console za doménu karavanyhelios.cz. Čísla z doby před přepnutím domény patří starému webu. Google je dodává se zpožděním 2–3 dny. Seznam má vlastní část níž.</p>';
    if (!j) h += '<p class="adm-muted">Načítám…</p>';
    else if (j.nastaveno && !j.chyba) {
      var c = j.celkem || {}, p = j.predtim || {}, kd = {}, zd = {};
      (j.dny || []).forEach(function (x) { var k = klic(x.k, K.poDnech); kd[k] = (kd[k] || 0) + x.kliky; zd[k] = (zd[k] || 0) + x.zobrazeni; });
      var hlavni = (j.mista || [])[0];
      var ctr = function (k, z) { return z ? (k / z * 100).toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) + " %" : "–"; };
      h += '<div class="pr-tiles">' +
        dlazdice("Kliknutí z Googlu", cislo(c.kliky || 0), rozdil(c.kliky, p.kliky) || "lidé, kteří klikli na web ve výsledcích") +
        dlazdice("Zobrazení ve výsledcích", cislo(c.zobrazeni || 0), rozdil(c.zobrazeni, p.zobrazeni) || "kolikrát se web ukázal při hledání") +
        dlazdice("Míra prokliku", ctr(c.kliky || 0, c.zobrazeni || 0), "z kolika zobrazení bylo kliknutí") +
        (hlavni ? dlazdice("Místo na Googlu", hlavni.ted ? misto(hlavni.ted.pozice) : "–", "při hledání „" + esc(hlavni.vyraz) + "“") : "") + "</div>" + mistaHtml(j.mista || []);
      var nazevK = K.poDnech ? "po dnech" : "po měsících";
      h += '<div class="pr-cols"><section class="pr-box"><h3>Kliknutí z Googlu ' + nazevK + "</h3>" +
        graf(K.seznam, [{ nazev: "Kliknutí", barva: BARVY[0], hodnoty: K.seznam.map(function (s) { return kd[s.k] || 0; }) }], function (v) { return cislo(v); }) + "</section>" +
        '<section class="pr-box"><h3>Zobrazení ve výsledcích ' + nazevK + "</h3>" +
        graf(K.seznam, [{ nazev: "Zobrazení", barva: BARVY[1], hodnoty: K.seznam.map(function (s) { return zd[s.k] || 0; }) }], function (v) { return cislo(v); }) + "</section></div>";
      var cesta = function (u) { try { return strankaNazev(new URL(u).pathname); } catch (e) { return u; } };
      var dot = j.dotazy || [], str = j.stranky || [];
      var nahled = function (r, fn) { return r.length ? "nejčastěji: " + esc(fn(r[0].k)) + (r.length > 1 ? ", " + esc(fn(r[1].k)) : "") : "zatím žádná data"; };
      h += rozbal("dotazy", "Hledané výrazy", dot.length, nahled(dot, String),
        '<div class="g-rozbal-bar"><input type="search" id="g-hledat" placeholder="Hledat výraz…" value="' + esc(gHledat) + '"><span class="adm-muted">Výrazy, při kterých se váš web ukázal ve výsledcích Googlu, seřazené podle kliknutí a zobrazení. Sloupec Místo říká, kolikátí jste.</span></div><div id="g-dotazy"></div>');
      h += rozbal("stranky", "Na které stránky lidé z Googlu přišli", str.length, nahled(str, cesta), tabG(str, "Stránka", cesta, true));
      var zSum = (j.zarizeni || []).reduce(function (s, x) { return s + x.kliky; }, 0), cSum = (j.zeme || []).reduce(function (s, x) { return s + x.kliky; }, 0);
      h += '<div class="pr-cols"><section class="pr-box"><h3>Z jakého zařízení hledali</h3>' + pruhy((j.zarizeni || []).filter(function (x) { return x.kliky; }).map(function (x) { return { nazev: ZARIZENI[x.k] || x.k, pocet: x.kliky }; }), zSum) + "</section>" +
        '<section class="pr-box"><h3>Z jaké země hledali</h3>' + pruhy((j.zeme || []).filter(function (x) { return x.kliky; }).map(function (x) { return { nazev: ZEME[x.k] || String(x.k).toUpperCase(), pocet: x.kliky }; }), cSum) + "</section></div>";
    }

    // 3) Seznam: návštěvy z vlastního počítadla + stav stránek ze Seznam Webmasteru
    h += '<h2 class="pr-h2" id="g-s-seznam">Web na Seznamu</h2>' + seznamHtml(gData.sez, gData.nav, K);

    // 4) návštěvnost webu (vlastní počítadlo)
    h += '<h2 class="pr-h2" id="g-s-web">Návštěvnost webu</h2>' +
      '<p class="adm-muted">Vlastní počítadlo na novém webu: všichni návštěvníci bez ohledu na to, odkud přišli (Google, Seznam, Facebook, přímo…).</p>';
    if (gData.nav === undefined) h += '<p class="adm-muted">Načítám…</p>';
    else if (gData.nav && gData.nav.chyba) h += '<p class="adm-msg adm-msg--err">' + esc(gData.nav.chyba) + "</p>";
    else h += navstevnostHtml(gData.nav, K);

    box.innerHTML = h;
    if ($("#g-dotazy")) {
      kresliDotazy();
      $("#g-hledat").addEventListener("input", function (e) { gHledat = e.target.value; kresliDotazy(); });
    }
  }
  function seznamHtml(s, nav, K) {
    var zdroj = ((nav && nav.zdroje) || []).filter(function (x) { return x.zdroj === "Seznam"; })[0];
    var navstevy = nav === undefined ? "…" : !nav || nav.chyba ? "–" : cislo(zdroj ? zdroj.pocet : 0);
    var dl = dlazdice("Návštěvy ze Seznamu", navstevy, "kolikrát někdo přišel na nový web ze Seznamu"), h = '<p class="adm-muted">Seznam na rozdíl od Googlu neprozradí, co lidé hledali. Dá jen přehled, které stránky zná. Návštěvy počítá náš web.</p>';
    if (!s) return h + '<div class="pr-tiles">' + dl + '</div><p class="adm-muted">Načítám data ze Seznamu…</p>';
    if (!s.nastaveno) return h + '<div class="pr-tiles">' + dl + '</div><p class="adm-muted">Přehled stránek ze Seznam Webmasteru zatím není propojený. Postup je v README v části „Seznam Webmaster“.</p>';
    if (s.chyba) return h + '<div class="pr-tiles">' + dl + '</div><p class="adm-msg adm-msg--err">' + esc(s.chyba) + "</p>";
    if (s.prazdne) return h + '<div class="pr-tiles">' + dl + '</div><p class="adm-muted">Seznam zatím nemá o webu žádná data. U nově přidaného webu se objeví do 24 hodin.</p>';
    var p = s.pocty, vd = {}, mam = {}, radky = [];
    h += '<div class="pr-tiles">' + dl + dlazdice("Stránky ve výsledcích", cislo(p.index), "tolik stránek Seznam ukazuje při hledání") +
      dlazdice("Stránky s chybou", cislo(p.chyby), p.chyby ? "Seznam je nemohl načíst" : "všechno v pořádku") +
      dlazdice("Přesměrované", cislo(p.presmerovani), "staré adresy, které vedou jinam") + "</div>";
    if (s.uvod) {
      radky.push(s.uvod.zna ? "V pořádku: Úvodní stránka je na Seznamu zaindexovaná." : "Pozor: Úvodní stránku Seznam zatím ve výsledcích neukazuje.");
      if (s.uvod.nadpis) radky.push("Nadpis, který Seznam zná: " + esc(s.uvod.nadpis));
      if (s.uvod.stazeno) radky.push("Seznam ji naposledy prošel " + cz(s.uvod.stazeno) + ".");
    }
    if (radky.length) h += '<section class="pr-box"><h3>Úvodní stránka na Seznamu</h3><ul class="g-stav">' + radky.map(function (r) { return "<li>" + r + "</li>"; }).join("") + "</ul></section>";
    // stav se nesčítá: za každý kousek období platí poslední známé číslo
    s.vyvoj.forEach(function (x) { var k = klic(x.den, K.poDnech); vd[k] = x.index; mam[k] = true; });
    if (s.vyvoj.length > 1) h += '<section class="pr-box"><h3>Stránky ve výsledcích Seznamu ' + (K.poDnech ? "po dnech" : "po měsících") + "</h3>" +
      graf(K.seznam.filter(function (x) { return mam[x.k]; }), [{ nazev: "Stránky", barva: BARVY[0], hodnoty: K.seznam.filter(function (x) { return mam[x.k]; }).map(function (x) { return vd[x.k]; }) }], function (v) { return cislo(v); }) + "</section>";
    var seznamAdres = function (a) { return a.length ? '<ul class="g-stav">' + a.map(function (u) { return '<li><a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(u.replace(/^https?:\/\/(www\.)?/, "")) + "</a></li>"; }).join("") + "</ul>" : '<p class="adm-empty adm-empty--sm">Žádné.</p>'; };
    if (s.chybne.length) h += rozbal("sez-chyby", "Stránky s chybou", s.chybne.length, "Seznam je nemohl načíst", seznamAdres(s.chybne));
    h += rozbal("sez-stranky", "Které stránky Seznam ukazuje", s.stranky.length, s.stranky.length ? "nejvýš 50 adres" : "zatím žádná", seznamAdres(s.stranky));
    return h;
  }
  // kolikátí jsme na Googlu u konkrétních hledání (seznam výrazů je v api/_google.js)
  function misto(p) { return Math.max(1, Math.round(p)) + ". místo"; }
  function mistaHtml(r) {
    if (!r.length) return "";
    return '<section class="pr-box"><h3>Kolikátí jsme na Googlu</h3><p class="adm-muted">Průměrné místo za zvolené období. Na první straně výsledků je zhruba prvních deset míst. Každému Google ukazuje trochu jiné pořadí, třeba podle toho, kde zrovna je.</p>' +
      '<div class="pr-tab-wrap"><table class="pr-tab g-tab"><thead><tr><th>Když někdo hledá</th><th>Jsme</th><th>Předchozích ' + gDni + " dní</th><th>Zobrazení</th><th>Kliknutí</th></tr></thead><tbody>" +
      r.map(function (x) {
        var t = x.ted, p = x.predtim, a = t && Math.max(1, Math.round(t.pozice)), b = p && Math.max(1, Math.round(p.pozice));
        return "<tr><td>" + esc(x.vyraz) + "</td><td>" + (t ? "<strong>" + misto(t.pozice) + "</strong>" : '<span class="adm-muted">bez dat</span>') + "</td><td>" +
          (p ? misto(p.pozice) + (t && a !== b ? ' <span class="g-diff ' + (a < b ? 'g-diff--ok">▲ lepší' : 'g-diff--zle">▼ horší') + "</span>" : "") : "–") + "</td><td>" + (t ? cislo(t.zobrazeni) : "–") + "</td><td>" + (t ? cislo(t.kliky) : "–") + "</td></tr>";
      }).join("") + '</tbody></table></div><p class="adm-muted">„Bez dat“ znamená, že Google za tohle období u výrazu nic neuvádí: buď ho skoro nikdo nehledal, nebo jsme byli tak daleko, že nás nikdo neviděl. Hledání s háčky i bez nich se počítá dohromady.</p></section>';
  }
  function tabG(radky, nazev, fn, odkaz) {
    if (!radky.length) return '<p class="adm-empty adm-empty--sm">Zatím žádná data.</p>';
    var pz = function (v) { return v ? v.toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) : "–"; };
    return '<div class="pr-tab-wrap"><table class="pr-tab g-tab"><thead><tr><th>' + nazev + "</th><th>Kliknutí</th><th>Zobrazení</th><th>Proklik</th><th>Místo</th></tr></thead><tbody>" +
      radky.map(function (r) {
        var t = esc(fn(r.k));
        return "<tr><td>" + (odkaz ? '<a href="' + esc(r.k) + '" target="_blank" rel="noopener">' + t + "</a>" : t) + "</td><td>" + cislo(r.kliky) + "</td><td>" + cislo(r.zobrazeni) + "</td><td>" + (r.zobrazeni ? Math.round(r.kliky / r.zobrazeni * 100) + " %" : "–") + "</td><td>" + pz(r.pozice) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }
  // sbalovací box (stav si pamatuje prohlížeč)
  var gOtevreno = {};
  try { gOtevreno = JSON.parse(localStorage.getItem("helios-g-otevreno") || "{}") || {}; } catch (e) {}
  function rozbal(klic, nadpis, pocet, nahled, obsah) {
    return '<details class="pr-box g-rozbal" data-rozbal="' + klic + '"' + (gOtevreno[klic] ? " open" : "") + ">" +
      '<summary><span class="g-rozbal-t"><b>' + nadpis + '</b> <span class="adm-count adm-count--sede">' + pocet + '</span></span><small>' + nahled + '</small><span class="g-rozbal-btn"></span></summary>' +
      '<div class="g-rozbal-in">' + obsah + "</div></details>";
  }
  $("#g-obsah").addEventListener("toggle", function (e) {
    var d = e.target; if (!d.dataset || !d.dataset.rozbal) return;
    gOtevreno[d.dataset.rozbal] = d.open;
    try { localStorage.setItem("helios-g-otevreno", JSON.stringify(gOtevreno)); } catch (er) {}
  }, true);
  function kresliDotazy() {
    var box = $("#g-dotazy"); if (!box || !gData) return;
    var q = gHledat.trim().toLowerCase();
    var r = (gData.j.dotazy || []).filter(function (x) { return !q || String(x.k).toLowerCase().indexOf(q) !== -1; });
    box.innerHTML = q && !r.length ? '<p class="adm-empty adm-empty--sm">Nic takového lidé nehledali.</p>' : tabG(r.slice(0, 100), "Hledaný výraz", String) + (r.length > 100 ? '<p class="adm-muted">Ukazuje se prvních 100 výrazů. Ostatní najdete přes hledání nahoře.</p>' : "");
  }
  $$("#g-obdobi button").forEach(function (b) {
    b.addEventListener("click", function () {
      gDni = +b.dataset.d;
      try { localStorage.setItem("helios-g-dni", gDni); } catch (e) {}
      $$("#g-obdobi button").forEach(function (x) { x.classList.toggle("active", x === b); });
      nactiGoogle();
    });
  });
  $("#g-obnovit").addEventListener("click", function () { nactiGoogle(true); });
  // skoky na části záložky (bez změny adresy, ta slouží přihlášení)
  $("#g-obsah").addEventListener("click", function (e) {
    var a = e.target.closest(".g-skoky a"); if (!a) return;
    e.preventDefault();
    var cil = document.getElementById(a.getAttribute("href").slice(1)); if (cil) cil.scrollIntoView({ block: "start" });
  });

  // návštěvnost webu (vlastní počítadlo) jako HTML
  function navstevnostHtml(n, K) {
    var h = "";
    if (!n) return '<p class="adm-msg adm-msg--err">Počítadlo návštěv ještě není v databázi zapnuté. Je potřeba spustit v Supabase doplněk ze souboru supabase/schema.sql (část „Návštěvnost webu“).</p>';
    else {
      var nd = {}, zobr = 0, lidi = 0, u = n.udalosti || {};
      (n.dny || []).forEach(function (x) { var k = klic(x.den, K.poDnech); nd[k] = (nd[k] || 0) + x.navstevnici; zobr += x.zobrazeni; lidi += x.navstevnici; });
      var mobil = (n.zarizeni || []).filter(function (x) { return x.zarizeni === "mobil"; })[0], zarCelkem = (n.zarizeni || []).reduce(function (s, x) { return s + x.pocet; }, 0);
      h += '<div class="pr-tiles">' +
        dlazdice("Návštěvníci", cislo(lidi), "každý se počítá jednou za den") +
        dlazdice("Zobrazené stránky", cislo(zobr), lidi ? (zobr / lidi).toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) + " stránky na návštěvu" : "") +
        dlazdice("Z mobilu", proc(mobil ? mobil.pocet : 0, zarCelkem)) +
        dlazdice("Kliknutí na telefon", cislo(u.telefon || 0), (u.email ? cislo(u.email) + "× na e-mail" : "")) + "</div>";
      h += '<section class="pr-box"><h3>Návštěvníci ' + (K.poDnech ? "po dnech" : "po měsících") + "</h3>" +
        graf(K.seznam, [{ nazev: "Návštěvníci", barva: BARVY[0], hodnoty: K.seznam.map(function (s) { return nd[s.k] || 0; }) }], function (v) { return cislo(v); }) + "</section>";
      var trychtyr = [
        { nazev: "Přišli na web", pocet: lidi },
        { nazev: "Otevřeli stránku Rezervace", pocet: n.rezervace_navstevnici || 0 },
        { nazev: "Odeslali rezervaci", pocet: u.rezervace || 0 }];
      h += '<div class="pr-cols"><section class="pr-box"><h3>Od návštěvy k rezervaci</h3>' + pruhy(trychtyr, lidi) + "</section>" +
        '<section class="pr-box"><h3>Odkud lidé přišli</h3>' + pruhy((n.zdroje || []).map(function (x) { return { nazev: x.zdroj, pocet: x.pocet }; }), (n.zdroje || []).reduce(function (s, x) { return s + x.pocet; }, 0)) + "</section></div>" +
        '<section class="pr-box"><h3>Nejnavštěvovanější stránky</h3>' + pruhy((n.stranky || []).map(function (x) { return { nazev: strankaNazev(x.stranka), pocet: x.pocet }; }), zobr) + "</section>" +
        '<p class="adm-muted">Počítadlo nepoužívá cookies ani neukládá osobní údaje. Vaše vlastní návštěvy z tohoto prohlížeče se nepočítají.</p>';
    }
    return h;
  }

  function nactiPrehled() {
    var r = rozsah(), box = $("#pr-obsah");
    if (!r[0] || !r[1] || r[1] < r[0]) { box.innerHTML = '<p class="adm-empty">Vyberte začátek a konec období.</p>'; return; }
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    api("prehled", { od: r[0], az: r[1] }).then(function (j) { prData = { od: r[0], az: r[1], rez: j.rezervace || [], nav: j.navstevy }; kresliPrehled(); })
      .catch(function (e) { if (e.message !== "401") box.innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; });
  }

  function kresliPrehled() {
    var d = prData, od = d.od, az = d.az, K = kusy(od, az), vyber = $("#pr-karavan").value, i;
    var auta = vyber ? [vyber] : KARAVANY, nepotv = $("#pr-nepotvrzene").checked;
    var idx = {}; K.seznam.forEach(function (s, n) { idx[s.k] = n; });
    var st = {}; auta.forEach(function (a) { st[a] = { rez: 0, noci: 0, trzba: 0, delka: 0, dni: K.seznam.map(function () { return 0; }), kc: K.seznam.map(function () { return 0; }) }; });
    d.rez.forEach(function (r) {
      if (!st[r.karavan] || (!nepotv && r.stav !== "potvrzeno")) return;
      var vse = C.dniMezi(C.parse(r.datum_od), C.parse(r.datum_do)), naNoc = (r.cena || 0) / (vse || 1), s = st[r.karavan];
      s.rez++; s.delka += vse;
      for (var x = r.datum_od < od ? od : r.datum_od; x < r.datum_do && x <= az; x = isoPlus(x, 1)) {
        var n = idx[klic(x, K.poDnech)]; if (n == null) continue;
        s.noci++; s.trzba += naNoc; s.dni[n]++; s.kc[n] += naNoc;
      }
    });
    var dniObdobi = pocetDni(od, az), sum = { rez: 0, noci: 0, trzba: 0, delka: 0 };
    auta.forEach(function (a) { ["rez", "noci", "trzba", "delka"].forEach(function (p) { sum[p] += st[a][p]; }); });
    var barva = function (a) { return BARVY[KARAVANY.indexOf(a)]; };

    var h = '<div class="pr-tiles">' +
      dlazdice("Rezervace", cislo(sum.rez)) +
      dlazdice("Dní pronájmu", cislo(sum.noci), sum.rez ? "průměrně " + dnu(sum.delka / sum.rez) + " na rezervaci" : "") +
      dlazdice("Tržba", C.kc(Math.round(sum.trzba)), "podle cen u rezervací") +
      dlazdice("Obsazenost", proc(sum.noci, dniObdobi * auta.length), auta.length > 1 ? "všech " + auta.length + " karavanů" : esc(nazev(auta[0]))) +
      "</div>";

    var rady = auta.map(function (a) { return { nazev: nazev(a), barva: barva(a), hodnoty: prMetrika === "kc" ? st[a].kc : st[a].dni }; });
    h += '<section class="pr-box"><div class="pr-box-head"><h3>Pronájmy ' + (K.poDnech ? "po dnech" : "po měsících") + "</h3>" +
      '<div class="adm-chips adm-chips--sm" id="pr-metrika"><button type="button" data-m="dni"' + (prMetrika === "dni" ? ' class="active"' : "") + '>Dny pronájmu</button><button type="button" data-m="kc"' + (prMetrika === "kc" ? ' class="active"' : "") + ">Tržba</button></div></div>" +
      graf(K.seznam, rady, prMetrika === "kc" ? function (v, osa) { return osa && v >= 1000 ? cislo(v / 1000) + " tis." : C.kc(Math.round(v)); } : function (v, osa) { return osa ? cislo(v) : dnu(v); }) + "</section>";

    // kdy který karavan jezdil
    h += '<section class="pr-box"><h3>Kdy který karavan jezdil</h3><p class="adm-muted">Čím tmavší políčko, tím víc dní byl karavan v tom ' + (K.poDnech ? "dni" : "měsíci") + ' pronajatý.</p><div class="pr-heat-wrap"><table class="pr-heat' + (K.seznam.length > 14 ? " pr-heat--hodne" : "") + '"><thead><tr><th></th>' +
      K.seznam.map(function (s) { return "<th>" + esc(s.nazev) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      auta.map(function (a) {
        return '<tr><th><i style="background:' + barva(a) + '"></i>' + esc(nazev(a)) + "</th>" + K.seznam.map(function (s, n) {
          var v = st[a].dni[n], p = v / s.dni, stupen = !v ? 0 : p < .25 ? 1 : p < .5 ? 2 : p < .75 ? 3 : 4;
          return '<td class="h' + stupen + '" data-tip="' + esc("<strong>" + esc(nazev(a)) + "</strong><br>" + esc(s.cely) + ": " + (K.poDnech ? (v ? "pronajatý" : "volný") : dnu(v) + " z " + s.dni + " (" + proc(v, s.dni) + ")")) + '"></td>';
        }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>" +
      '<div class="pr-heat-leg"><span>méně</span><i class="h0"></i><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i><span>víc</span></div></section>';

    // srovnání karavanů
    if (auta.length > 1) {
      h += '<section class="pr-box"><h3>Srovnání karavanů</h3><div class="pr-tab-wrap"><table class="pr-tab"><thead><tr><th>Karavan</th><th>Rezervace</th><th>Dní pronájmu</th><th>Obsazenost</th><th>Tržba</th><th>Průměrná délka</th></tr></thead><tbody>' +
        auta.slice().sort(function (a, b) { return st[b].noci - st[a].noci; }).map(function (a) {
          var s = st[a];
          return '<tr><td><i style="background:' + barva(a) + '"></i>' + esc(nazev(a)) + "</td><td>" + s.rez + "</td><td>" + s.noci + "</td><td>" + proc(s.noci, dniObdobi) + "</td><td>" + C.kc(Math.round(s.trzba)) + "</td><td>" + (s.rez ? dnu(s.delka / s.rez) : "–") + "</td></tr>";
        }).join("") + "</tbody></table></div></section>";
    }

    h += '<p class="adm-muted pr-odkaz">Návštěvnost webu a statistiky z Googlu najdete v záložce <b>Návštěvnost</b>.</p>';
    $("#pr-obsah").innerHTML = h;
  }

  $$("#pr-obdobi button").forEach(function (b) {
    b.addEventListener("click", function () {
      obdobi = b.dataset.o;
      $$("#pr-obdobi button").forEach(function (x) { x.classList.toggle("active", x === b); });
      $("#pr-vlastni").hidden = obdobi !== "vlastni";
      if (obdobi === "vlastni" && !$("#pr-od").value) { var r = prData ? [prData.od, prData.az] : [dnesIso().slice(0, 4) + "-01-01", dnesIso()]; $("#pr-od").value = r[0]; $("#pr-az").value = r[1]; }
      nactiPrehled();
    });
  });
  $("#pr-od").addEventListener("change", nactiPrehled);
  $("#pr-az").addEventListener("change", nactiPrehled);
  $("#pr-karavan").addEventListener("change", function () { if (prData) kresliPrehled(); });
  $("#pr-nepotvrzene").addEventListener("change", function () { if (prData) kresliPrehled(); });
  $("#pr-obsah").addEventListener("click", function (e) {
    var b = e.target.closest("#pr-metrika button"); if (!b) return;
    prMetrika = b.dataset.m; kresliPrehled();
  });

  // bublina s hodnotami při najetí myší / dotyku
  var tipEl = document.createElement("div"); tipEl.className = "gr-tip"; tipEl.hidden = true; document.body.appendChild(tipEl);
  function tipUkaz(e) {
    var t = e.target.closest && e.target.closest("[data-tip]");
    if (!t || !$("#p-prehled").contains(t)) { tipEl.hidden = true; return; }
    tipEl.innerHTML = t.getAttribute("data-tip"); tipEl.hidden = false;
    var x = e.clientX + 14, y = e.clientY + 14, w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
    if (x + w > innerWidth - 8) x = e.clientX - w - 14;
    if (y + hh > innerHeight - 8) y = e.clientY - hh - 14;
    tipEl.style.left = Math.max(8, x) + "px"; tipEl.style.top = Math.max(8, y) + "px";
  }
  document.addEventListener("mousemove", tipUkaz);
  document.addEventListener("click", tipUkaz);
  window.addEventListener("scroll", function () { tipEl.hidden = true; }, { passive: true });

  // ---------- start ----------
  function start() {
    return api("ja").then(function (j) {
      ucetEmail = j.email;
      MUJ = j.karavan || null; karavanyDoVyberu();
      // správce jednoho karavanu má jen rezervace a kalendář
      $$("[data-tab]").forEach(function (b) { b.hidden = !!MUJ && b.dataset.tab !== "rezervace" && b.dataset.tab !== "kalendar"; });
      $(".kal-leg-e").hidden = $("#kal-karavan").hidden = !!MUJ;
      $("#kal-karavan").innerHTML = '<option value="">Všechny karavany</option>' + mojeKaravany().map(function (k) { return '<option value="' + k + '">' + esc(nazev(k)) + "</option>"; }).join("");
      $("#ucet").hidden = $(".adm-tabs").hidden = false; document.body.classList.add("prihlaseny");
      try { localStorage.setItem("helios-nepocitat", "1"); } catch (e) {}
      ukaz("v-app");
      jdiNa("rezervace");
    });
  }

  // ---------- ikonka na ploše ----------
  // Android a počítač (Chrome, Edge) umí ikonku přidat tlačítkem, iPhone jen přes nabídku Sdílet.
  var pridat = null, vAplikaci = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function kresliPlochu(chce) {
    var skryte = false;
    try { skryte = localStorage.getItem("helios-plocha") === "ne"; } catch (e) {}
    var ukazat = !vAplikaci && (chce || (!skryte && matchMedia("(max-width: 760px)").matches));
    $("#plocha").hidden = !ukazat; $("#plocha-znovu").hidden = vAplikaci || ukazat;
    $("#plocha-ano").hidden = !pridat;
    $("#plocha-jak").innerHTML = pridat ? "Přibude ikonka Karavany Helios. Klepnutím se rovnou otevře administrace."
      : iphone ? "V Safari klepněte na <b>Sdílet</b> (čtvereček se šipkou nahoru) a vyberte <b>Přidat na plochu</b>. Po prvním otevření z ikonky se ještě jednou přihlásíte."
      : "Otevřete nabídku prohlížeče (tři tečky nahoře) a vyberte <b>Přidat na plochu</b> nebo <b>Nainstalovat aplikaci</b>.";
  }
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); pridat = e; kresliPlochu(!$("#plocha").hidden); });
  window.addEventListener("appinstalled", function () { pridat = null; vAplikaci = true; kresliPlochu(); toast("Hotovo, ikonka je na ploše."); });
  $("#plocha-ano").addEventListener("click", function () { if (!pridat) return; var p = pridat; pridat = null; p.prompt(); p.userChoice.then(function () { kresliPlochu(true); }); });
  $("#plocha-ne").addEventListener("click", function () { try { localStorage.setItem("helios-plocha", "ne"); } catch (e) {} kresliPlochu(); });
  $("#plocha-znovu").addEventListener("click", function () { kresliPlochu(true); window.scrollTo(0, 0); });
  kresliPlochu();

  fetch("/api/admin").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (c) {
    if (!c || !c.nastaveno) return ukaz("v-nenastaveno");
    CFG = c;
    // odkaz z e-mailu (nové heslo, pozvánka)
    var h = new URLSearchParams(location.hash.slice(1));
    if (h.get("error_description")) {
      history.replaceState(null, "", location.pathname);
      ukaz("v-login"); return zprava($("#login-msg"), "Odkaz už neplatí. Nechte si poslat nový přes „Zapomenuté heslo“.", true);
    }
    if (h.get("access_token") && /recovery|invite|signup|magiclink/.test(h.get("type") || "")) {
      ulozSession({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"), expires_in: +h.get("expires_in") || 3600 });
      history.replaceState(null, "", location.pathname);
      return ukaz("v-heslo");
    }
    try { S = JSON.parse(localStorage.getItem(KLIC) || "null"); } catch (e) { S = null; }
    if (!S) return ukaz("v-login");
    start().catch(function (e) { if (e.message !== "401") odhlas(); });
  });
})();
