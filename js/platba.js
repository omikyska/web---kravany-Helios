// Platba zálohy (platba.html?kod=…). Odkaz s tajným kódem dostane zákazník e-mailem po potvrzení rezervace.
(function () {
  var box = document.querySelector("#platba"), q = new URLSearchParams(location.search), kod = q.get("kod") || "", zpet = q.get("zpet");
  var kc = window.HeliosCenik.kc, J = window.HeliosJazyk, P = J.P, TEL = (J.jazyk() === "cs" ? "" : "+420 ") + "602 432 232", pokusu = 0;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function cz(iso) { return J.datum(window.HeliosCenik.parse(iso)); }
  function zprava(nadpis, text, odkaz) {
    box.innerHTML = "<h1>" + P(nadpis) + "</h1><p>" + text + "</p>" + (odkaz ? '<a class="btn btn-primary" href="' + J.adresa("obsazenost.html") + '">' + P("Vybrat jiný termín") + "</a>" : "");
  }

  function kresli(d) {
    var co = "<strong>" + esc(d.karavan) + "</strong>, " + P("{od} až {do}", { od: cz(d.od), do: cz(d.do) });
    if (d.stav === "potvrzeno") return zprava("Zaplaceno, termín je váš", P("Zálohu {cena} jsme přijali.", { cena: kc(d.castka) }) + " " + co + ". " + P("Potvrzení jsme vám poslali e-mailem. Těšíme se na vás."));
    if (d.stav === "zruseno") return zprava("Rezervace je zrušená", co + ". " + (d.nezaplaceno ? P("Záloha nepřišla včas, proto jsme termín uvolnili.") + " " : "") + P("Pokud jste už platili, zavolejte nám prosím na {telefon}.", { telefon: TEL }), true);
    if (d.stav !== "ceka_zaloha") return zprava("Rezervaci ještě potvrzujeme", co + ". " + P("Údaje k záloze vám pošleme e-mailem, až rezervaci potvrdíme. Zatím prosím nic neplaťte."));
    box.innerHTML = "<h1>" + P("Záloha na karavan") + "</h1>" +
      '<p class="pl-kdy">' + co + "</p>" +
      (zpet ? '<p class="b-alert">' + P("Platba kartou zatím není dokončená. Pokud jste právě zaplatili, chvíli počkejte, stránka se sama obnoví.") + "</p>" : "") +
      '<div class="pl-castka"><strong>' + kc(d.castka) + "</strong><span>" + P("zaplaťte prosím do") + "<b>" + cz(d.lhuta) + "</b></span></div>" +
      (d.karta ? '<button type="button" class="btn btn-brown" id="pl-karta">' + P("Zaplatit kartou online") + '</button><p class="b-alert" id="pl-chyba" hidden></p>' : "") +
      (d.karta && d.ucet ? '<div class="pl-nebo">' + P("nebo převodem") + "</div>" : "") +
      (d.ucet ? '<div class="pl-okamzite"><strong>' + P("Plaťte prosím okamžitou platbou") + "</strong>" + P("Peníze dorazí hned, i o víkendu a ve svátek. Běžný převod může trvat i několik dní, a když nepřijde včas, o rezervaci přijdete.") + '</div><div class="pl-prevod"><img src="/api/platba?qr=' + encodeURIComponent(kod) + '" alt="' + P("QR platba, naskenujte v bankovní aplikaci") + '" width="170" height="170">' +
        "<dl><dt>" + P("Číslo účtu") + "</dt><dd>" + esc(J.jazyk() !== "cs" && d.ucet.iban ? d.ucet.iban.replace(/(.{4})(?=.)/g, "$1 ") : d.ucet.cislo) + "</dd><dt>" + P("Částka") + "</dt><dd>" + kc(d.castka) + "</dd><dt>" + P("Variabilní symbol") + "</dt><dd>" + esc(d.vs) + "</dd></dl></div>" : "") +
      '<p class="pl-pozn">' + P("Jakmile platba dorazí, pošleme vám potvrzení e-mailem. Bez zaplacení do {datum} se rezervace zruší a termín se uvolní.", { datum: cz(d.lhuta) }) + "</p>";
    var b = document.querySelector("#pl-karta");
    if (b) b.addEventListener("click", function () { kartou(b); });
    if (zpet && pokusu++ < 10) setTimeout(nacti, 4000);
  }

  function kartou(b) {
    var ch = document.querySelector("#pl-chyba");
    b.disabled = true; b.textContent = P("Otevírám platební bránu…"); ch.hidden = true;
    fetch("/api/platba", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kod: kod, jazyk: window.HeliosJazyk.jazyk() }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.zaplaceno) return nacti();
        if (!j.url) throw new Error(j.chyba);
        location.href = j.url;
      })
      .catch(function (e) { b.disabled = false; b.textContent = P("Zaplatit kartou online"); ch.hidden = false; ch.textContent = P((e && e.message) || "Bránu se nepodařilo otevřít. Zkuste to znovu, nebo zaplaťte převodem."); });
  }

  function nacti() {
    fetch("/api/platba?kod=" + encodeURIComponent(kod) + "&jazyk=" + window.HeliosJazyk.jazyk() + (zpet ? "&zpet=1" : ""))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) { if (x.ok) kresli(x.j); else zprava("Platbu nejde zobrazit", esc(P(x.j.chyba))); })
      .catch(function () { zprava("Platbu nejde zobrazit", P("Zkuste to prosím za chvíli, nebo zavolejte na {telefon}.", { telefon: TEL })); });
  }
  nacti();
})();
