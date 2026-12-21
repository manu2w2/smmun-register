-- Hold the same edition lock as the batch and the underlying action throughout review.
create function delegation.review_action(operation text, subject text, input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    current_seat uuid;
    approved boolean;
begin
    perform delegation.require_staging_operator();
    if operation in ('reserve','confirm') then
        perform 1 from delegation.editions where edition='staging-2027' for update;
        select p.representation,p.confirmed into current_seat,approved
        from delegation.submissions s left join delegation.placements p on p.submission=s.internal_number
        where s.edition='staging-2027' and s.folio=subject::uuid;
        if current_seat::text is distinct from input->>'expected' then
            raise exception 'stale_assignment';
        end if;
        if operation='confirm' and approved then
            return jsonb_build_object('codes','[]'::jsonb);
        end if;
        if operation='reserve' and coalesce(approved,false) is distinct from
            coalesce((input->>'wasConfirmed')::boolean,false) then
            raise exception 'stale_assignment';
        end if;
    end if;
    return delegation.staging_finance_action(operation,subject,input - 'expected' - 'wasConfirmed');
end
$$;
create or replace function public.staging_panel_action(operation text, subject text, input jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
return delegation.review_action(operation,subject,input);

alter table delegation.assignment_runs add column ranks jsonb, add column missed uuid[];

-- Preserve batch scoring. Capture outcomes before any subsequent manual moves.
create or replace function delegation.run_staging_batch(manual boolean, operator_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    target constant text := 'staging-2027';
    submission_row record;
    examined bigint[];
    candidate_state jsonb := '[{"placements":[],"used":[],"counts":{},"people":{},"preference":0,"balance":0}]';
    winner jsonb;
    capacity jsonb;
    occupied jsonb;
    seated jsonb;
    saved integer;
begin
    perform 1 from delegation.editions where edition=target for update;
    if not found then return jsonb_build_object('examined',0,'placed',0); end if;
    perform pg_advisory_xact_lock(hashtextextended('catalog.representations:' || target, 0));
    select array_agg(internal_number order by received_at, internal_number) into examined
    from delegation.submissions s where edition=target and payment_status='approved'
        and cancelled_at is null and jsonb_array_length(payload->'preferences')>0
        and (manual or assignment_checked_at is null)
        and not exists (select from delegation.placements where submission=s.internal_number);
    if coalesce(cardinality(examined),0) < (case when manual then 1 else 10 end) then
        return jsonb_build_object('examined',0,'placed',0);
    end if;

    select jsonb_object_agg(committee, size), jsonb_object_agg(committee, placements), jsonb_object_agg(committee, people)
    into capacity, occupied, seated
    from (
        select lower(r.committee) committee, count(*) size, count(p.submission) placements, coalesce(sum(p.people),0) people
        from catalog.representations r left join delegation.placements p on p.representation=r.id
        where r.edition=target and (r.disponible or p.submission is not null)
        group by lower(r.committee)
    ) counts;

    -- Conservar los mejores estados parciales. El ancho acota el tiempo del ensayo.
    for submission_row in
        select internal_number, payload, jsonb_array_length(payload->'participants') people
        from delegation.submissions where internal_number=any(examined)
        order by received_at, internal_number
    loop
        with options as (
            select r.id, lower(r.committee) committee,
                (4-c.priority)*10+(4-i.priority) preference
            from jsonb_array_elements(submission_row.payload->'preferences') with ordinality c(choice, priority)
            cross join lateral jsonb_array_elements_text(c.choice->'ids') with ordinality i(id, priority)
            join catalog.representations r on r.id=i.id::uuid and r.edition=target and r.disponible
            where lower(r.committee)=lower(c.choice->>'committee') and
                (submission_row.people=1 or r.allows_co_delegation) and
                not exists (select from delegation.placements where representation=r.id)
        ), steps as (
            select w.state, o.id, o.committee, o.preference,
                coalesce((w.state->'counts'->>o.committee)::integer,0) as added,
                coalesce((w.state->'people'->>o.committee)::integer,0) as added_people
            from jsonb_array_elements(candidate_state) w(state)
            cross join lateral (
                select * from options
                union all select null::uuid, null::text, 0::bigint
            ) o
            where o.id is null or (
                not (w.state->'used' ? o.id::text)
                and (seated->>o.committee)::integer + coalesce((w.state->'people'->>o.committee)::integer,0) + submission_row.people <= 45
            )
        ), expanded as (
            select case when id is null then state else jsonb_build_object(
                'placements', state->'placements' || jsonb_build_array(jsonb_build_object(
                    'representation',id,'submission',submission_row.internal_number,'people',submission_row.people)),
                'used', state->'used' || jsonb_build_array(id),
                'counts', (state->'counts') || jsonb_build_object(committee,added+1),
                'people', (state->'people') || jsonb_build_object(committee,added_people+submission_row.people),
                'preference', (state->>'preference')::bigint+preference,
                'balance', (state->>'balance')::numeric + (
                    2*((occupied->>committee)::numeric+added)+1
                ) / power((capacity->>committee)::numeric,2)
            ) end as state
            from steps
        )
        select jsonb_agg(state order by assigned desc, balance, preference desc, stable_order)
        into candidate_state from (
            select state, jsonb_array_length(state->'placements') assigned, (state->>'balance')::numeric balance,
                (state->>'preference')::bigint preference, (state->'placements')::text stable_order
            from expanded order by assigned desc, balance, preference desc, stable_order limit 256
        ) best;
    end loop;
    winner := candidate_state->0->'placements';
    insert into delegation.placements (representation, submission, people)
    select representation, submission, people from jsonb_to_recordset(winner) as x(representation uuid, submission bigint, people smallint);
    get diagnostics saved = row_count;
    update delegation.submissions set assignment_checked_at=now() where internal_number=any(examined);
    insert into delegation.assignment_runs (actor, examined, placed, ranks, missed)
    select operator_id,cardinality(examined),saved,
        jsonb_build_array(count(*) filter(where rank=1), count(*) filter(where rank=2), count(*) filter(where rank=3)),
        coalesce(array_agg(s.folio order by s.internal_number) filter(where p.submission is null),'{}')
    from delegation.submissions s left join delegation.placements p on p.submission=s.internal_number
    left join lateral (select min(ord) rank from jsonb_array_elements(s.payload->'preferences')
        with ordinality choice(pref,ord) where pref->'ids' ? p.representation::text) pref on true
    where s.internal_number=any(examined);
    return jsonb_build_object('examined',cardinality(examined),'placed',saved);
end
$$;


create function delegation.assignment_desk() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform delegation.require_staging_operator();
    return jsonb_build_object(
        'rows',public.staging_panel_snapshot('asignaciones'),
        'options',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'committee',committee,
            'name',representation_name,'pair',allows_co_delegation,'available',disponible)
            order by committee,representation_name),'[]') from catalog.representations where edition='staging-2027'),
        'runs',(select coalesce(jsonb_agg(to_jsonb(r) - 'actor' order by r.id desc),'[]')
            from (select * from delegation.assignment_runs order by id desc limit 10) r),
        'changes',(select coalesce(jsonb_agg(jsonb_build_object('folio',subject,'at',at,'action',operation,
            'previous',detail->>'previous_representation','seat',coalesce(detail->>'representation',detail->>'previous_representation'),
            'reason',detail->>'reason') order by id desc),'[]') from delegation.panel_audit where operation in ('confirm','reserve')),
        'mail',(select coalesce(jsonb_agg(jsonb_build_object('folio',s.folio,'at',j.created_at,'recipient',j.recipient,
            'seat',j.representation,'state',j.state) order by j.created_at desc),'[]')
            from mail.jobs j join delegation.submissions s on s.internal_number=j.submission
            where j.edition='staging-2027' and j.kind='assignment')
    );
end
$$;
create function public.staging_assignment_desk() returns jsonb
language sql security invoker set search_path = ''
return delegation.assignment_desk();

revoke all on function delegation.staging_finance_action(text,text,jsonb), delegation.review_action(text,text,jsonb),
    delegation.assignment_desk(),public.staging_assignment_desk() from public,anon,authenticated,service_role;
grant execute on function delegation.review_action(text,text,jsonb),delegation.assignment_desk(),
    public.staging_assignment_desk() to authenticated;
