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
end $$;
rollback;
