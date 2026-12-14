// Interaktivní kalkulačka a rezervace karavanu (pujcovna.html).
// Obsazené termíny se načítají z /api/obsazenost (databáze Supabase) a doplňují o ručně zapsané v js/obsazenost.js.
// Rezervace se odesílá na /api/rezervace. Dokud server není nastavený, otevře se e-mail s poptávkou.
(function () {
  var form = document.querySelector("#booking");
  if (!form || !window.HeliosCenik) return;

  var C = window.HeliosCenik, CENIK = C.CENIK, kc = C.kc;
  var EMAIL = "karavanyhelios@seznam.cz";
  var MAX = 30;
  var MONTHS = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
  var DOW = ["ne", "po", "út", "st", "čt", "pá", "so"];
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var $ = function (s) { return form.querySelector(s) || document.querySelector(s); };

  var st = { karavan: "burstner", od: null, len: 7, vecer: false, extras: [], km: 0 };
  var cekamNaVraceni = false; // po kliknutí na den převzetí může další klik v kalendáři určit den vrácení
  var view = new Date(today.getFullYear(), today.getMonth(), 1);
  var obsazeno = {}; // karavan -> [[od, do)], den vrácení je volný pro dalšího

  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function cz(d) { return DOW[d.getDay()] + " " + d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear(); }
  function kratce(d) { return d.getDate() + ". " + (d.getMonth() + 1) + "."; }
  function add(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function doo() { return st.od ? add(st.od, st.len) : null; }

  // ---------- obsazenost ----------
  function pridej(key, od, d) { (obsazeno[key] = obsazeno[key] || []).push([C.parse(od), C.parse(d)]); }
  Object.keys(window.OBSAZENO || {}).forEach(function (key) {
    (window.OBSAZENO[key] || []).forEach(function (r) { pridej(key, r[0], iso(add(C.parse(r[1]), 1))); }); // oba dny včetně
  });
  function nocObsazena(d) { return (obsazeno[st.karavan] || []).some(function (r) { return d >= r[0] && d < r[1]; }); }
  function volno(a, b) { for (var d = new Date(a); d < b; d = add(d, 1)) if (nocObsazena(d)) return false; return true; }
  function maxDelka(od) { var n = 0; while (n < MAX && !nocObsazena(add(od, n))) n++; return n; }

  // nejbližší volný termín dané délky od data (přednostně sobota)
  function najdiTermin(od, len) {
    var d = new Date(od);
    for (var i = 0; i < 400; i++, d = add(d, 1)) if (d >= today && volno(d, add(d, len))) return d;
    return null;
  }
  function vychozi() {
    var d = add(today, 1);
    while (d.getDay() !== 6) d = add(d, 1);
    for (var i = 0; i < 60; i++, d = add(d, 7)) if (volno(d, add(d, st.len))) return d;
    return najdiTermin(add(today, 1), st.len);
  }

  // ---------- poznámka u posuvníku ----------
  var noteEl = $("#b-len-note"), noteT;
  function poznamka(t) {
    noteEl.textContent = t; noteEl.hidden = !t;
    clearTimeout(noteT); if (t) noteT = setTimeout(function () { noteEl.hidden = true; }, 5000);
  }

  // ---------- karavany ----------
  var boxK = $("#b-caravans");
  boxK.innerHTML = Object.keys(CENIK.karavany).map(function (key) {
    var k = CENIK.karavany[key];
    return '<label class="b-car"><input type="radio" name="karavan" value="' + key + '"' + (key === st.karavan ? " checked" : "") + ">" +
      "<span><strong>" + esc(k.nazev) + "</strong><small>" + k.osob + " osob" + (k.osob < 5 ? "y" : "") + " · od " + kc(Math.round(k.ceny[1] * (1 - CENIK.slevaMimoPrazdniny))) + " / den</small></span></label>";
  }).join("");
  boxK.addEventListener("change", function (e) { vyberKaravan(e.target.value); });
  function vyberKaravan(key) {
    if (!CENIK.karavany[key]) return;
    st.karavan = key;
    var r = boxK.querySelector('input[value="' + key + '"]'); if (r) r.checked = true;
    if (st.od && !volno(st.od, doo())) {
      var n = najdiTermin(st.od, st.len);
      if (n) { st.od = n; poznamka("V původním termínu je tento karavan obsazený, posunuli jsme vás na nejbližší volný: " + cz(n) + "."); }
    }
    vsechno();
  }
  document.querySelectorAll("[data-caravan]").forEach(function (btn) {
    btn.addEventListener("click", function () { vyberKaravan(btn.dataset.caravan); });
  });

  // ---------- délka pobytu ----------
  var range = $("#b-len");
  function nastavDelku(n, zdroj) {
    n = Math.max(1, Math.min(MAX, Math.round(n)));
    if (!st.od) st.od = vychozi();
    var max = maxDelka(st.od);
    if (n > max) {
      poznamka("Od " + kratce(st.od) + " je " + CENIK.karavany[st.karavan].nazev + " volný nejvýš " + C.dny(max) + ". Pro delší pobyt zvolte jiné datum převzetí.");
      n = max;
    } else if (zdroj !== "slider") poznamka("");
    st.len = n;
    cekamNaVraceni = false;
    vsechno();
  }
  range.addEventListener("input", function () { nastavDelku(+range.value, "slider"); });
  form.querySelectorAll("[data-len]").forEach(function (b) {
    b.addEventListener("click", function () { nastavDelku(st.len + +b.dataset.len); });
  });
  form.querySelectorAll("[data-days]").forEach(function (b) {
    b.addEventListener("click", function () { nastavDelku(+b.dataset.days); });
  });

  // posun dne převzetí
  form.querySelectorAll("[data-shift]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (!st.od) st.od = vychozi();
      var od = add(st.od, +b.dataset.shift);
      if (od < today) return;
      if (nocObsazena(od)) return poznamka("Dne " + kratce(od) + " je karavan obsazený.");
      st.od = od;
      var max = maxDelka(od);
      if (st.len > max) { st.len = max; poznamka("Kvůli další rezervaci jsme pobyt zkrátili na " + C.dny(max) + "."); }
      cekamNaVraceni = false;
      view = new Date(od.getFullYear(), od.getMonth(), 1);
      vsechno();
    });
  });

  // ---------- náčiní a přistavení ----------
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
    b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
    vsechno();
  });

  var kmR = $("#b-km"), kmN = $("#b-km-num");
  kmR.addEventListener("input", function () { st.km = +kmR.value; kmN.value = st.km; vsechno(); });
  kmN.addEventListener("input", function () { st.km = Math.max(0, Math.min(1000, +kmN.value || 0)); kmR.value = Math.min(300, st.km); vsechno(); });

  var vecer = $("#b-vecer");
  if (!CENIK.vecerniPrevzeti) $("#b-vecer-wrap").hidden = true;
  vecer.addEventListener("change", function () { st.vecer = vecer.checked; vsechno(); });

  // ---------- kalendář ----------
  var cal = $("#calendar");
  function monthHtml(y, m) {
    var first = new Date(y, m, 1), offset = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
    var end = doo();
    var h = '<div class="cal-month"><h4>' + MONTHS[m] + " " + y + '</h4><div class="cal-grid">';
    ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"].forEach(function (d) { h += '<div class="cal-dow">' + d + "</div>"; });
    for (var i = 0; i < offset; i++) h += '<button type="button" class="cal-day empty" disabled></button>';
    for (var dd = 1; dd <= days; dd++) {
      var d = new Date(y, m, dd), cls = "cal-day", dis = d < today;
      var jakoVraceni = cekamNaVraceni && st.od && d > st.od && d <= add(st.od, MAX) && volno(st.od, d);
      if (nocObsazena(d)) { cls += " booked"; if (!jakoVraceni) dis = true; }
      if (st.od && +d === +st.od) cls += " start";
      if (end && +d === +end) cls += " end";
      if (st.od && d > st.od && d < end) cls += " in-range";
      h += '<button type="button" class="' + cls + '" data-date="' + iso(d) + '"' + (dis ? " disabled" : "") + ">" + dd + "</button>";
    }
    return h + "</div></div>";
  }
  function kreslitKalendar() {
    var next = new Date(view.getFullYear(), view.getMonth() + 1, 1);
    var canPrev = view > new Date(today.getFullYear(), today.getMonth(), 1);
    cal.innerHTML =
      '<div class="cal-head"><button type="button" class="cal-prev" aria-label="Předchozí měsíc"' + (canPrev ? "" : " disabled") + ">‹</button>" +
      '<strong style="font-size:.9rem;color:var(--muted)">' + (cekamNaVraceni ? "Klikněte na den vrácení, nebo upravte délku posuvníkem" : "Klikněte na den převzetí") + "</strong>" +
      '<button type="button" class="cal-next" aria-label="Další měsíc">›</button></div>' +
      '<div class="cal-months">' + monthHtml(view.getFullYear(), view.getMonth()) + monthHtml(next.getFullYear(), next.getMonth()) + "</div>" +
      '<div class="cal-legend"><span class="l-sel">váš termín</span><span class="l-booked">obsazeno</span></div>';
  }
  cal.addEventListener("click", function (e) {
    var t = e.target;
    if (t.classList.contains("cal-prev")) { view.setMonth(view.getMonth() - 1); kreslitKalendar(); return; }
    if (t.classList.contains("cal-next")) { view.setMonth(view.getMonth() + 1); kreslitKalendar(); return; }
    if (!t.dataset.date || t.disabled) return;
    var d = C.parse(t.dataset.date);
    if (cekamNaVraceni && st.od && d > st.od && d <= add(st.od, MAX) && volno(st.od, d)) {
      st.len = C.dniMezi(st.od, d); cekamNaVraceni = false; poznamka("");
    } else if (!nocObsazena(d)) {
      st.od = d; cekamNaVraceni = true;
      var max = maxDelka(d);
      if (st.len > max) { st.len = max; poznamka("Od " + kratce(d) + " je karavan volný nejvýš " + C.dny(max) + "."); } else poznamka("");
    }
    vsechno();
  });

  // ---------- souhrn ----------
  var KAT = [
    { typ: "najem", nazev: "Pronájem" },
    { typ: "nacini", nazev: "Náčiní" },
    { typ: "doprava", nazev: "Přistavení" },
    { typ: "priplatek", nazev: "Topení a příplatky" }
  ];
  var shown = 0, anim;
  function animuj(cil) {
    cancelAnimationFrame(anim);
    var od = shown, t0 = performance.now(), el = $("#s-total"), m = $("#m-total");
    (function krok(t) {
      var p = Math.min(1, (t - t0) / 380), e = 1 - Math.pow(1 - p, 3);
      shown = Math.round(od + (cil - od) * e);
      el.textContent = m.textContent = kc(shown);
      if (p < 1) anim = requestAnimationFrame(krok);
    })(t0);
    var big = $(".b-big");
    big.classList.remove("bump"); void big.offsetWidth; big.classList.add("bump");
  }

  var posledni = null;
  function vstup() {
    return { karavan: st.karavan, od: st.od && iso(st.od), do: st.od && iso(doo()), prislusenstvi: st.extras, km: st.km, vecer: st.vecer };
  }

  function vsechno() {
    var end = doo();
    if (st.od) {
      var vmesici = st.od.getFullYear() === view.getFullYear() && (st.od.getMonth() === view.getMonth() || st.od.getMonth() === (view.getMonth() + 1) % 12);
      if (!vmesici) view = new Date(st.od.getFullYear(), st.od.getMonth(), 1);
    }
    range.value = st.len;
    range.style.setProperty("--p", ((st.len - 1) / (MAX - 1) * 100) + "%");
    kmR.style.setProperty("--p", (Math.min(300, st.km) / 300 * 100) + "%");
    $("#b-len-out").innerHTML = "<strong>" + st.len + "</strong> " + (st.len === 1 ? "den" : st.len < 5 ? "dny" : "dní");
    $("#b-od").textContent = st.od ? cz(st.od) : "vyberte níže";
    $("#b-do").textContent = end ? cz(end) : "–";
    form.querySelectorAll("[data-days]").forEach(function (b) { b.classList.toggle("active", +b.dataset.days === st.len); });
    kreslitKalendar();

    var k = CENIK.karavany[st.karavan];
    var v = C.spocitej(vstup());
    posledni = v;
    $("#s-car").textContent = k.nazev;
    $("#s-kauce").textContent = CENIK.kauce;
    var placene = v ? v.placene : st.len;

    // dlaždice náčiní: kolik stojí za celý pobyt
    boxE.querySelectorAll(".b-extra").forEach(function (b) {
      var p = CENIK.prislusenstvi.filter(function (x) { return x.id === b.dataset.id; })[0];
      var on = st.extras.indexOf(p.id) !== -1;
      b.setAttribute("aria-pressed", on);
      b.querySelector(".on").textContent = "Přidáno · " + kc(p.cena * placene);
    });

    if (!v) {
      $("#s-when").textContent = "Vyberte termín převzetí.";
      $("#s-bar").innerHTML = ""; $("#s-legend").innerHTML = ""; $("#s-lines").innerHTML = "";
      $("#s-perday").textContent = ""; $("#s-zaloha").textContent = "–"; $("#s-save").hidden = true;
      $("#s-submit").disabled = true;
      animuj(0);
      return;
    }
    $("#s-submit").disabled = false;
    $("#s-when").textContent = C.dny(v.dni) + " · " + kratce(st.od) + " až " + cz(end).slice(3);
    $("#s-perday").textContent = "průměrně " + kc(v.celkem / v.dni) + " za den";
    $("#s-zaloha").textContent = kc(v.zaloha);

    var sumy = {}; var sleva = 0;
    v.radky.forEach(function (r) { if (r.typ === "sleva") sleva -= r.castka; else sumy[r.typ] = (sumy[r.typ] || 0) + r.castka; });
    var kladne = KAT.reduce(function (s, c) { return s + (sumy[c.typ] || 0); }, 0) || 1;
    $("#s-bar").innerHTML = KAT.filter(function (c) { return sumy[c.typ]; }).map(function (c) {
      return '<span class="seg seg--' + c.typ + '" style="width:' + (sumy[c.typ] / kladne * 100) + '%" title="' + c.nazev + ": " + kc(sumy[c.typ]) + '"></span>';
    }).join("");
    $("#s-legend").innerHTML = KAT.filter(function (c) { return sumy[c.typ]; }).map(function (c) {
      return '<li class="lg--' + c.typ + '"><span>' + c.nazev + "</span><strong>" + kc(sumy[c.typ]) + "</strong></li>";
    }).join("");

    var save = [];
    if (sleva > 0) save.push("Sleva 10 % mimo prázdniny: ušetříte " + kc(sleva));
    if (v.radky.some(function (r) { return r.typ === "sleva" && r.castka === 0; })) save.push("Převzetí po 18:00, první den zdarma");
    $("#s-save").innerHTML = save.map(esc).join("<br>"); $("#s-save").hidden = !save.length;

    $("#s-lines").innerHTML = v.radky.map(function (r) {
      return "<div><dt>" + esc(r.text) + "</dt><dd>" + (r.castka < 0 ? "−" + kc(-r.castka) : kc(r.castka)) + "</dd></div>";
    }).join("");

    if (v.celkem !== shown) animuj(v.celkem);
  }

  // ---------- upozornění u tlačítka ----------
  function chyba(t) {
    var el = $("#s-alert"); el.textContent = t; el.hidden = !t;
    clearTimeout(chyba.t); if (t) chyba.t = setTimeout(function () { el.hidden = true; }, 6000);
  }

  // ---------- mobilní lišta s cenou ----------
  var bar = document.querySelector("#b-mobile-bar");
  if (bar && "IntersectionObserver" in window) {
    var vSekci = false, souhrnVidet = false;
    var upd = function () { bar.classList.toggle("show", vSekci && !souhrnVidet && !!st.od); };
    new IntersectionObserver(function (e) { vSekci = e[0].isIntersecting; upd(); }, { rootMargin: "0px 0px -40% 0px" }).observe(form);
    new IntersectionObserver(function (e) { souhrnVidet = e[0].isIntersecting; upd(); }).observe($("#b-sum"));
  }

  // ---------- načtení obsazenosti ze serveru ----------
  if (location.protocol !== "file:") {
    fetch("/api/obsazenost", { headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.obsazeno) return;
        Object.keys(data.obsazeno).forEach(function (key) { data.obsazeno[key].forEach(function (r) { pridej(key, r[0], r[1]); }); });
        if (st.od && !volno(st.od, doo())) st.od = najdiTermin(st.od, st.len);
        vsechno();
      })
      .catch(function () {});
  }

  // ---------- odeslání ----------
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = C.spocitej(vstup());
    if (!v) return chyba("Vyberte prosím termín.");
    var data = vstup();
    ["jmeno", "telefon", "email", "poznamka"].forEach(function (id) { data[id] = $("#" + id).value.trim(); });
    data.web = $("#b-web").value;
    if (!data.jmeno || !data.telefon || !/^\S+@\S+\.\S+$/.test(data.email)) {
      var el = !data.jmeno ? "#jmeno" : !data.telefon ? "#telefon" : "#email";
      $(el).focus();
      return chyba("Vyplňte prosím v kroku 4 jméno, telefon a platný e-mail.");
    }
    var btn = $("#s-submit");
    btn.disabled = true; btn.textContent = "Odesílám…";
    var hotovo = function () { btn.disabled = false; btn.textContent = "Rezervovat termín"; };

    fetch("/api/rezervace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.j.ok) {
          pridej(st.karavan, data.od, data.do);
          var done = $("#b-sum-done");
          done.innerHTML = '<p class="b-sum-car">Děkujeme, termín je zarezervovaný</p>' +
            "<p>" + esc(v.karavan) + ", " + cz(st.od) + " až " + cz(doo()) + ", celkem <strong>" + kc(v.celkem) + "</strong>.</p>" +
            "<p>Na " + esc(data.email) + " jsme vám poslali shrnutí. Do 24 hodin se ozveme s potvrzením a pokyny k záloze.</p>" +
            '<button type="button" class="btn btn-ghost" id="b-znovu">Spočítat další termín</button>';
          $("#b-sum-live").hidden = true; done.hidden = false;
          done.querySelector("#b-znovu").addEventListener("click", function () {
            done.hidden = true; $("#b-sum-live").hidden = false; st.od = vychozi(); hotovo(); vsechno();
          });
          hotovo(); vsechno();
          $("#b-sum").scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (res.status === 409 || res.status === 400) {
          hotovo();
          chyba(res.j.chyba || (res.status === 409 ? "Tento termín si mezitím zarezervoval někdo jiný. Vyberte prosím jiný." : "Zkontrolujte prosím vyplněné údaje."));
        } else throw new Error("server");
      })
      .catch(function () { mailem(data, v); hotovo(); });
  });

  // Záloha: dokud není nastavený server, poptávka odejde e-mailem
  function mailem(d, v) {
    var lines = [
      "Karavan: " + v.karavan,
      "Termín: " + cz(st.od) + " – " + cz(doo()) + " (" + C.dny(v.dni) + ")",
      "",
      v.radky.map(function (r) { return r.text + ": " + kc(r.castka); }).join("\n"),
      "Celkem: " + kc(v.celkem),
      "",
      "Jméno: " + d.jmeno, "Telefon: " + d.telefon, "E-mail: " + d.email
    ];
    if (d.poznamka) lines.push("Poznámka: " + d.poznamka);
    location.href = "mailto:" + EMAIL + "?subject=" + encodeURIComponent("Rezervace karavanu – " + v.karavan) + "&body=" + encodeURIComponent(lines.join("\n"));
  }

  st.od = vychozi();
  vsechno();
})();
