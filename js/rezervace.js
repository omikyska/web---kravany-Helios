// Kalkulačka a rezervace karavanu (pujcovna.html).
// Obsazené termíny se načítají z /api/obsazenost (databáze Supabase) a doplňují o ručně zapsané v js/obsazenost.js.
// Rezervace se odesílá na /api/rezervace. Dokud server není nastavený, otevře se e-mail s poptávkou.
(function () {
  var form = document.querySelector("#booking");
  if (!form || !window.HeliosCenik) return;

  var C = window.HeliosCenik, CENIK = C.CENIK, kc = C.kc;
  var EMAIL = "karavanyhelios@seznam.cz";
  var MONTHS = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
  var DOW = ["ne", "po", "út", "st", "čt", "pá", "so"];
  var today = new Date(); today.setHours(0, 0, 0, 0);

  var cal = form.querySelector("#calendar");
  var sum = form.querySelector("#b-sum");
  var st = { karavan: "burstner", od: null, do: null, vecer: false, extras: [], km: 0 };
  var view = new Date(today.getFullYear(), today.getMonth(), 1);
  var obsazeno = {}; // karavan -> [[od, do)] jako Date, den vrácení je volný pro dalšího
  var odeslano = null;

  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function cz(d) { return DOW[d.getDay()] + " " + d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear(); }
  function add(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // ---------- obsazenost ----------
  function pridej(key, od, doo) {
    (obsazeno[key] = obsazeno[key] || []).push([C.parse(od), C.parse(doo)]);
  }
  Object.keys(window.OBSAZENO || {}).forEach(function (key) {
    // v js/obsazenost.js jsou oba dny včetně, proto +1 den
    (window.OBSAZENO[key] || []).forEach(function (r) { pridej(key, r[0], iso(add(C.parse(r[1]), 1))); });
  });
  function nocObsazena(d) {
    return (obsazeno[st.karavan] || []).some(function (r) { return d >= r[0] && d < r[1]; });
  }
  function volno(a, b) {
    for (var d = new Date(a); d < b; d = add(d, 1)) if (nocObsazena(d)) return false;
    return true;
  }

  if (location.protocol !== "file:") {
    fetch("/api/obsazenost", { headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.obsazeno) return;
        Object.keys(data.obsazeno).forEach(function (key) {
          data.obsazeno[key].forEach(function (r) { pridej(key, r[0], r[1]); });
        });
        if (st.od && st.do && !volno(st.od, st.do)) { st.od = st.do = null; }
        draw();
      })
      .catch(function () {});
  }

  // ---------- výběr karavanu a příslušenství ----------
  var boxK = form.querySelector("#b-caravans");
  boxK.innerHTML = Object.keys(CENIK.karavany).map(function (key) {
    var k = CENIK.karavany[key];
    return '<label class="b-car"><input type="radio" name="karavan" value="' + key + '"' + (key === st.karavan ? " checked" : "") + '>' +
      "<span><strong>" + esc(k.nazev) + "</strong><small>" + k.osob + " osob" + (k.osob < 5 ? "y" : "") + " · od " + kc(Math.round(k.ceny[1] * (1 - CENIK.slevaMimoPrazdniny))) + " / den</small></span></label>";
  }).join("");
  boxK.addEventListener("change", function (e) { vyberKaravan(e.target.value); });

  function vyberKaravan(key) {
    if (!CENIK.karavany[key]) return;
    st.karavan = key;
    var r = boxK.querySelector('input[value="' + key + '"]'); if (r) r.checked = true;
    if (st.od && st.do && !volno(st.od, st.do)) {
      st.od = st.do = null;
      zprava("Ve vybraném termínu je tento karavan obsazený. Vyberte prosím jiný termín.");
    }
    draw();
  }
  document.querySelectorAll("[data-caravan]").forEach(function (btn) {
    btn.addEventListener("click", function () { vyberKaravan(btn.dataset.caravan); });
  });

  var boxE = form.querySelector("#b-extras");
  boxE.innerHTML = CENIK.prislusenstvi.map(function (p) {
    return '<label class="b-extra"><input type="checkbox" value="' + p.id + '"><span>' + esc(p.nazev) + "</span><em>" + kc(p.cena) + " / den</em></label>";
  }).join("");
  boxE.addEventListener("change", function () {
    st.extras = [].map.call(boxE.querySelectorAll("input:checked"), function (i) { return i.value; });
    renderSum();
  });
  form.querySelector("#b-km").addEventListener("input", function (e) { st.km = Math.max(0, +e.target.value || 0); renderSum(); });

  var vecer = form.querySelector("#b-vecer");
  if (!CENIK.vecerniPrevzeti) form.querySelector("#b-vecer-wrap").hidden = true;
  vecer.addEventListener("change", function () { st.vecer = vecer.checked; renderSum(); });

  // ---------- termín ----------
  function nastav(od, doo) {
    st.od = od; st.do = doo;
    if (od) view = new Date(od.getFullYear(), od.getMonth(), 1);
    odeslano = null;
    draw();
  }

  form.querySelectorAll("[data-days]").forEach(function (b) {
    b.addEventListener("click", function () {
      var n = +b.dataset.days;
      if (st.od) {
        if (volno(st.od, add(st.od, n))) return nastav(st.od, add(st.od, n));
        return zprava("Karavan je v té době obsazený. Zkuste kratší termín nebo jiné datum převzetí.");
      }
      // bez zvoleného data: nejbližší volný termín od pátku (víkend) nebo od soboty
      var den = n <= 3 ? 5 : 6;
      var d = add(today, 1);
      while (d.getDay() !== den) d = add(d, 1);
      for (var i = 0; i < 60; i++, d = add(d, 7)) if (volno(d, add(d, n))) return nastav(d, add(d, n));
    });
  });

  form.querySelectorAll("[data-shift]").forEach(function (b) {
    b.addEventListener("click", function () {
      var p = b.dataset.shift.split(":"), co = p[0], o = +p[1];
      if (!st.od) return;
      if (co === "od") {
        var od = add(st.od, o);
        if (od < today) return;
        if (st.do && od >= st.do) return;
        if (st.do ? !volno(od, st.do) : nocObsazena(od)) return zprava("Ten den je karavan obsazený.");
        nastav(od, st.do);
      } else {
        var doo = add(st.do || st.od, o);
        if (doo <= st.od) return;
        if (!volno(st.od, doo)) return zprava("Ten den je karavan obsazený.");
        nastav(st.od, doo);
      }
    });
  });

  function monthHtml(y, m) {
    var first = new Date(y, m, 1);
    var offset = (first.getDay() + 6) % 7;
    var days = new Date(y, m + 1, 0).getDate();
    var h = '<div class="cal-month"><h4>' + MONTHS[m] + " " + y + '</h4><div class="cal-grid">';
    ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"].forEach(function (d) { h += '<div class="cal-dow">' + d + "</div>"; });
    for (var i = 0; i < offset; i++) h += '<button type="button" class="cal-day empty" disabled></button>';
    for (var dd = 1; dd <= days; dd++) {
      var d = new Date(y, m, dd), cls = "cal-day", dis = d < today;
      var obs = nocObsazena(d);
      var jakoVraceni = st.od && !st.do && d > st.od && volno(st.od, d);
      if (obs) { cls += " booked"; if (!jakoVraceni) dis = true; }
      if (st.od && +d === +st.od) cls += " start";
      if (st.do && +d === +st.do) cls += " end";
      if (st.od && !st.do && +d === +st.od) cls += " end";
      if (st.od && st.do && d > st.od && d < st.do) cls += " in-range";
      h += '<button type="button" class="' + cls + '" data-date="' + iso(d) + '"' + (dis ? " disabled" : "") + ">" + dd + "</button>";
    }
    return h + "</div></div>";
  }

  function draw() {
    var next = new Date(view.getFullYear(), view.getMonth() + 1, 1);
    var canPrev = view > new Date(today.getFullYear(), today.getMonth(), 1);
    cal.innerHTML =
      '<div class="cal-head"><button type="button" class="cal-prev" aria-label="Předchozí měsíc"' + (canPrev ? "" : " disabled") + ">‹</button>" +
      '<strong style="font-size:.9rem;color:var(--muted)">' + (st.od && !st.do ? "Teď vyberte den vrácení" : "Vyberte den převzetí") + "</strong>" +
      '<button type="button" class="cal-next" aria-label="Další měsíc">›</button></div>' +
      '<div class="cal-months">' + monthHtml(view.getFullYear(), view.getMonth()) + monthHtml(next.getFullYear(), next.getMonth()) + "</div>" +
      '<div class="cal-legend"><span class="l-sel">váš termín</span><span class="l-booked">obsazeno</span></div>';
    form.querySelector("#b-od").textContent = st.od ? cz(st.od) : "vyberte v kalendáři";
    form.querySelector("#b-do").textContent = st.do ? cz(st.do) : "–";
    renderSum();
  }

  cal.addEventListener("click", function (e) {
    var t = e.target;
    if (t.classList.contains("cal-prev")) { view.setMonth(view.getMonth() - 1); draw(); return; }
    if (t.classList.contains("cal-next")) { view.setMonth(view.getMonth() + 1); draw(); return; }
    if (!t.dataset.date || t.disabled) return;
    var d = C.parse(t.dataset.date);
    odeslano = null;
    if (st.od && !st.do && d > st.od) {
      if (volno(st.od, d)) st.do = d;
      else { zprava("Ve vybraném období je karavan už obsazený. Zvolte prosím jiný termín."); }
    } else if (!nocObsazena(d)) { st.od = d; st.do = null; }
    draw();
  });

  // ---------- souhrn ----------
  var hlaska = "";
  function zprava(t) { hlaska = t; renderSum(); setTimeout(function () { if (hlaska === t) { hlaska = ""; renderSum(); } }, 5000); }

  function vstup() {
    return { karavan: st.karavan, od: st.od && iso(st.od), do: st.do && iso(st.do), prislusenstvi: st.extras, km: st.km, vecer: st.vecer };
  }

  function renderSum() {
    if (odeslano) { sum.innerHTML = odeslano; return; }
    var k = CENIK.karavany[st.karavan];
    var v = C.spocitej(vstup());
    var h = '<p class="b-sum-car">' + esc(k.nazev) + "</p>";
    if (!v) {
      h += '<p class="b-sum-when">' + (st.od ? "Převzetí " + cz(st.od) + ". Teď vyberte den vrácení." : "Vyberte v kalendáři termín, nebo klikněte na Týden.") + "</p>";
    } else {
      h += '<p class="b-sum-when">' + C.dny(v.dni) + " · " + st.od.getDate() + ". " + (st.od.getMonth() + 1) + ". až " + cz(st.do).slice(3) + "</p>";
      h += '<dl class="b-lines">' + v.radky.map(function (r) {
        return "<div><dt>" + esc(r.text) + "</dt><dd>" + (r.castka < 0 ? "−" + kc(-r.castka) : kc(r.castka)) + "</dd></div>";
      }).join("") + "</dl>";
      h += '<div class="b-total"><span>Celkem</span><strong>' + kc(v.celkem) + "</strong></div>";
      h += '<p class="b-note">Cena je konečná, v ceně je plyn, voda, chemie do WC a havarijní pojištění.</p>';
      h += '<dl class="b-lines b-lines--small"><div><dt>Záloha na rezervaci</dt><dd>' + kc(v.zaloha) + "</dd></div><div><dt>Vratná kauce při předání</dt><dd>" + CENIK.kauce + "</dd></div></dl>";
    }
    if (hlaska) h += '<p class="b-alert">' + esc(hlaska) + "</p>";
    h += '<button class="btn btn-brown b-submit" type="submit"' + (v ? "" : " disabled") + ">Rezervovat termín</button>";
    h += '<p class="form-hint">Termín vám hned podržíme a do 24 hodin se ozveme s potvrzením a platbou zálohy. Raději voláte? <a href="tel:+420602432232">602 432 232</a>. Odesláním souhlasíte se <a href="kontakt.html#gdpr">zpracováním osobních údajů</a>.</p>';
    sum.innerHTML = h;
  }

  // ---------- odeslání ----------
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = C.spocitej(vstup());
    if (!v) return zprava("Vyberte prosím termín převzetí a vrácení.");
    var data = vstup();
    ["jmeno", "telefon", "email", "poznamka"].forEach(function (id) { data[id] = form.querySelector("#" + id).value.trim(); });
    data.web = form.querySelector("#b-web").value;
    if (!data.jmeno || !data.telefon || !/^\S+@\S+\.\S+$/.test(data.email)) {
      var el = !data.jmeno ? "#jmeno" : !data.telefon ? "#telefon" : "#email";
      form.querySelector(el).focus();
      return zprava("Vyplňte prosím jméno, telefon a platný e-mail.");
    }
    var btn = sum.querySelector(".b-submit");
    btn.disabled = true; btn.textContent = "Odesílám…";

    fetch("/api/rezervace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.j.ok) {
          pridej(st.karavan, data.od, data.do);
          odeslano = '<p class="b-sum-car">Děkujeme, termín je zarezervovaný</p>' +
            "<p>" + esc(v.karavan) + ", " + cz(st.od) + " až " + cz(st.do) + ", celkem " + kc(v.celkem) + ".</p>" +
            "<p>Na " + esc(data.email) + " jsme vám poslali shrnutí. Do 24 hodin se ozveme s potvrzením a pokyny k záloze.</p>";
          st.od = st.do = null;
          draw();
          sum.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (res.status === 409) {
          btn.disabled = false; btn.textContent = "Rezervovat termín";
          zprava(res.j.chyba || "Tento termín si mezitím zarezervoval někdo jiný. Vyberte prosím jiný.");
        } else if (res.status === 400) {
          btn.disabled = false; btn.textContent = "Rezervovat termín";
          zprava(res.j.chyba || "Zkontrolujte prosím vyplněné údaje.");
        } else {
          throw new Error("server");
        }
      })
      .catch(function () { mailem(data, v); btn.disabled = false; btn.textContent = "Rezervovat termín"; });
  });

  // Záloha: dokud není nastavený server, poptávka odejde e-mailem
  function mailem(d, v) {
    var lines = [
      "Karavan: " + v.karavan,
      "Termín: " + cz(st.od) + " – " + cz(st.do) + " (" + C.dny(v.dni) + ")",
      "",
      v.radky.map(function (r) { return r.text + ": " + kc(r.castka); }).join("\n"),
      "Celkem: " + kc(v.celkem),
      "",
      "Jméno: " + d.jmeno, "Telefon: " + d.telefon, "E-mail: " + d.email
    ];
    if (d.poznamka) lines.push("Poznámka: " + d.poznamka);
    location.href = "mailto:" + EMAIL + "?subject=" + encodeURIComponent("Rezervace karavanu – " + v.karavan) + "&body=" + encodeURIComponent(lines.join("\n"));
  }

  draw();
})();
