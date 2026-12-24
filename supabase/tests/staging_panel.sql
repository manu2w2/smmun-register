begin;

insert into delegation.editions values ('staging-2027',false,'2027-05-14',10000,20000,
    'Prueba','finanzas@example.test','https://example.test','v1','https://example.test','v1','v1','Prueba','Prueba');
insert into catalog.representations (edition,committee,representation_name,representation_type,allows_co_delegation)
select 'staging-2027', 'Comité ' || c, 'Representación ' || i, 'País', true
from generate_series(1,3) c cross join generate_series(1,4) i;

do $test$
declare
    prefs jsonb;
    outcome jsonb;
begin
    select jsonb_agg(jsonb_build_object('committee', committee, 'ids', options) order by committee)
    into prefs from (
        select committee, jsonb_agg(id order by representation_name) options
        from catalog.representations where edition='staging-2027' group by committee
    ) committees;

    insert into delegation.submissions (edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
    select 'staging-2027',gen_random_uuid(),'prueba',
        jsonb_build_object('preferences',prefs,'participants','[{}]'::jsonb), false,'approved'
    from generate_series(1,9);
    insert into delegation.submissions (edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
    values ('staging-2027',gen_random_uuid(),'prueba',jsonb_build_object('preferences',prefs,'participants','[{},{}]'::jsonb),false,'in_review');

    outcome := delegation.run_staging_batch(false);
    if outcome <> '{"examined":0,"placed":0}'::jsonb then raise exception 'El umbral incluyó un pago en revisión'; end if;
    update delegation.submissions set payment_status='approved' where edition='staging-2027' and payment_status='in_review';

    outcome := delegation.run_staging_batch(false);
    if outcome <> '{"examined":10,"placed":10}'::jsonb then raise exception 'El décimo pago no produjo el lote esperado: %',outcome; end if;
    if exists (
        select 1 from delegation.placements p join catalog.representations r on r.id=p.representation
        where r.edition='staging-2027' group by r.committee having count(*) not between 3 and 4
    ) then raise exception 'Las plazas del lote quedaron desbalanceadas'; end if;
    if delegation.run_staging_batch(false) <> '{"examined":0,"placed":0}'::jsonb then
        raise exception 'Un reintento volvió a consumir el lote';
    end if;

    insert into delegation.submissions (edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
    values ('staging-2027',gen_random_uuid(),'prueba',jsonb_build_object('preferences',prefs,'participants','[{}]'::jsonb),false,'approved');
    if delegation.run_staging_batch(true) <> '{"examined":1,"placed":1}'::jsonb then
        raise exception 'El lote manual no procesó la solicitud restante';
    end if;

    begin
        update catalog.representations r set allows_co_delegation=false
        where exists (select 1 from delegation.placements p where p.representation=r.id and p.people=2);
        raise exception 'Se eliminó la compatibilidad de una pareja con plaza asignada';
    exception when check_violation then
        null;
    end;
end;
$test$;

do $test$
declare
    staff uuid := gen_random_uuid();
    original delegation.submissions%rowtype;
    updated delegation.submissions%rowtype;
    seat uuid;
begin
    if has_function_privilege('anon','public.staging_correct_name(uuid,integer,text,text,text)','execute') then
        raise exception 'Corrección expuesta al público';
    end if;
    select * into strict original from delegation.submissions
      where edition='staging-2027' and jsonb_array_length(payload->'participants')=2;
    select representation into strict seat from delegation.placements where submission=original.internal_number;
    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(staff,'{"panel_role":"unknown"}',false);
    begin
        perform public.staging_correct_name(original.folio,1,'','Ana','Prueba');
        raise exception 'Operador sin permiso';
    exception when insufficient_privilege then null;
    end;
    update auth.users set raw_app_meta_data='{"panel_role":"finance","staging_operator":true}' where id=staff;
    perform public.staging_correct_name(original.folio,1,'','Ana','Prueba');
    select * into strict updated from delegation.submissions where folio=original.folio;
    if updated.payload is distinct from jsonb_set(original.payload,'{participants,1}','{"firstName":"Ana","lastName":"Prueba"}')
       or updated.payment_status is distinct from original.payment_status
       or updated.fingerprint is distinct from original.fingerprint
       or seat is distinct from (select representation from delegation.placements where submission=original.internal_number)
       or not exists (select from delegation.panel_audit where operation='correct_name' and actor=staff
          and subject=original.folio::text and detail='{"participant":2}') then
        raise exception 'Corrección incompleta o cambios colaterales';
    end if;
    begin
        perform public.staging_correct_name(original.folio,1,'','Otro','Nombre');
        raise exception 'No se detectó la versión obsoleta' using errcode='23514';
    exception when sqlstate 'P0001' then
        if sqlerrm <> 'stale_registration' then raise; end if;
    end;
end;
$test$;

do $test$
declare
    staff uuid := gen_random_uuid();
    key uuid := gen_random_uuid();
    data jsonb := '{"edition":"staging-2027","kind":"initial","consent":true,
        "unitAmount":10000,"contact":{"institution":"Prueba"},"roster":[{"firstName":"Una","lastName":"persona"}]}';
    result jsonb;
    request_id uuid;
begin
    if has_function_privilege('authenticated','faculty.staging_manual_submit(uuid,uuid,text,text,jsonb)','execute')
       or has_function_privilege('anon','faculty.staging_manual_submit(uuid,uuid,text,text,jsonb)','execute')
       or not has_function_privilege('faculty_intake','faculty.staging_manual_submit(uuid,uuid,text,text,jsonb)','execute')
        then raise exception 'Permisos de alta incorrectos'; end if;
    insert into faculty.editions values ('staging-2027',true,10000,'Prueba','https://example.test','v1');
    assert faculty.submit('staging-2027',gen_random_uuid(),'public','faculty/public',
        data || '{"edition":"SMMUN 2027 · Prueba"}')->>'error'='review_changed';
    update faculty.editions set is_open=false where edition='staging-2027';
    begin
        perform faculty.staging_manual_submit(staff,key,'test','faculty/'||gen_random_uuid(),data);
        raise exception 'Operador desconocido';
    exception when insufficient_privilege then null; end;
    insert into auth.users(id,raw_app_meta_data,is_anonymous)
    values(staff,'{"panel_role":"finance","staging_operator":true}',false);
    perform set_config('request.jwt.claim.sub',staff::text,true);
    result := faculty.staging_manual_submit(staff,key,'test','faculty/'||gen_random_uuid(),data || '{"unitAmount":123}');
    if result->>'error' is distinct from 'review_changed' then raise exception 'Tarifa obsoleta'; end if;
    result := faculty.staging_manual_submit(staff,key,'test','faculty/'||gen_random_uuid(),data);
    if result->>'folio' is null or (faculty.staging_manual_submit(staff,key,'test','faculty/'||gen_random_uuid(),data)->>'replay')
       is distinct from 'true' or (select count(*) from delegation.panel_audit where operation='manual_faculty')<>1
       or (select is_open from faculty.editions where edition='staging-2027') then raise exception 'Alta incorrecta'; end if;
    select id into strict request_id from faculty.requests where manual_actor=staff and people=1
        and expected_amount=10000 and payment_status='in_review';
    if exists(select from delegation.official_codes where faculty_request_id=request_id) then raise exception 'Emisión prematura'; end if;
    -- A missing active key must roll back both issuance and the payment.
    begin
        update vault.secrets set name='test_archived_finance_key' where name='staging_finance_active';
        perform public.staging_panel_action('faculty_approve', request_id::text);
        raise exception 'Aprobación sin clave';
    exception when no_data_found then null; end;
    if exists(select from delegation.official_codes where faculty_request_id=request_id)
        or not exists(select from faculty.requests where id=request_id and payment_status='in_review')
        then raise exception 'Aprobación parcial'; end if;
    set local role authenticated;
    result := public.staging_panel_action('faculty_approve', request_id::text);
    if jsonb_array_length(result->'codes')<>1 then raise exception 'Códigos incorrectos'; end if;
    if (public.staging_panel_action('faculty_approve',request_id::text)->'codes') <> '[]'::jsonb
        or public.staging_finance_codes(request_id)->0->>'code' is distinct from result->'codes'->0->>'code'
        or public.staging_finance_codes(request_id)->0->>'status' is distinct from 'Disponible'
        then raise exception 'Consulta o reintento incorrecto'; end if;
    reset role;
    assert exists(select from delegation.official_codes where faculty_request_id=request_id and first_name='Una' and last_name='persona');
    if not exists(select from delegation.panel_audit where actor=staff and operation='faculty_codes'
        and subject=request_id::text and detail='{}') then raise exception 'Falta auditoría'; end if;
    begin
        perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
        perform public.staging_finance_codes(request_id);
        raise exception 'Consulta sin permiso';
    exception when insufficient_privilege then null; end;
    -- Simulate an older payment without a recoverable value.
    update delegation.official_codes set sealed_code=null, sealing_key=null where faculty_request_id=request_id;
    if public.staging_finance_codes(request_id)->0->>'code' is not null or not exists(
        select from delegation.official_codes where faculty_request_id=request_id and not revoked
        and digest=encode(sha256(convert_to(result->'codes'->0->>'code','UTF8')),'hex'))
        then raise exception 'Se alteró el código histórico'; end if;
    perform public.staging_panel_action('faculty_refund',request_id::text,'{"reason":"Ensayo"}');
    if public.staging_finance_codes(request_id)->0->>'status' is distinct from 'Revocado'
        then raise exception 'No se reflejó la revocación'; end if;
end;
$test$;

rollback;

-- A separate edition and accounts without legacy flags.
begin;
insert into delegation.editions values ('our-spark-2027',false,'2027-05-14',10000,20000,
    'Pago','finance@example.test','https://example.test','v1','https://example.test','v1','v1','Aviso','Consentimiento');
insert into faculty.editions values ('our-spark-2027',false,10000,'Pago','https://example.test','v1');
do $roles$
declare
    actor uuid := gen_random_uuid();
    profile text;
    person uuid;
    administrative boolean;
begin
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(actor,'{}',false);
    perform set_config('request.jwt.claim.sub',actor::text,true);
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status,receipt_path)
    values('our-spark-2027',gen_random_uuid(),'qa','{"participants":[{}],"preferences":[]}',false,'in_review','qa.pdf')
    returning folio into person;
    foreach profile in array array['technology','secretary_general','finance','consultants'] loop
        administrative := profile in ('technology','secretary_general');
        update auth.users set raw_app_meta_data=jsonb_build_object('panel_role',profile) where id=actor;
        assert public.staging_panel_snapshot('resumen')->>'registros'='1';
        assert public.staging_panel_receipt_path('participant',person)='qa.pdf';
        assert delegation.staging_receipt_visible('qa.pdf');
        assert jsonb_array_length(public.staging_assignment_desk()->'rows')=1;
        perform public.staging_panel_action('tariffs','','{"individual":10000,"pair":20000,"faculty":10000}');
        begin
            perform public.staging_panel_action('delegation_open','','{"open":true}');
            assert administrative;
        exception when insufficient_privilege then assert not administrative; end;
        begin
            perform public.staging_panel_action('participant_approve',person::text);
            assert not administrative;
        exception when insufficient_privilege then assert administrative; end;
        if administrative then
            begin
                perform public.staging_finance_codes(gen_random_uuid());
                raise exception 'Unprivileged access to finance codes';
            exception when insufficient_privilege then null; end;
        end if;
    end loop;
    update auth.users set banned_until=now()+interval '1 hour' where id=actor;
    assert not delegation.staging_receipt_visible('qa.pdf');
    begin
        perform public.staging_panel_snapshot('registros');
        raise exception 'Suspended staff retained access';
    exception when insufficient_privilege then null; end;
end $roles$;

-- Case 31: a retry must not cancel the group or audit the action twice.
do $cancel_group$
declare
    target text := delegation.panel_edition();
    staff_id uuid := gen_random_uuid();
    group_id uuid;
    subject_id text;
    registration bigint;
    seat uuid;
    seats uuid[] := '{}';
    confirmed_seat boolean;
begin
    insert into auth.users(id,raw_app_meta_data,is_anonymous)
    values(staff_id,'{"panel_role":"finance"}',false);
    perform set_config('request.jwt.claim.sub',staff_id::text,true);
    insert into faculty.groups(edition,contact) values(target,'{"institution":"QA 31"}')
    returning id,folio::text into group_id,subject_id;

    foreach confirmed_seat in array array[true,false] loop
        insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation,disponible)
        values(target,'QA 31',gen_random_uuid()::text,'País',false,not confirmed_seat) returning id into seat;
        seats := array_append(seats,seat);
        insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
        values(target,gen_random_uuid(),'QA 31','{"participants":[{}],"preferences":[]}',false,'approved')
        returning internal_number into registration;
        insert into delegation.official_codes(digest,edition,official_delegation,roster_name,submission)
        values(encode(sha256(uuid_send(gen_random_uuid())),'hex'),target,group_id,'QA 31',registration);
        insert into delegation.placements(representation,submission,people,confirmed)
        values(seat,registration,1,confirmed_seat);
    end loop;

    begin
        perform public.staging_panel_action('faculty_cancel',subject_id,'{"reason":"  "}');
        raise exception 'Se aceptó una cancelación sin motivo';
    exception when invalid_parameter_value then null; end;
    assert (select count(*) from delegation.placements where representation=any(seats))=2;
    perform public.staging_panel_action('faculty_cancel',subject_id,'{"reason":"QA 31"}');
    begin
        perform public.staging_panel_action('faculty_cancel',subject_id,'{"reason":"Reintento"}');
        raise exception 'Se aceptó una segunda cancelación colectiva';
    exception when invalid_parameter_value then null; end;
    assert (select cancelled_at is not null from faculty.groups where id=group_id);
    assert (select count(*) from delegation.panel_audit where operation='faculty_cancel' and subject=subject_id)=1;
    assert exists(select from delegation.panel_audit where operation='faculty_cancel' and subject=subject_id
        and actor=staff_id and detail->>'reason'='QA 31');
    assert (select count(*) from delegation.official_codes c join delegation.submissions s on s.internal_number=c.submission
        where c.official_delegation=group_id and c.revoked and s.cancelled_at is not null)=2;
    assert not exists(select from delegation.placements where representation=any(seats));
    assert (select count(*) from catalog.representations where id=any(seats) and disponible)=2;
end $cancel_group$;
rollback;
