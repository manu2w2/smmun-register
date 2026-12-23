create or replace function delegation.snapshot(target text, people_count integer) returns jsonb
language sql stable security definer set search_path = '' as $$
    with occupancy as (
        select lower(r.committee) committee, sum(p.people) as people
        from delegation.placements p join catalog.representations r on r.id = p.representation
        where r.edition = target
        group by lower(r.committee)
    ), visible as (
        select r.id, r.committee, r.representation_name as name, r.representation_type as type,
               r.disponible and p.placements < r.assignment_capacity and coalesce(o.people, 0) + people_count <= 45 as fits
        from catalog.representations r
        cross join lateral (select count(*) placements, count(*) filter (where confirmed) confirmed
            from delegation.placements where representation=r.id) p
        left join occupancy o on o.committee = lower(r.committee)
        where r.edition = target
          and ((r.disponible and p.confirmed < r.assignment_capacity)
            or (people_count = 1 and r.committee = 'Corte IDH' and p.confirmed >= r.assignment_capacity))
          and (people_count = 1 or r.allows_co_delegation)
    )
    select jsonb_build_object(
        'open', e.is_open, 'edition', e.edition, 'startsOn', e.starts_on,
        'amount', case people_count when 1 then e.individual_amount else e.pair_amount end,
        'instructions', e.payment_instructions, 'financeEmail', e.finance_email,
        'rulesUrl', e.rules_url, 'privacyUrl', e.privacy_url,
        'rulesVersion', e.rules_version, 'privacyVersion', e.privacy_version,
        'consentVersion', e.consent_version, 'medicalConsent', e.medical_consent,
        'guardianConsent', e.guardian_consent,
        'hasCapacity', exists(select from visible where fits),
        'options', coalesce((select jsonb_agg(to_jsonb(v) - 'fits' order by committee, name) from visible v), '[]')
    ) from delegation.editions e where e.edition = target
$$;

-- Both intake paths call submit. Keep the existing replay and payment checks.
do $migration$
declare
    definition text := pg_get_functiondef('delegation.submit(text,uuid,text,text,jsonb,text[])'::regprocedure);
    original constant text := 'select least(3, count(*)), count(*) filter';
begin
    if position(original in definition) = 0 then
        raise exception 'Unexpected preference validation in delegation.submit';
    end if;
    execute replace(definition, original,
        'select least(case when choice->>''committee'' = ''Corte IDH'' then 1 else 3 end, count(*)), count(*) filter');
end
$migration$;
