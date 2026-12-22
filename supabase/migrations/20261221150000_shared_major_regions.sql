-- MAJOR and Corte: independently registered delegates may share a representation.
-- A placement still belongs to exactly one registration (individual or codelegation).
alter table catalog.representations add column assignment_capacity smallint
    generated always as (case when lower(btrim(committee)) = 'major' then 2
        when lower(btrim(committee)) like 'corte%' then 8 else 1 end) stored;

create function catalog.allows_pair(committee text, kind text, name text, source_value boolean)
returns boolean language sql immutable set search_path = '' as $$
    select case
        when c = 'major' or c = 'cdpd' or c like 'corte%' or c in ('icrc','cicr','cruz roja') or c like 'cruz roja %' then false
        when c in ('fida','csnu') then true
        when c = 'comest' then k like 'organizacion%'
        when c = 'unaoc' then not (k like 'lider%' or k in ('persona','personaje') or n like 'lider%')
        else source_value end
    from (select translate(lower(btrim(committee)), 'áéíóúü', 'aeiouu') c,
                 translate(lower(btrim(kind)), 'áéíóúü', 'aeiouu') k,
                 translate(lower(btrim(name)), 'áéíóúü', 'aeiouu') n) normalized
$$;
revoke all on function catalog.allows_pair(text,text,text,boolean) from public, anon, authenticated, service_role;
grant execute on function catalog.allows_pair(text,text,text,boolean) to catalog_sync;

-- A sync cannot invalidate an active codelegation or reduce capacity below current occupancy.
drop trigger active_pair_compatibility on catalog.representations;
create function delegation.guard_catalog_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    new.allows_co_delegation := catalog.allows_pair(new.committee,new.representation_type,new.representation_name,new.allows_co_delegation);
    if tg_op='UPDATE' then
        if not new.allows_co_delegation and exists (
            select from delegation.placements where representation=old.id and people=2
        ) then raise check_violation using message='active_pair_conflict'; end if;
        if (select count(*) from delegation.placements where representation=old.id) >
            (case when lower(btrim(new.committee))='major' then 2
                when lower(btrim(new.committee)) like 'corte%' then 8 else 1 end) then
            raise check_violation using message='active_capacity_conflict';
        end if;
    end if;
    return new;
end
$$;
create trigger catalog_representation_rules before insert or update of committee, representation_type, representation_name, allows_co_delegation
on catalog.representations for each row execute function delegation.guard_catalog_rules();

-- Reject incompatible legacy pair assignments rather than silently splitting those registrations.
update catalog.representations
set allows_co_delegation=catalog.allows_pair(committee,representation_type,representation_name,allows_co_delegation)
where allows_co_delegation is distinct from catalog.allows_pair(committee,representation_type,representation_name,allows_co_delegation);

alter table delegation.placements drop constraint placements_pkey;
alter table delegation.placements drop constraint placements_submission_key;
alter table delegation.placements add primary key (submission);
create index placements_representation on delegation.placements(representation);

-- Enforce distinct-registration capacity, including direct writes and batch inserts.
create function delegation.guard_placement_capacity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare seat catalog.representations%rowtype;
begin
    select * into strict seat from catalog.representations where id=new.representation for update;
    if (new.people=2 and not seat.allows_co_delegation) or
       (select count(*) from delegation.placements p where p.representation=new.representation
           and p.submission<>new.submission) >= seat.assignment_capacity then
        raise invalid_parameter_value using message='representation_capacity';
    end if;
    return new;
end
$$;
create trigger placement_capacity before insert or update of representation,people on delegation.placements
for each row execute function delegation.guard_placement_capacity();

-- Keep the legacy UUIDs/names for audit lookup without exposing obsolete catalog options.
create table catalog.representation_merges (
    legacy_id uuid primary key,
    canonical_id uuid not null references catalog.representations(id),
    edition text not null,
    legacy_name text not null
);
alter table catalog.representation_merges enable row level security;
revoke all on catalog.representation_merges from public, anon, authenticated, service_role;

-- A merge changes the identifier, not the participant's side. Do not generate a
-- second assignment message for this maintenance operation.
create or replace function mail.placement() returns trigger language plpgsql security definer set search_path='' as $$
declare
    person delegation.submissions%rowtype;
