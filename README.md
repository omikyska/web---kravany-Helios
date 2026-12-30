# Karavany Helios – web

Statický web (HTML + CSS + JS, bez build kroku) pro půjčovnu karavanů Karavany Helios (jen pronájem, prodej a střešní stany už web nenabízí).
Nasazuje se automaticky na Vercel při každém pushi na větev `main`.

- `index.html` – úvod: kalendář s výběrem termínu, karavany, jak půjčení probíhá, co je v ceně, přistavení, recenze, akční nabídky
- `karavany.html` – naše karavany (fotky, půdorysy, videa)
- `karavany/<nazev>/index.html` – samostatná stránka každého karavanu (např. `/karavany/knaus-sport-500/`), kvůli vyhledávání na konkrétní model. Při změně ceny nebo popisu upravit i tuto stránku
- `prislusenstvi.html` – příslušenství k zapůjčení (dlaždice s cenami se neupravují ručně, vyrábí je `node nastroje/preloz.js` z `js/cenik.js`)
- `karavan-lipno-cesky-krumlov.html` – přivezení karavanu na Lipno a do Českého Krumlova (ceny cest, příklad na týden, kempy), kvůli vyhledávání. Není v horním menu, vede na ni úvod, Kam vyrazit a patička. Při změně ceníku upravit i tuto stránku, hlídá to `test/seo.test.js`
- `cenik.html` – ceník, co je v ceně, zálohy a storno ve zkratce, časté otázky
- `podminky.html` – **obchodní podmínky**. Musí sedět s ceníkem (`js/cenik.js`), stornem a platbou (záloha převodem, doplatek hotově při převzetí, kauce 10 000 Kč, škoda se hradí z kauce); při změně ceny zálohy, lhůty nebo storna upravit i tuto stránku a datum dole
- `obsazenost.html` – **rezervace**: termín → volné karavany → výběr → cena → odeslání, a přehled obsazenosti všech karavanů. Termín se vybírá jen v kalendáři (první klik převzetí, druhý vrácení). Umí parametry `?od=RRRR-MM-DD&do=RRRR-MM-DD&karavan=knaus&prislusenstvi=stolek`
- `platba.html` – platba zálohy; odkaz s tajným kódem dostane zákazník v e-mailu (stránka není v menu ani ve vyhledávačích)
- `kontakt.html` – kontakt, formulář (posílá ho `api/zprava.js` majiteli na e-mail, nikam se neukládá), mapa, GDPR
- `tipy.html` – Kam vyrazit (motto majitele s fotkou z cest nahoře, galerie „Takhle jezdíme my“ s fotkami majitele ze starého webu v `images/tipy/z-cest-*.jpg`): vyzkoušené kempy, zimní karavaning, odkazy na stellplatzy
- `css/style.css`, `js/main.js` – společný vzhled a interaktivita (písmo Overpass; barvy jsou nahoře v `:root`)
- hlavička a patička jsou v každé stránce zvlášť, změnu je potřeba udělat ve všech

- `js/karavany.js` – fotky, videoprohlídky, půdorysy a ceny karavanů (pro galerii a kalendář)
- `js/cenik.js` – **ceník** (ceny karavanů, příslušenství, příplatky). Používá ho kalkulačka i server, ceny se mění jen tady. Po změně ceny příslušenství spustit `node nastroje/preloz.js`, seznam na stránce Příslušenství a v `llms.txt` se z ceníku vyrábí
- `js/kalendar.js` – kalendář pro výběr termínu, společný pro úvod a rezervaci; `js/uvod.js` ho zapíná na úvodu
- `js/rezervace.js` – rezervace a přehled obsazenosti na stránce `obsazenost.html`
- `js/pristaveni.js` – přistavení karavanu: zákazník napíše, kam jede, a spočítá se vzdálenost po silnici z letiště Planá u Č. Budějovic (48.950555, 14.447668) a cena (mapa OpenStreetMap, hledání Nominatim, trasa OSRM, bez klíčů). Na úvodní stránce i v rezervaci; místo se připíše do poznámky rezervace. Počítá se vzdálenost jedním směrem × `zaKm` z ceníku
- `js/akce.js` – **akční nabídky** na úvodní stránce. Přidat, upravit nebo smazat akci = upravit seznam v tomto souboru (`platiDo` = po tomto datu akce sama zmizí)
- `js/obsazenost.js` – ručně zapsané obsazené termíny (doplňují rezervace z databáze); formát `["RRRR-MM-DD","RRRR-MM-DD"]`, oba dny včetně
- `images/` – upravené fotky karavanů (`images/thumb/` = náhledy), `images/logo.svg` = logo

