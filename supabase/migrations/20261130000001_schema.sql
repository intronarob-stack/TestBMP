-- =============================================================================
-- Onboarding test app — schema, sicurezza, logica di correzione e scadenza.
-- Tutto l'accesso ai dati avviene dal server Next.js con la service-role key.
-- anon/authenticated NON hanno alcun privilegio su tabelle e funzioni.
-- =============================================================================

create extension if not exists citext with schema extensions;
create extension if not exists pg_cron;

-- -----------------------------------------------------------------------------
-- Tabelle
-- -----------------------------------------------------------------------------

create table public.tests (
  id    uuid primary key default gen_random_uuid(),
  code  text not null unique check (code in ('functional', 'technical')),
  title text not null
);

insert into public.tests (code, title) values
  ('functional', 'Test funzionale'),
  ('technical',  'Test tecnico');

create table public.participants (
  id         uuid primary key default gen_random_uuid(),
  email      extensions.citext not null unique,
  full_name  text not null,
  role       text not null references public.tests (code),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.admin_emails (
  email    extensions.citext primary key,
  added_at timestamptz not null default now()
);

create table public.test_versions (
  id               uuid primary key default gen_random_uuid(),
  test_id          uuid not null references public.tests (id),
  version_number   int  not null,
  status           text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  title            text not null,
  instructions     text,
  duration_minutes int  not null default 60 check (duration_minutes > 0),
  points_correct   numeric(5,2) not null default 1.00,
  penalty_wrong    numeric(5,2) not null default 0.20,
  created_at       timestamptz not null default now(),
  published_at     timestamptz,
  unique (test_id, version_number)
);

-- Una sola versione pubblicata per test.
create unique index test_versions_one_published
  on public.test_versions (test_id) where status = 'published';

create table public.questions (
  id              uuid primary key default gen_random_uuid(),
  test_version_id uuid not null references public.test_versions (id) on delete cascade,
  position        int  not null,          -- numero della domanda nel documento sorgente
  section         text,
  text            text not null,
  unique (test_version_id, position)
);

create table public.options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  label       char(1) not null check (label in ('A','B','C','D','E','F')),
  text        text not null,
  position    int  not null,
  unique (question_id, label)
);

-- Tabella riservata: le soluzioni. Mai esposta alle API dei partecipanti.
create table public.answer_keys (
  question_id       uuid primary key references public.questions (id) on delete cascade,
  correct_option_id uuid not null references public.options (id) on delete cascade,
  explanation       text,
  reference         text
);

create table public.attempts (
  id               uuid primary key default gen_random_uuid(),
  participant_id   uuid not null unique references public.participants (id) on delete cascade,
  test_version_id  uuid not null references public.test_versions (id),
  status           text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  question_order   uuid[] not null,       -- ordine (mescolato) delle domande per questo tentativo
  started_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  completed_at     timestamptz,
  finalized_by     text check (finalized_by in ('participant', 'timeout')),
  correct_count    int,
  wrong_count      int,
  blank_count      int,
  penalty          numeric(6,2),
  total_score      numeric(6,2),
  rules_snapshot   jsonb,                 -- regole di punteggio effettivamente applicate
  flagged          boolean not null default false,  -- anomalie (es. scraping)
  start_ip         text,
  start_ua         text,
  submit_ip        text
);

create table public.attempt_answers (
  attempt_id         uuid not null references public.attempts (id) on delete cascade,
  question_id        uuid not null references public.questions (id),
  selected_option_id uuid references public.options (id),
  note               text check (char_length(note) <= 2000),
  updated_at         timestamptz not null default now(),
  is_correct         boolean,             -- valorizzato alla chiusura
  primary key (attempt_id, question_id)
);

create table public.attempt_events (
  id          bigint generated always as identity primary key,
  attempt_id  uuid not null references public.attempts (id) on delete cascade,
  type        text not null check (type in ('question_view', 'blur', 'focus', 'rate_limited')),
  question_id uuid references public.questions (id),
  at          timestamptz not null default now()
);
create index attempt_events_attempt_at on public.attempt_events (attempt_id, at);

