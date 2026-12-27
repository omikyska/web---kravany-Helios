// Rezervace na stránce Obsazenost (obsazenost.html):
// 1) termín v kalendáři → 2) volné karavany → 3) příslušenství a přistavení → 4) kontakt a odeslání.
// Kalendář a obsazené termíny jsou v js/kalendar.js, ceny v js/cenik.js.
// Rezervace se odesílá na /api/rezervace. Dokud server není nastavený, otevře se e-mail s poptávkou.
// Parametry v adrese: ?od=RRRR-MM-DD&do=RRRR-MM-DD&karavan=knaus&prislusenstvi=predstan
(function () {
  var form = document.querySelector("#booking");
  if (!form || !window.HeliosCenik || !window.HeliosKalendar) return;

  var C = window.HeliosCenik, CENIK = C.CENIK, kc = C.kc;
  var T = window.HeliosTerminy, KEYS = T.KEYS, MONTHS = T.MESICE, DOW = T.DOW, today = T.dnes;
  var iso = T.iso, cz = T.cz, kratce = T.kratce, add = T.add, obsK = T.obsK, cekaK = T.cekaK, volnoK = T.volnoK, maxK = T.maxK, uvolniSe = T.uvolniSe, najdiK = T.najdiK;
  var FOTO = window.KARAVANY || {};
  var EMAIL = "karavanyhelios@seznam.cz";
  var $ = function (s) { return document.querySelector(s); };

  // termín platí, až když je vybrané převzetí i vrácení (len = počet dní)
  var st = { karavan: null, od: null, len: 0, vecer: false, extras: [], km: 0, misto: "" };
  var tlView = new Date(today.getFullYear(), today.getMonth(), 1);
  var tlUzka = window.matchMedia("(max-width: 860px)"), tlPul = today.getDate() > 15 ? 1 : 0; // na užší obrazovce je vidět půl měsíce

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function doo() { return st.od ? add(st.od, st.len) : null; }
  function rok(d) { return kratce(d) + " " + d.getFullYear(); }
  function nazev(k) { return CENIK.karavany[k].nazev; }

  // ---------- krok 1: termín ----------
  var kal = window.HeliosKalendar($("#calendar"), {
    mesicu: window.matchMedia("(max-width: 700px)").matches ? 1 : 2,
    karavany: function () { return st.karavan ? [st.karavan] : KEYS; },
    onZmena: function (t) { st.od = t.do ? t.od : null; st.len = t.do ? C.dniMezi(t.od, t.do) : 0; vsechno(); }
  });
  function nastavTermin(od, len, text) {
    st.od = len ? od : null; st.len = len || 0;
    kal.nastav(od, len ? add(od, len) : null, text);
  }
  $("#b-rozsah").addEventListener("click", function (e) {
    if (e.target.closest("[data-vsechny]")) { st.karavan = null; vsechno(); }
  });

  // ---------- krok 2: volné karavany ----------
  var fleet = $("#b-fleet");
  fleet.addEventListener("click", function (e) {
    var b = e.target.closest("[data-vyber],[data-presun]"); if (!b) return;
    if (b.dataset.presun) {
      var p = b.dataset.presun.split("|");
      st.karavan = p[0];
      nastavTermin(C.parse(p[1]), st.len, "Termín jsme posunuli na nejbližší volný: " + kratce(C.parse(p[1])) + " až " + rok(add(C.parse(p[1]), st.len)) + ".");
    } else {
      st.karavan = st.karavan === b.dataset.vyber ? null : b.dataset.vyber;
    }
    vsechno();
  });
  function kreslitFlotilu() {
    var end = doo();
    fleet.innerHTML = KEYS.map(function (key) {
      var k = CENIK.karavany[key];
      var foto = FOTO[key] && FOTO[key].fotky ? "images/thumb/" + FOTO[key].fotky[0] + ".jpg" : "";
      var free = st.od && volnoK(key, st.od, end);
      var v = st.od && C.spocitej({ karavan: key, od: iso(st.od), do: iso(end), prislusenstvi: st.extras, km: st.km, vecer: st.vecer });
      var sel = st.karavan === key;
      var h = '<article data-karta="' + key + '" class="b-fl' + (sel ? " sel" : "") + (free || !st.od ? "" : " busy") + '">' +
        (foto ? '<img src="' + foto + '" alt="" width="120" height="90">' : "") +
        '<div class="b-fl-body"><h3>' + esc(k.nazev) + "</h3><small>" + "až " + k.osob + " osob" + (k.osob < 5 ? "y" : "") + ', <a href="' + (FOTO[key] && FOTO[key].url || "karavany.html") + '" target="_blank" rel="noopener">fotky a detail</a></small>';
      if (!st.od) h += '<p class="b-fl-price"><small>od</small> ' + kc(C.cenaOd(key)) + '<small> za den</small></p><button type="button" class="btn ' + (sel ? "btn-primary" : "btn-light") + ' btn-sm" data-vyber="' + key + '" aria-pressed="' + sel + '">' + (sel ? "Vybráno" : "Vybrat") + "</button>";
      else if (free) h += '<p class="b-fl-price">' + kc(v.celkem) + "<small> za " + C.dny(v.dni) + "</small></p>" +
        '<button type="button" class="btn ' + (sel ? "btn-primary" : "btn-light") + ' btn-sm" data-vyber="' + key + '" aria-pressed="' + sel + '">' + (sel ? "Vybráno" : "Vybrat") + "</button>";
      else {
        var alt = najdiK(key, st.od, st.len);
        var lhuta = uvolniSe(key, st.od, end);
        h += (lhuta ? '<p class="b-fl-busy b-fl-ceka">Čeká na zálohu' + (lhuta >= today ? " do " + kratce(lhuta) + "<small>pak se může uvolnit</small>" : "<small>brzy se může uvolnit</small>") + "</p>" : '<p class="b-fl-busy">V tomto termínu obsazeno</p>') +
          (alt ? '<button type="button" class="btn-link" data-presun="' + key + "|" + iso(alt) + '">Volno od ' + cz(alt) + "</button>" : "");
      }
      return h + "</div></article>";
    }).join("");
  }

  // ---------- krok 3: náčiní a přistavení ----------
  var boxE = $("#b-extras");
  boxE.innerHTML = CENIK.prislusenstvi.map(function (p) {
    return '<button type="button" class="b-extra" data-id="' + p.id + '" aria-pressed="false">' +
      '<span class="b-extra-name">' + esc(p.nazev) + "</span>" +
      '<span class="b-extra-price">' + kc(p.cena) + " / den</span>" +
      '<span class="b-extra-state"><span class="add">Přidat</span><span class="on"></span></span></button>';
  }).join("");
  boxE.addEventListener("click", function (e) {
    var b = e.target.closest(".b-extra"); if (!b) return;
    var id = b.dataset.id, i = st.extras.indexOf(id);
    if (i === -1) st.extras.push(id); else st.extras.splice(i, 1);
    vsechno();
  });
  // přistavení: zákazník napíše místo, km a cena se spočítají (js/pristaveni.js)
  var pristBox = $("#b-pristaveni"), prist = null;
  function volbaPrist(ano) {
    form.querySelectorAll("[data-prist]").forEach(function (b) { var on = (b.dataset.prist === "1") === ano; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on); });
    pristBox.hidden = !ano;
    if (ano && !prist && window.HeliosPristaveni) {
      prist = window.HeliosPristaveni.vytvor(pristBox, { onZmena: function (v) { st.km = v ? v.km : 0; st.misto = v ? v.misto : ""; vsechno(); } });
    }
    if (ano && prist) setTimeout(prist.prekresli, 50);
    if (!ano) { st.km = 0; st.misto = ""; if (prist) prist.zrus(); vsechno(); }
  }
  form.querySelectorAll("[data-prist]").forEach(function (b) { b.addEventListener("click", function () { volbaPrist(b.dataset.prist === "1"); }); });
  var vecer = $("#b-vecer");
  if (!CENIK.vecerniPrevzeti) $("#b-vecer-wrap").hidden = true;
  vecer.addEventListener("change", function () { st.vecer = vecer.checked; vsechno(); });

  // ---------- přehled obsazenosti (časová osa) ----------
  var tl = $("#timeline");
  function kreslitOsu() {
    if (!tl) return;
    var y = tlView.getFullYear(), m = tlView.getMonth(), days = new Date(y, m + 1, 0).getDate();
    var pul = tlUzka.matches, prvni = pul && tlPul ? 16 : 1, posledni = pul && !tlPul ? 15 : days;
    var canPrev = new Date(y, m, prvni) > today;
    var h = '<div class="tl-head"><button type="button" class="cal-prev" data-tl="-1"' + (canPrev ? "" : " disabled") + ' aria-label="Předchozí měsíc"></button><strong>' + (pul ? prvni + ". až " + posledni + ". " + (m + 1) + ". " : MONTHS[m] + " ") + y + '</strong><button type="button" class="cal-next" data-tl="1" aria-label="Další měsíc"></button></div>';
    h += '<table class="tl' + (pul ? " tl--pul" : "") + '"><thead><tr>' + (pul ? "" : "<th></th>");
    for (var d = prvni; d <= posledni; d++) {
      var dt = new Date(y, m, d), we = dt.getDay() === 0 || dt.getDay() === 6;
      h += '<th class="' + (we ? "we" : "") + '"><small>' + DOW[dt.getDay()] + "</small>" + d + "</th>";
    }
    h += "</tr></thead><tbody>";
    KEYS.forEach(function (key) {
      h += pul ? '<tr><th scope="rowgroup" colspan="' + (posledni - prvni + 1) + '">' + esc(nazev(key)) + "</th></tr><tr>" : '<tr><th scope="row">' + esc(nazev(key)) + "</th>";
      for (var d = prvni; d <= posledni; d++) {
        var dt = new Date(y, m, d), past = dt < today, busy = obsK(key, dt);
        var mine = st.karavan === key && st.od && dt >= st.od && dt < doo();
        var w = !past && cekaK(key, dt);
        var cls = past ? "past" : w ? "waiting" : busy ? "busy" : mine ? "mine" : "free";
        h += '<td class="' + cls + '"' + (cls === "free" || cls === "mine" ? ' data-k="' + key + '" data-d="' + iso(dt) + '" title="' + esc(nazev(key)) + ", " + kratce(dt) + ' – volno"' : w ? ' title="Čeká na zálohu do ' + kratce(w[2]) + ', pak se může uvolnit"' : "") + "></td>";
      }
      h += "</tr>";
    });
    h += '</tbody></table><div class="cal-legend"><span class="l-free">volno</span><span class="l-booked">obsazeno</span>' + '<span class="l-waiting">čeká na zálohu</span><span class="l-sel">váš termín</span></div><p class="cal-note">Kliknutím na volný den ho nastavíte jako den převzetí.</p>';
    tl.innerHTML = h;
  }
  if (tl) tl.addEventListener("click", function (e) {
    var b = e.target.closest("[data-tl]");
    if (b) {
      var n = +b.dataset.tl;
      if (tlUzka.matches) { tlPul += n; n = tlPul > 1 ? 1 : tlPul < 0 ? -1 : 0; if (n) tlPul = n > 0 ? 0 : 1; }
      tlView.setMonth(tlView.getMonth() + n); kreslitOsu(); return;
    }
    var c = e.target.closest("td[data-k]"); if (!c) return;
    st.karavan = c.dataset.k; st.od = null; st.len = 0;
    kal.nastav(C.parse(c.dataset.d), null, "Převzetí " + cz(C.parse(c.dataset.d)) + ", " + nazev(c.dataset.k) + ". Teď vyberte den vrácení.");
    vsechno();
    $("#rezervace").scrollIntoView();
  });

  // ---------- souhrn ----------
  var shown = 0, anim, klid = window.matchMedia("(prefers-reduced-motion: reduce)");
  function animuj(cil) {
    cancelAnimationFrame(anim);
    var od = shown, t0 = performance.now(), el = $("#s-total"), m = $("#m-total");
    (function krok(t) {
      var p = klid.matches ? 1 : Math.min(1, (t - t0) / 380), e = 1 - Math.pow(1 - p, 3);
      shown = Math.round(od + (cil - od) * e);
      el.textContent = m.textContent = kc(shown);
      if (p < 1) anim = requestAnimationFrame(krok);
    })(t0);
  }
  function vstup() {
    return { karavan: st.karavan, od: st.od && iso(st.od), do: st.od && iso(doo()), prislusenstvi: st.extras, km: st.km, vecer: st.vecer };
  }

  function vsechno() {
    var end = doo();
    // příslušenství, které je v termínu celé rozpůjčené, nejde vybrat
    var volneV = st.od && end ? C.volneVybaveni(T.vybaveni(), iso(st.od), iso(end)) : {};
    st.extras = st.extras.filter(function (id) { return volneV[id] !== 0; });
    $("#b-rozsah").hidden = !st.karavan;
    if (st.karavan) $("#b-rozsah").innerHTML = "Kalendář ukazuje, kdy je volný <strong>" + esc(nazev(st.karavan)) + '</strong>. <button type="button" class="btn-link" data-vsechny>Ukázat všechny karavany</button>';
    $("#b-brzy").hidden = !(st.od && C.dniMezi(today, st.od) < 2);
    $("#krok-karavan-popis").textContent = st.od ? "Ceny jsou za celý váš termín, " + kratce(st.od) + " až " + rok(end) + "." : "Až vyberete termín v kalendáři, uvidíte, které jsou volné a kolik budou stát celkem.";
    kal.kresli();
    kreslitFlotilu();
    kreslitOsu();

    var v = st.karavan && C.spocitej(vstup());
    var placene = v ? v.placene : Math.max(0, st.len - (st.vecer && st.len > 1 ? 1 : 0));
    boxE.querySelectorAll(".b-extra").forEach(function (b) {
      var p = CENIK.prislusenstvi.filter(function (x) { return x.id === b.dataset.id; })[0];
      b.setAttribute("aria-pressed", st.extras.indexOf(p.id) !== -1);
      var pryc = volneV[p.id] === 0;
      b.disabled = pryc; b.classList.toggle("b-extra--off", pryc);
      b.querySelector(".add").textContent = pryc ? "Už půjčené" : "Přidat";
      b.querySelector(".on").textContent = placene ? "Přidáno, " + kc(p.cena * placene) : "Přidáno";
    });
    $("#s-kauce").textContent = CENIK.kauce;

    if (!v) {
      var ceny = st.od ? KEYS.filter(function (k) { return volnoK(k, st.od, end); }).map(function (k) {
        return C.spocitej({ karavan: k, od: iso(st.od), do: iso(end), prislusenstvi: st.extras, km: st.km, vecer: st.vecer }).celkem;
      }) : [];
      $("#s-car").textContent = st.karavan ? nazev(st.karavan) : st.od ? "Vyberte karavan" : "Vyberte termín";
      $("#s-when").textContent = st.od ? C.dny(st.len) + ", " + kratce(st.od) + " až " + rok(end) + ". Volné karavany: " + ceny.length + "\u00a0z\u00a0" + KEYS.length : "Cenu uvidíte hned, jak v kalendáři kliknete na den převzetí a vrácení.";
      $("#s-perday").textContent = ceny.length ? "stojí nejlevnější volný karavan" : (st.od ? "v tomto termínu je vše obsazeno" : "");
      $(".b-big").hidden = !st.od;
      $("#s-legend").innerHTML = "";
      $("#s-zaloha").textContent = st.od ? "podle ceny" : "od 3 000 Kč"; $("#s-doplatek").textContent = "zbytek ceny";
      $("#m-popis").textContent = st.od && ceny.length ? "Volné od" : "Celkem";
      $("#b-mobile-dal").textContent = st.od ? "Vybrat karavan" : "Vybrat termín"; $("#b-mobile-dal").href = st.od ? "#krok-karavan" : "#rezervace";
      var min = ceny.length ? Math.min.apply(null, ceny) : 0;
      if (min !== shown) animuj(min);
      return;
    }
    $(".b-big").hidden = false;
    $("#m-popis").textContent = "Celkem";
    $("#b-mobile-dal").textContent = "Dokončit"; $("#b-mobile-dal").href = "#krok-kontakt";
    $("#s-car").textContent = v.karavan;
    $("#s-when").textContent = C.dny(v.dni) + ", " + kratce(st.od) + " až " + rok(end);
    $("#s-perday").textContent = "vychází na " + kc(v.celkem / v.dni) + " za den";
    $("#s-zaloha").textContent = kc(v.zaloha); $("#s-doplatek").textContent = kc(v.celkem - v.zaloha);

    // rozpis ceny celý, ať je hned vidět, z čeho se skládá
    $("#s-legend").innerHTML = v.radky.map(function (r) {
      return "<div><dt>" + esc(r.text).replace(/(\d) (?=dn|den|Kč|km)/g, "$1\u00a0").replace(/ × /g, " ×\u00a0") + "</dt><dd>" + (r.castka < 0 ? "−" + kc(-r.castka) : r.castka ? kc(r.castka) : "0 Kč") + "</dd></div>";
    }).join("");
    if (v.celkem !== shown) animuj(v.celkem);
  }

  // Hláška se ukáže u tlačítka; když chybí něco výš, nabídne odkaz přímo tam.
  function chyba(t, kam) {
    var el = $("#s-alert"); el.hidden = !t; el.textContent = t;
    if (kam) { var a = document.createElement("a"); a.href = kam; a.textContent = " Přejít tam"; el.appendChild(a); }
  }

  // ---------- mobilní lišta s cenou ----------
  var bar = $("#b-mobile-bar");
  if (bar && "IntersectionObserver" in window) {
    var vSekci = false, souhrnVidet = false;
    var upd = function () { bar.classList.toggle("show", vSekci && !souhrnVidet && !!st.od); };
    new IntersectionObserver(function (e) { vSekci = e[0].isIntersecting; upd(); }, { rootMargin: "0px 0px -40% 0px" }).observe(form);
    new IntersectionObserver(function (e) { souhrnVidet = e[0].isIntersecting; upd(); }).observe($("#krok-kontakt"));
  }

  // ---------- odeslání ----------
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!st.od) return chyba("Vyberte prosím v kalendáři den převzetí a den vrácení.", "#rezervace");
    if (!st.karavan) return chyba("Vyberte prosím karavan.", "#krok-karavan");
    var v = C.spocitej(vstup());
    var data = vstup();
    ["jmeno", "telefon", "email", "poznamka"].forEach(function (id) { data[id] = $("#" + id).value.trim(); });
    data.web = $("#b-web").value;
    if (st.km && st.misto) data.poznamka = ("Přistavení: " + st.misto + " (" + st.km + " km)\n" + data.poznamka).trim();
    var spatne = !data.jmeno ? "jmeno" : !data.telefon ? "telefon" : !/^\S+@\S+\.\S+$/.test(data.email) ? "email" : "";
    ["jmeno", "telefon", "email"].forEach(function (id) { if (id === spatne) $("#" + id).setAttribute("aria-invalid", "true"); else $("#" + id).removeAttribute("aria-invalid"); });
    if (spatne) {
      $("#" + spatne).focus();
      return chyba({ jmeno: "Chybí jméno a příjmení. Doplňte ho prosím.", telefon: "Chybí telefon. Doplňte ho prosím.", email: data.email ? "E-mail není celý. Zkontrolujte prosím, že má tvar jmeno@seznam.cz." : "Chybí e-mail. Doplňte ho prosím, pošleme na něj potvrzení." }[spatne]);
    }
    chyba("");
    var btn = $("#s-submit");
    btn.disabled = true; btn.textContent = "Odesílám…";
    var hotovo = function () { btn.disabled = false; btn.textContent = "Odeslat rezervaci"; };
    fetch("/api/rezervace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.j.ok) {
          if (window.heliosPocitej) window.heliosPocitej("rezervace");
          var done = $("#b-hotovo");
          done.innerHTML = "<h2>Rezervaci máme, děkujeme</h2>" +
            "<p>" + esc(v.karavan) + ", " + kratce(st.od) + " až " + rok(doo()) + ", celkem <strong>" + kc(v.celkem) + "</strong>. Shrnutí jsme poslali na " + esc(data.email) + ".</p>" +
            "<h3>Co bude dál</h3><ol><li>Do 24 hodin rezervaci potvrdíme e-mailem. Zatím nic neplaťte.</li><li>V e-mailu najdete údaje k záloze " + kc(v.zaloha) + ". Zaplaťte ji prosím do 3 dnů okamžitou platbou.</li><li>Jakmile záloha přijde, termín je závazně váš. Zbytek " + kc(v.celkem - v.zaloha) + " doplatíte hotově při převzetí a složíte vratnou kauci " + CENIK.kauce + ".</li></ol>" +
            "<p>E-mail nikde? Podívejte se do hromadné pošty, nebo zavolejte na <a href=\"tel:+420602432232\">602 432 232</a>.</p>" +
            '<button type="button" class="btn btn-light" id="b-znovu">Vybrat další termín</button>';
          form.hidden = true; $("#b-mobile-bar").hidden = true; done.hidden = false; done.focus();
          done.querySelector("#b-znovu").addEventListener("click", function () { location.href = "obsazenost.html"; });
          hotovo();
          done.scrollIntoView({ block: "center" });
        } else if (res.status === 409 || res.status === 400) {
          hotovo();
          chyba(res.j.chyba || (res.status === 409 ? "Tento termín si mezitím zarezervoval někdo jiný. Vyberte prosím jiný." : "Zkontrolujte prosím vyplněné údaje."));
        } else throw new Error("server");
      })
      .catch(function () { mailem(data, v); hotovo(); });
  });
  function mailem(d, v) {
    var lines = [
      "Karavan: " + v.karavan,
      "Termín: " + cz(st.od) + " – " + cz(doo()) + " (" + C.dny(v.dni) + ")", "",
      v.radky.map(function (r) { return r.text + ": " + kc(r.castka); }).join("\n"),
      "Celkem: " + kc(v.celkem), "",
      "Jméno: " + d.jmeno, "Telefon: " + d.telefon, "E-mail: " + d.email
    ];
    if (d.poznamka) lines.push("Poznámka: " + d.poznamka);
    location.href = "mailto:" + EMAIL + "?subject=" + encodeURIComponent("Rezervace karavanu – " + v.karavan) + "&body=" + encodeURIComponent(lines.join("\n"));
  }

  // Po kliknutí se nad vybraným místem může něco objevit nebo zmizet. Stránka se posune o stejný kus, aby klepnuté místo zůstalo pod prstem.
  var kotva = null;
  form.addEventListener("click", function (e) {
    var b = e.target.closest("[data-date],[data-karta],[data-id],[data-prist]"); kotva = null; if (!b) return;
    ["date", "karta", "id", "prist"].some(function (n) { if (b.dataset[n] === undefined) return false; kotva = { s: "[data-" + n + '="' + b.dataset[n] + '"]', y: b.getBoundingClientRect().top }; return true; });
  }, true);
  form.addEventListener("click", function () {
    var b = kotva && form.querySelector(kotva.s); if (!b) return;
    var o = b.getBoundingClientRect().top - kotva.y; kotva = null;
    if (Math.abs(o) >= 1) window.scrollBy({ top: o, behavior: "instant" });
  });

  // ---------- načtení ----------
  function zAdresy() {
    var q = new URLSearchParams(location.search);
    if (CENIK.karavany[q.get("karavan")]) st.karavan = q.get("karavan");
    var od = q.get("od"), d = q.get("do");
    if (/^\d{4}-\d{2}-\d{2}$/.test(od || "") && C.parse(od) >= today) {
      var a = C.parse(od), n = /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? C.dniMezi(a, C.parse(d)) : 0;
      if (n >= 1 && n <= T.MAX) nastavTermin(a, n); else kal.nastav(a, null);
    }
    (q.get("prislusenstvi") || "").split(",").forEach(function (id) {
      if (CENIK.prislusenstvi.some(function (p) { return p.id === id; }) && st.extras.indexOf(id) < 0) st.extras.push(id);
    });
    var misto = q.get("misto"), lat = parseFloat(q.get("lat")), lon = parseFloat(q.get("lon"));
    if (misto && isFinite(lat) && isFinite(lon)) { volbaPrist(true); if (prist) prist.nastav(misto.slice(0, 120), lat, lon); }
  }
  zAdresy();
  if (st.od) { tlView = new Date(st.od.getFullYear(), st.od.getMonth(), 1); tlPul = st.od.getDate() > 15 ? 1 : 0; }
  if (tlUzka.addEventListener) tlUzka.addEventListener("change", kreslitOsu);
  vsechno();

  T.nacti().then(function (ok) {
    if (!ok) return;
    if (st.od && !KEYS.some(function (k) { return volnoK(k, st.od, doo()); })) nastavTermin(null, 0, "V zadaném termínu už není žádný karavan volný. Vyberte prosím jiný.");
    vsechno();
  });
})();
