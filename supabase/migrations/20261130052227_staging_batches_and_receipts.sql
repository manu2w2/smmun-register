alter table delegation.submissions add column assignment_checked_at timestamptz;

create table delegation.assignment_runs (
    id bigint generated always as identity primary key,
    ran_at timestamptz not null default now(),
    actor uuid,
    examined integer not null,
    placed integer not null
);
alter table delegation.assignment_runs enable row level security;

create function delegation.run_staging_batch(manual boolean, operator_id uuid default null) returns jsonb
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
    insert into delegation.assignment_runs (actor, examined, placed) values (operator_id,cardinality(examined),saved);
    return jsonb_build_object('examined',cardinality(examined),'placed',saved);
end
$$;

create function public.staging_panel_batch() returns jsonb
language sql security definer set search_path = '' as $$
    select delegation.run_staging_batch(true,delegation.require_staging_operator())
$$;

create function public.staging_panel_assignment_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
    perform delegation.require_staging_operator();
    return jsonb_build_object(
        'pending', (select count(*) from delegation.submissions s where s.edition='staging-2027'
            and s.payment_status='approved' and s.cancelled_at is null and s.assignment_checked_at is null
            and jsonb_array_length(s.payload->'preferences')>0
            and not exists (select from delegation.placements p where p.submission=s.internal_number)),
        'options', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',representation_name,'committee',committee)
            order by committee, representation_name),'[]') from catalog.representations where edition='staging-2027'),
        'runs', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id desc),'[]')
            from (select * from delegation.assignment_runs order by id desc limit 10) r)
    );
end
$$;

create function public.staging_panel_receipt_path(kind text, folio uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
    perform delegation.require_staging_operator();
    if kind='faculty' then
        return (select r.receipt_path from faculty.requests r where r.edition='staging-2027' and r.id=folio);
    elsif kind='participant' then
        return (select s.receipt_path from delegation.submissions s where s.edition='staging-2027' and s.folio=staging_panel_receipt_path.folio);
    end if;
    raise invalid_parameter_value;
end
$$;

-- El controlador de Storage permite firmar un enlace de lectura a un objeto asociado a staging.
create function delegation.staging_receipt_visible(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
    select auth.uid() is not null
      and auth.jwt()->>'is_anonymous'='false'
      and auth.jwt()->'app_metadata'->>'staging_operator'='true'
      and auth.jwt()->'app_metadata'->>'panel_role'='finance'
      and (exists (select from delegation.submissions s where s.edition='staging-2027' and s.receipt_path=object_name)
        or exists (select from faculty.requests r where r.edition='staging-2027' and r.receipt_path=object_name))
$$;
create policy staging_private_receipts on storage.objects for select to authenticated
    using (bucket_id='delegation-receipts' and delegation.staging_receipt_visible(name));

-- Los recibos de esta edición son simulados. Evitar encolarlos incluso cuando exista un worker.
create function delegation.suppress_staging_participant_receipt() returns trigger
language plpgsql set search_path = '' as $$
begin
    if exists (select from delegation.submissions where internal_number=new.submission and edition='staging-2027') then return null; end if;
    return new;
end
$$;
create trigger suppress_staging_receipt before insert on delegation.receipt_outbox
for each row execute function delegation.suppress_staging_participant_receipt();

create function faculty.suppress_staging_receipt() returns trigger
language plpgsql set search_path = '' as $$
begin
    if exists (select from faculty.requests where id=new.request_id and edition='staging-2027') then return null; end if;
    return new;
end
$$;
create trigger suppress_staging_receipt before insert on faculty.receipt_outbox
for each row execute function faculty.suppress_staging_receipt();

-- Retirar acuses simulados creados antes de instalar la supresión.
delete from delegation.receipt_outbox o using delegation.submissions s
where s.internal_number=o.submission and s.edition='staging-2027' and o.delivered_at is null;
delete from faculty.receipt_outbox o using faculty.requests r
where r.id=o.request_id and r.edition='staging-2027' and o.delivered_at is null;

revoke all on function delegation.run_staging_batch(boolean,uuid), delegation.staging_receipt_visible(text),
    public.staging_panel_batch(), public.staging_panel_assignment_status(), public.staging_panel_receipt_path(text,uuid)
    from public, anon, authenticated, service_role;
grant execute on function public.staging_panel_batch(), public.staging_panel_assignment_status(),
    public.staging_panel_receipt_path(text,uuid), delegation.staging_receipt_visible(text) to authenticated;