Fotky karavanů jsou vlastní (převzaté ze starého webu karavanyhelios.cz a upravené); větší verze pro úvod jsou v `images/web/`. Fotky kempů v `images/tipy/` pocházejí z webů jednotlivých kempů (uveden zdroj).


## Rezervace, sdílený kalendář a automatické e-maily

- `api/obsazenost.js` – obsazené dny a dny čekající na zálohu pro kalendář (bez osobních údajů)
- `api/rezervace.js` – uloží rezervaci, pošle zákazníkovi „počítáme s vámi“ a upozornění majiteli (z jedné adresy nejvýš 6 rezervací za 10 minut)
- `api/platba.js`, `api/kontrola.js`, `api/_platby.js` – zálohy: platební údaje, QR kód, karta, párování plateb, rušení nezaplacených (viz **Platby**)
- `api/cron-emaily.js` – každý den ráno (viz `vercel.json`) pošle zákazníkovi i majiteli připomínku 3 dny před převzetím a 3 dny po vrácení prosbu o recenzi
- tabulka `rezervace` v `supabase/schema.sql`; databáze sama nedovolí dvě rezervace stejného karavanu přes sebe

Stavy rezervace (mění se v administraci, viz níže):
- `poptavka` – nová rezervace z webu. V kalendáři **není vidět** a termín neblokuje, vidí ji jen administrace
- `ceka_zaloha` – majitel ji potvrdil, zákazníkovi odešly údaje k záloze. Termín je zablokovaný a v kalendáři má označení „čeká na zálohu“
- `potvrzeno` – záloha je zaplacená; jen těmto rezervacím chodí připomínka a e-mail po pobytu
- `blokace` – termín zablokovaný bez zákazníka (servis, vlastní dovolená)
- `zruseno` – termín se uvolní

Nastavení (jednorázově):
1. Založit projekt na https://supabase.com a v něm spustit `supabase/schema.sql` (SQL Editor → Run).
2. Založit účet na https://resend.com, ověřit doménu karavanyhelios.cz (Domains → Add domain, DNS záznamy zadat u správce domény) a vytvořit API klíč.
3. Ve Vercelu: Project → Settings → Environment Variables přidat:
   - `SUPABASE_URL` – Supabase → Project Settings → API → Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` – tamtéž, klíč „service_role“ (tajný, nikam jinam ho nedávat)
   - `RESEND_API_KEY` – klíč z Resend
   - `MAIL_FROM` – např. `Karavany Helios <rezervace@karavanyhelios.cz>`
   - `MAIL_MAJITEL` – kam chodí upozornění na nové rezervace (výchozí karavanyhelios@seznam.cz)
   - `WEB_URL` – např. `https://www.karavanyhelios.cz`
   - `CRON_SECRET` – libovolné dlouhé náhodné heslo
   - `GOOGLE_RECENZE_URL` – (nepovinné) odkaz „napsat recenzi“ z Firemního profilu Google; v e-mailu po pobytu se pak ukáže tlačítko
   - `PRIPOMENUTI_DNI` – (nepovinné) kolik dní před převzetím poslat připomínku, výchozí 3
   - `SPRAVCI_KARAVANU` – (nepovinné) kdo spravuje rezervace jen jednoho karavanu, zapisuje se `e-mail:karavan`, víc lidí oddělit čárkou. Karavany: `burstner`, `ctrend`, `knaus`, `camper`, `eriba`. Účet s heslem se zakládá v Supabase → Authentication → Users. Rezervace, které tento člověk zapíše, mají v kalendáři majitele žluté „e“ (sloupec `od_externisty`)
   - `RECENZE_PO_DNECH` – (nepovinné) kolik dní po vrácení poslat prosbu o recenzi, výchozí 3
