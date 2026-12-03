-- ============================================================
--  FORUM BAC DJERBA — database setup
--  Paste this whole file into Supabase > SQL Editor > New query,
--  then click "Run". Run it only once, on a new project.
-- ============================================================


-- ---------- 1. TABLES ----------

-- The talks the teacher publishes
create table public.conferences (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 3 and 150),
  speaker     text not null default '',
  sections    text[] not null check (cardinality(sections) > 0),   -- e.g. {let,eco}
  conf_date   date not null,
  conf_time   time not null,
  room        text not null default '',
  seats       int  not null check (seats between 1 and 2000),
  created_at  timestamptz not null default now()
);

-- One row per student who signed up
create table public.registrations (
  id              uuid primary key default gen_random_uuid(),
  ticket_no       bigint generated always as identity,            -- 1, 2, 3… (shown on the ticket)
  token           text not null unique
                  default replace(gen_random_uuid()::text, '-', ''), -- the secret code inside the QR code
  section         text not null,
  nom             text not null,
  prenom          text not null,
  date_naissance  date not null,
  telephone       text not null,
  cin             text not null unique,                             -- one registration per ID card
  email           text not null,
  created_at      timestamptz not null default now()
);

-- Which talks each student chose (max 3), and when they were scanned at the door
create table public.registration_conferences (
  registration_id uuid not null references public.registrations(id) on delete cascade,
  conference_id   uuid not null references public.conferences(id)   on delete cascade,
  scanned_at      timestamptz,                                      -- empty = not used yet
  primary key (registration_id, conference_id)
);

-- The two private accounts, each opened with its own access code:
--   'prof'  = everything (teacher space + scanner)
--   'agent' = scanner only, never sees ID numbers or phone numbers
create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role    text not null check (role in ('prof', 'agent')),
  name    text
);


-- ---------- 2. SECURITY (Row Level Security) ----------
-- Students never read these tables directly: they go through the
-- functions below. Only the prof account can see personal data.

alter table public.conferences              enable row level security;
alter table public.registrations            enable row level security;
alter table public.registration_conferences enable row level security;
alter table public.staff                    enable row level security;

create or replace function public.my_role()
returns text
language sql stable security definer set search_path = public
as $$
  select role from public.staff where user_id = auth.uid();
$$;

-- prof only
create or replace function public.is_teacher()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.my_role() = 'prof', false);
$$;

-- prof or door agent
create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.my_role() is not null;
$$;

-- Talks: everyone can read them, only the prof can change them
create policy "conferences: lecture publique" on public.conferences
  for select using (true);
create policy "conferences: ajout prof" on public.conferences
  for insert to authenticated with check (public.is_teacher());
create policy "conferences: modif prof" on public.conferences
  for update to authenticated using (public.is_teacher()) with check (public.is_teacher());
create policy "conferences: suppression prof" on public.conferences
  for delete to authenticated using (public.is_teacher());

-- Registrations: prof only (the door agent never reads this table)
create policy "inscriptions: lecture prof" on public.registrations
  for select to authenticated using (public.is_teacher());
create policy "inscriptions: suppression prof" on public.registrations
  for delete to authenticated using (public.is_teacher());
create policy "choix: lecture prof" on public.registration_conferences
  for select to authenticated using (public.is_teacher());

-- Each account can see its own row (its name)
create policy "staff: soi-meme" on public.staff
  for select to authenticated using (user_id = auth.uid());


-- ---------- 3. FUNCTIONS USED BY THE WEBSITE ----------

-- (a) Talks for one section, with the number of seats already taken
create or replace function public.list_conferences(p_section text)
returns table (id uuid, title text, speaker text, conf_date date, conf_time time,
               room text, seats int, taken bigint)
language sql stable security definer set search_path = public
as $$
  select c.id, c.title, c.speaker, c.conf_date, c.conf_time, c.room, c.seats,
         (select count(*) from public.registration_conferences rc where rc.conference_id = c.id)
  from public.conferences c
  where p_section = any (c.sections)
  order by c.conf_date, c.conf_time;
$$;

-- (b) Register a student. Checks everything again on the server
--     (max 3 talks, right section, free seats, valid details).
create or replace function public.register(
  p_section text, p_conferences uuid[],
  p_nom text, p_prenom text, p_date_naissance date,
  p_telephone text, p_cin text, p_email text)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_n    int := coalesce(array_length(p_conferences, 1), 0);
  v_conf record;
  v_reg  public.registrations%rowtype;
