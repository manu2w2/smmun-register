-- Staging operator access is limited to the synthetic edition and an explicit Auth claim.
create table delegation.panel_audit (
    id bigint generated always as identity primary key,
    at timestamptz not null default now(),
    actor uuid not null,
    operation text not null,
    subject text not null,
    detail jsonb not null default '{}'
);
alter table delegation.panel_audit enable row level security;

create function delegation.require_staging_operator() returns uuid
language plpgsql stable set search_path = '' as $$
begin
    if auth.uid() is null
        or auth.jwt()->>'is_anonymous' is distinct from 'false'
        or auth.jwt()->'app_metadata'->>'staging_operator' is distinct from 'true'
        or auth.jwt()->'app_metadata'->>'panel_role' is distinct from 'finance'
        or not exists (select from delegation.editions where edition = 'staging-2027') then
        raise insufficient_privilege;
    end if;
    return auth.uid();
end
$$;

create function public.staging_panel_snapshot(view_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare target constant text := 'staging-2027';
begin
    perform delegation.require_staging_operator();
    case view_name
    when 'configuracion' then
        return (select jsonb_build_object('delegations', to_jsonb(d), 'faculty', to_jsonb(f))
            from delegation.editions d join faculty.editions f using (edition) where d.edition = target);
    when 'delegaciones' then
        return coalesce((select jsonb_agg(to_jsonb(g) - 'edition' || jsonb_build_object(
            'requests', (select jsonb_agg(to_jsonb(r) - array['receipt_path','fingerprint','idempotency_key'] order by r.received_at)
                from faculty.requests r where r.group_id = g.id),
            'codes_used', (select count(*) from delegation.official_codes c where c.official_delegation=g.id and c.submission is not null),
            'codes_issued', (select count(*) from delegation.official_codes c where c.official_delegation=g.id and not c.revoked)))
            from faculty.groups g where g.edition=target), '[]');
    when 'auditoria' then
        return coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc)
            from (select * from delegation.panel_audit order by id desc limit 100) a), '[]');
    when 'resumen' then
        return jsonb_build_object(
            'registros', (select count(*) from delegation.submissions where edition=target),
            'delegaciones', (select count(*) from faculty.groups where edition=target),
            'pagos pendientes', (select count(*) from delegation.submissions where edition=target and payment_status='in_review')
                + (select count(*) from faculty.requests where edition=target and payment_status='in_review'),
            'propuestas', (select count(*) from delegation.placements p join catalog.representations r on r.id=p.representation
                where r.edition=target and not p.confirmed));
    when 'finanzas' then
        return jsonb_build_object(
            'participants', coalesce((select jsonb_agg(jsonb_build_object('folio', s.folio, 'status', s.payment_status,
                'amount', s.expected_amount, 'receipt', s.receipt_path is not null) order by s.received_at desc)
                from delegation.submissions s where s.edition=target and s.expected_amount is not null), '[]'),
            'faculty', coalesce((select jsonb_agg(jsonb_build_object('folio', r.id, 'group', g.folio,
                'status', r.payment_status, 'amount', r.expected_amount, 'receipt', true) order by r.received_at desc)
                from faculty.requests r join faculty.groups g on g.id=r.group_id where r.edition=target), '[]'));
    when 'registros', 'espera', 'asignaciones' then
        return coalesce((select jsonb_agg(jsonb_build_object('folio', s.folio, 'received', s.received_at,
            'people', (select jsonb_agg(concat_ws(' ', p->>'firstName', p->>'lastName')) from jsonb_array_elements(s.payload->'participants') p),
            'preferences', s.payload->'preferences', 'status', s.payment_status, 'waitlisted', s.waitlisted,
            'cancelled', s.cancelled_at is not null, 'representation', p.representation, 'confirmed', p.confirmed)
            order by s.received_at, s.internal_number)
            from delegation.submissions s left join delegation.placements p on p.submission=s.internal_number
            where s.edition=target and (view_name <> 'espera' or (p.submission is null and s.cancelled_at is null))), '[]');
    else
        raise invalid_parameter_value;
    end case;
end
$$;

alter table delegation.submissions add column cancelled_at timestamptz;

