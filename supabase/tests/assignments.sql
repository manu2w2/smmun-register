begin;
insert into delegation.editions values ('staging-2027',false,'2027-05-14',10000,20000,
    'Prueba','finanzas@example.test','https://example.test','v1','https://example.test','v1','v1','Prueba','Prueba');
insert into mail.settings values ('staging-2027','test');
do $$
begin
    assert not has_function_privilege('anon','public.staging_assignment_desk()','execute');
    assert not has_function_privilege('authenticated','delegation.staging_finance_action(text,text,jsonb)','execute');
    begin
        perform public.staging_assignment_desk();
        raise exception 'unauthorized access';
    exception when insufficient_privilege then null; end;
end $$;
do $$
declare
    staff uuid:=gen_random_uuid();
    a uuid; b uuid; other uuid; r uuid; f uuid; person bigint;
    p jsonb; j jsonb; result jsonb;
begin
    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous)
      values(staff,'{"panel_role":"finance","staging_operator":true}',false);
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    values('staging-2027','CSNU','México','País',true) returning id into a;
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    values('staging-2027','OMS','Chile','País',false) returning id into b;
    p:=jsonb_build_object('participants','[{"email":"sol@example.test","firstName":"Sol","lastName":"Pino"}]'::jsonb,'responsible',0,
      'preferences',jsonb_build_array(jsonb_build_object('committee','CSNU','ids',jsonb_build_array(a))));
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status,receipt_path,expected_amount)
    values('staging-2027',gen_random_uuid(),'test',p,false,'in_review','test/receipt',20000)
    returning internal_number,folio into person,f;
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status,receipt_path,expected_amount)
    values('staging-2027',gen_random_uuid(),'other',p,false,'in_review','test/other',20000) returning folio into other;
    begin
        perform public.staging_panel_action('reserve',f::text,jsonb_build_object('representation',a));
        raise exception 'unpaid reservation accepted';
    exception when invalid_parameter_value then null; end;
    perform public.staging_panel_action('participant_approve',f::text);
    assert (select payment_status='approved' from delegation.submissions where internal_number=person);
    assert public.staging_panel_assignment_status()->>'pending'='1';
    assert delegation.run_staging_batch(false)->>'placed'='0';
    begin
        perform public.staging_panel_action('confirm',f::text);
        raise exception 'confirmation without reservation';
    exception when invalid_parameter_value then null; end;
    result:=public.staging_panel_batch();
    raise notice 'Manual batch: %',result;
    assert result->>'placed'='1';
    assert (select representation=a and not confirmed from delegation.placements where submission=person);
    assert not exists(select from mail.jobs);
    assert public.staging_panel_batch()->>'placed'='0';
    perform public.staging_panel_action('participant_approve',other::text);
    begin
        perform public.staging_panel_action('reserve',other::text,jsonb_build_object('representation',a));
        raise exception 'reserved twice';
    exception when invalid_parameter_value or unique_violation then null; end;
    assert public.staging_assignment_desk()->'runs'->0->'ranks'='[1,0,0]'::jsonb;
    perform public.staging_panel_action('reserve',f::text,jsonb_build_object('expected',a,'representation',b,'reason','Revisión'));
    begin
        perform public.staging_panel_action('confirm',f::text,jsonb_build_object('expected',a));
        raise exception 'stale confirmation succeeded';
    exception when raise_exception then assert sqlerrm='stale_assignment'; end;
    assert not exists(select from mail.jobs);
    perform public.staging_panel_action('reserve',f::text,jsonb_build_object('expected',b,'representation',a));
    perform public.staging_panel_action('confirm',f::text,jsonb_build_object('expected',a));
    perform public.staging_panel_action('confirm',f::text,jsonb_build_object('expected',a));
    assert (select count(*)=1 from delegation.panel_audit where operation='confirm');
    assert (select count(*)=1 from mail.jobs);
    begin
        perform public.staging_panel_action('reserve',f::text,jsonb_build_object('expected',a,'representation',b,'reason','Antigua'));
        raise exception 'stale reserve succeeded';
    exception when raise_exception then assert sqlerrm='stale_assignment'; end;
    assert (select confirmed from delegation.placements where submission=person);
    assert not (select disponible from catalog.representations where id=a);
    j:=mail.claim('staging-2027','test');
    assert j->>'recipient'='sol@example.test' and j->>'representation'='México' and j->>'committee'='CSNU' and j->>'correction'='false';
    assert public.staging_assignment_desk()->'mail'->0->>'recipient'='sol@example.test';
    assert public.staging_assignment_desk()->'changes'->0->>'seat'=a::text;
    assert public.staging_panel_batch()->>'placed'='0';
    assert public.staging_assignment_desk()->'runs'->0->'missed' ? other::text;
    perform mail.finish((j->>'id')::uuid,1,'accepted','test-assignment',null);
    begin
        perform public.staging_panel_action('reserve',other::text,jsonb_build_object('representation',a));
        raise exception 'occupied twice';
    exception when invalid_parameter_value or no_data_found then null; end;
    begin
        perform public.staging_panel_action('reserve',f::text,jsonb_build_object('expected',a,'wasConfirmed',true,'representation',b));
        raise exception 'no reason accepted';
    exception when invalid_parameter_value then null; end;
    perform public.staging_panel_action('reserve',f::text,jsonb_build_object('expected',a,'wasConfirmed',true,'representation',b,'reason','Cambio de prueba'));
    assert (select disponible from catalog.representations where id=a);
    assert not (select disponible from catalog.representations where id=b);
    j:=mail.claim('staging-2027','test');
    assert j->>'correction'='true' and j->>'committee'='OMS' and j->>'representation'='Chile';
    raise notice 'Correction: % / %, previous seat released',j->>'committee',j->>'representation';
    assert mail.claim('staging-2027','test') is null;
    perform public.staging_panel_action('reserve',other::text,jsonb_build_object('representation',a));
    assert (select count(*)=2 from delegation.placements);
    perform mail.finish((j->>'id')::uuid,1,'accepted','test-correction',null);
    perform public.staging_panel_action('cancel_assignment',f::text,jsonb_build_object('expected',b));
    assert (select not confirmed and representation=b from delegation.placements where submission=person);
    assert (select disponible from catalog.representations where id=b);
    assert public.staging_assignment_desk()#>>'{changes,0,action}'='cancel_assignment';
    begin
        perform public.staging_panel_action('delete_registration',f::text,jsonb_build_object('confirmation',f));
        raise exception 'finance deleted a registration';
    exception when insufficient_privilege then null; end;
    update auth.users set raw_app_meta_data='{"panel_role":"technology"}' where id=staff;
    begin
        perform public.staging_panel_action('delete_registration',f::text,jsonb_build_object('confirmation',other));
        raise exception 'wrong confirmation accepted';
    exception when insufficient_privilege then null; end;
    perform public.staging_panel_action('delete_registration',f::text,jsonb_build_object('confirmation',f));
    assert not exists(select from delegation.submissions where folio=f);
    assert not exists(select from mail.jobs where submission=person);
    assert exists(select from delegation.submissions where folio=other);
    assert (select count(*)=1 from delegation.placements);