begin
  if v_n < 1 or v_n > 3
     or (select count(distinct x) from unnest(p_conferences) x) <> v_n then
    raise exception 'CHOIX_INVALIDE';
  end if;
  if p_section not in ('let','math','sc','eco','tech','info','sport') then
    raise exception 'SECTION_INVALIDE';
  end if;
  if char_length(trim(coalesce(p_nom,''))) < 2 or char_length(trim(coalesce(p_prenom,''))) < 2
     or char_length(p_nom) > 60 or char_length(p_prenom) > 60 then
    raise exception 'NOM_INVALIDE';
  end if;
  if p_date_naissance is null or p_date_naissance < date '1990-01-01'
     or p_date_naissance > current_date - interval '12 years' then
    raise exception 'DATE_INVALIDE';
  end if;
  if coalesce(p_telephone,'') !~ '^(\+216)?[0-9]{8}$' then raise exception 'TEL_INVALIDE'; end if;
  if coalesce(p_cin,'') !~ '^[0-9]{8}$' then raise exception 'CIN_INVALIDE'; end if;
  if coalesce(p_email,'') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(p_email) > 120 then
    raise exception 'EMAIL_INVALIDE';
  end if;
  if exists (select 1 from public.registrations r where r.cin = p_cin) then
    raise exception 'CIN_DEJA_INSCRITE';
  end if;

  -- Lock the chosen talks so two students can't take the last seat at the same moment
  if (select count(*) from public.conferences c where c.id = any (p_conferences)) <> v_n then
    raise exception 'CHOIX_INVALIDE';
  end if;
  for v_conf in
    select c.id, c.seats, c.sections from public.conferences c
    where c.id = any (p_conferences) order by c.id for update
  loop
    if not (p_section = any (v_conf.sections)) then raise exception 'CHOIX_INVALIDE'; end if;
    if (select count(*) from public.registration_conferences rc
        where rc.conference_id = v_conf.id) >= v_conf.seats then
      raise exception 'COMPLET';
    end if;
  end loop;

  begin
    insert into public.registrations (section, nom, prenom, date_naissance, telephone, cin, email)
    values (p_section, trim(p_nom), trim(p_prenom), p_date_naissance,
            p_telephone, p_cin, lower(trim(p_email)))
    returning * into v_reg;
  exception when unique_violation then
    raise exception 'CIN_DEJA_INSCRITE';
  end;

  insert into public.registration_conferences (registration_id, conference_id)
  select v_reg.id, unnest(p_conferences);

  return json_build_object('token', v_reg.token, 'ticket_no', v_reg.ticket_no);
end;
$$;

-- (c) Show a ticket again from its secret code (used by the ticket page)
create or replace function public.get_ticket(p_token text)
returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'nom', r.nom, 'prenom', r.prenom, 'section', r.section, 'ticket_no', r.ticket_no,
    'conferences', coalesce((
      select json_agg(json_build_object('title', c.title, 'conf_date', c.conf_date,
                                        'conf_time', c.conf_time, 'room', c.room)
                      order by c.conf_date, c.conf_time)
      from public.registration_conferences rc
      join public.conferences c on c.id = rc.conference_id
      where rc.registration_id = r.id), '[]'::json))
  from public.registrations r
  where char_length(p_token) = 32 and r.token = p_token;
$$;

-- (d) Scan a ticket at the door of one talk. Works for the prof and the door agent.
--     The ID number is only returned to the prof.
--     Marks it used in the same step, so it can never be accepted twice.
create or replace function public.scan_ticket(p_token text, p_conference uuid)
returns json
language plpgsql security definer set search_path = public
as $$
declare
  v_reg  public.registrations%rowtype;
  v_time timestamptz;
begin
  if not public.is_staff() then raise exception 'NON_AUTORISE'; end if;

  select * into v_reg from public.registrations r where r.token = p_token;
  if not found then
    return json_build_object('status', 'invalide');
  end if;

  update public.registration_conferences rc
     set scanned_at = now()
   where rc.registration_id = v_reg.id and rc.conference_id = p_conference
     and rc.scanned_at is null
  returning rc.scanned_at into v_time;

  if found then
    return json_build_object('status', 'valide', 'nom', v_reg.nom, 'prenom', v_reg.prenom,
      'section', v_reg.section, 'ticket_no', v_reg.ticket_no, 'scanned_at', v_time,
      'cin', case when public.is_teacher() then v_reg.cin end);
  end if;

  select rc.scanned_at into v_time from public.registration_conferences rc
   where rc.registration_id = v_reg.id and rc.conference_id = p_conference;

  if found then
    return json_build_object('status', 'deja_utilise', 'nom', v_reg.nom, 'prenom', v_reg.prenom,
      'section', v_reg.section, 'ticket_no', v_reg.ticket_no, 'scanned_at', v_time);
  end if;

  return json_build_object('status', 'pas_inscrit', 'nom', v_reg.nom, 'prenom', v_reg.prenom,
    'section', v_reg.section, 'ticket_no', v_reg.ticket_no);
end;
$$;


-- (e) "Entrées validées : 37 / 60" on the scanner (numbers only, no names)
create or replace function public.scan_count(p_conference uuid)
returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_staff() then raise exception 'NON_AUTORISE'; end if;
  return (select json_build_object('scanned', count(rc.scanned_at), 'total', count(*))
          from public.registration_conferences rc where rc.conference_id = p_conference);
end;
$$;


-- ---------- 4. TABLE ACCESS (the policies above still apply on top) ----------
grant select on public.conferences to anon, authenticated;
grant insert, update, delete on public.conferences to authenticated;
grant select, delete on public.registrations to authenticated;
grant select on public.registration_conferences to authenticated;
grant select on public.staff to authenticated;


-- ---------- 5. WHO MAY CALL WHICH FUNCTION ----------
revoke execute on function public.list_conferences(text) from public;
revoke execute on function public.register(text, uuid[], text, text, date, text, text, text) from public;
revoke execute on function public.get_ticket(text) from public;
revoke execute on function public.scan_ticket(text, uuid) from public;
revoke execute on function public.is_teacher() from public;
revoke execute on function public.is_staff() from public;
revoke execute on function public.my_role() from public;
revoke execute on function public.scan_count(uuid) from public;

grant execute on function public.list_conferences(text) to anon, authenticated;
grant execute on function public.register(text, uuid[], text, text, date, text, text, text) to anon, authenticated;
grant execute on function public.get_ticket(text) to anon, authenticated;
grant execute on function public.scan_ticket(text, uuid) to authenticated;
grant execute on function public.is_teacher() to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.my_role() to authenticated;
grant execute on function public.scan_count(uuid) to authenticated;