4. Deployments → Redeploy, aby se proměnné načetly.

Dokud není nastaveno, kalkulačka funguje a rezervace se odešle e-mailem (otevře se poštovní program).

## Platby

Záloha je 3 000 Kč, u pronájmu nad 10 000 Kč 4 000 Kč (nikdy víc než celá cena). Mění se v `js/cenik.js` ve funkci `zaloha`. Na zaplacení jsou 3 dny od potvrzení, nejpozději den před převzetím. E-mail i stránka platby žádají o okamžitou platbu a QR kód ji má předvolenou (`PT:IP`).

Každá rezervace má vlastní variabilní symbol (77000000 + číslo rezervace). Podle něj a částky web pozná, kdo zaplatil:
- **Převod na účet:** web čte příchozí platby z Fio banky přes její API, nebo z e-mailů České spořitelny (viz níže). U jiné banky se převod označí ručně v administraci tlačítkem **Záloha zaplacena**.
- **Pozdní a dvojí platby:** web hlídá symboly rok od potvrzení, i u zrušených a zaplacených rezervací. Majitel dostane e-mail, když přijde platba ke zrušené rezervaci nebo víc, než je záloha.
- **E-mail při zrušení:** okno pro zrušení předvyplní text podle důvodu (osobní důvody, servis, přání zákazníka) a stavu zálohy. Majitel ho může upravit nebo poslání vypnout; odejde hned po potvrzení.
- **Vrácení zálohy:** web peníze neposílá. U zrušené rezervace se zálohou ukáže „Vrátit zálohu“ s částkou; po odeslání peněz z banky se klikne na **Záloha vrácena**. Vrácené platby (`platby.stav = vracena`) se už nepočítají, takže obnovená rezervace čeká na novou zálohu.
- **Karta:** brána Comgate pošle webu zprávu a ten si zaplacení u brány ještě ověří.

Kontrola běží každých 10 minut (úloha `kontrola-plateb` v databázi volá `/api/kontrola`). Nezaplacená rezervace se zruší **ráno po termínu splatnosti** (od 10 hodin), aby stihly dorazit platby odeslané poslední večer. Web nikdy neruší, když platby nejde ověřit (nenastavená nebo nedostupná banka či brána), když dorazila jen část peněz nebo když už je den převzetí. Majiteli místo toho přijde e-mail.

Nastavení ve Vercelu (Settings → Environment Variables, prostředí Production, potom Redeploy). Stačí účet, nebo Comgate; bez obojího nejde rezervaci potvrdit:
- `BANKA_UCET` – číslo účtu, např. `123456789/2010`, nebo IBAN. Překlep web pozná podle kontrolních číslic
- `FIO_TOKEN` – jen pro účet u Fio: internetbanking → Nastavení → API → přidat token s oprávněním **jen sledovat účet**. Token má omezenou platnost, před koncem je potřeba vytvořit nový
- `BANKA_EMAIL` – jen pro účet u České spořitelny: adresa u Resendu, na kterou se přeposílají e-maily o příchozích platbách
- `RESEND_CTENI` – jen když klíč `RESEND_API_KEY` umí pouze odesílat: druhý klíč z Resendu s oprávněním **Full access**
- `COMGATE_ID`, `COMGATE_SECRET` – z portálu Comgate (Integrace → Nastavení obchodů). V propojení obchodu povolit přístup ze všech IP adres a jako adresu pro předání výsledku platby zadat `https://www.karavanyhelios.cz/api/platba?comgate=1`
- `COMGATE_TEST` – `1` = zkušební platby bez peněz. Pro ostrý provoz smazat

