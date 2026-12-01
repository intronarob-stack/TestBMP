-- =============================================================================
-- Test della logica di punteggio e del tentativo unico.
-- Esecuzione: incollare nell'SQL Editor di Supabase ed eseguire.
-- Tutto avviene in una transazione annullata con ROLLBACK: nessun dato resta a DB.
-- Esito atteso nei messaggi: "OK: tutti i controlli superati".
-- =============================================================================
begin;

do $$
declare
  v_test uuid;
  v_ver  uuid;
  v_qid  uuid;
  v_opt  uuid;
  v_p1   uuid;
  v_p2   uuid;
  v_p3   uuid;
  a1 public.attempts;
  a2 public.attempts;
  a3 public.attempts;
  r  public.attempts;
  q  record;
  l  char(1);
  i  int;
begin
  select id into v_test from public.tests where code = 'functional';

  insert into public.test_versions (test_id, version_number, title)
  values (v_test, 99999, 'SCORING TEST') returning id into v_ver;

  for i in 1..60 loop
    insert into public.questions (test_version_id, position, section, text)
    values (v_ver, i, 'S', 'Q' || i) returning id into v_qid;
    foreach l in array array['A','B','C','D'] loop
      insert into public.options (question_id, label, text, position)
      values (v_qid, l, 'Option ' || l, ascii(l) - 64) returning id into v_opt;
      if l = 'A' then
        insert into public.answer_keys (question_id, correct_option_id) values (v_qid, v_opt);
      end if;
    end loop;
  end loop;

  perform public.publish_test_version(v_ver);

  insert into public.participants (email, full_name, role) values
    ('scoring1@example.invalid', 'Test Uno', 'functional') returning id into v_p1;
  insert into public.participants (email, full_name, role) values
    ('scoring2@example.invalid', 'Test Due', 'functional') returning id into v_p2;
  insert into public.participants (email, full_name, role) values
    ('scoring3@example.invalid', 'Test Tre', 'functional') returning id into v_p3;

  -- Caso 1: 50 corrette, 5 errate, 5 non date => 50 - 5*0,2 = 49,00
  a1 := public.start_attempt(v_p1, null, null);
  assert (public.start_attempt(v_p1, null, null)).id = a1.id, 'start_attempt non idempotente';
  for q in select id, position from public.questions where test_version_id = v_ver loop
    if q.position <= 50 then
      perform public.save_answer(a1.id, q.id,
        (select id from public.options where question_id = q.id and label = 'A'), null);
    elsif q.position <= 55 then
      perform public.save_answer(a1.id, q.id,
        (select id from public.options where question_id = q.id and label = 'B'), 'nota');
    end if;
  end loop;
  r := public.finalize_attempt(a1.id, 'participant');
  assert r.correct_count = 50 and r.wrong_count = 5 and r.blank_count = 5, 'conteggi caso 1 errati';
  assert r.penalty = 1.00, 'penalità caso 1 errata';
  assert r.total_score = 49.00, 'punteggio caso 1 errato: ' || r.total_score;
  assert (public.finalize_attempt(a1.id, 'participant')).total_score = 49.00, 'finalize non idempotente';

  -- Dopo l'invio non si può più rispondere
  assert public.save_answer(a1.id, v_qid, null, null) = 'CLOSED', 'risposta accettata dopo invio';

  -- Caso 2: 60 errate => -12,00
  a2 := public.start_attempt(v_p2, null, null);
  for q in select id from public.questions where test_version_id = v_ver loop
    perform public.save_answer(a2.id, q.id,
      (select id from public.options where question_id = q.id and label = 'C'), null);
  end loop;
  r := public.finalize_attempt(a2.id, 'participant');
  assert r.total_score = -12.00, 'punteggio caso 2 errato: ' || r.total_score;

  -- Caso 3: nessuna risposta => 0, chiusura per scadenza
  a3 := public.start_attempt(v_p3, null, null);
  r := public.finalize_attempt(a3.id, 'timeout');
  assert r.total_score = 0 and r.blank_count = 60 and r.finalized_by = 'timeout', 'caso 3 errato';

  -- Opzione di un'altra domanda => INVALID
  -- (verificato su un tentativo aperto: ne creiamo uno nuovo)
  insert into public.participants (email, full_name, role) values
    ('scoring4@example.invalid', 'Test Quattro', 'functional') returning id into v_p1;
  a1 := public.start_attempt(v_p1, null, null);
  select id into v_opt from public.options
   where question_id <> a1.question_order[1] and question_id = any (a1.question_order) limit 1;
  assert public.save_answer(a1.id, a1.question_order[1], v_opt, null) = 'INVALID',
    'opzione di altra domanda accettata';

  raise notice 'OK: tutti i controlli superati';
end $$;

rollback;