create table public.login_attempts (
  id      bigint generated always as identity primary key,
  kind    text not null check (kind in ('identify', 'admin_password')),
  ip      text,
  email   extensions.citext,
  success boolean not null,
  at      timestamptz not null default now()
);
create index login_attempts_ip_at    on public.login_attempts (ip, at);
create index login_attempts_email_at on public.login_attempts (email, at);

create table public.audit_log (
  id      bigint generated always as identity primary key,
  event   text not null,
  actor   text,
  payload jsonb,
  at      timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Vista di stato (non iniziato = nessun tentativo)
-- -----------------------------------------------------------------------------
create view public.participant_status with (security_invoker = true) as
select
  p.id            as participant_id,
  p.email,
  p.full_name,
  p.role,
  p.active,
  a.id            as attempt_id,
  coalesce(a.status, 'not_started') as status,
  tv.version_number,
  a.started_at,
  a.expires_at,
  a.completed_at,
  a.finalized_by,
  a.correct_count,
  a.wrong_count,
  a.blank_count,
  a.penalty,
  a.total_score,
  a.flagged
from public.participants p
left join public.attempts a       on a.participant_id = p.id
left join public.test_versions tv on tv.id = a.test_version_id;

-- -----------------------------------------------------------------------------
-- Trigger di integrità (difesa in profondità)
-- -----------------------------------------------------------------------------

-- Versioni pubblicate/archiviate: immutabili (consentito solo published -> archived).
create or replace function public.guard_test_version() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Una versione % non può essere eliminata', old.status;
    end if;
    return old;
  end if;
  if old.status <> 'draft' then
    if (new.test_id, new.version_number, new.title, new.instructions, new.duration_minutes,
        new.points_correct, new.penalty_wrong)
       is distinct from
       (old.test_id, old.version_number, old.title, old.instructions, old.duration_minutes,
        old.points_correct, old.penalty_wrong)
       or not (old.status = new.status or (old.status = 'published' and new.status = 'archived')) then
      raise exception 'La versione % è immutabile: crearne una nuova', old.version_number;
    end if;
  end if;
  return new;
end $$;

create trigger test_versions_guard
  before update or delete on public.test_versions
  for each row execute function public.guard_test_version();

-- Contenuti (domande/opzioni/chiavi) modificabili solo su versioni draft.
create or replace function public.guard_version_content() returns trigger
language plpgsql set search_path = public as $$
declare
  v_question_id uuid;
  v_status text;
begin
  if tg_table_name = 'questions' then
    select status into v_status from test_versions
     where id = coalesce(new.test_version_id, old.test_version_id);
  else
    v_question_id := case when tg_op = 'DELETE' then old.question_id else new.question_id end;
    select tv.status into v_status
      from questions q join test_versions tv on tv.id = q.test_version_id
     where q.id = v_question_id;
  end if;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'Contenuti di una versione % non modificabili', v_status;
  end if;
  return coalesce(new, old);
end $$;

create trigger questions_guard   before insert or update or delete on public.questions
  for each row execute function public.guard_version_content();
create trigger options_guard     before insert or update or delete on public.options
  for each row execute function public.guard_version_content();
create trigger answer_keys_guard before insert or update or delete on public.answer_keys
  for each row execute function public.guard_version_content();

-- Tentativi completati: punteggio e dati non modificabili.
create or replace function public.guard_attempt() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'completed' then
    raise exception 'Il tentativo è già completato';
  end if;
  return new;
end $$;

create trigger attempts_guard before update on public.attempts
  for each row execute function public.guard_attempt();

-- Risposte di tentativi completati: non modificabili.
create or replace function public.guard_attempt_answer() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from attempts where id = new.attempt_id and status = 'completed') then
    raise exception 'Il tentativo è già completato';
  end if;
  return new;
end $$;

create trigger attempt_answers_guard before insert or update on public.attempt_answers
  for each row execute function public.guard_attempt_answer();

