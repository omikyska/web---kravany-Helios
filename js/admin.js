// Administrace webu Karavany Helios (admin.html).
// Přihlášení přes Supabase (e-mail a heslo), data přes /api/admin, které pustí jen e-maily z ADMIN_EMAILY.
(function () {
  var C = window.HeliosCenik, F = window.HeliosClanek;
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
    clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; }, 3500);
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
    $("#adm-user").hidden = true;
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
  $("#odhlasit").addEventListener("click", function () {
    var t = S && S.access_token;
    if (t) auth("logout", null, "POST", t).catch(function () {});
    odhlas();
  });

  // ---------- záložky ----------
  $$(".adm-tabs button").forEach(function (b) {
    b.addEventListener("click", function () {
      $$(".adm-tabs button").forEach(function (x) { x.classList.toggle("active", x === b); });
      $$(".adm-panel").forEach(function (p) { p.hidden = p.id !== "p-" + b.dataset.tab; });
      if (b.dataset.tab === "akce") nactiAkce();
      if (b.dataset.tab === "clanky") { zavriEditor(); nactiClanky(); }
      if (b.dataset.tab === "rezervace") nactiRezervace();
    });
  });
  $$("dialog [data-zavrit]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });

  // ---------- rezervace ----------
  var filtr = "aktualni", rezervace = [];
  var STAV = { poptavka: "Čeká na potvrzení", potvrzeno: "Potvrzeno", zruseno: "Zrušeno", blokace: "Blokace" };
  $$("#rez-filtr button").forEach(function (b) {
    b.addEventListener("click", function () {
      filtr = b.dataset.f;
      $$("#rez-filtr button").forEach(function (x) { x.classList.toggle("active", x === b); });
      nactiRezervace();
    });
  });
  function nactiRezervace() {
    var box = $("#rez-seznam");
    box.innerHTML = '<p class="adm-muted">Načítám…</p>';
    api("rezervace.seznam", { filtr: filtr }).then(function (j) {
      rezervace = j.rezervace || [];
      kresliRezervace();
    }).catch(function (e) { if (e.message !== "401") box.innerHTML = '<p class="adm-msg adm-msg--err">' + esc(e.message) + "</p>"; });
    api("rezervace.seznam", { filtr: "nove" }).then(function (j) {
      var n = (j.rezervace || []).length, el = $("#pocet-novych");
      el.textContent = n; el.hidden = !n;
    }).catch(function () {});
  }
  function kresliRezervace() {
    var box = $("#rez-seznam");
    if (!rezervace.length) { box.innerHTML = '<p class="adm-empty">Žádné rezervace v tomto výběru.</p>'; return; }
    var dnes = dnesIso();
    box.innerHTML = rezervace.map(function (r) {
      var dni = C.dniMezi(C.parse(r.datum_od), C.parse(r.datum_do));
      var bezi = r.datum_od <= dnes && r.datum_do > dnes && r.stav !== "zruseno";
      var ext = (r.prislusenstvi || []).map(function (id) { var p = C.CENIK.prislusenstvi.filter(function (x) { return x.id === id; })[0]; return p ? p.nazev : id; });
      var info = [];
      if (ext.length) info.push("Příslušenství: " + ext.join(", "));
      if (r.pristaveni_km) info.push("Přistavení " + r.pristaveni_km + " km");
      if (r.vecerni_prevzeti) info.push("Převzetí po 18:00");
      var tl = [];
      if (r.stav === "poptavka") tl.push('<button type="button" class="btn btn-primary btn-sm" data-potvrdit="' + r.id + '">Potvrdit</button>');
      if (r.stav === "zruseno") tl.push('<button type="button" class="btn btn-light btn-sm" data-stav="poptavka" data-id="' + r.id + '">Obnovit</button>');
      tl.push('<button type="button" class="btn btn-light btn-sm" data-upravit="' + r.id + '">Upravit</button>');
      if (r.stav !== "zruseno") tl.push('<button type="button" class="btn btn-ghost btn-sm" data-stav="zruseno" data-id="' + r.id + '">' + (r.stav === "blokace" ? "Uvolnit termín" : "Zrušit") + "</button>");
      else tl.push('<button type="button" class="btn-link adm-danger" data-smazat="' + r.id + '">Smazat</button>');
      return '<article class="adm-rez adm-rez--' + r.stav + '">' +
        '<div class="adm-rez-when"><strong>' + czKratce(r.datum_od) + " – " + cz(r.datum_do) + "</strong><small>" + dni + (dni === 1 ? " den" : dni < 5 ? " dny" : " dní") + (bezi ? " · právě probíhá" : "") + "</small></div>" +
        '<div class="adm-rez-main"><div class="adm-rez-head"><strong>' + esc(nazev(r.karavan)) + '</strong><span class="adm-badge adm-badge--' + r.stav + '">' + STAV[r.stav] + "</span></div>" +
        (r.stav === "blokace" ? "<p>" + esc(r.jmeno) + "</p>" :
          "<p>" + esc(r.jmeno) + ' · <a href="tel:' + esc(r.telefon) + '">' + esc(r.telefon) + "</a>" + (r.email ? ' · <a href="mailto:' + esc(r.email) + '">' + esc(r.email) + "</a>" : "") + "</p>") +
        (info.length ? '<p class="adm-muted">' + esc(info.join(" · ")) + "</p>" : "") +
        (r.poznamka ? '<p class="adm-note">„' + esc(r.poznamka) + "“</p>" : "") +
        "</div>" +
        '<div class="adm-rez-side">' + (r.cena ? '<strong class="adm-cena">' + C.kc(r.cena) + "</strong>" + (r.zaloha ? "<small>záloha " + C.kc(r.zaloha) + "</small>" : "") : "") +
        '<div class="adm-rez-btns">' + tl.join("") + "</div></div></article>";
    }).join("");
  }
  $("#rez-seznam").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    var najdi = function (id) { return rezervace.filter(function (r) { return String(r.id) === String(id); })[0]; };
    if (b.dataset.potvrdit) {
      var r = najdi(b.dataset.potvrdit);
      var mail = r.email ? confirm("Potvrdit rezervaci " + r.jmeno + " (" + czKratce(r.datum_od) + " – " + cz(r.datum_do) + ")?\n\nOK = potvrdit a poslat zákazníkovi e-mail s potvrzením.\nZrušit = nic nedělat.") : confirm("Potvrdit rezervaci?");
      if (!mail) return;
      zmenStav(r.id, "potvrzeno", !!r.email);
    } else if (b.dataset.stav) {
      if (b.dataset.stav === "zruseno" && !confirm("Opravdu zrušit? Termín se uvolní pro ostatní.")) return;
      zmenStav(b.dataset.id, b.dataset.stav, false);
    } else if (b.dataset.upravit) otevriRezervaci(najdi(b.dataset.upravit));
    else if (b.dataset.smazat) {
      if (!confirm("Smazat rezervaci natrvalo? Tohle nejde vrátit.")) return;
      api("rezervace.smaz", { id: b.dataset.smazat }).then(function () { toast("Smazáno."); nactiRezervace(); }).catch(function (e) { if (e.message !== "401") toast(e.message, true); });
    }
  });
  function zmenStav(id, stav, poslatMail) {
    api("rezervace.stav", { id: id, stav: stav, poslatMail: poslatMail }).then(function (j) {
      toast(stav === "potvrzeno" ? (j.mail ? "Potvrzeno, zákazníkovi odešel e-mail." : "Potvrzeno.") : stav === "zruseno" ? "Zrušeno, termín je volný." : "Uloženo.");
      nactiRezervace();
    }).catch(function (e) { if (e.message !== "401") toast(e.message, true); });
  }

  // formulář rezervace
  var fRez = $("#f-rez"), cenaRucne = false;
  fRez.karavan.innerHTML = Object.keys(C.CENIK.karavany).map(function (k) { return '<option value="' + k + '">' + esc(nazev(k)) + "</option>"; }).join("");
  $("#rez-extras").innerHTML = C.CENIK.prislusenstvi.map(function (p) {
    return '<label class="adm-check"><input type="checkbox" name="prislusenstvi" value="' + p.id + '"> ' + esc(p.nazev) + "</label>";
  }).join("");
  function prepocitej() {
    var o = hodnoty(fRez), hint = $("#rez-cena-hint");
    $(".adm-zakaznik", fRez).hidden = o.stav === "blokace";
    if (o.stav === "blokace") { fRez.cena.value = ""; $("#rez-cena-hint").textContent = ""; return; }
    if (!o.datum_od || !o.datum_do || o.datum_do <= o.datum_od) { hint.textContent = ""; return; }
    var v = C.spocitej({ karavan: o.karavan, od: o.datum_od, do: o.datum_do, prislusenstvi: o.prislusenstvi, km: +o.pristaveni_km || 0, vecer: o.vecerni_prevzeti });
    if (!v) return;
    hint.textContent = "Podle ceníku: " + C.kc(v.celkem) + " (" + v.dni + " dní). Cenu můžete přepsat.";
    if (!cenaRucne) fRez.cena.value = v.celkem;
  }
  fRez.addEventListener("input", function (e) { if (e.target.name === "cena") cenaRucne = true; prepocitej(); });
  fRez.addEventListener("change", prepocitej);
  function otevriRezervaci(r, blokace) {
    fRez.reset(); zprava($("#rez-msg"), "");
    $("#d-rez-nadpis").textContent = r ? "Upravit rezervaci" : blokace ? "Zablokovat termín" : "Nová rezervace";
    var d = r || { id: "", stav: blokace ? "blokace" : "potvrzeno", karavan: "burstner", datum_od: "", datum_do: "", pristaveni_km: 0, prislusenstvi: [], jmeno: blokace ? "Servis" : "" };
    vypln(fRez, d);
    cenaRucne = !!(r && r.cena);
    prepocitej();
    $("#d-rez").showModal();
  }
  $("#nova-rez").addEventListener("click", function () { otevriRezervaci(null); });
  $("#nova-blokace").addEventListener("click", function () { otevriRezervaci(null, true); });
  fRez.addEventListener("submit", function (e) {
    e.preventDefault();
    var o = hodnoty(fRez), btn = $("button[type=submit]", fRez);
    btn.disabled = true;
    api("rezervace.uloz", o).then(function () {
      $("#d-rez").close(); toast("Rezervace uložena."); nactiRezervace();
    }).catch(function (err) { if (err.message !== "401") zprava($("#rez-msg"), err.message, true); })
      .then(function () { btn.disabled = false; });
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
    else if (b.dataset.smazat && confirm("Smazat akci „" + a.nadpis + "“?")) api("akce.smaz", { id: id }).then(function () { toast("Smazáno."); nactiAkce(); }).catch(function (e) { if (e.message !== "401") toast(e.message, true); });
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
          '<div><strong>' + esc(c.nadpis) + '</strong><small>' + cz(c.datum) + " · " +
          (c.publikovano ? '<span class="adm-badge adm-badge--potvrzeno">Na webu</span>' : '<span class="adm-badge">Koncept</span>') + "</small>" +
          (c.perex ? '<p class="adm-muted">' + esc(c.perex) + "</p>" : "") + "</div>" +
          '<div class="adm-rez-btns"><button type="button" class="btn btn-light btn-sm" data-upravit="' + c.id + '">Upravit</button>' +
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
    var odk = $("#clanek-odkaz"); odk.hidden = !(c && c.publikovano); if (c) odk.href = "clanky/" + c.slug;
    nahled();
    $("#clanky-prehled").hidden = true; fCl.hidden = false;
    window.scrollTo(0, 0);
  }
  function zavriEditor() { fCl.hidden = true; $("#clanky-prehled").hidden = false; }
  $("#novy-clanek").addEventListener("click", function () { otevriClanek(null); });
  $("#clanky-seznam").addEventListener("click", function (e) {
    var b = e.target.closest("[data-upravit]"); if (!b) return;
    otevriClanek(clanky.filter(function (c) { return String(c.id) === b.dataset.upravit; })[0]);
  });
  $("#clanek-zpet").addEventListener("click", function () {
    if (zmeneno && !confirm("Máte neuložené změny. Opravdu odejít?")) return;
    zavriEditor(); nactiClanky();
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
      if (c) { fCl.id.value = c.id; $("#clanek-smaz").hidden = false; var odk = $("#clanek-odkaz"); odk.hidden = !c.publikovano; odk.href = "clanky/" + c.slug; }
      slugRucne = true;
      toast(o.publikovano ? "Uloženo a zveřejněno na webu." : "Uloženo jako koncept (na webu zatím není).");
    }).catch(function (err) { if (err.message !== "401") toast(err.message, true); })
      .then(function () { btn.disabled = false; });
  });
  $("#clanek-smaz").addEventListener("click", function () {
    if (!confirm("Smazat článek natrvalo?")) return;
    api("clanky.smaz", { id: fCl.id.value }).then(function () { toast("Článek smazán."); zavriEditor(); nactiClanky(); }).catch(function (e) { if (e.message !== "401") toast(e.message, true); });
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
  $("#foto-input").addEventListener("change", function () {
    var file = this.files[0]; if (!file || !fotoCil) return;
    var cb = fotoCil;
    toast("Nahrávám fotku…");
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var max = 1600, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
      var c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      api("foto.nahraj", { nazev: file.name, data: c.toDataURL("image/jpeg", 0.82) })
        .then(function (j) { toast("Fotka nahraná."); cb(j.url); })
        .catch(function (e) { if (e.message !== "401") toast(e.message, true); });
    };
    img.onerror = function () { toast("Tenhle soubor nejde otevřít jako fotka.", true); };
    img.src = url;
  });
  $("#clanek-foto-btn").addEventListener("click", function () { vyberFoto(function (u) { nastavFoto(u); zmeneno = true; }); });
  $("#clanek-foto-pryc").addEventListener("click", function () { nastavFoto(""); zmeneno = true; });

  window.addEventListener("beforeunload", function (e) { if (zmeneno && !fCl.hidden) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- start ----------
  function start() {
    return api("ja").then(function (j) {
      $("#adm-email").textContent = j.email;
      $("#adm-user").hidden = false;
      ukaz("v-app");
      nactiRezervace();
    });
  }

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
