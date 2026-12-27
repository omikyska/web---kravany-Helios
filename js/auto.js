// Naše karavany: utáhne ho moje auto a stačí řidičák skupiny B?
// Podle hmotností z technického průkazu (F.2 = auto, O.1 = brzděný přívěs) a karavanu (js/karavany.js).
(function () {
  var auto = document.querySelector("#a-hmotnost"), prives = document.querySelector("#a-prives"), out = document.querySelector("#a-vysledek");
  if (!auto || !window.KARAVANY) return;
  var kg = function (n) { return n.toLocaleString("cs-CZ") + " kg"; };
  function posud(k) {
    var a = +auto.value, p = +prives.value;
    if (prives.value !== "" && p < k.hmotnost) return ["ne", "auto ho neutáhne"];
    if (!a || prives.value === "") return ["", ""];
    var souprava = a + k.hmotnost;
    if (souprava <= 3500) return ["ano", "ano, stačí skupina B"];
    if (souprava <= 4250) return ["mozna", "ano, s rozšířením B96"];
    return ["mozna", "jen se skupinou BE"];
  }
  function kresli() {
    out.innerHTML = Object.keys(window.KARAVANY).map(function (id) {
      var k = window.KARAVANY[id], v = posud(k);
      return "<li><div><strong>" + k.nazev + "</strong>" + kg(k.hmotnost) + '</div><span class="' + v[0] + '">' + v[1] + "</span></li>";
    }).join("");
  }
  auto.addEventListener("input", kresli); prives.addEventListener("input", kresli);
  kresli();
})();