-- -----------------------------------------------------------------------------
-- Logica applicativa
-- -----------------------------------------------------------------------------

-- Avvio idempotente: restituisce il tentativo esistente o ne crea uno sulla
-- versione pubblicata del test assegnato al ruolo del partecipante.
create or replace function public.start_attempt(p_participant_id uuid, p_ip text, p_ua text)
returns public.attempts
language plpgsql set search_path = public as $$
declare
  v_part  participants;
  v_ver   test_versions;
  v_att   attempts;
  v_order uuid[];
begin
  select * into v_part from participants where id = p_participant_id and active;
  if not found then
    raise exception 'PARTICIPANT_NOT_FOUND';
  end if;

  select * into v_att from attempts where participant_id = p_participant_id;
  if found then
    return v_att;
  end if;

  select tv.* into v_ver
    from test_versions tv join tests t on t.id = tv.test_id
   where t.code = v_part.role and tv.status = 'published';
  if not found then
    raise exception 'NO_PUBLISHED_VERSION';
  end if;

  -- Ordine mescolato all'interno di ciascuna sezione; le sezioni restano in ordine.
  select array_agg(id order by section_rank, random()) into v_order
    from (select id, min(position) over (partition by section) as section_rank
            from questions where test_version_id = v_ver.id) q;

  if v_order is null then
    raise exception 'EMPTY_TEST';
  end if;

  insert into attempts (participant_id, test_version_id, question_order, expires_at, start_ip, start_ua)
  values (p_participant_id, v_ver.id, v_order,
          now() + make_interval(mins => v_ver.duration_minutes), p_ip, left(p_ua, 500))
  on conflict (participant_id) do nothing
  returning * into v_att;

  if v_att.id is null then
    select * into v_att from attempts where participant_id = p_participant_id;
  end if;
  return v_att;
end $$;

-- Correzione e chiusura: unico punto di calcolo del punteggio. Idempotente.
-- Punteggio = corrette * points_correct - errate * penalty_wrong (non date = 0).
create or replace function public.finalize_attempt(p_attempt_id uuid, p_by text, p_ip text default null)
returns public.attempts
language plpgsql set search_path = public as $$
declare
  v_att     attempts;
  v_ver     test_versions;
  v_total   int;
  v_correct int;
  v_wrong   int;
  v_penalty numeric(6,2);
begin
  select * into v_att from attempts where id = p_attempt_id for update;
  if not found then
    raise exception 'ATTEMPT_NOT_FOUND';
  end if;
  if v_att.status = 'completed' then
    return v_att;
  end if;

  select * into v_ver from test_versions where id = v_att.test_version_id;

  update attempt_answers aa
     set is_correct = (aa.selected_option_id = ak.correct_option_id)
    from answer_keys ak
   where aa.attempt_id = p_attempt_id
     and ak.question_id = aa.question_id
     and aa.selected_option_id is not null;

  update attempt_answers set is_correct = null
   where attempt_id = p_attempt_id and selected_option_id is null;

  v_total := coalesce(array_length(v_att.question_order, 1), 0);
  select count(*) filter (where is_correct is true),
         count(*) filter (where is_correct is false)
    into v_correct, v_wrong
    from attempt_answers where attempt_id = p_attempt_id;

  v_penalty := v_wrong * v_ver.penalty_wrong;

  update attempts set
    status         = 'completed',
    completed_at   = case when p_by = 'timeout' then least(now(), expires_at) else now() end,
    finalized_by   = p_by,
    correct_count  = v_correct,
    wrong_count    = v_wrong,
    blank_count    = v_total - v_correct - v_wrong,
    penalty        = v_penalty,
    total_score    = v_correct * v_ver.points_correct - v_penalty,
    rules_snapshot = jsonb_build_object(
                       'points_correct', v_ver.points_correct,
                       'penalty_wrong',  v_ver.penalty_wrong,
                       'points_blank',   0,
                       'duration_minutes', v_ver.duration_minutes,
                       'version_number', v_ver.version_number),
    submit_ip      = p_ip
  where id = p_attempt_id
  returning * into v_att;

  return v_att;
