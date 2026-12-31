begin;

-- Las etiquetas solo se aplican a las preferencias del comité correspondiente.
insert into delegation.editions (edition,is_open,starts_on,individual_amount,pair_amount,payment_instructions,privacy_url,rules_version)
values ('smmun-2027',true,'2027-05-25',30000,60000,'Pago','/privacidad/','v1');
insert into catalog.representations (edition,committee,representation_name,representation_type)
values
    ('smmun-2027','CDPD','Agustina Palacios (Argentina)','Persona experta'),
    ('smmun-2027','CDPD','Amalia Gamio Ríos (México)','Persona experta'),
    ('smmun-2027','COMEST','TWAS','Organización científica / programa de la UNESCO'),
    ('smmun-2027','MAJOR','América Latina','Región'),
    ('smmun-2027','Corte IDH','Representantes del Estado','Representante'),
    ('smmun-2027','ICRC','Activist','Human rights and dignity'),
    ('smmun-2027','ICRC','Ceasefire monitor','Security and operations'),
    ('smmun-2027','ICRC','Psychologist','Health sector'),
    ('smmun-2027','ICRC','Telecom engineer','Specialists'),
    ('smmun-2027','ICRC','Humanitarian aid volunteer','Supplies'),
    ('smmun-2027','UNAOC','Abdallah bin Bayyah ( presidente del Abu Dhabi Forum for Peace y copresidente de Religions for Peace.)','Líder'),
    ('smmun-2027','UNAOC','BBC News / BBC News','Medio de comunicación'),
    ('smmun-2027','UNAOC','Tanenbaum / Tanenbaum','Organización'),
    ('smmun-2027','UNAOC','Centro Internacional para la Religión y la Diplomacia (ICRD) / International Center for Religion and Diplomacy','Organización'),
    ('smmun-2027','UNAOC','República de la India / Republic of India','País'),
    ('smmun-2027','FIDA','República de la India / Republic of India','País'),
    ('smmun-2027','FIDA','República de Colombia','País'),
    ('smmun-2027','FIDA','Nueva Zelanda','País'),
    ('smmun-2027','FIDA','República de Zimbabwe','País'),
    ('smmun-2027','FIDA','República Democrática del Congo','País'),
    ('smmun-2027','CSNU','República Democrática del Congo','País'),
    ('smmun-2027','CSNU','Reino de Bahrein','País'),
    ('smmun-2027','CSNU','República de Trinidad y Tabago','País'),
    ('smmun-2027','CSNU','República de Colombia','País'),
    ('smmun-2027','CSNU','República Francesa','Miembro Permanente');
do $$
declare
    options jsonb;
begin
    for people in 1..2 loop
        options := delegation.status('smmun-2027',people,false)->'options';
        if people=1 then
            assert options @> '[
                {"name":"Agustina Palacios (Argentina)","abbreviation":"Agustina Palacios","type":"Personas expertas"},
                {"name":"Amalia Gamio Ríos (México)","abbreviation":"Amalia Gamio Ríos"},
                {"name":"Abdallah bin Bayyah (presidente del Abu Dhabi Forum for Peace y copresidente de Religions for Peace)","type":"Líderes"},
                {"committee":"MAJOR","type":"Regiones"},
                {"committee":"Corte IDH","type":"Representantes"},
                {"name":"Activist","type":"Human rights and dignity","emoji":"🤝"},
                {"name":"Ceasefire monitor","type":"Security and operations","emoji":"🛡️"},
                {"name":"Psychologist","type":"Health sector","emoji":"🩺"},
                {"name":"Telecom engineer","type":"Specialists"},
                {"name":"Humanitarian aid volunteer","type":"Supplies"}
            ]'::jsonb;
        end if;
        assert options @> '[
            {"committee":"COMEST","committeeName":"Comisión Mundial sobre la Ética del Conocimiento Científico y la Tecnología",
             "type":"Organizaciones científicas / programas de la UNESCO"},
            {"committee":"UNAOC","name":"BBC News","emoji":"📰","type":"Medios de comunicación"},
            {"committee":"UNAOC","name":"Tanenbaum","emoji":"🏛️","type":"Organizaciones"},
            {"committee":"UNAOC","abbreviation":"ICRD","emoji":"🏛️"},
            {"committee":"UNAOC","name":"República de la India / Republic of India","emoji":"🇮🇳"},
            {"committee":"FIDA","name":"República de la India","abbreviation":"India","emoji":"🇮🇳"},
            {"committee":"FIDA","name":"República de Colombia","type":"Países"},
            {"committee":"FIDA","name":"Nueva Zelandia","abbreviation":"Nueva Zelandia","emoji":"🇳🇿"},
            {"committee":"FIDA","abbreviation":"Zimbabwe"},
            {"committee":"FIDA","abbreviation":"RD Congo"},
            {"committee":"CSNU","abbreviation":"RD Congo"},
            {"committee":"CSNU","abbreviation":"Bahrein"},
            {"committee":"CSNU","abbreviation":"Trinidad y Tabago"},
            {"committee":"CSNU","name":"República de Colombia — Esperanza Hernández Delgado (Colombia)","abbreviation":"Colombia","emoji":"🇨🇴","type":"Países y candidatas"},
            {"committee":"CSNU","name":"República Francesa","type":"Miembros permanentes"}
        ]'::jsonb;
    end loop;
    assert catalog.preference_name('smmun-2028','CSNU','República de Colombia')='República de Colombia';
