create schema delegation;
revoke all on schema delegation from public, anon, authenticated, service_role;

create table delegation.editions (
    edition text primary key,
    is_open boolean not null default false,
    starts_on date not null,
    individual_amount integer check (individual_amount > 0),
    pair_amount integer check (pair_amount > 0),
    payment_instructions text not null,
    finance_email text not null,
    rules_url text not null,
    privacy_url text not null,
    rules_version text not null,
    privacy_version text not null,
    consent_version text not null,
    medical_consent text not null,
    guardian_consent text not null
);

-- Finanzas emite los códigos después de acreditar el pago colectivo.
create table delegation.official_codes (
    digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
    edition text not null references delegation.editions,
    official_delegation uuid not null,
    roster_name text not null,
    revoked boolean not null default false
);

create table delegation.submissions (
    internal_number bigint generated always as identity primary key,
    folio uuid not null unique default gen_random_uuid(),
    edition text not null references delegation.editions,
    idempotency_key uuid not null,
    fingerprint text not null,
    received_at timestamptz not null default now(),
    payload jsonb not null,
    waitlisted boolean not null,
    receipt_path text unique,
    expected_amount integer,
    currency text not null default 'MXN',
    payment_status text check (payment_status in ('in_review', 'approved', 'refunded')),
    unique (edition, idempotency_key)
);

alter table delegation.official_codes add column submission bigint references delegation.submissions;

-- El sistema de asignaciones registra aquí las reservas y confirmaciones activas.
create table delegation.placements (
    representation uuid primary key references catalog.representations,
    submission bigint not null unique references delegation.submissions,
    people smallint not null check (people in (1, 2)),
    confirmed boolean not null default false
);

create table delegation.receipt_outbox (
    submission bigint primary key references delegation.submissions,
    recipient text not null,
    next_attempt timestamptz not null default now(),
    attempts integer not null default 0,
    delivered_at timestamptz
);
create index receipt_outbox_pending on delegation.receipt_outbox (next_attempt)
    where delivered_at is null;

create table delegation.rate_limits (
    actor text not null,
    window_start timestamptz not null,
    attempts integer not null,
    primary key (actor, window_start)
);

