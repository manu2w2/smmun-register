create or replace function public.staging_panel_snapshot(view_name text) returns jsonb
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
            'registered', (select coalesce(sum(p.people),0) from (
                select distinct s.internal_number, jsonb_array_length(s.payload->'participants') people
                from delegation.official_codes c join delegation.submissions s on s.internal_number=c.submission
                where c.official_delegation=g.id and s.cancelled_at is null
            ) p),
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
    when 'resumen_presentacion' then
        return jsonb_build_object(
            'people', (select coalesce(sum(jsonb_array_length(payload->'participants')),0)
                from delegation.submissions where edition=target and cancelled_at is null),
            'payments', (select count(*) from delegation.submissions where edition=target and payment_status='in_review')
                + (select count(*) from faculty.requests where edition=target and payment_status='in_review'),
            'proposals', (select count(*) from delegation.placements p join catalog.representations r on r.id=p.representation
                where r.edition=target and not p.confirmed),
            'waiting', (select count(*) from delegation.submissions s where s.edition=target and s.cancelled_at is null
                and not exists (select from delegation.placements p where p.submission=s.internal_number)),
            'pending', public.staging_panel_assignment_status()->'pending',
            'periods', jsonb_build_array(
                jsonb_build_object('name','Faculty','open', (select is_open from faculty.editions where edition=target)),
                jsonb_build_object('name','Delegaciones','open', (select is_open from delegation.editions where edition=target))),
            'committees', (select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from (
                select r.committee name, count(*) total,
                    count(*) filter (where r.disponible and p.submission is null) free,
                    count(*) filter (where not p.confirmed) reserved,
                    count(*) filter (where not r.disponible or p.confirmed) occupied,
                    coalesce(sum(p.people),0) people
                from catalog.representations r left join delegation.placements p on p.representation=r.id
                where r.edition=target group by r.committee
            ) c),
            'events', (select coalesce(jsonb_agg(to_jsonb(a) order by id desc),'[]')
                from (select id, at, actor, operation, subject from delegation.panel_audit order by id desc limit 5) a));
    when 'catalogo' then
        return jsonb_build_object(
            'representations', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('state',
                case when not r.disponible or p.confirmed then 'Ocupada'
                     when p.submission is not null then 'Reservada' else 'Libre' end)
                order by r.committee, r.representation_name), '[]')
                from catalog.representations r left join delegation.placements p on p.representation=r.id where r.edition=target),
            'runs', (select coalesce(jsonb_agg(r),'[]') from jsonb_array_elements(catalog.panel_snapshot()->'runs') r
                where r->>'edition'=target),
            'schedule', (select s from jsonb_array_elements(catalog.panel_snapshot()->'schedules') s where s->>'edition'=target));
    when 'finanzas' then
        return jsonb_build_object(
            'participants', coalesce((select jsonb_agg(jsonb_build_object('folio', s.folio, 'status', s.payment_status,
                'people', jsonb_array_length(s.payload->'participants'), 'amount', s.expected_amount, 'receipt', s.receipt_path is not null) order by s.received_at desc)
                from delegation.submissions s where s.edition=target and s.expected_amount is not null), '[]'),
            'faculty', coalesce((select jsonb_agg(jsonb_build_object('folio', r.id, 'group', g.folio,
                'status', r.payment_status, 'people', r.people, 'kind', r.kind, 'amount', r.expected_amount, 'receipt', true) order by r.received_at desc)
                from faculty.requests r join faculty.groups g on g.id=r.group_id where r.edition=target), '[]'));
    when 'registros', 'espera', 'asignaciones' then
        return coalesce((select jsonb_agg(jsonb_build_object('folio', s.folio, 'received', s.received_at,
            'people', (select jsonb_agg(concat_ws(' ', p->>'firstName', p->>'lastName')) from jsonb_array_elements(s.payload->'participants') p),
            'responsible', coalesce((s.payload->>'responsible')::integer,0),
            'official', exists (select from delegation.official_codes c where c.submission=s.internal_number),
            'checked', s.assignment_checked_at is not null,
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