create function public.staging_panel_action(operation text, subject text, input jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    target constant text := 'staging-2027';
    operator_id uuid := delegation.require_staging_operator();
    person delegation.submissions%rowtype;
    group_payment faculty.requests%rowtype;
    option_row catalog.representations%rowtype;
    existing delegation.placements%rowtype;
    member_name text;
    code text;
    codes jsonb := '[]';
    occupancy integer;
    people_count integer;
    reason text := nullif(left(btrim(input->>'reason'),500),'');
begin
    -- Orden compartido por recepción, catálogo y operaciones que afectan al cupo.
    perform 1 from delegation.editions where edition=target for update;
    perform pg_advisory_xact_lock(hashtextextended('catalog.representations:' || target, 0));
    if operation in ('delegation_open','faculty_open') then
        if jsonb_typeof(input->'open') is distinct from 'boolean' then raise invalid_parameter_value; end if;
        if operation='delegation_open' then
            update delegation.editions set is_open=(input->>'open')::boolean where edition=target;
        else
            update faculty.editions set is_open=(input->>'open')::boolean where edition=target;
        end if;
    elsif operation='tariffs' then
        if (input->>'individual')::integer <= 0 or (input->>'pair')::integer <= 0
           or (input->>'faculty')::integer <= 0 or not (input ?& array['individual','pair','faculty']) then
            raise invalid_parameter_value;
        end if;
        update delegation.editions set individual_amount=(input->>'individual')::integer,
            pair_amount=(input->>'pair')::integer where edition=target;
        update faculty.editions set unit_amount=(input->>'faculty')::integer where edition=target;
    elsif operation in ('faculty_approve','faculty_refund','faculty_correction') then
        select * into strict group_payment from faculty.requests where id=subject::uuid and edition=target for update;
        if operation='faculty_approve' and group_payment.payment_status='in_review' then
            update faculty.requests set payment_status='approved' where id=group_payment.id;
            foreach member_name in array group_payment.roster loop
                code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
                insert into delegation.official_codes (digest, edition, official_delegation, roster_name)
                values (encode(sha256(convert_to(code,'UTF8')),'hex'),target,group_payment.group_id,member_name);
                codes := codes || jsonb_build_array(jsonb_build_object('name',member_name,'code',code));
            end loop;
        elsif operation='faculty_refund' and group_payment.payment_status='approved' then
            -- Reembolsos colectivos con códigos emitidos requieren conciliación individual.
            raise invalid_parameter_value;
        elsif operation='faculty_correction' and group_payment.payment_status='in_review' and reason is not null then
            null;
        elsif operation <> 'faculty_approve' or group_payment.payment_status <> 'approved' then
            raise invalid_parameter_value;
        end if;
    else
        select * into strict person from delegation.submissions where folio=subject::uuid and edition=target for update;
        select * into existing from delegation.placements where submission=person.internal_number;
        if operation='participant_approve' and person.cancelled_at is null and person.payment_status in ('in_review','approved')
            and person.receipt_path is not null then
            update delegation.submissions set payment_status='approved' where internal_number=person.internal_number;
        elsif operation='participant_refund' and person.payment_status='approved' and existing.submission is null
            and person.receipt_path is not null and reason is not null then
            update delegation.submissions set payment_status='refunded' where internal_number=person.internal_number;
        elsif operation='participant_correction' and person.payment_status='in_review' and reason is not null then
            null;
        elsif operation='cancel' and reason is not null and person.cancelled_at is null then
            delete from delegation.placements where submission=person.internal_number;
            if existing.confirmed then update catalog.representations set disponible=true where id=existing.representation; end if;
            update delegation.submissions set cancelled_at=now() where internal_number=person.internal_number;
            update delegation.official_codes set revoked=true where submission=person.internal_number;
        elsif operation='confirm' and person.cancelled_at is null and person.payment_status='approved'
            and existing.submission is not null then
            update delegation.placements set confirmed=true where submission=person.internal_number;
            update catalog.representations set disponible=false where id=existing.representation;
        elsif operation='reserve' and person.cancelled_at is null and person.payment_status='approved' then
            select * into strict option_row from catalog.representations
            where id=(input->>'representation')::uuid and edition=target and disponible;
            people_count := jsonb_array_length(person.payload->'participants');
            if (existing.confirmed and reason is null)
                or (people_count=2 and not option_row.allows_co_delegation)
                or (reason is null and not exists (select from jsonb_array_elements(person.payload->'preferences') choice
                    where choice->'ids' ? option_row.id::text))
                or exists (select from delegation.placements where representation=option_row.id and submission<>person.internal_number) then
                raise invalid_parameter_value;
            end if;
            select coalesce(sum(p.people),0) into occupancy from delegation.placements p
            join catalog.representations r on r.id=p.representation
            where r.edition=target and lower(r.committee)=lower(option_row.committee) and p.submission<>person.internal_number;
            if occupancy + people_count > 45 then raise invalid_parameter_value; end if;
            insert into delegation.placements values (option_row.id, person.internal_number, people_count, coalesce(existing.confirmed,false))
            on conflict (submission) do update set representation=excluded.representation;
            if existing.confirmed then
                update catalog.representations set disponible=(id=existing.representation) where id in (existing.representation,option_row.id);
            end if;
        else
            raise invalid_parameter_value;
        end if;
    end if;
    insert into delegation.panel_audit (actor, operation, subject, detail)
    values (operator_id, operation, subject, jsonb_strip_nulls(input || jsonb_build_object('previous_representation', existing.representation)));
    return jsonb_build_object('codes',codes);
end
$$;

revoke all on function public.staging_panel_snapshot(text), public.staging_panel_action(text,text,jsonb)
    from public, anon, authenticated, service_role;
grant execute on function public.staging_panel_snapshot(text), public.staging_panel_action(text,text,jsonb)
    to authenticated;

create function delegation.guard_pair_compatibility() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if old.allows_co_delegation and not new.allows_co_delegation
        and exists (select from delegation.placements where representation=old.id and people=2) then
        raise check_violation using message='active_pair_conflict';
    end if;
    return new;
end
$$;
create trigger active_pair_compatibility before update of allows_co_delegation on catalog.representations
for each row execute function delegation.guard_pair_compatibility();
