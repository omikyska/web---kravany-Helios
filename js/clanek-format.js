// Převod textu článku na HTML. Používá ho server (stránka článku) i administrace (náhled).
// Jednoduchá pravidla, aby se dalo psát bez programování:
//   prázdný řádek        = nový odstavec
//   ## Nadpis            = mezititulek
//   - položka            = odrážka
//   **tučně**            = tučné písmo
//   [text](adresa)       = odkaz
//   ![popis](adresa)     = fotka na samostatném řádku
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.HeliosClanek = factory();
})(typeof self !== "undefined" ? self : this, function () {
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function bezpecnaAdresa(u) {
    u = String(u || "").trim();
    return /^(https?:\/\/|\/|[a-z0-9-]+\.html|#|tel:|mailto:|images\/)/i.test(u) && !/^javascript:/i.test(u) ? u : "#";
  }
  function radek(t) {
    var s = esc(t);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, text, url) {
      var a = bezpecnaAdresa(url.replace(/&amp;/g, "&"));
      var ven = /^https?:\/\//i.test(a) && !/karavanyhelios\.cz/i.test(a);
      return '<a href="' + esc(a) + '"' + (ven ? ' target="_blank" rel="noopener"' : "") + ">" + text + "</a>";
    });
    return s;
  }
  function naHtml(text) {
    var out = [], odst = [], seznam = [];
    function flush() {
      if (odst.length) out.push("<p>" + odst.map(radek).join("<br>") + "</p>");
      if (seznam.length) out.push("<ul>" + seznam.map(function (x) { return "<li>" + radek(x) + "</li>"; }).join("") + "</ul>");
      odst = []; seznam = [];
    }
    String(text || "").replace(/\r/g, "").split("\n").forEach(function (l) {
      var t = l.trim(), foto = t.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
      if (!t) return flush();
      if (foto) {
        flush();
        out.push('<figure><img src="' + esc(bezpecnaAdresa(foto[2])) + '" alt="' + esc(foto[1]) + '" loading="lazy">' + (foto[1] ? "<figcaption>" + esc(foto[1]) + "</figcaption>" : "") + "</figure>");
      } else if (/^#{2,3}\s/.test(t)) {
        flush(); out.push("<h2>" + radek(t.replace(/^#{2,3}\s+/, "")) + "</h2>");
      } else if (/^[-•*]\s+/.test(t)) {
        if (odst.length) { var s = seznam; seznam = []; flush(); seznam = s; }
        seznam.push(t.replace(/^[-•*]\s+/, ""));
      } else {
        if (seznam.length) flush();
        odst.push(t);
      }
    });
    flush();
    return out.join("\n");
  }
  // z nadpisu udělá adresu: „Zimní kempy na Šumavě“ → zimni-kempy-na-sumave
  function slug(t) {
    return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  }
  return { naHtml: naHtml, slug: slug, esc: esc };
});