### Párování z e-mailů České spořitelny

Cesta zprávy: spořitelna → e-mail na Seznamu → kopie na adresu u Resendu → web si ji při kontrole plateb vyzvedne (`api/_banka_email.js`). Ukládá se jen částka, variabilní symbol a výsledek ověření. Celá zpráva zůstává v Resendu podle jeho doby uchování.

1. **Resend:** v Inboxes je schránka „Platby z banky“ (`banka@karavanyhelios.cz`, založená s přeposíláním, bez změny DNS). Její **Receiving address** na `….resend.app` patří do `BANKA_EMAIL` a do pravidla na Seznamu. Na `banka@karavanyhelios.cz` se přímo psát nedá.
2. **George** (na počítači): ikona profilu → Informační zprávy → Příchozí platby → Aktivovat, vybrat účet a e-mail.
3. **Seznam** (na počítači): ozubené kolečko → Pravidla → Vytvořit nové pravidlo. Podmínky: **Od** obsahuje `ceskasporitelna@csas.cz`, **Zpráva** obsahuje `7700`. Akce: **Pošli kopii** na `BANKA_EMAIL`. Druhá podmínka zařídí, že ven odejdou jen platby za rezervace. Druhé pravidlo pod ním: **Od** obsahuje `ceskasporitelna@csas.cz` a **Předmět** obsahuje `Přišla platba`, akce přesunout do složky Banka.
4. **Zkouška:** poslat si 1 Kč s variabilním symbolem `77000999`. Administrace do 10 minut ukáže, co web z e-mailu přečetl.

Párování je zapnuté od 25. 12. 2026, ověřené na skutečném přeposlaném e-mailu. Kdyby spořitelna změnila podobu e-mailů, stačí v `api/_banka_email.js` přepnout `VZOR_OVEREN` na `false`: web pak sám nic nepotvrdí ani nezruší, jen napíše majiteli, že záloha nejspíš přišla.

Za zaplacenou se bere jen zpráva z domény `csas.cz` s platným ověřením odesílatele (DKIM nebo DMARC, počítá ho Resend), která je o platbě na účet z `BANKA_UCET` a má jasnou částku a symbol. Čte se podle popisků v části Informace o transakci; zpráva pro příjemce se bere jako nedůvěryhodná, píše ji plátce. Nezaplacená rezervace se zruší ráno po lhůtě (od 10:00), na víkendy a svátky se nečeká. Majitel o tom dostane e-mail; protože se e-mail z banky může ztratit, je v něm i postup, jak ji obnovit. Když je převzetí už další den, web rezervaci neruší a jen majitele upozorní.

Testy: `npm install` a `node --test test/platby.test.js test/seo.test.js`. Nic neposílají ani se nepřipojují k databázi.

## SEO