begin
    if tg_op='UPDATE' and old.confirmed=new.confirmed and (old.representation=new.representation or exists(
        select from catalog.representation_merges m where m.legacy_id=old.representation and m.canonical_id=new.representation
    )) then return null; end if;
    select s.* into person from delegation.submissions s join mail.settings using(edition)
    where s.internal_number=coalesce(new.submission,old.submission);
    if not found then return null; end if;
    update mail.jobs set state='obsolete',updated_at=now()
    where submission=person.internal_number and kind='assignment' and state='pending';
    if tg_op<>'DELETE' and new.confirmed and person.cancelled_at is null and person.payment_status='approved' then
        insert into mail.jobs(edition,mode,kind,submission,representation,recipient)
        select distinct person.edition,m.mode,'assignment',person.internal_number,new.representation,lower(trim(p->>'email'))
        from jsonb_array_elements(person.payload->'participants') p cross join mail.settings m
        where m.edition=person.edition and nullif(trim(p->>'email'),'') is not null;
    end if;
    return null;
end $$;

-- The old sheet expanded each of the two Corte IDH sides into eight numbered
-- catalog rows. Preserve plaza 1's UUID (or an already canonical UUID), reconcile
-- every active placement and preference, and remove the redundant rows.
create function catalog.consolidate_corte_slots() returns void
language plpgsql security invoker set search_path='' as $$
declare
    family record;
    members uuid[];
    destination uuid;
begin
    for family in
        select distinct r.edition, regexp_replace(r.representation_name,' — plaza [1-8]$','') canonical_name
        from catalog.representations r
        where lower(btrim(r.committee))='corte idh'
            and r.representation_name ~ '^(Representantes de las víctimas|Representantes del Estado) — plaza [1-8]$'
        order by 1,2
    loop
        perform pg_advisory_xact_lock(hashtextextended('catalog.representations:' || family.edition,0));
        select array_agg(r.id), (array_agg(r.id order by
            (lower(r.representation_name)=lower(family.canonical_name)) desc, r.representation_name,r.id))[1]
        into members,destination
        from catalog.representations r where r.edition=family.edition and lower(btrim(r.committee))='corte idh'
            and lower(regexp_replace(r.representation_name,' — plaza [1-8]$',''))=lower(family.canonical_name);
        if (select count(*) from delegation.placements p where p.representation=any(members))>8
            or exists(select from delegation.placements p where p.representation=any(members) and p.people<>1) then
            raise check_violation using message='corte_capacity_conflict';
        end if;
        -- Do not silently reopen an independently disabled legacy slot.
        if exists(select from catalog.representations r where r.id=any(members) and not r.disponible
            and not exists(select from delegation.placements p where p.representation=r.id and p.confirmed)) then
            raise check_violation using message='corte_disabled_slot_conflict';
        end if;
        if exists(select from mail.jobs j where j.representation=any(members) and j.state='sending') then
            raise check_violation using message='corte_mail_in_flight';
        end if;
        insert into catalog.representation_merges(legacy_id,canonical_id,edition,legacy_name)
        select r.id,destination,r.edition,r.representation_name from catalog.representations r
        where r.id=any(members) and r.representation_name ~ ' — plaza [1-8]$'
        on conflict (legacy_id) do nothing;

        update catalog.representations set representation_name=family.canonical_name where id=destination;
        update delegation.placements set representation=destination
            where representation=any(members) and representation<>destination;
        update mail.jobs set representation=destination
            where representation=any(members) and representation<>destination;
        update catalog.representations r set disponible=(select count(*) from delegation.placements p
            where p.representation=r.id and p.confirmed)<r.assignment_capacity where r.id=destination;
        delete from catalog.representations where id=any(members) and id<>destination;
    end loop;

    -- Deduplicate equivalent numbered preferences, keeping the first rank and
    -- the original committee order. The immutable idempotency fingerprint stays intact.
    with corrected as (
        select s.internal_number, (
            select jsonb_agg(jsonb_set(choice.value,'{ids}',(
                select coalesce(jsonb_agg(mapped.id order by mapped.first_rank),'[]'::jsonb) from (
                    select coalesce(m.canonical_id::text,preferred.id) id,min(preferred.rank) first_rank
                    from jsonb_array_elements_text(choice.value->'ids') with ordinality preferred(id,rank)
                    left join catalog.representation_merges m on m.legacy_id::text=preferred.id and m.edition=s.edition
                    group by coalesce(m.canonical_id::text,preferred.id)
                ) mapped
            )) order by choice.rank)
            from jsonb_array_elements(s.payload->'preferences') with ordinality choice(value,rank)
        ) preferences from delegation.submissions s
        where exists (
            select from jsonb_array_elements(s.payload->'preferences') c(value)
            cross join lateral jsonb_array_elements_text(c.value->'ids') p(id)
            join catalog.representation_merges m on m.legacy_id::text=p.id and m.edition=s.edition
            where m.legacy_id<>m.canonical_id
        )
    )
    update delegation.submissions s set payload=jsonb_set(s.payload,'{preferences}',c.preferences)
    from corrected c where s.internal_number=c.internal_number;
