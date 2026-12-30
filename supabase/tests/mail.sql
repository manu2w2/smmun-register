begin;
insert into delegation.editions values ('staging-2027',false,'2027-05-14',10000,20000,
    'Prueba','finanzas@example.test','https://example.test','v1','https://example.test','v1','v1','Prueba','Prueba');
insert into faculty.editions values ('staging-2027',true,10000,'Prueba','https://example.test','v1');
insert into mail.settings(edition,mode,finance_recipient) values ('staging-2027','test','finance@example.test');

do $$
declare
    person bigint;
    a uuid;
    b uuid;
    colombia uuid;
    staff uuid:=gen_random_uuid();
    institution uuid;
    folio_group uuid;
    payment uuid;
    first_payment uuid;
    approval uuid;
    legacy uuid;
    deferred uuid;
    job jsonb;
    original jsonb;
    result jsonb;
begin
    assert not has_function_privilege('authenticated','mail.claim(text,text)','execute');
    assert not has_function_privilege('anon','public.resend_faculty_codes(uuid,uuid,boolean,integer)','execute');
    assert not has_function_privilege('anon','public.faculty_mail_overview(uuid,boolean)','execute');
    assert not has_function_privilege('anon','public.faculty_copy_code(uuid,boolean,uuid)','execute');
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,payment_status)
    values ('staging-2027',gen_random_uuid(),'test','{"participants":[{"email":"a@example.test"},{"email":"b@example.test"}]}',false,'approved')
    returning internal_number into person;
    insert into delegation.receipt_outbox(submission,recipient) values(person,'b@example.test');
    assert mail.claim('staging-2027','live') is null;
    job:=mail.claim('staging-2027','test');
    assert job->>'recipient'='b@example.test' and job->>'kind'='registration';
    assert jsonb_array_length(job->'participants')=2 and not (job->'participants'->0 ? 'email');
    assert mail.claim('staging-2027','test') is null;
    perform mail.finish((job->>'id')::uuid,1,'accepted','fake',null);
    assert mail.delivery('fake','delivered') and mail.delivery('fake','delivered');
    assert (select state='delivered' from mail.jobs where provider_id='fake');

    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    values ('staging-2027','ONU','A','Pais',true) returning id into a;
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    values ('staging-2027','ONU','B','Pais',true) returning id into b;
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    values ('staging-2027','CSNU','República de Colombia','País',true) returning id into colombia;
    update delegation.submissions set payload=payload || jsonb_build_object('preferences',
        jsonb_build_array(jsonb_build_object('committee','ONU','ids',jsonb_build_array(b,a)),
            jsonb_build_object('committee','CSNU','ids',jsonb_build_array(colombia))))
    where internal_number=person;
    select mail.payload(j) into strict job from mail.jobs j where j.submission=person and j.kind='registration';
    assert job #> '{preferences,0,options}' = '["B","A"]'::jsonb;
    assert job #>> '{preferences,1,options,0}' = 'República de Colombia — Esperanza Hernández Delgado (Colombia)';
    insert into delegation.placements values(a,person,2,false);
    assert mail.claim('staging-2027','test') is null;
    update delegation.placements set confirmed=true where submission=person;
    update delegation.placements set confirmed=true where submission=person;
    assert (select count(*)=2 from mail.jobs where kind='assignment');
    for i in 1..2 loop
        job:=mail.claim('staging-2027','test');
        assert job->>'representation'='A' and job->>'correction'='false';
        perform mail.finish((job->>'id')::uuid,1,'accepted','a'||i,null);
    end loop;
    update delegation.placements set representation=b where submission=person;
    job:=mail.claim('staging-2027','test');
    assert job->>'representation'='B' and job->>'correction'='true';
    perform mail.finish((job->>'id')::uuid,1,'pending',null,'network');
    delete from delegation.placements where submission=person;
    assert mail.claim('staging-2027','test') is null;

    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous)
    values(staff,'{"panel_role":"finance","staging_operator":true}',false);
    insert into faculty.groups(edition,contact) values('staging-2027','{"email":"faculty@example.test"}')
    returning id,folio into institution,folio_group;
    for i in 1..2 loop
        insert into faculty.requests(edition,group_id,kind,roster,roster_members,unit_amount,consent,receipt_path,idempotency_key,fingerprint)
        values('staging-2027',institution,case i when 1 then 'initial' else 'expansion' end,
            array(select 'Persona '||n from generate_series(1,case i when 1 then 20 else 5 end) n),
            (select jsonb_agg(jsonb_build_object('firstName','Persona','lastName',n::text) order by n)
                from generate_series(1,case i when 1 then 20 else 5 end) n),
            10000,true,'test/'||i,gen_random_uuid(),'test') returning id into payment;
        if i=1 then first_payment:=payment; end if;
        insert into faculty.receipt_outbox(request_id) values(payment);
        job:=mail.claim('staging-2027','test');
        assert job->>'kind'='faculty' and job->>'recipient'='faculty@example.test';
        perform mail.finish((job->>'id')::uuid,1,'accepted','faculty'||i,null);
        job:=mail.claim('staging-2027','test');
        assert job->>'kind'='finance' and job->>'recipient'='finance@example.test';
        assert job->>'payment'=payment::text and not (job ? 'codes');
        perform mail.finish((job->>'id')::uuid,1,'accepted','finance'||i,null);
        result:=public.staging_panel_action('faculty_approve',payment::text);
        perform public.staging_panel_action('faculty_approve',payment::text);
        assert public.resend_faculty_codes(payment,gen_random_uuid(),true,20)='duplicate';
        assert public.faculty_mail_overview(payment,true)->>'hold'='pending';
        select id into strict approval from mail.jobs j where j.kind='approval' and j.group_id=institution and j.state='pending';
        if i=1 then
            update delegation.official_codes set first_name=null,last_name=null where faculty_request_id=payment;
            assert mail.claim('staging-2027','test') is null;
            assert public.faculty_mail_overview(payment,true)->>'hold'='names';
            insert into delegation.receipt_outbox(submission,recipient) values(person,'a@example.test');
            job:=mail.claim('staging-2027','test');
            assert job->>'kind'='registration';
            perform mail.finish((job->>'id')::uuid,1,'accepted','other',null);
            update delegation.official_codes set first_name='Persona',last_name='1'
                where faculty_request_id=payment and roster_name='Persona 1';
            assert mail.claim('staging-2027','test') is null;
            assert (select state='pending' and attempts=0 and started_at is null from mail.jobs where id=approval);
            update delegation.official_codes set first_name='Persona',last_name=split_part(roster_name,' ',2)
                where faculty_request_id=payment and first_name is null;
        end if;
        job:=mail.claim('staging-2027','test');
        assert job->>'id'=approval::text and job->>'attempt'='1';
        assert public.resend_faculty_codes(payment,gen_random_uuid(),true,20)='duplicate';
        assert job->>'kind'='approval' and jsonb_array_length(job->'codes')=(case i when 1 then 20 else 5 end);
        assert job->'codes' @> (result->'codes');
        perform mail.finish((job->>'id')::uuid,1,'accepted','payment'||i,null);
        assert public.resend_faculty_codes(payment,gen_random_uuid(),true,20)='duplicate';
        assert mail.claim('staging-2027','test') is null;
    end loop;
    update mail.jobs set updated_at=now()-interval '2 minutes' where kind='approval';
    update delegation.official_codes set submission=person where faculty_request_id=first_payment
        and roster_name in ('Persona 1','Persona 2','Persona 3');
    update delegation.official_codes set revoked=true where faculty_request_id=first_payment and roster_name='Persona 4';
    update delegation.official_codes set first_name=null,last_name=null
        where faculty_request_id=first_payment and roster_name='Persona 6' returning display_id into strict deferred;
    set local role authenticated;
    job:=public.faculty_mail_overview(folio_group,false);
    reset role;
    assert jsonb_array_length(job->'codes')=25 and jsonb_array_length(job->'history')=2;
    assert jsonb_array_length(jsonb_path_query_array(job,'$.codes[*] ? (@.status == "Disponible")'))=20;
    assert job->'codes' @> '[{"name":"Persona 6","status":"Nombre pendiente","recoverable":false}]';
    assert public.staging_finance_codes(first_payment) @> '[{"name":"Persona 6","status":"Nombre pendiente","code":null}]';
    begin
        perform public.faculty_copy_code(folio_group,false,deferred);
        raise exception 'deferred code was disclosed';
    exception when raise_exception then
        if sqlerrm <> 'code_unavailable' then raise; end if;
    end;
    assert not (job->'codes'->0 ? 'code');
    begin
        perform public.faculty_copy_code(folio_group,false,(select display_id from delegation.official_codes where submission=person limit 1));
        raise exception 'used code was disclosed';
    exception when raise_exception then
        if sqlerrm <> 'code_unavailable' then raise; end if;
    end;
    assert public.faculty_copy_code(folio_group,false,(select display_id from mail.available where faculty_request_id=payment limit 1))
        in (select value->>'code' from jsonb_array_elements(result->'codes'));
    set local role authenticated;
    assert public.resend_faculty_codes(folio_group,gen_random_uuid(),false,21)='changed';
    assert public.resend_faculty_codes(folio_group,gen_random_uuid(),false,20)='queued';
    assert public.resend_faculty_codes(payment,gen_random_uuid(),true,20)='duplicate';
    reset role;
    original:=mail.claim('staging-2027','test');
    assert original->>'recipient'='faculty@example.test' and jsonb_array_length(original->'codes')=20;
    assert not (original->'codes' @> '[{"name":"Persona 6"}]');
    perform mail.finish((original->>'id')::uuid,1,'pending',null,'network');
    update mail.jobs set next_attempt=now() where kind='resend';
    job:=mail.claim('staging-2027','test');
    assert job->'codes'=original->'codes' and job->>'attempt'='2';
    perform mail.finish((job->>'id')::uuid,2,'accepted','group',null);
    assert mail.delivery('group','bounced');
    job:=public.faculty_mail_overview(payment,true);
    assert job->'history'->0->>'state'='bounced' and job->'history'->0->>'count'='20';
    assert job->'history'->0->>'actor'=staff::text;
    assert (select count(*)=1 from delegation.panel_audit where operation='faculty_resend');

    -- El reenvío anterior a la migración abarca tanto el alta como la ampliación.
    insert into mail.jobs(edition,mode,kind,group_id,recipient,code_count,legacy_resend)
    values ('staging-2027','test','resend',institution,'faculty@example.test',21,true) returning id into legacy;
    update delegation.official_codes set first_name=null,last_name=null where official_delegation=institution;
    assert mail.claim('staging-2027','test') is null;
    assert public.faculty_mail_overview(payment,true)->>'hold'='names';
    update delegation.official_codes set first_name='Persona',last_name=split_part(roster_name,' ',2)
        where faculty_request_id=payment;
    assert mail.claim('staging-2027','test') is null;
    assert (select state='pending' and attempts=0 and started_at is null from mail.jobs where id=legacy);
    update delegation.official_codes set first_name='Persona',last_name=split_part(roster_name,' ',2)
        where faculty_request_id=first_payment and not revoked and submission is null and display_id<>deferred;
    assert mail.claim('staging-2027','test') is null;
    update delegation.official_codes set first_name='Persona',last_name='6' where display_id=deferred;
    job:=mail.claim('staging-2027','test');
    assert job->>'id'=legacy::text and job->>'attempt'='1' and jsonb_array_length(job->'codes')=21;
    perform mail.finish(legacy,1,'accepted','legacy',null);
    update mail.jobs set updated_at=now()-interval '2 minutes' where id=legacy;
    assert mail.claim('staging-2027','test') is null;
    assert public.faculty_copy_code(folio_group,false,deferred) is not null;
    assert public.staging_finance_codes(first_payment) @> '[{"name":"Persona 6","status":"Disponible"}]';
    update mail.jobs set created_at=now()-interval '5 minutes' where kind='resend';
    assert public.resend_faculty_codes(payment,gen_random_uuid(),true,21)='queued';
    update delegation.official_codes set sealed_code=null,sealing_key=null where faculty_request_id=payment;
    assert mail.claim('staging-2027','test')->>'skip'='true';
    assert exists(select from mail.jobs where state='review' and reason='payload_unavailable');
    perform public.staging_panel_action('faculty_refund',payment::text,'{"reason":"Prueba"}');
    update mail.jobs set created_at=now()-interval '5 minutes' where kind='resend';
    assert public.resend_faculty_codes(folio_group,gen_random_uuid(),false,16)='queued';
    assert jsonb_array_length(mail.claim('staging-2027','test')->'codes')=16;
    update delegation.official_codes set revoked=true where official_delegation=institution;
    update mail.jobs set state='obsolete',created_at=now()-interval '5 minutes' where kind='resend';
    assert public.resend_faculty_codes(folio_group,gen_random_uuid(),false,21)='empty';
    perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
    begin
        perform public.faculty_mail_overview(folio_group,false);
        raise exception 'unauthorized overview';
    exception when insufficient_privilege then null; end;
    begin
        perform public.resend_faculty_codes(folio_group,gen_random_uuid(),false,21);
        raise exception 'unauthorized resend';
    exception when insufficient_privilege then null; end;
end $$;
rollback;