- Každá stránka má titulek a popisek (`<title>`, `meta description`), kanonickou adresu na `https://www.karavanyhelios.cz/…` a náhled pro sdílení (Open Graph).
- Strukturovaná data (schema.org) má každá stránka: `index.html` a `kontakt.html` firmu, stránky karavanů cenu, rozměry a fotky, `cenik.html` časté otázky, články autora a datum. **Když změníte cenu, otázku nebo fotky, změňte je i v těchto datech** (`<script type="application/ld+json">` v hlavičce). Jestli to sedí, pozná `node --test test/seo.test.js`.
- Každý karavan má vlastní stránku ve složce `karavany/`. Náhledy fotek jsou v ní napsané přímo v HTML, aby je viděl i Seznam.
- `404.html` – stránka pro adresy, které neexistují.
- `/llms.txt` – stručný popis půjčovny a ceny pro AI asistenty. Neupravuje se ručně, vyrábí ho `nastroje/soubory.js`.
- `/.well-known/security.txt` – kam nahlásit bezpečnostní chybu. Jednou za rok posunout datum `Expires` (test na to upozorní 14 dní předem).
- `fonts/` – písmo Overpass (licence OFL), načítá se od nás, ne od Googlu.
- `/sitemap.xml` – mapa webu pro vyhledávače; tvoří ji `api/sitemap.js` (pevné stránky + publikované články). Při přidání nové stránky ji dopsat do seznamu `STRANKY` v tomto souboru i v `nastroje/preloz.js`.
- `robots.txt` – vyhledávače nechodí do `/api/` a do administrace.
- Zkušební adresa `webkravanyhelios.vercel.app` přesměruje každou stránku na `www.karavanyhelios.cz` (vercel.json). Jen `/api/` na ní funguje dál, kdyby ji měla zadanou platební brána. Posílá hlavičku `X-Robots-Tag: noindex` (vercel.json), aby ji Google neindexoval jako kopii webu. Na `www.karavanyhelios.cz` se to netýká.
- Ve Vercelu nastavit `www.karavanyhelios.cz` jako hlavní doménu (Settings → Domains), `karavanyhelios.cz` na ni přesměrovat.
- Po přepnutí domény: v Google Search Console odeslat `https://www.karavanyhelios.cz/sitemap.xml`. Seznam si mapu webu najde sám v `robots.txt`.

## Angličtina a němčina

- Anglické a německé stránky jsou ve složkách `en/` a `de/`. **Ručně se neupravují**, vyrábí je příkaz `node nastroje/preloz.js` z českých stránek.
- Po každé změně textu, `css/` nebo `js/`: spustit `node nastroje/preloz.js`. Obnoví i verze souborů (`?v=…`) ve všech stránkách a `llms.txt`. Bez toho by lidem zůstal v prohlížeči starý soubor, ukládá se na rok. Když některá věta nemá překlad, příkaz ji vypíše a nic neuloží. Překlad se doplní do `nastroje/preklady-stranky.js` (texty stránek) nebo `nastroje/preklady-skripty.js` (kalendář, rezervace, e-maily). Že je všechno přeložené, hlídá i `node --test test/seo.test.js`.
- Ceny v překladech jsou jako `{k1}`, `{k2}` a berou se z české stránky, při zdražení se tedy překlad nemění.
- E-maily zákazníkovi chodí v jazyce, ve kterém si rezervoval (sloupec `jazyk` v tabulce `rezervace`).
- Články z administrace jsou jen česky. Akční nabídka se v angličtině a němčině ukáže, jen když má překlad v `nastroje/preklady-skripty.js`; recenze bez překladu zůstane česky. Kempy z administrace mají pole pro všechny tři jazyky.
- Závazné jsou české obchodní podmínky, překlad na to upozorňuje.

## Vzhled: na co dát pozor při úpravách

- Obsah se drží společných hran: šířka 1200 px, mezera mezi sloupci `--mezera`, půlky a čtvrtiny začínají na stejné čáře. Trojice používají `--tretina`.
- Šedé odstíny jsou jen proměnné na začátku `css/style.css`, žádné další nepřidávejte.
- Nic se neposouvá do strany. Na telefonu se přehledy obsazenosti kreslí po půl měsíci a tabulky v administraci se skládají pod sebe.
- Co dokresluje skript, má v CSS vyhrazenou výšku (blok „místo pro to, co dokreslí skript“), aby stránka neposkočila.
- Náhledy pro sdílení jsou v `images/nahled/` (1200 × 630), každá stránka na jeden odkazuje v `og:image`.

## Administrace

