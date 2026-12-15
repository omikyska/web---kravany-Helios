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
  stav text not null default 'poptavka' check (stav in ('poptavka', 'potvrzeno', 'zruseno')),
  jmeno text not null,
  telefon text not null,
  email text not null,
  poznamka text,
  prislusenstvi text[] not null default '{}',
  pristaveni_km integer not null default 0,
  vecerni_prevzeti boolean not null default false,
  cena integer,
  zaloha integer,
  mail_start_odeslan timestamptz,     -- e-mail v den převzetí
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
