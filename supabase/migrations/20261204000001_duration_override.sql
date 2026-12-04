-- =============================================================================
-- Per-participant extra time (accommodation). Lets us give a specific person
-- more time than the test's standard duration (e.g. a documented difficulty),
-- without creating a separate test version just for them.
-- =============================================================================

alter table public.participants
  add column duration_override_minutes integer
  check (duration_override_minutes is null or duration_override_minutes > 0);

comment on column public.participants.duration_override_minutes is
  'Overrides the test''s standard duration for this participant only (accommodation). NULL = standard duration.';

create or replace function public.start_attempt(
  p_participant_id uuid, p_ip text, p_ua text, p_test_code text default null)
returns public.attempts
language plpgsql set search_path = public as $$
declare
  v_part     participants;
  v_ver      test_versions;
  v_att      attempts;
  v_order    uuid[];
  v_code     text;
  v_duration integer;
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

  v_duration := coalesce(v_part.duration_override_minutes, v_ver.duration_minutes);

  -- Ordine mescolato all'interno di ciascuna sezione; le sezioni restano in ordine.
  select array_agg(id order by section_rank, random()) into v_order
    from (select id, min(position) over (partition by section) as section_rank
            from questions where test_version_id = v_ver.id) q;

  if v_order is null then
    raise exception 'EMPTY_TEST';
  end if;

  insert into attempts (participant_id, test_code, test_version_id, question_order, expires_at, start_ip, start_ua)
  values (p_participant_id, v_code, v_ver.id, v_order,
          now() + make_interval(mins => v_duration), p_ip, left(p_ua, 500))
  on conflict (participant_id, test_code) do nothing
  returning * into v_att;

  if v_att.id is null then
    select * into v_att from attempts where participant_id = p_participant_id and test_code = v_code;
  end if;
  return v_att;
end $$;

grant execute on function public.start_attempt(uuid, text, text, text) to service_role;

-- Pontesilli Silvia: difficoltà documentate, 3 ore invece dei 60 minuti standard.
update public.participants set duration_override_minutes = 180
  where email = 'spontesilli@deloitte.it';