Adresa: `https://www.karavanyhelios.cz/admin.html` (odkaz „Administrace“ je dole v patičce každé stránky).
Pustí jen účty, jejichž e-mail je v proměnné `ADMIN_EMAILY`. Ostatním se ukáže jen přihlašovací formulář.

Co v ní jde dělat:
- **Rezervace** – vždy se otevře na záložce **Čekají na potvrzení**, vedle jsou Čekají na zálohu, Nadcházející a Historie (proběhlé, zrušené, všechny). Jde potvrdit (zákazníkovi odejde e-mail s údaji k záloze), označit zálohu jako zaplacenou, zrušit, upravit, přidat rezervaci z telefonu, zablokovat termín (servis). Méně časté kroky jsou pod třemi tečkami. Vše se hned propíše do kalendáře na webu.
- **Kalendář** – pohled **Měsíc** (na telefonu výchozí: přejetím prstu se mění měsíc, klepnutí na den ukáže, který karavan je volný, podržení a tažení založí rezervaci) a **Po karavanech** (na počítači výchozí). Zvolený pohled si prohlížeč pamatuje. Na telefonu se vybírá vpravo nahoře, jsou tam i karavany a význam barev.
- **Zákazníci** – jedna tabulka, každý člověk v ní je jednou. Noví se zapíšou sami, jakmile jejich rezervaci potvrdíte (zrušená se nepočítá), a administrace hned řekne, jestli už u vás byli, staří se nahrají v nabídce pod třemi tečkami → **Nahrát staré zákazníky** (CSV z Webnode: Data z formulářů → Více → Export dat, nebo řádky zkopírované z Excelu) a ukládají se do tabulky `stari_zakaznici`. Za stejného člověka se bere stejný e-mail, nebo stejný telefon a podobné jméno (`api/_zakaznici.js`). Jde hledat, filtrovat podle roku, kopírovat e-maily a stáhnout Excel.
- **Napsat všem e-mail** (Zákazníci) – třeba PF. Vyplníte předmět, text a přílohu (obrázek nebo PDF do 3 MB), pošlete si zkoušku a pak rozešlete všem. Každý dostane vlastní e-mail, posílají se 3 každých 10 minut od 8 do 20 hodin, nejvýš 80 denně (Resend zdarma pošle 100 denně a zbytek je pro rezervace; s placeným tarifem jde zvednout proměnnou `ROZESILKA_DENNE`). Jde pozastavit i zrušit. Nefunkční adresy se příště vynechají samy a při větším počtu vrácených se rozesílka sama zastaví. Kdo odpoví „Neposílat“, u toho klikněte v tabulce na **Neposílat hromadné**. Kód je v `api/_rozesilka.js`, spouští ho `/api/kontrola`, data jsou v tabulkách `rozesilky`, `rozesilky_maily` a `neposilat`.
- **Akce** – akční nabídky na úvodní stránce: přidat, upravit, skrýt, smazat, nastavit „platí do“.
- **Kempy** (záložka Články a kempy) – najít kemp podle názvu, web předvyplní popis a fotky z webu kempu. Popis jde upravit, fotky mazat a přidávat, po zveřejnění je kemp na stránce Kam vyrazit.
- **Články** – napsat článek s fotkami, náhled vedle, uložit jako koncept nebo publikovat. Publikovaný článek je na stránce Kam vyrazit a na vlastní adrese `/clanky/<adresa>`, kterou najde i Google (je i v mapě webu).

Na telefonu má administrace dole lištu (Rezervace, Kalendář, Zákazníci, Více), ostatní sekce jsou pod **Více**. Jde ji přidat na plochu (`admin.webmanifest`): Android nabídka prohlížeče → Přidat na plochu, iPhone Safari → Sdílet → Přidat na plochu.

Soubory: `admin.html`, `js/admin.js`, `css/admin.css`, `api/admin.js` (server, kontroluje přihlášení), `api/verejne.js` (akce a články pro web), `api/clanek.js` + `clanek.html` (stránka článku), `js/clanek-format.js` (formátování textu článku).

