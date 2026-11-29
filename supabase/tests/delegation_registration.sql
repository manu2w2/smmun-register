begin;

insert into delegation.editions values
('test-delegations', true, '2027-05-25', 30000, 60000, 'Instrucciones sintéticas',
 'finanzas@example.invalid', 'https://example.invalid/reglamento', 'https://example.invalid/privacidad',
 'v1', 'v1', 'v1', 'Consentimiento médico sintético', 'Autorización sintética');

insert into catalog.representations
(id, edition, committee, representation_name, representation_type, allows_co_delegation)
values ('00000000-0000-4000-8000-000000000001', 'test-delegations', 'Comité de prueba', 'Opción', 'país', true);

insert into delegation.official_codes (digest, edition, official_delegation, roster_name)
values (repeat('a', 64), 'test-delegations', '00000000-0000-4000-8000-000000000011', 'Persona Uno Ejemplo'),
       (repeat('b', 64), 'test-delegations', '00000000-0000-4000-8000-000000000012', 'Persona Dos Ejemplo'),
       (repeat('c', 64), 'test-delegations', '00000000-0000-4000-8000-000000000011', 'Persona Tres Ejemplo');

do $$
declare
    target constant text := 'test-delegations';
    request_key constant uuid := '00000000-0000-4000-8000-000000000010';
    reference_key constant uuid := '00000000-0000-4000-8000-000000000020';
    request jsonb := '{"participants":[{"email":"uno@example.invalid"},{"email":"dos@example.invalid"}],
        "responsible":1,"startsOn":"2027-05-25","waitlisted":false,"amount":60000,
        "rulesVersion":"v1","privacyVersion":"v1","consentVersion":"v1",
        "preferences":[{"committee":"Comité de prueba","ids":["00000000-0000-4000-8000-000000000001"]}]}';
    result jsonb;
    folio text;
begin
    if has_schema_privilege('anon', 'delegation', 'USAGE') or
       has_function_privilege('authenticated', 'delegation.snapshot(text,integer)', 'EXECUTE') then
        raise exception 'Acceso público a la base privada';
    end if;

    if delegation.code_name(target, repeat('a',64)) is distinct from 'Persona Uno Ejemplo' then
        raise exception 'Código válido sin autocompletado';
    end if;
    result := delegation.submit(target, request_key, 'mixed', null, request, array[repeat('a',64), repeat('b',64)]);
    if result->>'error' is distinct from 'invalid_codes' or
       delegation.code_name(target, repeat('a',64)) is null then
        raise exception 'Consumo parcial o aceptación de una pareja de distintas DO';
    end if;

    result := delegation.submit(target, request_key, 'pair', null, request, array[repeat('a',64), repeat('c',64)]);
    folio := result->>'folio';
    if folio is null or delegation.code_name(target, repeat('a',64)) is not null then
        raise exception 'La pareja oficial no se guardó o el código quedó disponible';
    end if;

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
    update delegation.editions set is_open = false where edition = target;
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