end $$;
rollback;

begin;

insert into delegation.editions values
('test-delegations', true, '2027-05-25', 30000, 60000, 'Instrucciones sintéticas',
 'finanzas@example.invalid', 'https://example.invalid/reglamento', 'v1',
 'v1', 'v1', 'v1', 'Consentimiento médico sintético', 'Autorización sintética');

insert into catalog.representations
(id, edition, committee, representation_name, representation_type, allows_co_delegation)
values ('00000000-0000-4000-8000-000000000001', 'test-delegations', 'Comité de prueba', 'Opción', 'país', true);

insert into delegation.official_codes (digest, edition, official_delegation, roster_name, first_name, last_name)
values (repeat('a', 64), 'test-delegations', '00000000-0000-4000-8000-000000000011', 'Persona Uno Ejemplo','Persona Uno','Ejemplo'),
       (repeat('b', 64), 'test-delegations', '00000000-0000-4000-8000-000000000012', 'Persona Dos Ejemplo','Persona Dos','Ejemplo'),
       (repeat('c', 64), 'test-delegations', '00000000-0000-4000-8000-000000000011', 'Persona Tres Ejemplo','Persona Tres','Ejemplo');

create function pg_temp.fail_queue() returns trigger language plpgsql as $$
begin raise exception 'queue unavailable'; end $$;
create trigger fail_queue before insert on delegation.receipt_outbox for each row execute function pg_temp.fail_queue();

do $$
declare
    claim jsonb;
    target constant text := 'test-delegations';
    request_key constant uuid := '00000000-0000-4000-8000-000000000010';
    reference_key constant uuid := '00000000-0000-4000-8000-000000000020';
    request jsonb := '{"participants":[{"birthDate":"2016-05-25","email":"uno@example.invalid"},{"birthDate":"2016-05-25","email":"dos@example.invalid"}],
        "consent":true,"edition":"test-delegations","startsOn":"2027-05-25","waitlisted":false,"amount":null,
        "rulesVersion":"v1","consentVersion":"v1",
        "preferences":[{"committee":"Comité de prueba","ids":["00000000-0000-4000-8000-000000000001"]}]}';
    result jsonb;
    folio text;