end $$;
rollback;

-- Shared MAJOR regions are one catalog row but two independent registrations.
begin;
insert into delegation.editions values ('staging-2027',true,'2027-05-14',10000,20000,
    'Prueba','finanzas@example.test','https://example.test','v1','https://example.test','v1','v1','Prueba','Prueba');
do $$
declare
    staff uuid:=gen_random_uuid();
    region uuid; second_region uuid; folios uuid[]; missing uuid; pair_folio uuid;
    prefs jsonb; snapshot jsonb; result jsonb;
    i integer;
begin
    assert not catalog.allows_pair('MAJOR','Región','América Latina',true);
    assert not catalog.allows_pair('Corte IDH','Persona','Juez',true);
    assert not catalog.allows_pair('Cruz Roja','País','México',true);
    assert not catalog.allows_pair('CDPD','País','México',true);
    assert catalog.allows_pair('COMEST','Organización','UNESCO',false);
    assert not catalog.allows_pair('COMEST','Persona','Experto',true);
    assert catalog.allows_pair('FIDA','País','México',false);
    assert catalog.allows_pair('CSNU','País','México',false);
    assert catalog.allows_pair('UNAOC','País','México',false);
    assert not catalog.allows_pair('UNAOC','Líder','Ejemplo',true);
    assert not catalog.allows_pair('UNAOC','Persona','Ejemplo',true);
    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(staff,'{"panel_role":"finance","staging_operator":true}',false);
    -- The source can still contain MAJOR=SI; both preview and apply use the effective rule.
    result:=catalog.import_representations('staging-2027',
        '[{"source_line":2,"committee":"MAJOR","representation_name":"América Latina","representation_type":"Región","allows_co_delegation":true}]',true,false);
    assert result->>'altas'='1';
    select id into strict region from catalog.representations where committee='MAJOR' and edition='staging-2027';
    assert (select assignment_capacity=2 and not allows_co_delegation from catalog.representations where id=region);
    result:=catalog.import_representations('staging-2027',
        '[{"source_line":2,"committee":"MAJOR","representation_name":"América Latina","representation_type":"Región","allows_co_delegation":true}]',true,false);
    assert result->>'escritas'='0';
    assert delegation.snapshot('staging-2027',1)->>'hasCapacity'='true';
    assert delegation.snapshot('staging-2027',2)->'options'='[]'::jsonb;
    prefs:=jsonb_build_array(jsonb_build_object('committee','MAJOR','ids',jsonb_build_array(region)));
    for i in 1..3 loop
        insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
        values('staging-2027',gen_random_uuid(),'test',jsonb_build_object('participants','[{}]'::jsonb,'preferences',prefs),false,'approved');
    end loop;
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
    values('staging-2027',gen_random_uuid(),'pair',jsonb_build_object('participants','[{},{}]'::jsonb,'preferences',prefs),false,'approved') returning folio into pair_folio;
    assert delegation.run_staging_batch(true)->>'placed'='2';
    assert (select count(*)=2 and sum(people)=2 from delegation.placements where representation=region);
    select array_agg(s.folio order by s.internal_number) into folios from delegation.submissions s
        join delegation.placements p on p.submission=s.internal_number where p.representation=region;
    select folio into strict missing from delegation.submissions s where fingerprint='test' and not exists
        (select from delegation.placements where submission=s.internal_number);
    begin
        perform public.staging_panel_action('reserve',missing::text,jsonb_build_object('representation',region));
        raise exception 'MAJOR accepted a third reservation';
    exception when invalid_parameter_value then null; end;
    assert delegation.snapshot('staging-2027',1)->>'hasCapacity'='false';
    assert jsonb_array_length(delegation.snapshot('staging-2027',1)->'options')=1;
    perform public.staging_panel_action('confirm',folios[1]::text,jsonb_build_object('expected',region));
    assert (select disponible from catalog.representations where id=region);
    assert jsonb_array_length(delegation.snapshot('staging-2027',1)->'options')=1;
    perform public.staging_panel_action('confirm',folios[2]::text,jsonb_build_object('expected',region));
    assert not (select disponible from catalog.representations where id=region);
    assert delegation.snapshot('staging-2027',1)->'options'='[]'::jsonb;
    snapshot:=public.staging_panel_snapshot('catalogo')->'representations';
    assert jsonb_array_length(snapshot)=1 and snapshot->0->>'confirmed_count'='2';
    snapshot:=public.staging_panel_snapshot('resumen_presentacion')->'committees'->0;
    assert snapshot->>'total'='2' and snapshot->>'occupied'='2' and snapshot->>'people'='2';
    perform public.staging_panel_action('cancel',folios[2]::text,'{"reason":"Prueba"}');
    assert delegation.snapshot('staging-2027',1)->>'hasCapacity'='true';
    begin
        perform public.staging_panel_action('reserve',pair_folio::text,jsonb_build_object('representation',region));
        raise exception 'MAJOR accepted a pair';
    exception when invalid_parameter_value then null; end;
    perform public.staging_panel_action('reserve',missing::text,jsonb_build_object('representation',region));
    assert (select count(*)=2 from delegation.placements where representation=region);
    perform public.staging_panel_action('confirm',missing::text,jsonb_build_object('expected',region));
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values('staging-2027','MAJOR','Europa','Región',false) returning id into second_region;
    perform public.staging_panel_action('reserve',folios[1]::text,jsonb_build_object('expected',region,'wasConfirmed',true,
        'representation',second_region,'reason','Cambio de prueba'));
    assert (select count(*)=1 from delegation.placements where representation=region);
    assert (select disponible from catalog.representations where id=region);
    assert (select disponible from catalog.representations where id=second_region);
