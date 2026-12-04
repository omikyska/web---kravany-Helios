# Karavany Helios – web

Statický web (HTML + CSS + JS, bez build kroku) pro půjčovnu a prodej karavanů Karavany Helios.
Nasazuje se automaticky na Vercel při každém pushi na větev `main`.

- `index.html` – úvod
- `pujcovna.html` – půjčování karavanů, ceník, podmínky, příslušenství
- `prodej.html` – prodej a dovoz karavanů
- `stresni-stany.html` – střešní stany
- `kontakt.html` – kontakt, mapa, GDPR
- `css/style.css`, `js/main.js` – společný vzhled a interaktivita

- `js/karavany.js` – fotky, videoprohlídky, půdorysy a ceny karavanů (pro galerii a kalendář)
- `js/obsazenost.js` – **obsazené termíny** karavanů; zapsané termíny se v kalendáři ukážou jako obsazené
- `images/` – upravené fotky karavanů (`images/thumb/` = náhledy), `images/logo.svg` = logo

Fotky karavanů jsou vlastní (převzaté ze starého webu karavanyhelios.cz a upravené). Fotky z Unsplash jsou jen jako pozadí.