begin
    if has_schema_privilege('anon', 'delegation', 'USAGE') or
       has_function_privilege('authenticated', 'delegation.snapshot(text,integer)', 'EXECUTE') then
        raise exception 'Acceso público a la base privada';
    end if;

    if delegation.code_details(target, repeat('a',64)) ->>'firstName' is distinct from 'Persona Uno' then
        raise exception 'Código válido sin autocompletado';
    end if;
    assert delegation.status(target)->>'state'='open';
    assert delegation.status(target,1,false)->>'clabe' is null;
    assert delegation.status(target,1,false)->>'rulesUrl'='https://example.invalid/reglamento';
    assert delegation.status(target,1,false)->>'privacyUrl'='/privacidad/';
    begin
        insert into delegation.editions(edition,starts_on,payment_instructions,privacy_url,rules_version)
        values ('unsupported-notice','2027-05-25','Pago','https://docs.example.org:000443/aviso','v1');
        assert false, 'Se sustituyó un aviso absoluto al crear la edición';
    exception when check_violation then assert sqlerrm='Invalid privacy_url'; end;
    begin
        update delegation.editions set privacy_url='https://docs.example.org:000443/aviso' where edition=target;
        assert false, 'Se sustituyó un aviso absoluto al actualizar la edición';
    exception when check_violation then assert sqlerrm='Invalid privacy_url'; end;
    assert delegation.status(target,1,false)->>'consentVersion'='v1';
    update catalog.representations set allows_co_delegation=false where edition=target;
    insert into delegation.modality_limits values(target,1,false,'closed'),(target,1,true,'closed');
    assert delegation.status(target)->>'state'='waitlist';
    assert delegation.status(target,2,false)->>'state'='waitlist';
    update catalog.representations set allows_co_delegation=true where edition=target;
    assert delegation.status(target)->>'state'='open';
    delete from delegation.modality_limits where edition=target;
    insert into delegation.modality_limits values(target,1,false,'closed'),(target,2,false,'upcoming');
    assert delegation.status(target,1,false)='{"open":false,"state":"closed"}'::jsonb;
    assert delegation.status(target,2,false)->>'state'='upcoming';
    assert delegation.status(target)->>'state'='open';
    insert into delegation.modality_limits values(target,1,true,'closed'),(target,2,true,'waitlist');
    assert delegation.status(target)->>'state'='waitlist';
    update delegation.modality_limits set state='closed' where edition=target and official;
    assert delegation.status(target)->>'state'='upcoming';
    delete from delegation.modality_limits where edition=target;
    insert into delegation.registration_settings(edition,public_name,clabe,receipt_extensions,max_receipt_bytes)
    values(target,target,'012345678901234567','{jpeg}',16);
    begin
        update delegation.registration_settings set max_receipt_bytes=15 where edition=target;
        raise exception 'Límite inferior al mínimo del validador';
    exception when check_violation then null; end;
    update delegation.registration_settings set max_receipt_bytes=10000000 where edition=target;
    begin
        update delegation.registration_settings set max_receipt_bytes=10000001 where edition=target;
        raise exception 'Límite superior al máximo del validador';
    exception when check_violation then null; end;
    update delegation.registration_settings set max_receipt_bytes=101 where edition=target;
    assert delegation.status(target,1,false)#>'{requirements,receiptExtensions}'='["jpeg"]'::jsonb;
    assert delegation.status(target,1,false)#>>'{requirements,maxReceiptBytes}'='101';
    assert delegation.status(target,1,false)->>'clabe'='012345678901234567';
    begin
        update delegation.editions set rules_url='/replacement/' where edition=target;
        assert false, 'Se reemplazó el reglamento sin cambiar la versión';
    exception when raise_exception then assert sqlerrm='rules_version_required'; end;
    begin
        update delegation.editions set rules_url=null where edition=target;
        assert false, 'Se retiró el reglamento sin cambiar la versión';
    exception when raise_exception then assert sqlerrm='rules_version_required'; end;
    update delegation.editions set rules_url=null, rules_version='v2',
        max_committee_preferences=1,max_delegation_preferences=1 where edition=target;
    assert delegation.submit(target,gen_random_uuid(),'old rules',null,request,
        array[repeat('a',64),repeat('c',64)])->>'error'='review_changed';
    request := request || '{"rulesVersion":"v2"}';
    assert delegation.status(target,1,false)->>'rulesUrl' is null;
    assert delegation.status(target,1,false)#>>'{requirements,maxCommitteePreferences}'='1';
    assert delegation.status(target,1,false)#>>'{requirements,maxDelegationPreferences}'='1';
    assert delegation.status(target,2,true)->>'paymentRequired'='false';
    assert delegation.status(target,2,false)->>'amount'='60000';
    assert delegation.submit(target,gen_random_uuid(),'no codes',null,request,'{}')->>'error'='review_changed';
    assert delegation.submit(target,gen_random_uuid(),'age',null,
        jsonb_set(request,'{participants,1,birthDate}','"2016-05-26"'),array[repeat('a',64),repeat('c',64)])->>'error'='ineligible';
    update delegation.editions set max_age=11 where edition=target;
    assert delegation.submit(target,gen_random_uuid(),'age',null,
        jsonb_set(request,'{participants,1,birthDate}','"2015-05-25"'),array[repeat('a',64),repeat('c',64)])->>'error'='ineligible';
    result := delegation.submit(target, request_key, 'mixed', null, request, array[repeat('a',64), repeat('b',64)]);
    if result->>'error' is distinct from 'invalid_codes' or
       delegation.code_details(target, repeat('a',64)) is null then
        raise exception 'Consumo parcial o aceptación de una pareja de distintas DO';
    end if;

    claim := delegation.reserve_submission(request_key,target,null,'pair',false,null);
    begin
        perform delegation.finish_submission(request_key,(claim->>'ticket')::uuid,request,
            array[repeat('a',64),repeat('c',64)],null);
        assert false, 'Expected the outbox insert to fail';
    exception when raise_exception then
        assert sqlerrm='queue unavailable';
    end;
    assert not exists(select from delegation.submissions where idempotency_key=request_key);
    assert not exists(select from delegation.official_codes where edition=target and submission is not null);
    assert delegation.submission_status(request_key)->>'state'='pending';
    drop trigger fail_queue on delegation.receipt_outbox;
    result := delegation.finish_submission(request_key,(claim->>'ticket')::uuid,request,
        array[repeat('a',64),repeat('c',64)],null);
    assert exists(select from delegation.submissions where idempotency_key=request_key and privacy_url='/privacidad/');
    assert delegation.reserve_submission(request_key,'next',null,'pair',false,null)=result || '{"state":"received"}'::jsonb;
    folio := result->>'folio';
    if folio is null or delegation.code_details(target, repeat('a',64)) is not null then
        raise exception 'La pareja oficial no se guardó o el código quedó disponible';
    end if;

    assert (select count(*)=2 from delegation.claim_receipts() c where c.folio=(result->>'folio')::uuid);
    perform delegation.complete_receipt(folio::uuid,'uno@example.invalid');
    assert (select count(*)=1 from delegation.receipt_outbox where delivered_at is not null and recipient='uno@example.invalid');
    assert exists(select from delegation.receipt_outbox where delivered_at is null and recipient='dos@example.invalid');
    insert into delegation.placements (representation, submission, people)
    select '00000000-0000-4000-8000-000000000001', internal_number, 2 from delegation.submissions
    where submissions.folio = (result->>'folio')::uuid;
    if (delegation.snapshot(target, 2)->>'hasCapacity')::boolean or
       jsonb_array_length(delegation.snapshot(target, 2)->'options') <> 1 then
        raise exception 'Una reserva no debe ocultar la opción ni ofrecer cupo';
    end if;
    assert delegation.status(target)->>'state'='waitlist';
    result := delegation.submit(target, reference_key, 'wait', null, request, array[]::text[]);
    if result->>'error' is distinct from 'review_changed' then
        raise exception 'El nuevo estado de cupo requiere confirmación';
    end if;
    result := delegation.submit(target, reference_key, 'wait', null,
        jsonb_set(request, '{waitlisted}', 'true'), array[]::text[]);
    if result->>'waitlisted' is distinct from 'true' then
        raise exception 'No aceptó espera sin comprobante';
    end if;
    update delegation.submissions set received_at='2027-01-09 05:59:59+00' where idempotency_key=reference_key;
    assert delegation.submission_status(reference_key)->>'receivedOn'='2027-01-08';
    assert (select count(*)=2 from delegation.receipt_outbox where recipient='uno@example.invalid');
    update delegation.editions set is_open = false where edition = target;
    assert delegation.submission_status(reference_key) = (result-'replay') ||
        '{"state":"received","receivedOn":"2027-01-08"}'::jsonb;
    assert delegation.status(target)='{"open":false,"state":"closed"}'::jsonb;
    result := delegation.submit(target, request_key, 'pair', null, request, array[repeat('a',64), repeat('c',64)]);
    if result->>'folio' is distinct from folio or result->>'replay' is distinct from 'true' then
        raise exception 'El reintento no recuperó el folio original después del cierre';
    end if;
    result := delegation.submit(target, request_key, 'other', null, request, array[]::text[]);
    if result->>'error' is distinct from 'key_conflict' then
        raise exception 'No detectó conflicto de idempotencia';
    end if;
    if (select count(*) from delegation.receipt_outbox where recipient = 'dos@example.invalid') <> 2 then
        raise exception 'Acuses duplicados o destinatario incorrecto';
    end if;
end $$;

-- Con 44 personas solo queda cupo individual, aunque haya representaciones para parejas.
do $$
declare
    target constant text := 'test-delegations';
    seat uuid;
    registration bigint;
begin
    update delegation.editions set is_open=true where edition=target;
    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    values(target,'Comité de prueba','Libre','país',true);
    for i in 1..22 loop
        insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
        values(target,'COMITÉ DE PRUEBA','Reserva '||i,'país',true) returning id into seat;
        insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted)
        values(target,gen_random_uuid(),'test','{}',false) returning internal_number into registration;
        insert into delegation.placements(representation,submission,people)
        values(seat,registration,case when i=22 then 1 else 2 end);
        if i=21 then
            assert delegation.status(target)->>'state'='open';
            assert delegation.status(target,1,false)->>'state'='open';
            assert delegation.status(target,2,false)->>'state'='waitlist';
            insert into delegation.modality_limits values(target,1,false,'closed'),(target,1,true,'closed');
            assert delegation.status(target)->>'state'='waitlist';
            delete from delegation.modality_limits where edition=target;
        end if;
    end loop;
    assert delegation.status(target)->>'state'='waitlist';
    assert delegation.status(target,1,false)->>'state'='waitlist';
end $$;

rollback;