end $$;
rollback;

-- Corte: eight individual assignments can share a representation, but never a pair.
begin;
insert into delegation.editions values ('staging-2027',true,'2027-05-14',10000,20000,
    'Prueba','finanzas@example.test','https://example.test','v1','https://example.test','v1','v1','Prueba','Prueba');
do $$
declare
    staff uuid:=gen_random_uuid();
    seat uuid; folios uuid[]; missing uuid; pair_folio uuid;
    prefs jsonb; i integer;
begin
    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(staff,'{"panel_role":"finance","staging_operator":true}',false);
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values('staging-2027','Corte IDH','Representación de prueba','Persona',true) returning id into seat;
    assert (select assignment_capacity=8 and not allows_co_delegation from catalog.representations where id=seat);
    assert delegation.snapshot('staging-2027',2)->'options'='[]'::jsonb;
    prefs:=jsonb_build_array(jsonb_build_object('committee','Corte IDH','ids',jsonb_build_array(seat)));
    for i in 1..9 loop
        insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
        values('staging-2027',gen_random_uuid(),'individual',jsonb_build_object('participants','[{}]'::jsonb,'preferences',prefs),false,'approved');
    end loop;
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
        values('staging-2027',gen_random_uuid(),'pair',jsonb_build_object('participants','[{},{}]'::jsonb,'preferences',prefs),false,'approved') returning folio into pair_folio;
    assert delegation.run_staging_batch(true)->>'placed'='8';
    assert (select count(*)=8 and sum(people)=8 from delegation.placements where representation=seat);
    select array_agg(s.folio order by s.internal_number) into folios from delegation.submissions s
        join delegation.placements p on p.submission=s.internal_number where p.representation=seat;
    select folio into strict missing from delegation.submissions s where fingerprint='individual' and not exists
        (select from delegation.placements where submission=s.internal_number);
    begin
        perform public.staging_panel_action('reserve',missing::text,jsonb_build_object('representation',seat));
        raise exception 'Corte accepted a ninth reservation';
    exception when invalid_parameter_value then null; end;
    for i in 1..7 loop
        perform public.staging_panel_action('confirm',folios[i]::text,jsonb_build_object('expected',seat));
        assert (select disponible from catalog.representations where id=seat);
    end loop;
    assert jsonb_array_length(delegation.snapshot('staging-2027',1)->'options')=1;
    perform public.staging_panel_action('confirm',folios[8]::text,jsonb_build_object('expected',seat));
    assert not (select disponible from catalog.representations where id=seat);
    assert jsonb_array_length(delegation.snapshot('staging-2027',1)->'options')=1;
    assert delegation.snapshot('staging-2027',1)->>'hasCapacity'='false';
    perform public.staging_panel_action('cancel',folios[8]::text,'{"reason":"Prueba"}');
    assert delegation.snapshot('staging-2027',1)->>'hasCapacity'='true';
    begin
        perform public.staging_panel_action('reserve',pair_folio::text,jsonb_build_object('representation',seat));
        raise exception 'Corte accepted a pair';
    exception when invalid_parameter_value then null; end;
    perform public.staging_panel_action('reserve',missing::text,jsonb_build_object('representation',seat));
    assert (select count(*)=8 from delegation.placements where representation=seat);
