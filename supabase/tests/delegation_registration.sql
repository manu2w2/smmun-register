begin;

insert into delegation.editions values
('test-delegations', true, '2027-05-25', 30000, 60000, 'Instrucciones sintéticas',
 'finanzas@example.invalid', 'https://example.invalid/reglamento', 'https://example.invalid/privacidad',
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
    values(target,target,'012345678901234567','{jpeg}',101);
    assert delegation.status(target,1,false)#>'{requirements,receiptExtensions}'='["jpeg"]'::jsonb;
    assert delegation.status(target,1,false)#>>'{requirements,maxReceiptBytes}'='101';
    assert delegation.status(target,1,false)->>'clabe'='012345678901234567';
    update delegation.editions set rules_url=null, max_committee_preferences=1,max_delegation_preferences=1 where edition=target;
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

rollback;
