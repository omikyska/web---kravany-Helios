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
  if (location.pathname.indexOf("/karavany/") === 0) page = "karavany";
  if (location.pathname.indexOf("/clanky/") === 0) page = "tipy";
  document.querySelectorAll(".menu a[data-page]").forEach(function (a) {
    if (a.dataset.page === page) a.classList.add("active");
  });

  // Počítadlo návštěvnosti (vlastní, bez cookies). Návštěvy správců webu se nepočítají.
  var pocitat = !/^(localhost|127\.|\[::1\])/.test(location.hostname);
  try { if (localStorage.getItem("helios-nepocitat")) pocitat = false; } catch (e) {}
  function pocitej(typ) {
    if (!pocitat) return;
    var ref = document.referrer, vstup = true;
    try { vstup = !ref || new URL(ref).host !== location.host; } catch (e) {}
    var utm = (location.search.match(/[?&]utm_source=([^&#]+)/) || [])[1];
    var data = JSON.stringify({ t: typ || "zobrazeni", s: location.pathname, r: vstup ? ref : "", v: vstup ? 1 : 0, u: utm ? decodeURIComponent(utm) : "" });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon("/api/navsteva", new Blob([data], { type: "text/plain" }))) return;
    } catch (e) {}
    fetch("/api/navsteva", { method: "POST", body: data, keepalive: true }).catch(function () {});
  }
  window.heliosPocitej = pocitej;
  pocitej();
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="tel:"], a[href^="mailto:"]');
    if (a) pocitej(a.getAttribute("href").indexOf("tel:") === 0 ? "telefon" : "email");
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

  // Formuláře – web je statický, zpráva se otevře v e-mailovém programu
  document.querySelectorAll("form[data-mail]").forEach(function (form) {
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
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

  // Videoprohlídka u karavanu: vlastní náhled s tlačítkem, přehrávač se načte až po kliknutí
  document.querySelectorAll(".video-start[data-video]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var box = document.createElement("div");
      box.className = "video-box";
      var f = document.createElement("iframe");
      f.src = "https://www.youtube-nocookie.com/embed/" + btn.dataset.video + "?autoplay=1&rel=0&modestbranding=1&playsinline=1";
      f.title = btn.dataset.title || "Videoprohlídka";
      f.allow = "autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen";
      f.allowFullscreen = true;
      box.appendChild(f);
      btn.replaceWith(box);
    });
  });

  // Obrázek s fotkou na pozadí (Kam vyrazit): zobrazí se, až se načte
  document.querySelectorAll(".owner-photo[data-foto]").forEach(function (el) {
    var img = new Image();
    img.onload = function () { el.style.backgroundImage = "url('" + el.dataset.foto + "')"; el.classList.add("has-photo"); };
    img.src = el.dataset.foto;
  });

  // Příslušenství: dlaždice z ceníku (js/cenik.js), ať ceny sedí s kalkulačkou
  var accGrid = document.querySelector("#acc-grid");
  if (accGrid && window.HeliosCenik) {
    accGrid.innerHTML = window.HeliosCenik.CENIK.prislusenstvi.map(function (p) {
      return '<article class="acc-card"><h3>' + p.nazev + '</h3><p class="acc-price"><strong>' + window.HeliosCenik.kc(p.cena) + "</strong> / den</p>" +
        '<a class="card-link" href="obsazenost.html#rezervace">Přidat k rezervaci</a></article>';
    }).join("");
  }

  // Rychlé hledání termínu na úvodu
  var qOd = document.querySelector("#q-od"), qDo = document.querySelector("#q-do");
  if (qOd && qDo) {
    var isoD = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
    var t = new Date(); t.setDate(t.getDate() + 1);
    qOd.min = qDo.min = isoD(t);
    qOd.addEventListener("change", function () {
      if (!qOd.value) return;
      var p = qOd.value.split("-"), d = new Date(+p[0], p[1] - 1, +p[2] + 1);
      qDo.min = isoD(d);
      if (!qDo.value || qDo.value <= qOd.value) { d.setDate(d.getDate() + 6); qDo.value = isoD(d); }
    });
  }

  // Rok v patičce
  var year = document.querySelector("#year");
  if (year) year.textContent = new Date().getFullYear();
})();