end $$;
rollback;

-- Full Corte roles stay visible. Both intake paths require one role.
begin;
insert into delegation.editions values ('staging-2027',true,'2027-05-14',10000,20000,
    'Prueba','finanzas@example.test','https://example.test','v1','https://example.test','v1','v1','Prueba','Prueba');
do $$
declare
    staff uuid:=gen_random_uuid();
    seat uuid;
    person bigint;
    roles uuid[]:='{}';
    snapshot jsonb;
    data jsonb;
    result jsonb;
    role_name text;
begin
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(staff,'{"panel_role":"finance"}',false);
    foreach role_name in array array['Representantes del Estado','Representantes de las víctimas'] loop
        insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values('staging-2027','Corte IDH',role_name,'Representante',false) returning id into seat;
        roles:=array_append(roles,seat);
    end loop;
    foreach seat in array roles loop
        for i in 1..8 loop
            insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
            values('staging-2027',gen_random_uuid(),'c7','{"participants":[{}],"preferences":[]}',false,'approved')
            returning internal_number into person;
            insert into delegation.placements(representation,submission,people,confirmed) values(seat,person,1,true);
        end loop;
        update catalog.representations set disponible=false where id=seat;
        snapshot:=delegation.snapshot('staging-2027',1);
        assert jsonb_array_length(snapshot->'options')=2;
        assert (snapshot->>'hasCapacity')::boolean=(seat=roles[1]);
        assert delegation.staging_manual_status(staff,1)=delegation.status('staging-2027',1,false);
        assert delegation.snapshot('staging-2027',2)->'options'='[]'::jsonb;
    end loop;
    data:=delegation.status('staging-2027',1,false) ||
        '{"participants":[{"email":"c7@example.invalid","birthDate":"2010-01-01"}],"consent":true,"waitlisted":true,"preferences":[]}'::jsonb;
    assert delegation.submit('staging-2027',gen_random_uuid(),'c7',null,data,'{}')->>'error'='preferences_changed';
    data:=jsonb_set(data,'{preferences}',jsonb_build_array(
        jsonb_build_object('committee','Corte IDH','ids',jsonb_build_array(roles[1]))));
    result:=delegation.submit('staging-2027',gen_random_uuid(),'c7',null,data,'{}');
    assert result->>'waitlisted'='true';
    assert exists(select from delegation.submissions where folio=(result->>'folio')::uuid
        and payload->'preferences'=data->'preferences' and receipt_path is null);
    result:=delegation.staging_manual_submit(staff,gen_random_uuid(),'c7',null,data,'{}');
    assert result->>'waitlisted'='true';
    data:=data||jsonb_build_object('preferences',jsonb_build_array(jsonb_build_object('committee','Corte IDH','ids',to_jsonb(roles))));
    assert delegation.submit('staging-2027',gen_random_uuid(),'c7',null,data,'{}')->>'error'='preferences_changed';
    data:=jsonb_set(data,'{preferences,0,ids}',jsonb_build_array(gen_random_uuid()));
    assert delegation.submit('staging-2027',gen_random_uuid(),'c7',null,data,'{}')->>'error'='preferences_changed';
