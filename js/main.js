// Karavany Helios – drobná interaktivita
(function () {
  var EMAIL = "karavanyhelios@seznam.cz", J = window.HeliosJazyk, P = J.P;

  // Mobilní menu
  var toggle = document.querySelector(".nav-toggle");
  var menu = document.querySelector(".menu");
  if (toggle && menu) {
    toggle.addEventListener("click", function () {
      var open = menu.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open);
      toggle.textContent = P(open ? "Zavřít" : "Menu");
    });
  }

  // Zvýraznění aktivní záložky
  var cesta = location.pathname.replace(/^\/(en|de)(?=\/)/, "");
  var page = cesta.split("/").pop().replace(".html", "") || "index";
  if (cesta.indexOf("/karavany/") === 0) page = "karavany";
  if (cesta.indexOf("/clanky/") === 0) page = "tipy";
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

  // Mapa Google na stránce Kontakt se načte až po kliknutí
  var mapaBox = document.getElementById("mapa-google");
  if (mapaBox) mapaBox.querySelector("button").addEventListener("click", function () {
    var f = document.createElement("iframe");
    f.className = "map"; f.src = this.dataset.src; f.title = P(this.dataset.title); f.tabIndex = 0;
    mapaBox.replaceWith(f); f.focus({ preventScroll: true });
  });

  // Odkaz na konkrétní otázku (<details> s id) ji rovnou otevře
  function otevriOtazku() {
    var el = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (el && el.tagName === "DETAILS") { el.open = true; el.scrollIntoView(); }
  }
  window.addEventListener("hashchange", otevriOtazku);
  otevriOtazku();

  /* ---------- Prohlídka karavanu: fotky / video / půdorys ---------- */
  var K = window.KARAVANY || {};
  var modal, zpetNa, state = { key: null, tab: "foto", i: 0 };

  function buildModal() {
    modal = document.createElement("div");
    modal.className = "modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", P("Fotky a video karavanu"));
    modal.innerHTML =
      '<div class="modal-inner">' +
      '<div class="modal-tabs"></div>' +
      '<div class="modal-stage" style="position:relative;width:100%;display:flex;justify-content:center"></div>' +
      '<div class="modal-caption"></div>' +
      '<button class="modal-close" aria-label="' + P("Zavřít") + '">✕</button>' +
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
      if (e.key === "Tab") { // tabulátor zůstává v okně
        var f = modal.querySelectorAll("button, iframe"), prvni = f[0], posledni = f[f.length - 1];
        if (e.shiftKey && document.activeElement === prvni) { e.preventDefault(); posledni.focus(); }
        else if (!e.shiftKey && document.activeElement === posledni) { e.preventDefault(); prvni.focus(); }
      }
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
    var k = K[state.key], byl = document.activeElement, kde = modal.contains(byl) && (byl.dataset.tab ? '[data-tab="' + byl.dataset.tab + '"]' : byl.className && "." + byl.className);
    var tabs = [["foto", P("Fotky ({n})", { n: k.fotky.length })]];
    if (k.video) tabs.push(["video", P("Videoprohlídka")]);
    if (k.pudorys) tabs.push(["pudorys", P("Půdorys")]);
    modal.querySelector(".modal-tabs").innerHTML = tabs.map(function (t) {
      return '<button data-tab="' + t[0] + '" aria-pressed="' + (state.tab === t[0]) + '" class="' + (state.tab === t[0] ? "active" : "") + '">' + t[1] + "</button>";
    }).join("");
    var stage = modal.querySelector(".modal-stage");
    var cap = modal.querySelector(".modal-caption");
    if (state.tab === "foto") {
      stage.innerHTML =
        '<img class="modal-img" src="/images/' + k.fotky[state.i] + '.jpg" alt="' + k.nazev + " – " + P(k.popisky[state.i] || "") + '">' +
        '<button class="modal-prev" aria-label="' + P("Předchozí") + '">‹</button><button class="modal-next" aria-label="' + P("Další") + '">›</button>';
      cap.textContent = P("{popis} ({n} z {z})", { popis: P(k.popisky[state.i] || k.nazev), n: state.i + 1, z: k.fotky.length });
    } else if (state.tab === "video") {
      stage.innerHTML = '<iframe class="modal-video" src="https://www.youtube-nocookie.com/embed/' + k.video +
        '?autoplay=1&rel=0" title="' + P("Videoprohlídka") + ", " + k.nazev + '" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>';
      cap.textContent = k.nazev + ". " + P("Video z YouTube ukazuje stejný typ karavanu.");
    } else {
      stage.innerHTML = '<img class="modal-img" src="/' + k.pudorys + '" alt="' + P("Půdorys") + " " + k.nazev + '" style="padding:24px;width:min(860px,100%);object-fit:contain">';
      cap.textContent = P("Půdorys") + ", " + k.nazev;
    }
    if (kde && !modal.contains(document.activeElement)) (modal.querySelector(kde) || modal.querySelector(".modal-close")).focus();
  }

  function openModal(key, tab, i) {
    if (!K[key]) return;
    if (!modal) buildModal();
    zpetNa = document.activeElement;
    state = { key: key, tab: tab || "foto", i: i || 0 };
    render();
    modal.classList.add("open");
    document.body.style.overflow = "hidden";
    modal.querySelector(".modal-close").focus();
  }
  function closeModal() {
    modal.classList.remove("open");
    modal.querySelector(".modal-stage").innerHTML = "";
    document.body.style.overflow = "";
    if (zpetNa && zpetNa.focus) zpetNa.focus();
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
    if (!k || box.children.length) return; // stránka karavanu má náhledy přímo v HTML (kvůli vyhledávačům)
    k.fotky.slice(0, +box.dataset.pocet || k.fotky.length).forEach(function (f, i) {
      var btn = document.createElement("button"), img = document.createElement("img");
      btn.type = "button";
      img.src = "/images/thumb/" + f + ".webp";
      img.alt = P("Zvětšit fotku: {popis}", { popis: P(k.popisky[i] || k.nazev) });
      img.loading = "lazy"; img.width = 160; img.height = 120;
      btn.addEventListener("click", function () { openModal(box.dataset.key, "foto", i); });
      btn.appendChild(img);
      box.appendChild(btn);
    });
  });

  // Zpráva z kontaktu: odešle ji server (api/zprava.js), při výpadku se otevře e-mailový program
  var fZprava = document.querySelector("#f-zprava");
  if (fZprava) fZprava.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var msg = fZprava.querySelector(".form-msg"), btn = fZprava.querySelector("button[type=submit]"), d = {};
    ["jmeno", "telefon", "email", "zprava", "web"].forEach(function (n) { d[n] = fZprava.elements[n].value.trim(); });
    d.jazyk = J.jazyk();
    function hlaska(t, ok) { msg.hidden = false; msg.className = "form-msg " + (ok ? "ok" : "err"); msg.textContent = P(t, { telefon: (J.jazyk() === "cs" ? "" : "+420 ") + "602 432 232" }); }
    var chybi = !d.jmeno ? "jmeno" : !/^\S+@\S+\.\S+$/.test(d.email) ? "email" : !d.zprava ? "zprava" : "";
    ["jmeno", "email", "zprava"].forEach(function (n) { if (n === chybi) fZprava.elements[n].setAttribute("aria-invalid", "true"); else fZprava.elements[n].removeAttribute("aria-invalid"); });
    if (chybi) { fZprava.elements[chybi].focus(); return hlaska({ jmeno: "Chybí jméno. Doplňte ho prosím.", email: d.email ? "E-mail není celý. Zkontrolujte prosím, že má tvar jmeno@seznam.cz." : "Chybí e-mail. Doplňte ho prosím, ať vám můžeme odpovědět.", zprava: "Chybí text zprávy. Napište prosím, co potřebujete." }[chybi]); }
    btn.disabled = true; btn.textContent = P("Odesílám…");
    fetch("/api/zprava", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
      .then(function (x) {
        if (x.status === 200 && x.j.ok) { fZprava.reset(); return hlaska("Zpráva odešla, děkujeme. Odpovíme vám na e-mail.", true); }
        if (x.status === 400 || x.status === 429) return hlaska(x.j.chyba);
        throw new Error("server");
      })
      .catch(function () {
        hlaska("Zprávu se nepodařilo odeslat z webu. Otevíráme ji ve vašem e-mailu, nebo zavolejte na {telefon}.");
        location.href = "mailto:" + EMAIL + "?subject=" + encodeURIComponent("Dotaz z webu") + "&body=" + encodeURIComponent(d.zprava + "\n\n" + d.jmeno + "\n" + d.telefon);
      })
      .then(function () { btn.disabled = false; btn.textContent = P("Odeslat zprávu"); });
  });

  // Videoprohlídka u karavanu: vlastní náhled s tlačítkem, přehrávač se načte až po kliknutí
  document.querySelectorAll(".video-start[data-video]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var box = document.createElement("div");
      box.className = "video-box";
      var f = document.createElement("iframe");
      f.src = "https://www.youtube-nocookie.com/embed/" + btn.dataset.video + "?autoplay=1&rel=0&modestbranding=1&playsinline=1";
      f.title = btn.dataset.title || P("Videoprohlídka");
      f.allow = "autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen";
      f.allowFullscreen = true;
      box.appendChild(f);
      btn.replaceWith(box);
    });
  });

  // Příslušenství: dlaždice z ceníku (js/cenik.js), ať ceny sedí s kalkulačkou
  var accGrid = document.querySelector("#acc-grid");
  if (accGrid && window.HeliosCenik) {
    accGrid.innerHTML = window.HeliosCenik.CENIK.prislusenstvi.map(function (p) {
      return '<article class="acc-card"><h2>' + P(p.nazev) + "</h2><p><strong>" + window.HeliosCenik.kc(p.cena) + "</strong> " + P("za den") + "</p>" +
        '<a class="btn btn-light btn-sm" href="' + J.adresa("obsazenost.html") + "?prislusenstvi=" + p.id + '#rezervace" aria-label="' + P("Přidat do rezervace") + ": " + P(p.nazev) + '">' + P("Přidat do rezervace") + '</a></article>';
    }).join("");
  }

  // Rok v patičce
  var year = document.querySelector("#year");
  if (year) year.textContent = new Date().getFullYear();
})();
