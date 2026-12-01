-- =============================================================================
-- Supporto a più test per partecipante: aggiunge il test "angular", indipendente
-- dal ruolo (functional/technical). Un partecipante può ora avere un tentativo
-- per il proprio test assegnato E uno per il test Angular (accesso via /angular).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Nuovo test "angular"
-- -----------------------------------------------------------------------------
alter table public.tests drop constraint tests_code_check;
alter table public.tests add constraint tests_code_check check (code in ('functional', 'technical', 'angular'));

insert into public.tests (code, title) values ('angular', 'Test Angular')
  on conflict (code) do nothing;

-- -----------------------------------------------------------------------------
-- 2) attempts: un tentativo per (partecipante, test), non più uno per
--    partecipante in assoluto.
-- -----------------------------------------------------------------------------
alter table public.attempts add column test_code text references public.tests (code);

update public.attempts a
   set test_code = t.code
  from public.test_versions tv join public.tests t on t.id = tv.test_id
 where tv.id = a.test_version_id and a.test_code is null;

alter table public.attempts alter column test_code set not null;

alter table public.attempts drop constraint attempts_participant_id_key;
alter table public.attempts add constraint attempts_participant_test_key unique (participant_id, test_code);

-- -----------------------------------------------------------------------------
-- 3) start_attempt: può ricevere il codice del test esplicitamente.
--    Senza indicazione (p_test_code = null) usa il ruolo del partecipante,
--    quindi le chiamate esistenti a 3 argomenti restano valide.
-- -----------------------------------------------------------------------------
drop function if exists public.start_attempt(uuid, text, text);

create or replace function public.start_attempt(
  p_participant_id uuid, p_ip text, p_ua text, p_test_code text default null)
returns public.attempts
language plpgsql set search_path = public as $$
declare
  v_part  participants;
  v_ver   test_versions;
  v_att   attempts;
  v_order uuid[];
  v_code  text;
begin
  select * into v_part from participants where id = p_participant_id and active;
  if not found then
    raise exception 'PARTICIPANT_NOT_FOUND';
  end if;

  v_code := coalesce(p_test_code, v_part.role);

  select * into v_att from attempts where participant_id = p_participant_id and test_code = v_code;
  if found then
    return v_att;
  end if;

  select tv.* into v_ver
    from test_versions tv join tests t on t.id = tv.test_id
   where t.code = v_code and tv.status = 'published';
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

  insert into attempts (participant_id, test_code, test_version_id, question_order, expires_at, start_ip, start_ua)
  values (p_participant_id, v_code, v_ver.id, v_order,
          now() + make_interval(mins => v_ver.duration_minutes), p_ip, left(p_ua, 500))
  on conflict (participant_id, test_code) do nothing
  returning * into v_att;

  if v_att.id is null then
    select * into v_att from attempts where participant_id = p_participant_id and test_code = v_code;
  end if;
  return v_att;
end $$;

grant execute on function public.start_attempt(uuid, text, text, text) to service_role;

-- -----------------------------------------------------------------------------
-- 4) Vista di stato: una riga per (partecipante, test) — il test del ruolo più
--    ogni altro test per cui esiste un tentativo (es. Angular).
-- -----------------------------------------------------------------------------
drop view if exists public.participant_status;

create view public.participant_status with (security_invoker = true) as
with relevant_tests as (
  select p.id as participant_id, p.role as test_code from public.participants p
  union
  select a.participant_id, a.test_code from public.attempts a
)
select
  p.id            as participant_id,
  p.email,
  p.full_name,
  p.role,
  p.active,
  rt.test_code,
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
from relevant_tests rt
join public.participants p on p.id = rt.participant_id
left join public.attempts a on a.participant_id = rt.participant_id and a.test_code = rt.test_code
left join public.test_versions tv on tv.id = a.test_version_id;

grant select on public.participant_status to service_role;
