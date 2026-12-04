// Karavany Helios – drobná interaktivita
(function () {
  var EMAIL = "karavanyhelios@seznam.cz";

  // Mobilní menu
  var toggle = document.querySelector(".nav-toggle");
  var menu = document.querySelector(".menu");
  if (toggle && menu) {
    toggle.addEventListener("click", function () {
      var open = menu.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open);
      toggle.textContent = open ? "✕" : "☰";
    });
  }

  // Zvýraznění aktivní záložky
  var page = location.pathname.split("/").pop().replace(".html", "") || "index";
  if (page === "prihlaseni") page = "ucet";
  document.querySelectorAll(".menu a[data-page]").forEach(function (a) {
    if (a.dataset.page === page) a.classList.add("active");
  });

  // Stín hlavičky a tlačítko nahoru
  var header = document.querySelector(".site-header");
  var toTop = document.querySelector(".to-top");
  function onScroll() {
    var y = window.scrollY;
    if (header) header.classList.toggle("scrolled", y > 10);
    if (toTop) toTop.classList.toggle("show", y > 600);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  if (toTop) toTop.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });

  // Jemné objevování sekcí při scrollu
  var reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("visible"); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("visible"); });
  }

  // Akordeon (podmínky, časté dotazy)
  document.querySelectorAll(".acc-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var item = btn.parentElement;
      var panel = item.querySelector(".acc-panel");
      var open = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", open);
      panel.style.maxHeight = open ? panel.scrollHeight + "px" : null;
    });
  });

  // Předvyplnění karavanu ve formuláři z tlačítka „Rezervovat“
  document.querySelectorAll("[data-caravan]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var select = document.querySelector("#zajem");
      if (select) { select.value = btn.dataset.caravan; select.dispatchEvent(new Event("change")); }
    });
  });

  /* ---------- Prohlídka karavanu: fotky / video / půdorys ---------- */
  var K = window.KARAVANY || {};
  var modal, state = { key: null, tab: "foto", i: 0 };

  function buildModal() {
    modal = document.createElement("div");
    modal.className = "modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML =
      '<div class="modal-inner">' +
      '<div class="modal-tabs"></div>' +
      '<div class="modal-stage" style="position:relative;width:100%;display:flex;justify-content:center"></div>' +
      '<div class="modal-caption"></div>' +
      '<button class="modal-close" aria-label="Zavřít">✕</button>' +
      "</div>";
    document.body.appendChild(modal);
    modal.addEventListener("click", function (e) {
      if (e.target === modal || e.target.classList.contains("modal-close")) closeModal();
      if (e.target.classList.contains("modal-prev")) step(-1);
      if (e.target.classList.contains("modal-next")) step(1);
      if (e.target.dataset.tab) { state.tab = e.target.dataset.tab; render(); }
    });
    document.addEventListener("keydown", function (e) {
      if (!modal.classList.contains("open")) return;
      if (e.key === "Escape") closeModal();
      if (state.tab === "foto" && e.key === "ArrowLeft") step(-1);
      if (state.tab === "foto" && e.key === "ArrowRight") step(1);
    });
  }

  function step(d) {
    var n = K[state.key].fotky.length;
    state.i = (state.i + d + n) % n;
    render();
  }

  function render() {
    var k = K[state.key];
    var tabs = [["foto", "Fotky (" + k.fotky.length + ")"]];
    if (k.video) tabs.push(["video", "Videoprohlídka"]);
    if (k.pudorys) tabs.push(["pudorys", "Půdorys"]);
    modal.querySelector(".modal-tabs").innerHTML = tabs.map(function (t) {
      return '<button data-tab="' + t[0] + '" class="' + (state.tab === t[0] ? "active" : "") + '">' + t[1] + "</button>";
    }).join("");
    var stage = modal.querySelector(".modal-stage");
    var cap = modal.querySelector(".modal-caption");
    if (state.tab === "foto") {
      stage.innerHTML =
        '<img class="modal-img" src="images/' + k.fotky[state.i] + '.jpg" alt="' + k.nazev + " – " + (k.popisky[state.i] || "") + '">' +
        '<button class="modal-prev" aria-label="Předchozí">‹</button><button class="modal-next" aria-label="Další">›</button>';
      cap.textContent = k.nazev + " · " + (k.popisky[state.i] || "") + " · " + (state.i + 1) + " / " + k.fotky.length;
    } else if (state.tab === "video") {
      stage.innerHTML = '<iframe class="modal-video" src="https://www.youtube-nocookie.com/embed/' + k.video +
        '?autoplay=1&rel=0" title="Video prohlídka ' + k.nazev + '" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>';
      cap.textContent = "Video prohlídka modelu " + k.nazev + " (ilustrační video stejného typu karavanu z YouTube)";
    } else {
      stage.innerHTML = '<img class="modal-img" src="' + k.pudorys + '" alt="Půdorys ' + k.nazev + '" style="padding:24px;width:min(860px,100%);object-fit:contain">';
      cap.textContent = "Půdorys – " + k.nazev;
    }
  }

  function openModal(key, tab, i) {
    if (!K[key]) return;
    if (!modal) buildModal();
    state = { key: key, tab: tab || "foto", i: i || 0 };
    render();
    modal.classList.add("open");
    document.body.style.overflow = "hidden";
  }
  function closeModal() {
    modal.classList.remove("open");
    modal.querySelector(".modal-stage").innerHTML = "";
    document.body.style.overflow = "";
  }

  document.querySelectorAll("[data-tour]").forEach(function (el) {
    el.addEventListener("click", function (e) {
      e.preventDefault();
      openModal(el.dataset.tour, el.dataset.tab, parseInt(el.dataset.index || "0", 10));
    });
  });

  // Náhledy fotek pod kartou karavanu se vygenerují z dat
  document.querySelectorAll(".thumbs[data-key]").forEach(function (box) {
    var k = K[box.dataset.key];
    if (!k) return;
    k.fotky.forEach(function (f, i) {
      var img = document.createElement("img");
      img.src = "images/thumb/" + f + ".jpg";
      img.alt = k.nazev + " – " + (k.popisky[i] || "");
      img.loading = "lazy";
      img.addEventListener("click", function () { openModal(box.dataset.key, "foto", i); });
      box.appendChild(img);
    });
  });

  /* ---------- Rezervační kalendář ---------- */
  var cal = document.querySelector("#calendar");
  if (cal) initCalendar(cal);

  function initCalendar(cal) {
    var select = document.querySelector("#zajem");
    var inOd = document.querySelector("#od");
    var inDo = document.querySelector("#do");
    var priceBox = document.querySelector("#price-box");
    var MONTHS = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var view = new Date(today.getFullYear(), today.getMonth(), 1);
    var start = null, end = null;

    function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
    function cz(d) { return d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear(); }
    function parse(s) { var p = s.split("-"); return new Date(+p[0], p[1] - 1, +p[2]); }
    function fmt(n) { return Math.round(n).toLocaleString("cs-CZ") + " Kč"; }

    function isBooked(d) {
      var list = (window.OBSAZENO || {})[select.value] || [];
      return list.some(function (r) { return d >= parse(r[0]) && d <= parse(r[1]); });
    }
    function rangeHasBooked(a, b) {
      for (var d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) if (isBooked(d)) return true;
      return false;
    }

    function monthHtml(y, m) {
      var first = new Date(y, m, 1);
      var offset = (first.getDay() + 6) % 7; // pondělí první
      var days = new Date(y, m + 1, 0).getDate();
      var h = '<div class="cal-month"><h4>' + MONTHS[m] + " " + y + '</h4><div class="cal-grid">';
      ["Po", "Út", "St", "Čt", "Pá", "So", "Ne"].forEach(function (d) { h += '<div class="cal-dow">' + d + "</div>"; });
      for (var i = 0; i < offset; i++) h += '<button type="button" class="cal-day empty" disabled></button>';
      for (var dd = 1; dd <= days; dd++) {
        var d = new Date(y, m, dd), cls = "cal-day", dis = false;
        if (d < today) dis = true;
        if (isBooked(d)) { cls += " booked"; dis = true; }
        if (start && +d === +start) cls += " start";
        if (end && +d === +end) cls += " end";
        if (start && end && d > start && d < end) cls += " in-range";
        if (start && !end && +d === +start) cls += " end";
        h += '<button type="button" class="' + cls + '" data-date="' + iso(d) + '"' + (dis ? " disabled" : "") + ">" + dd + "</button>";
      }
      return h + "</div></div>";
    }

    function draw() {
      var next = new Date(view.getFullYear(), view.getMonth() + 1, 1);
      var canPrev = view > new Date(today.getFullYear(), today.getMonth(), 1);
      cal.innerHTML =
        '<div class="cal-head"><button type="button" class="cal-prev" aria-label="Předchozí měsíc"' + (canPrev ? "" : " disabled") + '>‹</button>' +
        '<strong style="font-size:.9rem;color:var(--muted)">' + (start && !end ? "Teď vyberte den vrácení" : "Vyberte den vyzvednutí") + "</strong>" +
        '<button type="button" class="cal-next" aria-label="Další měsíc">›</button></div>' +
        '<div class="cal-months">' + monthHtml(view.getFullYear(), view.getMonth()) + monthHtml(next.getFullYear(), next.getMonth()) + "</div>" +
        '<div class="cal-legend"><span class="l-sel">vybraný termín</span><span class="l-booked">obsazeno</span></div>';
      updatePrice();
    }

    cal.addEventListener("click", function (e) {
      var t = e.target;
      if (t.classList.contains("cal-prev")) { view.setMonth(view.getMonth() - 1); draw(); return; }
      if (t.classList.contains("cal-next")) { view.setMonth(view.getMonth() + 1); draw(); return; }
      if (!t.dataset.date || t.disabled) return;
      var d = parse(t.dataset.date);
      if (!start || end || d <= start) { start = d; end = null; }
      else if (rangeHasBooked(start, d)) { alert("Ve vybraném období je karavan už obsazený. Zvolte prosím jiný termín."); start = d; end = null; }
      else { end = d; }
      inOd.value = start ? cz(start) : "";
      inDo.value = end ? cz(end) : "";
      draw();
    });

    select.addEventListener("change", function () {
      if (start && end && rangeHasBooked(start, end)) { start = end = null; inOd.value = inDo.value = ""; }
      draw();
    });

    function updatePrice() {
      var k = K[select.value];
      if (!start || !end) {
        priceBox.innerHTML = "<p>Vyberte v kalendáři termín a ukážeme vám <strong>orientační cenu</strong>.</p>";
        return;
      }
      var days = Math.round((end - start) / 86400000);
      var lines = [], total = 0;
      if (!k) {
        document.querySelector("#cena").value = "";
        priceBox.innerHTML = "<p>Termín: <strong>" + cz(start) + " – " + cz(end) + "</strong> (" + days + " dní)</p>";
        return;
      }
      var rent = 0, heat = 0, anyHoliday = false;
      for (var i = 0; i < days; i++) {
        var d = new Date(start); d.setDate(d.getDate() + i);
        var m = d.getMonth();
        var holiday = m === 6 || m === 7;
        if (holiday) anyHoliday = true;
        rent += (i >= 5 || !holiday) ? k.ceny[1] : k.ceny[0];
        if (m >= 9 || m <= 4) heat += 150;
      }
      total = rent;
      lines.push("Nájemné " + days + " dní: " + fmt(rent));
      if (!anyHoliday && days >= 6) { var disc = rent * 0.1; total -= disc; lines.push("Sleva 10 % mimo prázdniny: −" + fmt(disc)); }
      if (heat) { total += heat; lines.push("Příplatek za topení (říjen–květen): " + fmt(heat)); }
      if (days < 3) { total += 800; lines.push("Krátká zápůjčka (méně než 3 dny): 800 Kč"); }
      document.querySelector("#cena").value = fmt(total) + " (orientačně)";
      priceBox.innerHTML =
        "<p>" + k.nazev + " · <strong>" + cz(start) + " – " + cz(end) + "</strong></p>" +
        '<p class="total">' + fmt(total) + "</p>" +
        "<ul>" + lines.map(function (l) { return "<li>" + l + "</li>"; }).join("") +
        "<li>Orientační cena bez dopravy a příslušenství. Přesnou cenu vám potvrdíme.</li></ul>";
    }

    draw();
  }

  // Formuláře – web je statický, zpráva se otevře v e-mailovém programu
  document.querySelectorAll("form[data-mail]").forEach(function (form) {
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (form.querySelector("#calendar") && !form.querySelector("#od").value) {
        alert("Vyberte prosím v kalendáři termín zápůjčky (den vyzvednutí a den vrácení).");
        return;
      }
      var lines = [];
      Array.prototype.forEach.call(form.elements, function (el) {
        if (!el.name || !el.value) return;
        var v = el.tagName === "SELECT" ? el.options[el.selectedIndex].text : el.value;
        lines.push(el.name + ": " + v);
      });
      var subject = form.dataset.mail;
      location.href = "mailto:" + EMAIL + "?subject=" + encodeURIComponent(subject) +
        "&body=" + encodeURIComponent(lines.join("\n"));
    });
  });

  // Rok v patičce
  var year = document.querySelector("#year");
  if (year) year.textContent = new Date().getFullYear();
})();
