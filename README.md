# Karavany Helios – web

Statický web (HTML + CSS + JS, bez build kroku) pro půjčovnu karavanů Karavany Helios (jen pronájem, prodej a střešní stany už web nenabízí).
Nasazuje se automaticky na Vercel při každém pushi na větev `main`.

- `index.html` – úvod: rychlé hledání termínu, přistavení karavanu, co je v ceně, akční nabídky
- `karavany.html` – naše karavany (fotky, půdorysy, videa)
- `prislusenstvi.html` – příslušenství k zapůjčení
- `cenik.html` – ceník, co je v ceně, podmínky
- `obsazenost.html` – **rezervace**: termín → volné karavany → výběr → cena → odeslání, a přehled obsazenosti všech karavanů. Umí parametry `?od=RRRR-MM-DD&do=RRRR-MM-DD&karavan=knaus`
- `kontakt.html` – kontakt, mapa, GDPR
- `tipy.html` – Kam vyrazit (fotka a motto majitele nahoře, fotku uložit jako `images/majitel.jpg`): vyzkoušené kempy, zimní karavaning, odkazy na stellplatzy
- `css/style.css`, `js/main.js` – společný vzhled a interaktivita

- `js/karavany.js` – fotky, videoprohlídky, půdorysy a ceny karavanů (pro galerii a kalendář)
- `js/cenik.js` – **ceník** (ceny karavanů, příslušenství, příplatky). Používá ho kalkulačka i server, ceny se mění jen tady
- `js/rezervace.js` – rezervace a přehled obsazenosti na stránce `obsazenost.html`
- `js/akce.js` – **akční nabídky** na úvodní stránce. Přidat, upravit nebo smazat akci = upravit seznam v tomto souboru (`platiDo` = po tomto datu akce sama zmizí)
- `js/obsazenost.js` – ručně zapsané obsazené termíny (doplňují rezervace z databáze); formát `["RRRR-MM-DD","RRRR-MM-DD"]`, oba dny včetně
- `images/` – upravené fotky karavanů (`images/thumb/` = náhledy), `images/logo.svg` = logo

Fotky karavanů jsou vlastní (převzaté ze starého webu karavanyhelios.cz a upravené). Fotky z Unsplash jsou jen jako pozadí. Fotky kempů v `images/tipy/` pocházejí z webů jednotlivých kempů (uveden zdroj).

## Zákaznické účty (Supabase)

- `prihlaseni.html` – přihlášení a registrace, `ucet.html` – historie půjčení a hodnocení cest
- `js/ucet.js` – práce s účty a daty, `js/supabase-config.js` – připojení k databázi
- `supabase/schema.sql` – tabulky `profily` a `pujcky` včetně zabezpečení (RLS)

Dokud v `js/supabase-config.js` nejsou vyplněné údaje, účty běží v **ukázkovém režimu** (data jen v prohlížeči).

Připojení:
1. Založit projekt na https://supabase.com
2. SQL Editor → vložit obsah `supabase/schema.sql` → Run
3. Project Settings → API → zkopírovat „Project URL“ a „anon public“ klíč do `js/supabase-config.js`
4. Authentication → URL Configuration → Site URL nastavit na adresu webu na Vercelu

## Rezervace, sdílený kalendář a automatické e-maily

- `api/obsazenost.js` – obsazené dny pro kalendář (bez osobních údajů)
- `api/rezervace.js` – uloží rezervaci, pošle potvrzení zákazníkovi a upozornění majiteli
- `api/cron-emaily.js` – každý den ráno (viz `vercel.json`) pošle připomínku 2 dny před převzetím a den po vrácení prosbu o recenzi
- tabulka `rezervace` v `supabase/schema.sql`; databáze sama nedovolí dvě rezervace stejného karavanu přes sebe

Stavy rezervace (mění se v Supabase → Table Editor → `rezervace` → sloupec `stav`):
- `poptavka` – nová rezervace z webu, termín je v kalendáři zablokovaný
- `potvrzeno` – zaplacená záloha; jen těmto rezervacím chodí automatické e-maily
- `zruseno` – termín se uvolní

Rezervaci po telefonu stačí přidat jako nový řádek v tabulce (stav `potvrzeno`) a objeví se v kalendáři.

Nastavení (jednorázově):
1. V Supabase spustit `supabase/schema.sql` (SQL Editor → Run).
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
   - `PRIPOMENUTI_DNI` – (nepovinné) kolik dní před převzetím poslat připomínku, výchozí 2
4. Deployments → Redeploy, aby se proměnné načetly.

Dokud není nastaveno, kalkulačka funguje a rezervace se odešle e-mailem (otevře se poštovní program).

## SEO

- Každá stránka má titulek a popisek (`<title>`, `meta description`), kanonickou adresu na `https://www.karavanyhelios.cz/…` a náhled pro sdílení (Open Graph).
- `index.html` a `kontakt.html` obsahují strukturovaná data o firmě (schema.org `LocalBusiness`).
- `sitemap.xml` – mapa webu pro vyhledávače; při přidání nové stránky ji sem dopsat a změnit `lastmod`.
- `robots.txt` – vyhledávače nechodí do `/api/`; `prihlaseni.html` a `ucet.html` mají `noindex`.
- Ve Vercelu nastavit `www.karavanyhelios.cz` jako hlavní doménu (Settings → Domains), `karavanyhelios.cz` na ni přesměrovat.
- Po přepnutí domény: Google Search Console a Seznam Webmaster → přidat web a odeslat `https://www.karavanyhelios.cz/sitemap.xml`.

## Vlastní administrace (plán)

Zatím se rezervace spravují v Supabase (Table Editor), akce v `js/akce.js` a texty přímo v HTML.
Další fáze: stránka `admin.html` s přihlášením (Supabase), kde půjde potvrdit nebo zrušit rezervaci, přidat akci a napsat článek bez zásahu do kódu.
