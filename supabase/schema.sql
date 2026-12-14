-- Karavany Helios – databáze pro zákaznické účty (Supabase)
-- Spusťte v Supabase: SQL Editor → New query → vložit → Run.

-- Profil zákazníka (jméno a telefon z registrace)
create table if not exists public.profily (
  id uuid primary key references auth.users (id) on delete cascade,
  jmeno text,
  telefon text,
  vytvoreno timestamptz not null default now()
);

-- Historie půjčení + zpětná vazba od zákazníka
create table if not exists public.pujcky (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  karavan text not null,            -- burstner | ctrend | knaus | camper | eriba
  datum_od date not null,
  datum_do date not null,
  kam text,                         -- kam jeli
  hodnoceni smallint check (hodnoceni between 1 and 5),
  zazitek text,                     -- jak si to užili
  pripominky text,                  -- připomínky pro půjčovnu
  vytvoreno timestamptz not null default now(),
  check (datum_do >= datum_od)
);
create index if not exists pujcky_user_idx on public.pujcky (user_id, datum_od desc);

-- Zabezpečení: každý zákazník vidí a mění jen své záznamy
alter table public.profily enable row level security;
alter table public.pujcky enable row level security;

create policy "profil: vlastní čtení" on public.profily for select using (auth.uid() = id);
create policy "profil: vlastní úprava" on public.profily for update using (auth.uid() = id);

create policy "pujcky: vlastní čtení" on public.pujcky for select using (auth.uid() = user_id);
create policy "pujcky: vlastní vložení" on public.pujcky for insert with check (auth.uid() = user_id);
create policy "pujcky: vlastní úprava" on public.pujcky for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Po registraci automaticky založit profil z údajů formuláře
create or replace function public.novy_profil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profily (id, jmeno, telefon)
  values (new.id, new.raw_user_meta_data ->> 'jmeno', new.raw_user_meta_data ->> 'telefon');
  return new;
end;
$$;

drop trigger if exists po_registraci on auth.users;
create trigger po_registraci after insert on auth.users
  for each row execute function public.novy_profil();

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