end $$;

-- Salvataggio di una risposta (o rimozione con p_option_id null) + nota.
-- Ritorna: 'OK' | 'CLOSED' | 'EXPIRED' | 'INVALID'.
create or replace function public.save_answer(
  p_attempt_id uuid, p_question_id uuid, p_option_id uuid, p_note text)
returns text
language plpgsql set search_path = public as $$
declare
  v_att attempts;
begin
  select * into v_att from attempts where id = p_attempt_id for share;
  if not found or v_att.status <> 'in_progress' then
    return 'CLOSED';
  end if;
  if now() > v_att.expires_at + interval '10 seconds' then
    return 'EXPIRED';
  end if;
  if not (p_question_id = any (v_att.question_order)) then
    return 'INVALID';
  end if;
  if p_option_id is not null and not exists (
       select 1 from options where id = p_option_id and question_id = p_question_id) then
    return 'INVALID';
  end if;

  insert into attempt_answers (attempt_id, question_id, selected_option_id, note, updated_at)
  values (p_attempt_id, p_question_id, p_option_id, nullif(btrim(p_note), ''), now())
  on conflict (attempt_id, question_id) do update
    set selected_option_id = excluded.selected_option_id,
        note               = excluded.note,
        updated_at         = now();
  return 'OK';
end $$;

-- Chiude tutti i tentativi scaduti (eseguita da pg_cron ogni minuto).
create or replace function public.finalize_expired_attempts() returns int
language plpgsql set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in select id from attempts
            where status = 'in_progress' and expires_at + interval '10 seconds' < now()
  loop
    perform finalize_attempt(r.id, 'timeout');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Pubblica una versione draft archiviando quella precedente dello stesso test.
create or replace function public.publish_test_version(p_version_id uuid) returns void
language plpgsql set search_path = public as $$
declare
  v_ver test_versions;
  v_missing int;
begin
  select * into v_ver from test_versions where id = p_version_id for update;
  if not found or v_ver.status <> 'draft' then
    raise exception 'Versione non trovata o non in bozza';
  end if;
  select count(*) into v_missing
    from questions q left join answer_keys ak on ak.question_id = q.id
   where q.test_version_id = p_version_id and ak.question_id is null;
  if v_missing > 0 then
    raise exception '% domande senza risposta corretta', v_missing;
  end if;
  update test_versions set status = 'archived'
   where test_id = v_ver.test_id and status = 'published';
  update test_versions set status = 'published', published_at = now()
   where id = p_version_id;
end $$;

-- -----------------------------------------------------------------------------
-- Sicurezza: RLS ovunque, nessuna policy, nessun privilegio per anon/authenticated
-- -----------------------------------------------------------------------------
alter table public.tests           enable row level security;
alter table public.participants    enable row level security;
alter table public.admin_emails    enable row level security;
alter table public.test_versions   enable row level security;
alter table public.questions       enable row level security;
alter table public.options         enable row level security;
alter table public.answer_keys     enable row level security;
alter table public.attempts        enable row level security;
alter table public.attempt_answers enable row level security;
alter table public.attempt_events  enable row level security;
alter table public.login_attempts  enable row level security;
alter table public.audit_log       enable row level security;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function public.start_attempt(uuid, text, text)            to service_role;
grant execute on function public.finalize_attempt(uuid, text, text)         to service_role;
grant execute on function public.save_answer(uuid, uuid, uuid, text)        to service_role;
grant execute on function public.finalize_expired_attempts()                to service_role;
grant execute on function public.publish_test_version(uuid)                 to service_role;

-- -----------------------------------------------------------------------------
-- Scadenza automatica: pg_cron ogni minuto
-- -----------------------------------------------------------------------------
select cron.schedule(
  'finalize-expired-attempts',
  '* * * * *',
  $$select public.finalize_expired_attempts()$$
);
