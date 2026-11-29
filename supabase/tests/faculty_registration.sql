begin;

insert into faculty.editions (edition, is_open, unit_amount, instructions, privacy_url, privacy_version)
values ('faculty-sql', true, 12500, 'Pago de prueba', 'https://example.invalid/privacidad', 'v1');

do $$
declare
    initial_data jsonb := '{"kind":"initial","edition":"faculty-sql","unitAmount":12500,"privacy":true,
        "privacyVersion":"v1","contact":{"email":"faculty@example.invalid"},"roster":["Uno","Dos","Tres","Cuatro"]}';
    initial_key uuid := gen_random_uuid();
    expansion_key uuid := gen_random_uuid();
    result jsonb;
    expansion jsonb;
    external_folio text;
begin
    result := faculty.submit('faculty-sql', initial_key, 'initial', 'faculty/test-initial', initial_data);
    external_folio := result->>'folio';
    if external_folio is null then raise exception 'No se creó el folio'; end if;
    result := faculty.submit('faculty-sql', initial_key, 'initial', 'faculty/test-retry', initial_data);
    if result->>'folio' is distinct from external_folio or result->'replay' is distinct from 'true'::jsonb then
        raise exception 'El reintento debe recuperar el folio';
    end if;

    update faculty.editions set unit_amount = 15000 where edition = 'faculty-sql';
    expansion := jsonb_build_object('kind','expansion','edition','faculty-sql','folio',external_folio,
        'unitAmount',12500,'privacyVersion','v1','privacy',true,'roster',jsonb_build_array('Cinco'));
    result := faculty.submit('faculty-sql', expansion_key, 'stale', 'faculty/test-stale', expansion);
    if result->>'error' is distinct from 'review_changed' then raise exception 'La tarifa cambió'; end if;
    expansion := expansion || '{"unitAmount":15000}';
    result := faculty.submit('faculty-sql', expansion_key, 'expansion', 'faculty/test-expansion', expansion);
    if result->>'folio' is distinct from external_folio then raise exception 'La ampliación debe conservar el folio'; end if;

    if (select array_agg(expected_amount order by people) from faculty.requests where edition = 'faculty-sql')
        is distinct from array[15000,50000]::bigint[] then raise exception 'Importes históricos incorrectos'; end if;
    if (select count(*) from faculty.groups where edition = 'faculty-sql') <> 1 or
        (select count(*) from faculty.receipt_outbox o join faculty.requests r on r.id = o.request_id
            where r.edition = 'faculty-sql' and r.payment_status = 'in_review') <> 2 then
        raise exception 'Debe quedar una DO con dos pagos en revisión y dos acuses';
    end if;
    if (select count(*) from faculty.claim_receipts() c where c.folio::text = external_folio and
        c.recipient = 'faculty@example.invalid') <> 2 then raise exception 'Acuses fuera de la cola'; end if;
    if exists (select from faculty.claim_receipts() c where c.folio::text = external_folio) then
        raise exception 'Acuse disponible antes del siguiente intento';
    end if;

    update faculty.editions set is_open = false where edition = 'faculty-sql';
    if faculty.status('faculty-sql') is distinct from '{"open":false}'::jsonb or
        faculty.submit('faculty-sql', gen_random_uuid(), 'closed', 'faculty/test-closed', expansion)->>'error'
        is distinct from 'closed' then raise exception 'La edición cerrada debe rechazar nuevos trámites'; end if;
    if has_schema_privilege('anon','faculty','usage') or has_table_privilege('faculty_intake','faculty.groups','select') then
        raise exception 'Acceso directo indebido al expediente';
    end if;
end
$$;
rollback;