end $$;
rollback;

-- Historical numbered Corte slots reconcile to the same two sides without
-- losing registrations, preference order, active placements or pending mail.
begin;
insert into delegation.editions values ('staging-2027',true,'2027-05-14',10000,20000,
    'Prueba','finanzas@example.test','https://example.test','v1','https://example.test','v1','v1','Prueba','Prueba');
insert into mail.settings values ('staging-2027','test');
do $$
declare
    staff uuid:=gen_random_uuid();
    victim1 uuid; victim2 uuid; state1 uuid; state2 uuid;
    confirmed_person bigint; reserved_person bigint; folio uuid; job_id uuid;
    preferences jsonb; result jsonb;
begin
    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(staff,'{"panel_role":"finance","staging_operator":true}',false);
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values('staging-2027','Corte IDH','Representantes de las víctimas — plaza 1','Representante',false) returning id into victim1;
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values('staging-2027','Corte IDH','Representantes de las víctimas — plaza 2','Representante',false) returning id into victim2;
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values('staging-2027','Corte IDH','Representantes del Estado — plaza 1','Representante',false) returning id into state1;
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values('staging-2027','Corte IDH','Representantes del Estado — plaza 2','Representante',false) returning id into state2;
    preferences:=jsonb_build_array(jsonb_build_object('committee','Corte IDH','ids',jsonb_build_array(victim2,state2,victim1)));
    insert into delegation.submissions as s(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
        values('staging-2027',gen_random_uuid(),'original-fingerprint',jsonb_build_object('participants',
            '[{"firstName":"Sol","lastName":"Prueba","email":"sol@example.test"}]'::jsonb,'preferences',preferences),false,'approved')
        returning s.internal_number,s.folio into confirmed_person,folio;
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
        values('staging-2027',gen_random_uuid(),'reserved',jsonb_build_object('participants','[{}]'::jsonb,'preferences',preferences),false,'approved')
        returning internal_number into reserved_person;
    insert into delegation.placements(representation,submission,people,confirmed) values
        (victim2,confirmed_person,1,true),(victim1,reserved_person,1,false);
    update catalog.representations set disponible=false where id=victim2;
    select id into strict job_id from mail.jobs where submission=confirmed_person and kind='assignment';
    insert into delegation.panel_audit(actor,operation,subject,detail)
        values(staff,'reserve',folio::text,jsonb_build_object('representation',victim2,'previous_representation',state2));

    perform catalog.consolidate_corte_slots();
    assert (select count(*)=2 from catalog.representations where edition='staging-2027' and committee='Corte IDH');
    assert (select representation_name='Representantes de las víctimas' and assignment_capacity=8 and disponible
        from catalog.representations where id=victim1);
    assert (select representation_name='Representantes del Estado' and assignment_capacity=8
        from catalog.representations where id=state1);
    assert (select representation=victim1 and confirmed from delegation.placements where submission=confirmed_person);
    assert (select representation=victim1 and not confirmed from delegation.placements where submission=reserved_person);
    assert (select fingerprint='original-fingerprint' and payload->'preferences'->0->'ids'=jsonb_build_array(victim1,state1)
        from delegation.submissions where internal_number=confirmed_person);
    assert (select count(*)=1 from mail.jobs where submission=confirmed_person and kind='assignment');
    assert (select representation=victim1 and state='pending' from mail.jobs where id=job_id);
    assert (select canonical_id=victim1 and legacy_name='Representantes de las víctimas — plaza 2'
        from catalog.representation_merges where legacy_id=victim2);
    assert (select detail->>'representation'=victim2::text from delegation.panel_audit where subject=folio::text);
    assert public.staging_assignment_desk()->'changes'->0->>'seat'=victim1::text;
    assert public.staging_assignment_desk()->'changes'->0->>'previous'=state1::text;
    result:=catalog.import_representations('staging-2027','[
        {"source_line":2,"committee":"Corte IDH","representation_name":"Representantes de las víctimas","representation_type":"Representante","allows_co_delegation":false},
        {"source_line":3,"committee":"Corte IDH","representation_name":"Representantes del Estado","representation_type":"Representante","allows_co_delegation":false}
    ]',true,false);
    assert result->>'iguales'='2' and result->>'ausentes'='0' and result->>'escritas'='0';
    perform catalog.consolidate_corte_slots();
    assert (select count(*)=4 from catalog.representation_merges where edition='staging-2027');
end $$;
rollback;

-- Cambiar los límites después del alta no altera el orden de preferencias guardado.
begin;
insert into delegation.editions(edition,starts_on,payment_instructions,privacy_url,rules_version)
values ('staging-2027','2027-05-14','Prueba','/privacidad/','v1');
do $$
declare
    staff uuid := gen_random_uuid();
    preferences jsonb;
    chosen uuid;
    result jsonb;
    data jsonb;
begin
    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(staff,'{"panel_role":"finance"}',false);
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    select 'staging-2027',committee,'País '||n,'País',false
    from unnest(array['A','B','C','D']) committee cross join generate_series(1,12) n;
    select jsonb_agg(jsonb_build_object('committee',committee,'ids',ids) order by committee)
    into preferences from (
        select committee,jsonb_agg(id order by length(representation_name),representation_name) ids
        from catalog.representations where edition='staging-2027' group by committee
    ) options;
    chosen := (preferences#>>'{0,ids,11}')::uuid;
    update delegation.editions set max_committee_preferences=4,max_delegation_preferences=12;
    insert into delegation.modality_limits values ('staging-2027',1,true,'waitlist');
    insert into delegation.official_codes(digest,edition,official_delegation,roster_name,first_name,last_name)
    values (repeat('a',64),'staging-2027',gen_random_uuid(),'Ana Uno','Ana','Uno');
    data := delegation.staging_manual_status(staff,1,true);
    assert data->>'state'='waitlist' and data->>'paymentRequired'='false' and data->>'amount' is null;
    assert delegation.staging_manual_status(staff,1,false)->>'state'='open';
    assert delegation.status('staging-2027',1,true)->>'open'='false';
    data := data || '{"participants":[{"birthDate":"2010-01-01","email":"ana@example.invalid"}],"consent":true,"waitlisted":true}'
        || jsonb_build_object('preferences',preferences);
    result := delegation.staging_manual_submit(staff,gen_random_uuid(),'official',null,data,array[repeat('a',64)]);
    assert result->>'waitlisted'='true';
    assert public.staging_panel_assignment_status()->>'pending'='0';
    assert public.staging_assignment_desk()#>>'{rows,0,batchHeld}'='true';
    assert delegation.run_staging_batch(true)->>'examined'='0';

    delete from delegation.modality_limits where edition='staging-2027';
    update delegation.editions set max_committee_preferences=3,max_delegation_preferences=3;
    update catalog.representations set disponible=false where edition='staging-2027'
        and not (id=chosen or (committee='B' and representation_name='País 1'));
    assert public.staging_panel_assignment_status()->>'pending'='1';
    assert delegation.run_staging_batch(true)->>'placed'='1';
    assert exists(select from delegation.placements where representation=chosen);

    update catalog.representations set disponible=committee='D' where edition='staging-2027';
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
    values ('staging-2027',gen_random_uuid(),'fourth',data,false,'approved');
    assert delegation.run_staging_batch(true)->>'placed'='1';
    assert public.staging_assignment_desk()#>'{runs,0,ranks}'='[0,0,0,1]'::jsonb;
    assert public.staging_assignment_desk()#>'{runs,1,ranks}'='[1,0,0,0]'::jsonb;
end $$;
rollback;
