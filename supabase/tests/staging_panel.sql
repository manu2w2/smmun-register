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

rollback;
