// Platba zálohy (platba.html?kod=…). Odkaz s tajným kódem dostane zákazník e-mailem po potvrzení rezervace.
(function () {
  var box = document.querySelector("#platba"), q = new URLSearchParams(location.search), kod = q.get("kod") || "", zpet = q.get("zpet");
  var kc = window.HeliosCenik.kc, pokusu = 0;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function cz(iso) { var p = iso.split("-").map(Number); return p[2] + ". " + p[1] + ". " + p[0]; }
  function zprava(nadpis, text, odkaz) {
    box.innerHTML = "<h1>" + nadpis + "</h1><p>" + text + "</p>" + (odkaz ? '<a class="btn btn-primary" href="obsazenost.html">Vybrat jiný termín</a>' : "");
  }

  function kresli(d) {
    var co = "<strong>" + esc(d.karavan) + "</strong>, " + cz(d.od) + " až " + cz(d.do);
    if (d.stav === "potvrzeno") return zprava("Zaplaceno, termín je váš", "Zálohu " + kc(d.castka) + " jsme přijali. " + co + ". Potvrzení jsme vám poslali e-mailem. Těšíme se na vás.");
    if (d.stav === "zruseno") return zprava("Rezervace je zrušená", co + ". " + (d.nezaplaceno ? "Záloha nepřišla včas, proto jsme termín uvolnili. " : "") + "Pokud jste už platili, zavolejte nám prosím na 602 432 232.", true);
    if (d.stav !== "ceka_zaloha") return zprava("Rezervaci ještě potvrzujeme", co + ". Údaje k záloze vám pošleme e-mailem do 24 hodin. Zatím prosím nic neplaťte.");
    box.innerHTML = "<h1>Záloha na karavan</h1>" +
      '<p class="pl-kdy">' + co + "</p>" +
      (zpet ? '<p class="b-alert">Platba kartou zatím není dokončená. Pokud jste právě zaplatili, chvíli počkejte, stránka se sama obnoví.</p>' : "") +
      '<div class="pl-castka"><strong>' + kc(d.castka) + "</strong><span>zaplaťte prosím do<b>" + cz(d.lhuta) + "</b></span></div>" +
      (d.karta ? '<button type="button" class="btn btn-brown" id="pl-karta">Zaplatit kartou online</button><p class="b-alert" id="pl-chyba" hidden></p>' : "") +
      (d.karta && d.ucet ? '<div class="pl-nebo">nebo převodem</div>' : "") +
      (d.ucet ? '<div class="pl-okamzite"><strong>Plaťte prosím okamžitou platbou</strong>Peníze dorazí hned, i o víkendu a ve svátek. Běžný převod může jít i několik dní, a když nepřijde včas, o rezervaci přijdete.</div><div class="pl-prevod"><img src="/api/platba?qr=' + encodeURIComponent(kod) + '" alt="QR platba, naskenujte v bankovní aplikaci" width="170" height="170">' +
        "<dl><dt>Číslo účtu</dt><dd>" + esc(d.ucet.cislo) + "</dd><dt>Částka</dt><dd>" + kc(d.castka) + "</dd><dt>Variabilní symbol</dt><dd>" + esc(d.vs) + "</dd></dl></div>" : "") +
      '<p class="pl-pozn">Jakmile platba dorazí, pošleme vám potvrzení e-mailem. Bez zaplacení do ' + cz(d.lhuta) + " se rezervace zruší a termín se uvolní.</p>";
    var b = document.querySelector("#pl-karta");
    if (b) b.addEventListener("click", function () { kartou(b); });
    if (zpet && pokusu++ < 10) setTimeout(nacti, 4000);
  }

  function kartou(b) {
    var ch = document.querySelector("#pl-chyba");
    b.disabled = true; b.textContent = "Otevírám platební bránu…"; ch.hidden = true;
    fetch("/api/platba", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kod: kod }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.zaplaceno) return nacti();
        if (!j.url) throw new Error(j.chyba);
        location.href = j.url;
      })
      .catch(function (e) { b.disabled = false; b.textContent = "Zaplatit kartou online"; ch.hidden = false; ch.textContent = (e && e.message) || "Bránu se nepodařilo otevřít. Zkuste to znovu, nebo zaplaťte převodem."; });
  }

  function nacti() {
    fetch("/api/platba?kod=" + encodeURIComponent(kod) + (zpet ? "&zpet=1" : ""))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) { if (x.ok) kresli(x.j); else zprava("Platbu nejde zobrazit", esc(x.j.chyba)); })
      .catch(function () { zprava("Platbu nejde zobrazit", "Zkuste to prosím za chvíli, nebo zavolejte na 602 432 232."); });
  }
  nacti();
})();