end $$;
revoke all on function catalog.consolidate_corte_slots() from public, anon, authenticated, service_role;
select catalog.consolidate_corte_slots();

-- A previously confirmed individual occupied only one of the shared slots.
update catalog.representations r set disponible=(select count(*) from delegation.placements p
    where p.representation=r.id and p.confirmed)<r.assignment_capacity
where r.assignment_capacity>1 and exists (
    select from delegation.placements p where p.representation=r.id and p.confirmed
);

create or replace function catalog.import_representations(
    target_edition text, source_rows jsonb, apply_changes boolean, allow_missing boolean
) returns jsonb
language plpgsql volatile security invoker set search_path = ''
as $$
declare
    invalid_positions bigint[];
    duplicate_lines integer[];
    written_count bigint := 0;
    report jsonb;
begin
    if target_edition is null or target_edition !~ '^[a-z0-9][a-z0-9-]{0,63}$' then
        raise exception 'Identificador de edición inválido';
    end if;
    if source_rows is null or jsonb_typeof(source_rows) <> 'array' then
        raise exception 'Se requiere un lote de filas';
    end if;
    if jsonb_array_length(source_rows) = 0 then
        raise exception 'El lote no contiene representaciones';
    end if;

    select array_agg(position) into invalid_positions
    from jsonb_array_elements(source_rows) with ordinality as items(entry, position)
    where jsonb_typeof(entry->'committee') is distinct from 'string' or entry->>'committee' !~ '\S'
       or jsonb_typeof(entry->'representation_name') is distinct from 'string' or entry->>'representation_name' !~ '\S'
       or jsonb_typeof(entry->'representation_type') is distinct from 'string' or entry->>'representation_type' !~ '\S'
       or jsonb_typeof(entry->'allows_co_delegation') is distinct from 'boolean'
       or jsonb_typeof(entry->'source_line') is distinct from 'number' or entry->>'source_line' !~ '^[1-9][0-9]*$';
    if invalid_positions is not null then
        raise exception 'Filas inválidas en las posiciones del lote %', invalid_positions;
    end if;

    select array_agg(row_number order by row_number) into duplicate_lines
    from (
        select unnest(array_agg(source_line)) as row_number
        from jsonb_to_recordset(source_rows) as parsed(committee text, representation_name text, source_line integer)
        group by lower(committee), lower(representation_name)
        having count(*) > 1
    ) as duplicates;
    if duplicate_lines is not null then
        raise exception 'Representaciones duplicadas en las líneas %', duplicate_lines;
    end if;

    if apply_changes then
        -- Serializa las importaciones de la misma edición antes de releer el catálogo.
        perform pg_advisory_xact_lock(hashtextextended('catalog.representations:' || target_edition, 0));
    end if;

    with incoming as (
        select committee, representation_name, representation_type,
            catalog.allows_pair(committee,representation_type,representation_name,allows_co_delegation) as allows_co_delegation, source_line
        from jsonb_to_recordset(source_rows) as parsed(
            committee text, representation_name text, representation_type text,
            allows_co_delegation boolean, source_line integer
        )
    ), current_rows as (
        select * from catalog.representations where edition = target_edition
    ), differences as (
        select case
            when current_rows.id is null then 'alta'
            when incoming.source_line is null then 'ausente'
            when (incoming.committee, incoming.representation_name, incoming.representation_type,
                  incoming.allows_co_delegation) is distinct from
                 (current_rows.committee, current_rows.representation_name, current_rows.representation_type,
                  current_rows.allows_co_delegation) then 'cambio'
            else 'igual' end as action,
            current_rows.id,
            incoming.source_line,
            coalesce(incoming.committee, current_rows.committee) as committee,
            coalesce(incoming.representation_name, current_rows.representation_name) as representation_name,
            incoming.representation_type,
            incoming.allows_co_delegation
        from incoming full join current_rows
          on lower(incoming.committee) = lower(current_rows.committee)
         and lower(incoming.representation_name) = lower(current_rows.representation_name)
    ), summary as (
        select count(*) filter (where action = 'alta') as altas,
               count(*) filter (where action = 'cambio') as cambios,
               count(*) filter (where action = 'igual') as iguales,
               count(*) filter (where action = 'ausente') as ausentes,
               coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(differences))
                   order by action, committee, representation_name) filter (where action <> 'igual'), '[]') as rows
        from differences
    )
    select to_jsonb(summary) || jsonb_build_object(
        'revisar_renombres', ausentes > 0 and altas > 0
    ) into report from summary;

    if apply_changes then
        if allow_missing is not true and (report->>'ausentes')::bigint > 0 then
            raise exception 'Hay % representaciones ausentes. Revisa el lote antes de aplicar', report->>'ausentes';
        end if;

        insert into catalog.representations (
            edition, committee, representation_name, representation_type, allows_co_delegation
        )
        select target_edition, committee, representation_name, representation_type, allows_co_delegation
        from jsonb_to_recordset(report->'rows') as changes(
            action text, committee text, representation_name text, representation_type text, allows_co_delegation boolean
        )
        where action in ('alta', 'cambio')
        order by lower(committee), lower(representation_name)
        on conflict (edition, lower(committee), lower(representation_name)) do update set
            committee = excluded.committee,
            representation_name = excluded.representation_name,
            representation_type = excluded.representation_type,
            allows_co_delegation = excluded.allows_co_delegation;
        get diagnostics written_count = row_count;
    end if;
    return report || jsonb_build_object('aplicado', apply_changes is true, 'escritas', written_count);
