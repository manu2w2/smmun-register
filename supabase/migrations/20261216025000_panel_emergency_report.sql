create index official_codes_submission_idx on delegation.official_codes (submission)
    where submission is not null;

create function public.panel_emergency_report(target_edition text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not exists (
        select from auth.users u
        where u.id = auth.uid()
            and not coalesce(u.is_anonymous, false)
            and u.deleted_at is null
            and (u.banned_until is null or u.banned_until <= now())
            and u.raw_app_meta_data->>'panel_role' in ('technology', 'secretary_general', 'finance', 'consultants')
    ) then
        raise insufficient_privilege;
    end if;

    if not exists (select from delegation.editions where edition = target_edition) then
        raise no_data_found;
    end if;

    return (
        select coalesce(jsonb_agg(jsonb_build_object(
            'name', concat_ws(' ', person.data->>'firstName', person.data->>'lastName'),
            'committee', representation.committee,
            'delegation', coalesce(institution.name, representation.representation_name, 'Independiente'),
            'emergencyPhone', person.data->>'emergencyPhone',
            'emergencyName', person.data->>'emergencyName',
            'emergencyRelation', person.data->>'emergencyRelation',
            'allergies', person.data->>'allergies',
            'accessibility', person.data->>'accessibility',
            'medical', person.data->>'medical',
            'phone', person.data->>'phone',
            'email', person.data->>'email',
            'level', case when person.data->>'level' = 'Otro equivalente'
                then coalesce(nullif(person.data->>'otherLevel', ''), person.data->>'level')
                else person.data->>'level' end
        ) order by representation.committee nulls last, institution.name,
            representation.representation_name, s.internal_number, person.position), '[]'::jsonb)
        from delegation.submissions s
        cross join lateral jsonb_array_elements(s.payload->'participants')
            with ordinality as person(data, position)
        left join delegation.placements placement
            on placement.submission = s.internal_number and placement.confirmed
        left join catalog.representations representation
            on representation.id = placement.representation and representation.edition = s.edition
        left join lateral (
            select nullif(g.contact->>'institution', '') as name
            from delegation.official_codes c
            join faculty.groups g on g.id = c.official_delegation and g.edition = c.edition
            where c.submission = s.internal_number and c.edition = s.edition
            order by c.digest
            limit 1
        ) institution on true
        where s.edition = target_edition and s.cancelled_at is null
    );
end;
$$;

revoke all on function public.panel_emergency_report(text) from public, anon, authenticated, service_role;
grant execute on function public.panel_emergency_report(text) to authenticated;