### Připojení databáze a administrace (jednorázově)

1. **Supabase** (https://supabase.com, zdarma): New project, region `Central EU (Frankfurt)`, heslo k databázi si uložte.
2. **Tabulky:** v projektu vlevo **SQL Editor → New query**, vložit celý obsah `supabase/schema.sql` → **Run**. Vytvoří tabulky `rezervace`, `platby`, `kontrola`, `akce`, `clanky` a úložiště fotek `fotky`. Skript jde spustit i znovu (např. po aktualizaci webu), nic nesmaže.
3. **Klíče:** **Project Settings → API** (případně **API Keys**). Odtud budete potřebovat:
   - Project URL (např. `https://abcd1234.supabase.co`)
   - klíč `anon` / `publishable` (veřejný)
   - klíč `service_role` / `secret` (tajný, nikomu neposílat)
4. **Přihlašování:** **Authentication → Sign In / Providers**: vypnout **Allow new users to sign up** (cizí lidé si pak nemůžou založit účet). **Authentication → URL Configuration**: Site URL = `https://www.karavanyhelios.cz`, do Redirect URLs přidat `https://www.karavanyhelios.cz/admin.html` (a dokud běží jen adresa na Vercelu, i tu `https://…vercel.app/admin.html`).
5. **Účty administrátorů:** **Authentication → Users → Add user → Create new user**: e-mail a heslo, zaškrtnout **Auto Confirm User**. Tak pro každého, kdo má mít přístup.
6. **Vercel:** Project → **Settings → Environment Variables** přidat (prostředí Production i Preview):
   - `SUPABASE_URL` = Project URL
   - `SUPABASE_ANON_KEY` = klíč anon
   - `SUPABASE_SERVICE_ROLE_KEY` = klíč service_role
   - `ADMIN_EMAILY` = e-maily z kroku 5 oddělené čárkou
   - další proměnné pro e-maily viz výše (`RESEND_API_KEY`, `MAIL_FROM`, …)
7. **Deployments → u posledního nasazení ⋯ → Redeploy**, aby se proměnné načetly.
8. Otevřít `/admin.html` a přihlásit se. Zapomenuté heslo jde obnovit přímo na přihlašovací stránce.

Odebrání přístupu: smazat e-mail z `ADMIN_EMAILY` (a Redeploy), případně smazat uživatele v Supabase → Authentication → Users.

### Přehled a návštěvnost
- Záložka **Přehled**: rezervace, dny pronájmu, tržba a obsazenost, kdy který karavan jezdil, srovnání karavanů. Záložka **Návštěvnost**: jak se web zobrazuje na Googlu, co lidé hledají a návštěvnost webu z vlastního počítadla.
- **Návštěvnost** počítá vlastní počítadlo (`js/main.js` → `/api/navsteva` → tabulka `navstevy`). Nepoužívá cookies ani neukládá IP adresy, takže web nepotřebuje cookie lištu. Návštěvníka pozná jen podle denního anonymního otisku. Návštěvy z prohlížeče, ve kterém se někdo přihlásil do administrace, se nepočítají.
- Počítá se i kliknutí na telefon a e-mail a odeslaná rezervace.
- Volitelně lze ve Vercelu nastavit `NAVSTEVY_SUL` (libovolný dlouhý náhodný text) pro anonymní otisk; jinak se použije část tajného klíče.

### Sdílení článků na Facebook
U publikovaného článku je tlačítko **Sdílet na Facebook**. Otevře okno Facebooku s odkazem na článek, kde se vybere „Sdílet na stránce Karavany Helios“ (nebo do skupiny) a připíše text. Náhled (nadpis, úvod, fotka) se vezme z článku automaticky.

### Recenze
- Záložka **Recenze** v administraci: recenze se vkládají ručně (jméno, hvězdičky, text, odkud je), dají se skrýt, seřadit a smazat. Na úvodní stránce se ukážou v sekci „Spokojení zákazníci“ (`js/recenze.js`).
- Jednorázově je potřeba v Supabase (SQL Editor) spustit část „Recenze na úvodní stránce“ ze `supabase/schema.sql`. Vloží i tři původní recenze ze starého webu.
- Dokud v databázi žádná recenze není, ukazují se recenze napsané přímo v `index.html`.
- Když je ve Vercelu nastavené `GOOGLE_RECENZE_URL`, objeví se pod recenzemi tlačítko na Google a v e-mailu po pobytu tlačítko „Napsat recenzi na Googlu“.

### Seznam Webmaster (záložka Návštěvnost v administraci)
Ukazuje, kolik stránek Seznam zná a ukazuje ve výsledcích, které mají chybu a jak se to vyvíjí. Hledané výrazy ani kliknutí Seznam přes rozhraní nedává; návštěvy ze Seznamu počítá vlastní počítadlo webu.
1. **reporter.seznam.cz/wm** → přihlásit se účtem na Seznamu → přidat web `https://www.karavanyhelios.cz` a ověřit ho podle návodu na stránce.
2. U webu **API → Přístupové klíče** → vygenerovat klíč pro **čtení**.
3. Ve Vercelu proměnná `SEZNAM_WM_KLIC` (Secret) → Redeploy. Data se u nového webu objeví do 24 hodin.

### Google Search Console (záložka Návštěvnost v administraci)
V záložce **Návštěvnost** v administraci (spolu s vlastním počítadlem návštěv): co lidé hledali, kolikrát se web ukázal, kolikrát na něj klikli a kolikátí jsme u konkrétních hledání (seznam výrazů je `SLEDOVANE` v `api/_google.js`). Data jdou z Google Search Console přes servisní účet (jen čtení):
1. **search.google.com/search-console** → Přidat službu → **Doména** `karavanyhelios.cz` → TXT záznam vložit v DNS (Webnode → Správa domén → DNS) → Ověřit.
2. **console.cloud.google.com** → nový projekt → APIs & Services → Library → zapnout **Google Search Console API**.
3. IAM & Admin → **Service Accounts** → Create (role není potřeba) → u účtu Keys → Add key → **JSON** (stáhne se soubor).
4. Ve Vercelu proměnná `GSC_KLIC` = celý obsah staženého JSON souboru. Volitelně `GSC_WEB` (výchozí `sc-domain:karavanyhelios.cz`). Redeploy.
5. V Search Console → Nastavení → **Uživatelé a oprávnění** → přidat e-mail servisního účtu (`…@….iam.gserviceaccount.com`) s oprávněním **Omezené**.

**Náhradní způsob: vlastním Google účtem.** Když Search Console servisní účet odmítne („e-mailová adresa nebyla nalezena“):
1. Google Cloud → **Google Auth Platform** (OAuth consent screen) → Get started: název aplikace, e-mail, Audience **External** → Create. Pak Audience → **Publish app** (In production), jinak token po 7 dnech vyprší.
2. Clients → Create client → typ **Web application** → Authorized redirect URI `https://developers.google.com/oauthplayground` → Create. Zkopírovat Client ID a Client secret.
3. **developers.google.com/oauthplayground** → ozubené kolečko → *Use your own OAuth credentials* → vložit Client ID a secret. Vlevo do pole napsat scope `https://www.googleapis.com/auth/webmasters.readonly` → Authorize APIs → přihlásit se účtem, který je v Search Console vlastníkem → (Upřesnit → Přejít na… ) → Povolit → *Exchange authorization code for tokens* → zkopírovat **Refresh token**.
4. Ve Vercelu `GSC_CLIENT_ID`, `GSC_CLIENT_SECRET`, `GSC_REFRESH_TOKEN` (Secret) → Redeploy. Tento způsob má přednost před `GSC_KLIC`.