end;
$$;


create or replace function delegation.snapshot(target text, people_count integer) returns jsonb
language sql stable security definer set search_path = '' as $$
    with occupancy as (
        select lower(r.committee) committee, sum(p.people) as people
        from delegation.placements p join catalog.representations r on r.id = p.representation
        where r.edition = target
        group by lower(r.committee)
    ), visible as (
        select r.id, r.committee, r.representation_name as name, r.representation_type as type,
               p.placements < r.assignment_capacity and coalesce(o.people, 0) + people_count <= 45 as fits
        from catalog.representations r
        cross join lateral (select count(*) placements, count(*) filter (where confirmed) confirmed
            from delegation.placements where representation=r.id) p
        left join occupancy o on o.committee = lower(r.committee)
        where r.edition = target and r.disponible and p.confirmed < r.assignment_capacity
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


create or replace function delegation.staging_panel_registration_action(operation text, subject text, input jsonb default '{}') returns jsonb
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
            update catalog.representations r set disponible=(select count(*) from delegation.placements p
                where p.representation=r.id and p.confirmed)<r.assignment_capacity where id=existing.representation;
        elsif operation='reserve' and person.cancelled_at is null and person.payment_status='approved' then
            select * into strict option_row from catalog.representations
            where id=(input->>'representation')::uuid and edition=target and disponible;
            people_count := jsonb_array_length(person.payload->'participants');
            if (existing.confirmed and reason is null)
                or (people_count=2 and not option_row.allows_co_delegation)
                or (reason is null and not exists (select from jsonb_array_elements(person.payload->'preferences') choice
                    where choice->'ids' ? option_row.id::text))
                or (select count(*) from delegation.placements where representation=option_row.id and submission<>person.internal_number) >= option_row.assignment_capacity then
                raise invalid_parameter_value;
            end if;
            select coalesce(sum(p.people),0) into occupancy from delegation.placements p
            join catalog.representations r on r.id=p.representation
            where r.edition=target and lower(r.committee)=lower(option_row.committee) and p.submission<>person.internal_number;
            if occupancy + people_count > 45 then raise invalid_parameter_value; end if;
            insert into delegation.placements values (option_row.id, person.internal_number, people_count, coalesce(existing.confirmed,false))
            on conflict (submission) do update set representation=excluded.representation;
            if existing.confirmed then
                update catalog.representations r set disponible=(select count(*) from delegation.placements p
                    where p.representation=r.id and p.confirmed)<r.assignment_capacity
                where id in (existing.representation,option_row.id);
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


create or replace function delegation.run_staging_batch(manual boolean, operator_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    target constant text := 'staging-2027';
    submission_row record;
    examined bigint[];
    candidate_state jsonb := '[{"placements":[],"used":{},"counts":{},"people":{},"preference":0,"balance":0}]';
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
        select lower(r.committee) committee, sum(r.assignment_capacity) size, sum(p.placements) placements, coalesce(sum(p.people),0) people
        from catalog.representations r cross join lateral (select count(*) placements, sum(people) people
            from delegation.placements where representation=r.id) p
        where r.edition=target and (r.disponible or p.placements>0)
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
                (4-c.priority)*10+(4-i.priority) preference,
                r.assignment_capacity - p.placements as remaining
            from jsonb_array_elements(submission_row.payload->'preferences') with ordinality c(choice, priority)
            cross join lateral jsonb_array_elements_text(c.choice->'ids') with ordinality i(id, priority)
            join catalog.representations r on r.id=i.id::uuid and r.edition=target and r.disponible
            cross join lateral (select count(*) placements from delegation.placements where representation=r.id) p
            where lower(r.committee)=lower(c.choice->>'committee') and
                (submission_row.people=1 or r.allows_co_delegation) and
                p.placements < r.assignment_capacity
        ), steps as (
            select w.state, o.id, o.committee, o.preference,
                coalesce((w.state->'counts'->>o.committee)::integer,0) as added,
                coalesce((w.state->'people'->>o.committee)::integer,0) as added_people
            from jsonb_array_elements(candidate_state) w(state)
            cross join lateral (
                select * from options
                union all select null::uuid, null::text, 0::bigint, 0::bigint
            ) o
            where o.id is null or (
                coalesce((w.state->'used'->>o.id::text)::integer,0) < o.remaining
                and (seated->>o.committee)::integer + coalesce((w.state->'people'->>o.committee)::integer,0) + submission_row.people <= 45
            )
        ), expanded as (
            select case when id is null then state else jsonb_build_object(
                'placements', state->'placements' || jsonb_build_array(jsonb_build_object(
                    'representation',id,'submission',submission_row.internal_number,'people',submission_row.people)),
                'used', state->'used' || jsonb_build_object(id::text,coalesce((state->'used'->>id::text)::integer,0)+1),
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


create or replace function delegation.assignment_desk() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    perform delegation.require_staging_operator();
    return jsonb_build_object(
        'rows',public.staging_panel_snapshot('asignaciones'),
        'options',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'committee',committee,
            'name',representation_name,'pair',allows_co_delegation,'available',disponible,'capacity',assignment_capacity)
            order by committee,representation_name),'[]') from catalog.representations where edition='staging-2027'),
        'runs',(select coalesce(jsonb_agg(to_jsonb(r) - 'actor' order by r.id desc),'[]')
            from (select * from delegation.assignment_runs order by id desc limit 10) r),
        'changes',(select coalesce(jsonb_agg(jsonb_build_object('folio',a.subject,'at',a.at,'action',a.operation,
            'previous',coalesce(prior.canonical_id::text,a.detail->>'previous_representation'),
            'seat',coalesce(current_seat.canonical_id::text,a.detail->>'representation',a.detail->>'previous_representation'),
            'reason',a.detail->>'reason') order by a.id desc),'[]') from delegation.panel_audit a
            left join catalog.representation_merges prior on prior.legacy_id::text=a.detail->>'previous_representation'
            left join catalog.representation_merges current_seat on current_seat.legacy_id::text=coalesce(a.detail->>'representation',a.detail->>'previous_representation')
            where a.operation in ('confirm','reserve')),
        'mail',(select coalesce(jsonb_agg(jsonb_build_object('folio',s.folio,'at',j.created_at,'recipient',j.recipient,
            'seat',j.representation,'state',j.state) order by j.created_at desc),'[]')
            from mail.jobs j join delegation.submissions s on s.internal_number=j.submission
            where j.edition='staging-2027' and j.kind='assignment')
    );
