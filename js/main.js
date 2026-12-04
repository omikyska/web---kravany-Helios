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
      if (select) select.value = btn.dataset.caravan;
    });
  });

  // Formuláře – web je statický, zpráva se otevře v e-mailovém programu
  document.querySelectorAll("form[data-mail]").forEach(function (form) {
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var data = new FormData(form);
      var lines = [];
      data.forEach(function (value, key) { if (value) lines.push(key + ": " + value); });
      var subject = form.dataset.mail;
      location.href = "mailto:" + EMAIL + "?subject=" + encodeURIComponent(subject) +
        "&body=" + encodeURIComponent(lines.join("\n"));
    });
  });

  // Rok v patičce
  var year = document.querySelector("#year");
  if (year) year.textContent = new Date().getFullYear();
})();
