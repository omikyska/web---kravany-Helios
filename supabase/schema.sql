-- Karavany Helios – databáze rezervací (Supabase)
-- Spusťte v Supabase: SQL Editor → New query → vložit → Run.

-- ============================================================
-- Rezervace karavanů (sdílený kalendář na webu)
-- Zapisuje a čte je jen server webu (api/*.js) přes klíč service_role,
-- návštěvníci webu vidí jen obsazené dny, žádné osobní údaje.
-- ============================================================
create extension if not exists btree_gist;

create table if not exists public.rezervace (
  id bigint generated always as identity primary key,
  karavan text not null check (karavan in ('burstner', 'ctrend', 'knaus', 'camper', 'eriba')),
  datum_od date not null,             -- den převzetí
  datum_do date not null,             -- den vrácení (ten den už může karavan převzít někdo další)
  stav text not null default 'poptavka',   -- poptavka / ceka_zaloha / potvrzeno / zruseno / blokace (viz níže)
  jmeno text not null,
  telefon text not null,
  email text not null,
  poznamka text,
  prislusenstvi text[] not null default '{}',
  pristaveni_km integer not null default 0,
  vecerni_prevzeti boolean not null default false,
  cena integer,
  zaloha integer,
  mail_start_odeslan timestamptz,     -- připomínka před převzetím
  mail_po_odeslan timestamptz,        -- e-mail den po vrácení
  vytvoreno timestamptz not null default now(),
  check (datum_do > datum_od),
  -- dvě platné rezervace stejného karavanu se nesmí překrývat (nepotvrzené a zrušené se nepočítají)
  constraint rezervace_bez_prekryvu exclude using gist (
    karavan with =,
    daterange(datum_od, datum_do, '[)') with &&
  ) where (stav in ('ceka_zaloha', 'potvrzeno', 'blokace'))
);
create index if not exists rezervace_od_idx on public.rezervace (datum_od);

-- RLS zapnuté a bez pravidel = přes veřejný klíč se k tabulce nikdo nedostane.
-- Server webu používá klíč service_role, který RLS obchází.
alter table public.rezervace enable row level security;

-- Povolené stavy rezervace:
--   poptavka     nová z webu, majitel ji ještě nepotvrdil, termín neblokuje
--   ceka_zaloha  majitel potvrdil, čeká se na zálohu (do data „splatnost“), termín je blokovaný
--   potvrzeno    záloha zaplacená, rezervace platí
--   blokace      termín zablokovaný z administrace (servis, vlastní použití), nechodí na něj žádné e-maily
--   zruseno      termín je volný
-- Dá se spustit znovu, nic se nerozbije.
alter table public.rezervace drop constraint if exists rezervace_stav_check;
alter table public.rezervace add constraint rezervace_stav_check
  check (stav in ('poptavka', 'ceka_zaloha', 'potvrzeno', 'zruseno', 'blokace'));

-- ============================================================
-- Zálohy a platby
-- ============================================================
alter table public.rezervace
  add column if not exists kod uuid not null default gen_random_uuid(),  -- tajný kód v odkazu na platbu
  add column if not exists potvrzeno_v timestamptz,                      -- kdy majitel rezervaci potvrdil
  add column if not exists splatnost date,                               -- do kdy zaplatit zálohu
  add column if not exists zaplaceno_v timestamptz,
  add column if not exists zaplaceno_jak text,                           -- banka / karta / rucne
  add column if not exists mail_po_lhute timestamptz,                    -- majitel dostal upozornění „zkontrolujte zálohu“
  add column if not exists zruseno_proc text;                            -- nezaplaceno = zrušil web sám
alter table public.rezervace
  add column if not exists vraceno_v timestamptz,                        -- kdy majitel vrátil zálohu (peníze posílá sám z banky)
  add column if not exists vraceno_kc integer;
create unique index if not exists rezervace_kod_idx on public.rezervace (kod);

alter table public.rezervace drop constraint if exists rezervace_bez_prekryvu;
alter table public.rezervace add constraint rezervace_bez_prekryvu exclude using gist (
  karavan with =,
  daterange(datum_od, datum_do, '[)') with &&
) where (stav in ('ceka_zaloha', 'potvrzeno', 'blokace'));

-- jednotlivé platby; stejný pohyb z banky se díky „unique“ nikdy nezapočítá dvakrát
create table if not exists public.platby (
  id bigint generated always as identity primary key,
  rezervace_id bigint references public.rezervace (id) on delete cascade,
  zdroj text not null check (zdroj in ('banka', 'karta')),
  externi_id text not null,            -- ID pohybu ve Fio / ID platby v Comgate
  castka integer not null,             -- Kč
  stav text not null check (stav in ('zalozena', 'zaplacena', 'zrusena')),
  url text,                            -- adresa rozdělané platby na bráně
  vytvoreno timestamptz not null default now(),
  unique (zdroj, externi_id)
);
create index if not exists platby_rezervace_idx on public.platby (rezervace_id);
alter table public.platby drop constraint if exists platby_stav_check;
alter table public.platby add constraint platby_stav_check
  check (stav in ('zalozena', 'zaplacena', 'zrusena', 'vracena'));       -- vracena = majitel peníze vrátil, už se nepočítá
alter table public.platby enable row level security;

-- kdy naposledy proběhla kontrola plateb
create table if not exists public.kontrola (
  klic text primary key,
  spusteno timestamptz not null default 'epoch',
  posledni_ok timestamptz,
  chyba text
);
alter table public.kontrola enable row level security;
alter table public.kontrola add column if not exists udaje jsonb;  -- e-maily z banky: co už je zpracované a výsledek posledního
insert into public.kontrola (klic) values ('platby'), ('email') on conflict do nothing;

grant select, insert, update, delete on public.platby, public.kontrola to service_role;

-- ============================================================
-- Staří zákazníci nahraní z Webnode (noví se berou z rezervací, tabulku v administraci skládá api/_zakaznici.js)
-- ============================================================
create table if not exists public.stari_zakaznici (
  id uuid primary key default gen_random_uuid(),
  jmeno text not null default '',
  emaily text[] not null default '{}',
  telefony text[] not null default '{}',
  pujceni text[] not null default '{}',   -- co a kdy si půjčil, tak jak to bylo ve staré tabulce
  vytvoreno timestamptz not null default now()
);
alter table public.stari_zakaznici enable row level security;
grant select, insert, update, delete on public.stari_zakaznici to service_role;

-- ============================================================
-- E-mail všem zákazníkům (PF): posílá se po pár kusech, viz api/_rozesilka.js
-- ============================================================
create table if not exists public.rozesilky (
  id bigint generated always as identity primary key,
  predmet text not null,
  text text not null,
  priloha jsonb,                          -- { nazev, typ, data }, po dokončení se smaže
  stav text not null default 'pauza' check (stav in ('bezi','pauza','hotovo','zruseno')),
  duvod text,                             -- proč se rozesílka sama zastavila
  povoleno_vracenych integer not null default 0,
  zamek timestamptz not null default '1970-01-01',
  vytvoreno timestamptz not null default now(),
  dokonceno timestamptz
);
-- najednou smí běžet jen jedna
create unique index if not exists rozesilky_jen_jedna on public.rozesilky ((true)) where stav in ('bezi','pauza');
create table if not exists public.rozesilky_maily (
  id bigint generated always as identity primary key,
  rozesilka_id bigint not null references public.rozesilky(id) on delete cascade,
  email text not null,
  stav text not null default 'ceka' check (stav in ('ceka','odesila','odeslano','doruceno','vraceno','vynechano')),
  pokusy integer not null default 0,
  zkouseno_v timestamptz,
  odeslano_v timestamptz,
  kontrola_v timestamptz,
  resend_id text,
  unique (rozesilka_id, email)            -- nikdo nedostane stejný e-mail dvakrát
);
create index if not exists rozesilky_maily_odeslano on public.rozesilky_maily (odeslano_v);
-- kdo si další e-maily nepřeje, nebo jeho adresa nefunguje (rezervací se to netýká)
create table if not exists public.neposilat (
  email text primary key,
  duvod text not null default 'zadost' check (duvod in ('zadost','nedoruceno','spam')),
  vytvoreno timestamptz not null default now()
);
alter table public.rozesilky enable row level security;
alter table public.rozesilky_maily enable row level security;
alter table public.neposilat enable row level security;
revoke all on public.rozesilky, public.rozesilky_maily, public.neposilat from anon, authenticated;
grant select, insert, update, delete on public.rozesilky, public.rozesilky_maily, public.neposilat to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ============================================================
-- Akční nabídky na úvodní stránce (spravují se v administraci)
-- ============================================================
create table if not exists public.akce (
  id bigint generated always as identity primary key,
  stitek text,                        -- např. „Sleva 10 %“
  nadpis text not null,
  text text,
  odkaz text,                         -- kam vede tlačítko, např. obsazenost.html#rezervace
  tlacitko text,                      -- text tlačítka
  plati_do date,                      -- po tomto dni se akce sama skryje
  aktivni boolean not null default true,
  poradi integer not null default 0,
  vytvoreno timestamptz not null default now()
);
alter table public.akce enable row level security;

-- výchozí akce (vloží se jen do prázdné tabulky)
insert into public.akce (stitek, nadpis, text, odkaz, tlacitko, poradi)
select * from (values
  ('Sleva 10 %', 'Mimo prázdniny levněji', 'Při pronájmu alespoň na 6 dní mimo červenec a srpen dostanete slevu 10 % z ceny pronájmu.', 'obsazenost.html#rezervace', 'Spočítat cenu', 1),
  ('První den zdarma', 'Převzetí po 18:00', 'Když si karavan převezmete až večer po 18. hodině, první den vám neúčtujeme.', 'obsazenost.html#rezervace', 'Vybrat termín', 2)
) v(stitek, nadpis, text, odkaz, tlacitko, poradi)
where not exists (select 1 from public.akce);

-- ============================================================
-- Články (Kam vyrazit, novinky) – píšou se v administraci,
-- na webu mají adresu /clanky/<slug>
-- ============================================================
create table if not exists public.clanky (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nadpis text not null,
  perex text,                         -- krátký úvod, ukáže se i ve výsledcích Googlu
  obsah text not null default '',
  foto text,                          -- adresa úvodní fotky
  publikovano boolean not null default false,
  datum date not null default current_date,
  upraveno timestamptz not null default now(),
  vytvoreno timestamptz not null default now()
);
alter table public.clanky enable row level security;

-- Úložiště fotek k článkům (veřejně čitelné, nahrávat smí jen server webu)
insert into storage.buckets (id, name, public)
values ('fotky', 'fotky', true)
on conflict (id) do nothing;

-- Přístup pro server webu (klíč service_role). Nové projekty Supabase ho
-- tabulkám založeným přes SQL nedávají automaticky. Veřejnost (anon) přístup nemá.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.rezervace, public.akce, public.clanky to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Návštěvnost webu (vlastní počítadlo bez cookies a bez osobních údajů).
-- „navstevnik“ je jen denní anonymní otisk: z něj nejde zjistit, kdo to byl,
-- a druhý den je pro stejného člověka jiný.
create table if not exists public.navstevy (
  id bigint generated always as identity primary key,
  cas timestamptz not null default now(),
  den date not null default (now() at time zone 'Europe/Prague')::date,
  typ text not null default 'zobrazeni' check (typ in ('zobrazeni','telefon','email','rezervace')),
  stranka text not null,
  zdroj text,
  zarizeni text,
  navstevnik text
);
create index if not exists navstevy_den on public.navstevy (den);
alter table public.navstevy enable row level security;

-- Souhrn návštěvnosti za období pro administraci (počítá se v databázi, ať je to rychlé).
create or replace function public.navstevy_souhrn(od date, az date)
returns json language sql stable as $$
  with n as (select * from public.navstevy where den between od and az)
  select json_build_object(
    'dny', coalesce((select json_agg(x order by x.den) from (
      select den, count(*) filter (where typ = 'zobrazeni') as zobrazeni,
             count(distinct navstevnik) filter (where typ = 'zobrazeni') as navstevnici
      from n group by den) x), '[]'::json),
    'stranky', coalesce((select json_agg(x) from (
      select stranka, count(*) as pocet from n where typ = 'zobrazeni'
      group by stranka order by 2 desc limit 15) x), '[]'::json),
    'zdroje', coalesce((select json_agg(x) from (
      select zdroj, count(*) as pocet from n where typ = 'zobrazeni' and zdroj is not null
      group by zdroj order by 2 desc limit 10) x), '[]'::json),
    'zarizeni', coalesce((select json_agg(x) from (
      select zarizeni, count(distinct (den, navstevnik)) as pocet from n where typ = 'zobrazeni'
      group by zarizeni order by 2 desc) x), '[]'::json),
    'udalosti', coalesce((select json_object_agg(typ, pocet) from (
      select typ, count(distinct (den, navstevnik)) as pocet from n group by typ) x), '{}'::json),
    'rezervace_navstevnici', (select count(distinct (den, navstevnik)) from n
      where typ = 'zobrazeni' and stranka = '/obsazenost.html')
  );
$$;
revoke execute on function public.navstevy_souhrn(date, date) from public, anon, authenticated;

grant select, insert, update, delete on public.navstevy to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.navstevy_souhrn(date, date) to service_role;

-- ============================================================
-- Recenze na úvodní stránce („Spokojení zákazníci“).
-- Vkládají se ručně v administraci (např. zkopírované z Googlu).
-- ============================================================
create table if not exists public.recenze (
  id bigint generated always as identity primary key,
  jmeno text not null,
  hvezdy smallint not null default 5 check (hvezdy between 1 and 5),
  text text not null,
  zdroj text default 'Google',        -- odkud recenze je (Google, Facebook, e-mail…)
  datum date,                         -- kdy ji zákazník napsal (nepovinné)
  aktivni boolean not null default true,
  poradi integer not null default 0,
  vytvoreno timestamptz not null default now()
);
alter table public.recenze enable row level security;
grant select, insert, update, delete on public.recenze to service_role;
grant usage, select on all sequences in schema public to service_role;

-- výchozí recenze ze starého webu (vloží se jen do prázdné tabulky)
insert into public.recenze (jmeno, text, zdroj, poradi)
select * from (values
  ('Kateřina Pražáková', 'Krásný a čisťoučký karavan, výborně vybavený a super vstřícné a profesionální jednání majitelů. Můžeme maximálně doporučit a určitě v budoucnu ještě využijeme.', 'Google', 1),
  ('David Martin', 'Zapůjčený karavan byl funkční, čistý a vybavený. Výborné jednání. Skvělá dovolená!', 'Google', 2),
  ('Dáša Rychtaříková', 'Karavan Cristal Samoa, úplná paráda! Rozumná cena a skvělý přístup majitelů.', 'Google', 3)
) v(jmeno, text, zdroj, poradi)
where not exists (select 1 from public.recenze);

-- ============================================================
-- Odvoz po pobytu, jazyk zákazníka a připomínka majiteli
-- ============================================================
alter table public.rezervace add column if not exists pristaveni_odvoz boolean not null default false; -- karavan i odvezeme (4 cesty místo 2)
alter table public.rezervace add column if not exists jazyk text not null default 'cs';                -- v jakém jazyce psát zákazníkovi
alter table public.rezervace drop constraint if exists rezervace_jazyk_check;
alter table public.rezervace add constraint rezervace_jazyk_check check (jazyk in ('cs', 'en', 'de'));
alter table public.rezervace add column if not exists mail_majitel_odeslan timestamptz;                -- připomínka majiteli před převzetím
alter table public.rezervace add column if not exists od_externisty boolean not null default false;   -- zapsal ji správce jednoho karavanu (v kalendáři žluté „e“)

-- ============================================================
-- Kempy na stránce Kam vyrazit, které se přidávají v administraci
-- ============================================================
create table if not exists public.kempy (
  id bigint generated always as identity primary key,
  nazev text not null,
  misto text, misto_en text, misto_de text,
  popis text, popis_en text, popis_de text,
  web text,
  fotky jsonb not null default '[]',    -- [{ url, zdroj }]
  tagy text[] not null default '{}',    -- zima, leto, cesko, zahranici
  publikovano boolean not null default false,
  upraveno timestamptz not null default now(),
  vytvoreno timestamptz not null default now()
);
alter table public.kempy enable row level security;
grant select, insert, update, delete on public.kempy to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ============================================================
-- Kontrola plateb každých 10 minut: databáze zavolá web (/api/kontrola),
-- ten spáruje platby a po lhůtě zruší nezaplacené rezervace.
-- Po přepnutí domény může adresa zůstat, webkravanyhelios.vercel.app funguje dál.
-- ============================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('kontrola-plateb', '*/10 * * * *',
  $$select net.http_get(url := 'https://webkravanyhelios.vercel.app/api/kontrola', timeout_milliseconds := 30000)$$);