end
$$;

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
                select r.committee name, sum(r.assignment_capacity) total,
                    sum(case when r.disponible then r.assignment_capacity-p.confirmed-p.reserved else 0 end) free,
                    sum(p.reserved) reserved,
                    sum(case when r.disponible then p.confirmed else r.assignment_capacity-p.reserved end) occupied,
                    coalesce(sum(p.people),0) people
                from catalog.representations r cross join lateral (
                    select count(*) filter(where confirmed) confirmed, count(*) filter(where not confirmed) reserved, sum(people) people
                    from delegation.placements where representation=r.id
                ) p
                where r.edition=target group by r.committee
            ) c),
            'events', (select coalesce(jsonb_agg(to_jsonb(a) order by id desc),'[]')
                from (select id, at, actor, operation, subject from delegation.panel_audit order by id desc limit 5) a));
    when 'catalogo' then
        return jsonb_build_object(
            'representations', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('state',
                case when not r.disponible or p.confirmed=r.assignment_capacity then 'Ocupada'
                     when p.confirmed+p.reserved=r.assignment_capacity then 'Reservada' else 'Libre' end,
                'confirmed_count',p.confirmed,'reserved_count',p.reserved)
                order by r.committee, r.representation_name), '[]')
                from catalog.representations r cross join lateral (select count(*) filter(where confirmed) confirmed,
                    count(*) filter(where not confirmed) reserved from delegation.placements where representation=r.id) p where r.edition=target),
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
