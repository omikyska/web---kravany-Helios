// Rezervace na stránce Obsazenost (obsazenost.html):
// 1) termín → 2) volné karavany → 3) příslušenství a přistavení → 4) kontakt a odeslání.
// Obsazené termíny se načítají z /api/obsazenost (databáze Supabase) a doplňují o ručně zapsané v js/obsazenost.js.
// Rezervace se odesílá na /api/rezervace. Dokud server není nastavený, otevře se e-mail s poptávkou.
// Parametry v adrese: ?od=RRRR-MM-DD&do=RRRR-MM-DD&karavan=knaus
(function () {
  var form = document.querySelector("#booking");
  if (!form || !window.HeliosCenik) return;

  var C = window.HeliosCenik, CENIK = C.CENIK, kc = C.kc;
  var KEYS = Object.keys(CENIK.karavany);
  var FOTO = window.KARAVANY || {};
  var EMAIL = "karavanyhelios@seznam.cz";
  var MAX = 30;
  var MONTHS = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
  var DOW = ["ne", "po", "út", "st", "čt", "pá", "so"];
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var $ = function (s) { return document.querySelector(s); };

  var st = { karavan: null, od: null, len: 7, vecer: false, extras: [], km: 0, misto: "" };
  var cekamNaVraceni = false;
  var view = new Date(today.getFullYear(), today.getMonth(), 1);
  var tlView = new Date(today.getFullYear(), today.getMonth(), 1);
  var obsazeno = {}; // karavan -> [[od, do)], den vrácení je volný pro dalšího
  var ceka = {};     // karavan -> [[od, do), do kdy zaplatit]: potvrzené rezervace, které čekají na zálohu
  var vybaveniZab = []; // zamluvené půjčky příslušenství: [{ od, do, prislusenstvi }]

  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function cz(d) { return DOW[d.getDay()] + " " + d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear(); }
  function kratce(d) { return d.getDate() + ". " + (d.getMonth() + 1) + "."; }
  function add(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function doo() { return st.od ? add(st.od, st.len) : null; }
  function nazev(k) { return CENIK.karavany[k].nazev; }

  // ---------- obsazenost ----------
  function pridej(key, od, d) { (obsazeno[key] = obsazeno[key] || []).push([C.parse(od), C.parse(d)]); }
  Object.keys(window.OBSAZENO || {}).forEach(function (key) {
    (window.OBSAZENO[key] || []).forEach(function (r) { pridej(key, r[0], iso(add(C.parse(r[1]), 1))); }); // oba dny včetně
  });
  function obsK(key, d) { return (obsazeno[key] || []).some(function (r) { return d >= r[0] && d < r[1]; }); }
  function cekaK(key, d) { return (ceka[key] || []).filter(function (r) { return d >= r[0] && d < r[1]; })[0]; }
  // V termínu překáží jen rezervace čekající na zálohu? Vrátí nejzazší lhůtu, dokdy se může uvolnit, jinak null.
  function uvolniSe(key, a, b) {
    var lhuta = null;
    for (var d = new Date(a); d < b; d = add(d, 1)) if (obsK(key, d)) {
      var r = cekaK(key, d); if (!r) return null;
      if (!lhuta || r[2] > lhuta) lhuta = r[2];
    }
    return lhuta;
  }
  function volnoK(key, a, b) { for (var d = new Date(a); d < b; d = add(d, 1)) if (obsK(key, d)) return false; return true; }
  function maxK(key, od) { var n = 0; while (n < MAX && !obsK(key, add(od, n))) n++; return n; }
  function rozsah() { return st.karavan ? [st.karavan] : KEYS; }
  function volnych(d) { return rozsah().filter(function (k) { return !obsK(k, d); }).length; }
  function volno(a, b) { return rozsah().some(function (k) { return volnoK(k, a, b); }); }
  function maxDelka(od) { return Math.max.apply(null, rozsah().map(function (k) { return maxK(k, od); })); }
  function najdiK(key, od, len) {
    var d = new Date(od < today ? today : od);
    for (var i = 0; i < 400; i++, d = add(d, 1)) if (volnoK(key, d, add(d, len))) return d;
    return null;
  }
  function vychozi() {
    var d = add(today, 1);
    while (d.getDay() !== 6) d = add(d, 1);
    for (var i = 0; i < 60; i++, d = add(d, 7)) if (volno(d, add(d, st.len))) return d;
    return add(today, 1);
  }

  // ---------- poznámka ----------
  var noteEl = $("#b-len-note"), noteT;
  function poznamka(t) {
    noteEl.textContent = t; noteEl.hidden = !t;
    clearTimeout(noteT); if (t) noteT = setTimeout(function () { noteEl.hidden = true; }, 6000);
  }

  // ---------- délka a posun ----------
  var range = $("#b-len");
  function nastavDelku(n, zdroj) {
    n = Math.max(1, Math.min(MAX, Math.round(n)));
    if (!st.od) st.od = vychozi();
    var max = maxDelka(st.od);
    if (n > max) {
      poznamka("Od " + kratce(st.od) + " je " + (st.karavan ? nazev(st.karavan) : "nejdéle volný karavan") + " volný nejvýš " + C.dny(max) + ".");
      n = Math.max(1, max);
    } else if (zdroj !== "slider") poznamka("");
    st.len = n; cekamNaVraceni = false;
    vsechno();
  }
  range.addEventListener("input", function () { nastavDelku(+range.value, "slider"); });
  form.querySelectorAll("[data-len]").forEach(function (b) { b.addEventListener("click", function () { nastavDelku(st.len + +b.dataset.len); }); });
  form.querySelectorAll("[data-days]").forEach(function (b) { b.addEventListener("click", function () { nastavDelku(+b.dataset.days); }); });
  form.querySelectorAll("[data-shift]").forEach(function (b) {
    b.addEventListener("click", function () {
      if (!st.od) st.od = vychozi();
      var od = add(st.od, +b.dataset.shift);
      if (od < today) return;
      if (!volnych(od)) return poznamka("Dne " + kratce(od) + " je " + (st.karavan ? "vybraný karavan" : "všechno") + " obsazeno.");
      st.od = od;
      var max = maxDelka(od);
      if (st.len > max) { st.len = max; poznamka("Kvůli další rezervaci jsme pobyt zkrátili na " + C.dny(max) + "."); }
      cekamNaVraceni = false;
      vsechno();
    });
  });

  // ---------- kalendář ----------
  var LEG_CEKA = '<span class="l-waiting">čeká na zálohu</span>';
  var VYSVETLENI = '<p class="cal-note"><strong>Čeká na zálohu:</strong> karavan má někdo zamluvený, ale ještě nezaplatil. Když to nestihne do 3 dnů od potvrzení, rezervace se zruší a termín se znovu uvolní.</p>';
  var cal = $("#calendar");
  function monthHtml(y, m) {
    var first = new Date(y, m, 1), offset = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
    var end = doo(), n = rozsah().length;
    var h = '<div class="cal-month"><h4>' + MONTHS[m] + " " + y + '</h4><div class="cal-grid">';
    ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"].forEach(function (d) { h += '<div class="cal-dow">' + d + "</div>"; });
    for (var i = 0; i < offset; i++) h += '<button type="button" class="cal-day empty" disabled></button>';
    for (var dd = 1; dd <= days; dd++) {
      var d = new Date(y, m, dd), cls = "cal-day", dis = d < today;
      var v = volnych(d);
      var jakoVraceni = cekamNaVraceni && st.od && d > st.od && d <= add(st.od, MAX) && volno(st.od, d);
      if (!dis && v === 0) {
        cls += rozsah().some(function (k) { return cekaK(k, d); }) ? " waiting" : " booked"; // aspoň jeden karavan se může uvolnit
        if (!jakoVraceni) dis = true;
      }
      else if (!dis && v < n) cls += " partial";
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
    var kdo = st.karavan
      ? 'Obsazenost: <strong>' + esc(nazev(st.karavan)) + '</strong> · <button type="button" class="btn-link" data-vsechny>zobrazit všechny karavany</button>'
      : "Obsazenost všech karavanů";
    cal.innerHTML =
      '<p class="cal-scope">' + kdo + "</p>" +
      '<div class="cal-head"><button type="button" class="cal-prev" aria-label="Předchozí měsíc"' + (canPrev ? "" : " disabled") + ">‹</button>" +
      '<strong style="font-size:.9rem;color:var(--muted)">' + (cekamNaVraceni ? "Klikněte na den vrácení, nebo nastavte délku" : "Klikněte na den převzetí") + "</strong>" +
      '<button type="button" class="cal-next" aria-label="Další měsíc">›</button></div>' +
      '<div class="cal-months">' + monthHtml(view.getFullYear(), view.getMonth()) + monthHtml(next.getFullYear(), next.getMonth()) + "</div>" +
      '<div class="cal-legend"><span class="l-sel">váš termín</span>' + (st.karavan ? "" : '<span class="l-partial">část karavanů obsazena</span>') + '<span class="l-booked">' + (st.karavan ? "obsazeno" : "vše obsazeno") + "</span>" + LEG_CEKA + "</div>" + VYSVETLENI;
  }
  cal.addEventListener("click", function (e) {
    var t = e.target;
    if (t.hasAttribute("data-vsechny")) { st.karavan = null; vsechno(); return; }
    if (t.classList.contains("cal-prev")) { view.setMonth(view.getMonth() - 1); kreslitKalendar(); return; }
    if (t.classList.contains("cal-next")) { view.setMonth(view.getMonth() + 1); kreslitKalendar(); return; }
    if (!t.dataset.date || t.disabled) return;
    var d = C.parse(t.dataset.date);
    if (cekamNaVraceni && st.od && d > st.od && d <= add(st.od, MAX) && volno(st.od, d)) {
      st.len = C.dniMezi(st.od, d); cekamNaVraceni = false; poznamka("");
    } else if (volnych(d)) {
      st.od = d; cekamNaVraceni = true;
      var max = maxDelka(d);
      if (st.len > max) { st.len = max; poznamka("Od " + kratce(d) + " je volno nejvýš " + C.dny(max) + "."); } else poznamka("");
    }
    vsechno(true);
  });

  // ---------- krok 2: volné karavany ----------
  var fleet = $("#b-fleet");
  fleet.addEventListener("click", function (e) {
    var b = e.target.closest("[data-vyber],[data-presun]"); if (!b) return;
    if (b.dataset.presun) {
      var p = b.dataset.presun.split("|");
      st.karavan = p[0]; st.od = C.parse(p[1]); cekamNaVraceni = false;
      poznamka("Termín jsme posunuli na nejbližší volný pro " + nazev(p[0]) + ".");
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
      var h = '<article class="b-fl' + (sel ? " sel" : "") + (free ? "" : " busy") + '">' +
        (foto ? '<img src="' + foto + '" alt="" loading="lazy">' : "") +
        '<div class="b-fl-body"><h4>' + esc(k.nazev) + "</h4><small>" + k.osob + " osob" + (k.osob < 5 ? "y" : "") + ' · <a href="' + (FOTO[key] && FOTO[key].url || "karavany.html") + '" target="_blank" rel="noopener">fotky a detail</a></small>';
      if (!st.od) h += "<p>Vyberte termín.</p>";
      else if (free) h += '<p class="b-fl-price">' + kc(v.celkem) + "<small> za " + C.dny(v.dni) + "</small></p>" +
        '<button type="button" class="btn ' + (sel ? "btn-primary" : "btn-light") + ' btn-sm" data-vyber="' + key + '">' + (sel ? "Vybráno ✓" : "Vybrat") + "</button>";
      else {
        var alt = najdiK(key, st.od, st.len);
        var lhuta = uvolniSe(key, st.od, end);
        h += (lhuta ? '<p class="b-fl-busy b-fl-ceka">Čeká na zálohu' + (lhuta >= iso(new Date()) ? " do " + kratce(lhuta) + "<small>pak se může uvolnit</small>" : "<small>brzy se může uvolnit</small>") + "</p>" : '<p class="b-fl-busy">V tomto termínu obsazeno</p>') +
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
    b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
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
    var canPrev = tlView > new Date(today.getFullYear(), today.getMonth(), 1);
    var h = '<div class="tl-head"><button type="button" class="cal-prev" data-tl="-1"' + (canPrev ? "" : " disabled") + ' aria-label="Předchozí měsíc">‹</button><strong>' + MONTHS[m] + " " + y + '</strong><button type="button" class="cal-next" data-tl="1" aria-label="Další měsíc">›</button></div>';
    h += '<div class="tl-scroll"><table class="tl"><thead><tr><th></th>';
    for (var d = 1; d <= days; d++) {
      var dt = new Date(y, m, d), we = dt.getDay() === 0 || dt.getDay() === 6;
      h += '<th class="' + (we ? "we" : "") + '"><small>' + DOW[dt.getDay()] + "</small>" + d + "</th>";
    }
    h += "</tr></thead><tbody>";
    KEYS.forEach(function (key) {
      h += '<tr><th scope="row">' + esc(nazev(key)) + "</th>";
      for (var d = 1; d <= days; d++) {
        var dt = new Date(y, m, d), past = dt < today, busy = obsK(key, dt);
        var mine = st.karavan === key && st.od && dt >= st.od && dt < doo();
        var w = !past && cekaK(key, dt);
        var cls = past ? "past" : w ? "waiting" : busy ? "busy" : mine ? "mine" : "free";
        h += '<td class="' + cls + '"' + (cls === "free" || cls === "mine" ? ' data-k="' + key + '" data-d="' + iso(dt) + '" title="' + esc(nazev(key)) + ", " + kratce(dt) + ' – volno"' : w ? ' title="Čeká na zálohu do ' + kratce(w[2]) + ', pak se může uvolnit"' : "") + "></td>";
      }
      h += "</tr>";
    });
    h += '</tbody></table></div><div class="cal-legend"><span class="l-free">volno</span><span class="l-booked">obsazeno</span>' + LEG_CEKA + '<span class="l-sel">váš termín</span></div><p class="cal-note">Kliknutím na volný den ho nastavíte jako den převzetí.</p>';
    var posun = tl.querySelector(".tl-scroll"); posun = posun && tl.dataset.mesic === y + "-" + m ? posun.scrollLeft : null;
    tl.innerHTML = h; tl.dataset.mesic = y + "-" + m;
    if (posun === null) naDnesek(); else tl.querySelector(".tl-scroll").scrollLeft = posun;
  }
  // koncem měsíce by jinak byly vidět jen minulé dny
  function naDnesek() {
    var box = tl.querySelector(".tl-scroll"), minule = box.querySelectorAll("tbody tr:first-child td.past").length;
    var den = box.querySelectorAll("thead th")[minule + 1], prvni = box.querySelectorAll("thead th")[1];
    if (minule && den) box.scrollLeft = den.offsetLeft - prvni.offsetLeft;
  }
  if ($("#prehled")) $("#prehled").addEventListener("toggle", function () { if (this.open) naDnesek(); });
  if (tl) tl.addEventListener("click", function (e) {
    var b = e.target.closest("[data-tl]");
    if (b) { tlView.setMonth(tlView.getMonth() + +b.dataset.tl); kreslitOsu(); return; }
    var c = e.target.closest("td[data-k]"); if (!c) return;
    st.karavan = c.dataset.k; st.od = C.parse(c.dataset.d); cekamNaVraceni = false;
    var max = maxK(st.karavan, st.od);
    if (st.len > max) { st.len = max; poznamka("Od " + kratce(st.od) + " je " + nazev(st.karavan) + " volný nejvýš " + C.dny(max) + "."); }
    vsechno();
    $("#rezervace").scrollIntoView({ behavior: "smooth" });
  });

  // ---------- souhrn ----------
  var KAT = [
    { typ: "najem", nazev: "Pronájem" },
    { typ: "nacini", nazev: "Příslušenství" },
    { typ: "doprava", nazev: "Přistavení" }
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
    var big = $(".b-big"); big.classList.remove("bump"); void big.offsetWidth; big.classList.add("bump");
  }
  function vstup() {
    return { karavan: st.karavan, od: st.od && iso(st.od), do: st.od && iso(doo()), prislusenstvi: st.extras, km: st.km, vecer: st.vecer };
  }

  function vsechno(zKalendare) {
    var end = doo();
    // příslušenství, které je v termínu celé rozpůjčené, nejde vybrat
    var volneV = st.od && end ? C.volneVybaveni(vybaveniZab, iso(st.od), iso(end)) : {};
    st.extras = st.extras.filter(function (id) { return volneV[id] !== 0; });
    if (st.od && !zKalendare) {
      var nm = new Date(view.getFullYear(), view.getMonth() + 1, 1);
      var vidim = (st.od.getFullYear() === view.getFullYear() && st.od.getMonth() === view.getMonth()) || (st.od.getFullYear() === nm.getFullYear() && st.od.getMonth() === nm.getMonth());
      if (!vidim) view = new Date(st.od.getFullYear(), st.od.getMonth(), 1);
    }
    range.value = st.len;
    range.style.setProperty("--p", ((st.len - 1) / (MAX - 1) * 100) + "%");
    $("#b-len-out").innerHTML = "<strong>" + st.len + "</strong> " + (st.len === 1 ? "den" : st.len < 5 ? "dny" : "dní");
    $("#b-od").textContent = st.od ? cz(st.od) : "vyberte níže";
    $("#b-do").textContent = end ? cz(end) : "–";
    form.querySelectorAll("[data-days]").forEach(function (b) { b.classList.toggle("active", +b.dataset.days === st.len); });
    kreslitKalendar();
    kreslitFlotilu();
    kreslitOsu();

    var v = st.karavan && C.spocitej(vstup());
    var placene = v ? v.placene : st.len - (st.vecer && st.len > 1 ? 1 : 0);
    boxE.querySelectorAll(".b-extra").forEach(function (b) {
      var p = CENIK.prislusenstvi.filter(function (x) { return x.id === b.dataset.id; })[0];
      b.setAttribute("aria-pressed", st.extras.indexOf(p.id) !== -1);
      var pryc = volneV[p.id] === 0;
      b.disabled = pryc; b.classList.toggle("b-extra--off", pryc);
      b.querySelector(".add").textContent = pryc ? "V tomto termínu půjčené" : "Přidat";
      b.querySelector(".on").textContent = "Přidáno · " + kc(p.cena * placene);
    });
    $("#s-kauce").textContent = CENIK.kauce;

    if (!v) {
      var ceny = st.od ? KEYS.filter(function (k) { return volnoK(k, st.od, end); }).map(function (k) {
        return C.spocitej({ karavan: k, od: iso(st.od), do: iso(end), prislusenstvi: st.extras, km: st.km, vecer: st.vecer }).celkem;
      }) : [];
      $("#s-car").textContent = st.od ? "Vyberte karavan" : "Vyberte termín";
      $("#s-when").textContent = st.od ? C.dny(st.len) + " · " + kratce(st.od) + " až " + cz(end).slice(3) + " · volné: " + ceny.length + " z " + KEYS.length : "";
      $("#s-perday").textContent = ceny.length ? "nejlevnější volný karavan, vyberte v kroku 2" : (st.od ? "v tomto termínu je vše obsazeno" : "");
      $("#s-legend").innerHTML = ""; $("#s-lines").innerHTML = ""; $("#s-extra").hidden = true;
      $("#s-zaloha").textContent = "–";
      $("#s-submit").disabled = true; $("#s-submit").textContent = "Nejdřív vyberte karavan";
      var min = ceny.length ? Math.min.apply(null, ceny) : 0;
      if (min !== shown) animuj(min);
      return;
    }
    $("#s-submit").disabled = false; $("#s-submit").textContent = "Rezervovat termín";
    $("#s-car").textContent = v.karavan;
    $("#s-when").textContent = C.dny(v.dni) + " · " + kratce(st.od) + " až " + cz(end).slice(3);
    $("#s-perday").textContent = "průměrně " + kc(v.celkem / v.dni) + " za den";
    $("#s-zaloha").textContent = kc(v.zaloha);

    // hlavní položky (pronájem, příslušenství, přistavení) jsou vidět hned,
    // topení, příplatky a slevy jsou schované v rozbalovací liště
    var sumy = {};
    v.radky.forEach(function (r) { if (r.typ === "najem" || r.typ === "nacini" || r.typ === "doprava") sumy[r.typ] = (sumy[r.typ] || 0) + r.castka; });
    $("#s-legend").innerHTML = KAT.filter(function (c) { return sumy[c.typ]; }).map(function (c) {
      var t = c.nazev + (c.typ === "doprava" && st.km ? " (" + st.km + " km)" : "");
      return "<div><dt>" + esc(t) + "</dt><dd>" + kc(sumy[c.typ]) + "</dd></div>";
    }).join("");
    var dalsi = v.radky.filter(function (r) { return r.typ === "priplatek" || r.typ === "sleva"; });
    var dalsiSum = dalsi.reduce(function (s, r) { return s + r.castka; }, 0);
    $("#s-extra").hidden = !dalsi.length;
    $("#s-extra-sum").textContent = dalsiSum < 0 ? "−" + kc(-dalsiSum) : (dalsiSum ? "+" + kc(dalsiSum) : "");
    $("#s-lines").innerHTML = dalsi.map(function (r) { return "<div><dt>" + esc(r.text) + "</dt><dd>" + (r.castka < 0 ? "−" + kc(-r.castka) : r.castka ? "+" + kc(r.castka) : "zdarma") + "</dd></div>"; }).join("");
    if (v.celkem !== shown) animuj(v.celkem);
  }

  function chyba(t) {
    var el = $("#s-alert"); el.textContent = t; el.hidden = !t;
    clearTimeout(chyba.t); if (t) chyba.t = setTimeout(function () { el.hidden = true; }, 6000);
  }

  // ---------- mobilní lišta s cenou ----------
  var bar = $("#b-mobile-bar");
  if (bar && "IntersectionObserver" in window) {
    var vSekci = false, souhrnVidet = false;
    var upd = function () { bar.classList.toggle("show", vSekci && !souhrnVidet && !!st.od); };
    new IntersectionObserver(function (e) { vSekci = e[0].isIntersecting; upd(); }, { rootMargin: "0px 0px -40% 0px" }).observe(form);
    new IntersectionObserver(function (e) { souhrnVidet = e[0].isIntersecting; upd(); }).observe($("#b-sum"));
  }

  // ---------- odeslání ----------
  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!st.karavan) { $("#krok-karavan").scrollIntoView({ behavior: "smooth" }); return chyba("Vyberte prosím karavan v kroku 2."); }
    var v = C.spocitej(vstup());
    if (!v) return chyba("Vyberte prosím termín.");
    var data = vstup();
    ["jmeno", "telefon", "email", "poznamka"].forEach(function (id) { data[id] = $("#" + id).value.trim(); });
    data.web = $("#b-web").value;
    if (st.km && st.misto) data.poznamka = ("Přistavení: " + st.misto + " (" + st.km + " km)\n" + data.poznamka).trim();
    if (!data.jmeno || !data.telefon || !/^\S+@\S+\.\S+$/.test(data.email)) {
      $(!data.jmeno ? "#jmeno" : !data.telefon ? "#telefon" : "#email").focus();
      return chyba("Vyplňte prosím v kroku 4 jméno, telefon a platný e-mail.");
    }
    var btn = $("#s-submit");
    btn.disabled = true; btn.textContent = "Odesílám…";
    var hotovo = function () { btn.disabled = false; btn.textContent = "Rezervovat termín"; };
    fetch("/api/rezervace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.j.ok) {
          if (window.heliosPocitej) window.heliosPocitej("rezervace");
          var done = $("#b-sum-done");
          done.innerHTML = '<p class="b-sum-car">Děkujeme, počítáme s vámi</p>' +
            "<p>" + esc(v.karavan) + ", " + cz(st.od) + " až " + cz(doo()) + ", celkem <strong>" + kc(v.celkem) + "</strong>.</p>" +
            "<p><strong>Co bude dál:</strong> do 24 hodin rezervaci potvrdíme a na " + esc(data.email) + " pošleme údaje k záloze " + kc(v.zaloha) + ". Zaplatit ji bude potřeba do 3 dnů okamžitou platbou, tím je termín závazně váš.</p>" +
            '<button type="button" class="btn btn-ghost" id="b-znovu">Spočítat další termín</button>';
          $("#b-sum-live").hidden = true; done.hidden = false;
          done.querySelector("#b-znovu").addEventListener("click", function () {
            done.hidden = true; $("#b-sum-live").hidden = false; st.karavan = null; st.od = vychozi(); hotovo(); vsechno();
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

  // ---------- načtení ----------
  function zAdresy() {
    var q = new URLSearchParams(location.search);
    if (CENIK.karavany[q.get("karavan")]) st.karavan = q.get("karavan");
    var od = q.get("od"), d = q.get("do");
    if (/^\d{4}-\d{2}-\d{2}$/.test(od || "") && C.parse(od) >= today) {
      st.od = C.parse(od);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d || "")) { var n = C.dniMezi(st.od, C.parse(d)); if (n >= 1) st.len = Math.min(MAX, n); }
      if (!volnych(st.od)) poznamka("V zadaném termínu je " + (st.karavan ? "tento karavan" : "všechno") + " obsazeno. Vyberte prosím jiný den převzetí.");
      else { var max = maxDelka(st.od); if (st.len > max) { st.len = max; poznamka("Od " + kratce(st.od) + " je volno nejvýš " + C.dny(max) + "."); } }
    } else st.od = vychozi();
    var misto = q.get("misto"), lat = parseFloat(q.get("lat")), lon = parseFloat(q.get("lon"));
    if (misto && isFinite(lat) && isFinite(lon)) { volbaPrist(true); if (prist) prist.nastav(misto.slice(0, 120), lat, lon); }
  }
  zAdresy();
  if (st.od) tlView = new Date(st.od.getFullYear(), st.od.getMonth(), 1);
  vsechno();

  if (location.protocol !== "file:") {
    fetch("/api/obsazenost", { headers: { accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.obsazeno) return;
        vybaveniZab = (data.vybaveni || []).map(function (r) { return { od: r[0], do: r[1], prislusenstvi: r[2] }; });
        Object.keys(data.obsazeno).forEach(function (key) { data.obsazeno[key].forEach(function (r) { pridej(key, r[0], r[1]); }); });
        Object.keys(data.ceka || {}).forEach(function (key) {
          data.ceka[key].forEach(function (r) {
            pridej(key, r[0], r[1]);
            (ceka[key] = ceka[key] || []).push([C.parse(r[0]), C.parse(r[1]), C.parse(r[2])]);
          });
        });
        if (st.karavan && st.od && !volnoK(st.karavan, st.od, doo())) st.karavan = null;
        vsechno();
      })
      .catch(function () {});
  }
})();
