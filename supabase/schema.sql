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
  stav text not null default 'poptavka',   -- poptavka / potvrzeno / zruseno / blokace (viz níže)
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
  -- dvě rezervace stejného karavanu se nesmí překrývat (zrušené se nepočítají)
  constraint rezervace_bez_prekryvu exclude using gist (
    karavan with =,
    daterange(datum_od, datum_do, '[)') with &&
  ) where (stav <> 'zruseno')
);
create index if not exists rezervace_od_idx on public.rezervace (datum_od);

-- RLS zapnuté a bez pravidel = přes veřejný klíč se k tabulce nikdo nedostane.
-- Server webu používá klíč service_role, který RLS obchází.
alter table public.rezervace enable row level security;

-- Povolené stavy rezervace. „blokace“ = termín zablokovaný z administrace (servis, vlastní použití),
-- nechodí na něj žádné e-maily. Dá se spustit znovu, nic se nerozbije.
alter table public.rezervace drop constraint if exists rezervace_stav_check;
alter table public.rezervace add constraint rezervace_stav_check
  check (stav in ('poptavka', 'potvrzeno', 'zruseno', 'blokace'));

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
