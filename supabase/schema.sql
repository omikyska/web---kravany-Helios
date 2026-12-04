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
