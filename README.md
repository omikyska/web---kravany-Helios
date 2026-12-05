# Karavany Helios – web

Statický web (HTML + CSS + JS, bez build kroku) pro půjčovnu a prodej karavanů Karavany Helios.
Nasazuje se automaticky na Vercel při každém pushi na větev `main`.

- `index.html` – úvod
- `pujcovna.html` – půjčování karavanů, ceník, podmínky, příslušenství
- `prodej.html` – prodej a dovoz karavanů
- `stresni-stany.html` – střešní stany
- `kontakt.html` – kontakt, mapa, GDPR
- `tipy.html` – tipy na cesty: vyzkoušené kempy, zimní karavaning, odkazy na stellplatzy
- `css/style.css`, `js/main.js` – společný vzhled a interaktivita

- `js/karavany.js` – fotky, videoprohlídky, půdorysy a ceny karavanů (pro galerii a kalendář)
- `js/obsazenost.js` – **obsazené termíny** karavanů; zapsané termíny se v kalendáři ukážou jako obsazené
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