alter table delegation.editions enable row level security;
alter table delegation.official_codes enable row level security;
alter table delegation.submissions enable row level security;
alter table delegation.placements enable row level security;
alter table delegation.receipt_outbox enable row level security;
alter table delegation.rate_limits enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('delegation-receipts', 'delegation-receipts', false, 10000000,
    array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

create function delegation.rate_limit(actor_key text) returns boolean
language sql security definer set search_path = '' as $$
    insert into delegation.rate_limits as limits (actor, window_start, attempts)
    values (actor_key, date_trunc('minute', now()), 1)
    on conflict (actor, window_start) do update set attempts = least(limits.attempts + 1, 61)
    returning attempts <= 60
$$;

create function delegation.snapshot(target text, people_count integer) returns jsonb
language sql stable security definer set search_path = '' as $$
    with occupancy as (
        select r.committee, sum(p.people) as people
        from delegation.placements p join catalog.representations r on r.id = p.representation
        where r.edition = target
        group by r.committee
    ), visible as (
        select r.id, r.committee, r.representation_name as name, r.representation_type as type,
               p.representation is null and coalesce(o.people, 0) + people_count <= 45 as fits
        from catalog.representations r
        left join delegation.placements p on p.representation = r.id
        left join occupancy o on o.committee = r.committee
        where r.edition = target and r.disponible and not coalesce(p.confirmed, false)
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

create function delegation.code_name(target text, code_digest text) returns text
language sql stable security definer set search_path = '' as $$
    select c.roster_name from delegation.official_codes c join delegation.editions e using (edition)
    where e.edition = target and e.is_open and c.digest = code_digest and c.submission is null and not c.revoked
$$;

create function delegation.submit(
    target text, request_key uuid, request_fingerprint text, receipt text, data jsonb, digests text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    existing delegation.submissions;
    snapshot jsonb;
    people_count integer := jsonb_array_length(data->'participants');
    waiting boolean;
    official boolean := cardinality(digests) > 0;
    choice jsonb;
    expected integer;
    matching integer;
    distinct_groups integer;
    roster jsonb;
    submission_number bigint;
    external_folio uuid;
begin
    -- Serializa con cambios de configuración y con otras recepciones de la edición.
    perform 1 from delegation.editions where edition = target for update;
    select * into existing from delegation.submissions
    where edition = target and idempotency_key = request_key;
    if found then
        if existing.fingerprint <> request_fingerprint then
            return jsonb_build_object('error', 'key_conflict');
        end if;
        return jsonb_build_object('folio', existing.folio, 'waitlisted', existing.waitlisted, 'replay', true);
    end if;

    snapshot := delegation.snapshot(target, people_count);
    if not coalesce((snapshot->>'open')::boolean, false) then
        return jsonb_build_object('error', 'closed');
    end if;
    waiting := not (snapshot->>'hasCapacity')::boolean;
    expected := (snapshot->>'amount')::integer;
    if (data->>'waitlisted')::boolean is distinct from waiting
        or data->>'rulesVersion' is distinct from snapshot->>'rulesVersion'
        or data->>'privacyVersion' is distinct from snapshot->>'privacyVersion'
        or data->>'consentVersion' is distinct from snapshot->>'consentVersion'
        or data->>'startsOn' is distinct from snapshot->>'startsOn'
        or (not official and not waiting and
            (data->>'amount' is distinct from snapshot->>'amount' or expected is null)) then
        return jsonb_build_object('error', 'review_changed');
    end if;
    if (receipt is not null) is distinct from (not official and not waiting) then
        return jsonb_build_object('error', 'receipt_required');
    end if;

    select least(3, count(distinct item->>'committee')) into expected
    from jsonb_array_elements(snapshot->'options') item;
    if jsonb_array_length(data->'preferences') <> expected then
        return jsonb_build_object('error', 'preferences_changed');
    end if;
    for choice in select value from jsonb_array_elements(data->'preferences') loop
        select least(3, count(*)), count(*) filter (where choice->'ids' ? (item->>'id'))
        into expected, matching from jsonb_array_elements(snapshot->'options') item
        where item->>'committee' = choice->>'committee';
        if expected = 0 or jsonb_array_length(choice->'ids') <> expected or matching <> expected then
            return jsonb_build_object('error', 'preferences_changed');
        end if;
    end loop;

    if official then
        perform 1 from delegation.official_codes where digest = any(digests) order by digest for update;
        select count(*), count(distinct official_delegation),
            jsonb_agg(roster_name order by array_position(digests, digest))
        into matching, distinct_groups, roster from delegation.official_codes
        where digest = any(digests) and edition = target and submission is null and not revoked;
        if matching <> people_count or distinct_groups <> 1 then
            return jsonb_build_object('error', 'invalid_codes');
        end if;
        data := data || jsonb_build_object('rosterNames', roster);
    end if;
    insert into delegation.submissions
        (edition, idempotency_key, fingerprint, payload, waitlisted, receipt_path, expected_amount, payment_status)
    values (target, request_key, request_fingerprint, data, waiting, receipt,
        case when receipt is not null then (snapshot->>'amount')::integer end,
        case when official then 'approved' when receipt is not null then 'in_review' end)
    returning internal_number, folio into submission_number, external_folio;

    update delegation.official_codes set submission = submission_number where digest = any(digests);
    insert into delegation.receipt_outbox (submission, recipient)
    values (submission_number, data->'participants'->((data->>'responsible')::integer)->>'email');
    return jsonb_build_object('folio', external_folio, 'waitlisted', waiting, 'replay', false);
end
$$;

do $$ begin
    if not exists (select from pg_roles where rolname = 'delegation_intake') then
        create role delegation_intake nologin;
    end if;
end $$;
grant usage on schema delegation to delegation_intake;
revoke execute on all functions in schema delegation from public, anon, authenticated, service_role;
grant execute on all functions in schema delegation to delegation_intake;

create function delegation.claim_receipts()
returns table (folio uuid, recipient text, waitlisted boolean)
language sql security definer set search_path = '' as $$
    with pending as (
        select o.submission
        from delegation.receipt_outbox o
        where o.delivered_at is null and o.next_attempt <= now() and o.attempts < 8
        order by o.next_attempt
        limit 8 for update skip locked
    ), claimed as (
        update delegation.receipt_outbox o
        set attempts = o.attempts + 1,
            next_attempt = now() + interval '2 minutes' * (2 ^ least(o.attempts, 6))
        from pending
        where o.submission = pending.submission
        returning o.submission, o.recipient
    ), expired as (
        delete from delegation.rate_limits where window_start < now() - interval '1 hour'
    )
    select s.folio, c.recipient, s.waitlisted from claimed c
    join delegation.submissions s on s.internal_number = c.submission
$$;

create function delegation.complete_receipt(target uuid) returns void
language sql security definer set search_path = '' as $$
    update delegation.receipt_outbox o set delivered_at = now()
    from delegation.submissions s
    where s.folio = target and s.internal_number = o.submission and o.delivered_at is null
$$;

create function delegation.orphaned_receipts() returns table (path text)
language sql security definer set search_path = '' as $$
    select o.name from storage.objects o
    where o.bucket_id = 'delegation-receipts' and o.created_at < now() - interval '1 hour'
      and not exists (select from delegation.submissions s where s.receipt_path = o.name)
    order by o.created_at
    limit 50
$$;

do $$ begin
    if not exists (select from pg_roles where rolname = 'delegation_worker') then
        create role delegation_worker nologin;
    end if;
end $$;
grant usage on schema delegation to delegation_worker;
revoke execute on all functions in schema delegation from public, anon, authenticated, service_role;
grant execute on function delegation.claim_receipts(), delegation.complete_receipt(uuid),
    delegation.orphaned_receipts() to delegation_worker;
