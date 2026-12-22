create schema faculty;
revoke all on schema faculty from public, anon, authenticated, service_role;

create table faculty.editions (
    edition text primary key,
    is_open boolean not null default false,
    unit_amount integer check (unit_amount > 0),
    instructions text,
    privacy_url text check (privacy_url ~ '^https://[^/[:space:]]+'),
    privacy_version text,
    check (not is_open or (unit_amount is not null and
        nullif(trim(instructions), '') is not null and privacy_url is not null and
        nullif(trim(privacy_version), '') is not null))
);

create table faculty.groups (
    id uuid primary key default gen_random_uuid(),
    edition text not null references faculty.editions,
    folio uuid not null unique default gen_random_uuid(),
    contact jsonb not null,
    unique (edition, id)
);

-- Una operación representa un pago colectivo o complementario y sus integrantes previstos.
create table faculty.requests (
    id uuid primary key default gen_random_uuid(),
    edition text not null,
    group_id uuid not null,
    foreign key (edition, group_id) references faculty.groups (edition, id),
    kind text not null check (kind in ('initial', 'expansion')),
    roster text[] not null,
    people integer generated always as (cardinality(roster)) stored,
    check (cardinality(roster) >= case kind when 'initial' then 4 else 1 end),
    unit_amount integer not null check (unit_amount > 0),
    expected_amount bigint generated always as (unit_amount::bigint * cardinality(roster)) stored,
    currency text not null default 'MXN',
    payment_status text not null default 'in_review' check (payment_status in ('in_review','approved','refunded')),
    privacy_version text not null,
    received_at timestamptz not null default now(),
    receipt_path text not null unique,
    idempotency_key uuid not null,
    fingerprint text not null,
    unique (edition, idempotency_key)
);
create unique index one_initial_per_group on faculty.requests (group_id) where kind = 'initial';
create table faculty.receipt_outbox (
    request_id uuid primary key references faculty.requests,
    attempts integer not null default 0,
    first_attempt timestamptz,
    next_attempt timestamptz not null default now(),
    delivered_at timestamptz
);
create index pending_faculty_receipts on faculty.receipt_outbox (next_attempt) where delivered_at is null;

alter table faculty.editions enable row level security;
alter table faculty.groups enable row level security;
alter table faculty.requests enable row level security;
alter table faculty.receipt_outbox enable row level security;

create function faculty.status(target text) returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce((select jsonb_build_object('open', true, 'edition', edition, 'unitAmount', unit_amount,
        'instructions', instructions, 'privacyUrl', privacy_url, 'privacyVersion', privacy_version)
        from faculty.editions where edition = target and is_open), '{"open":false}'::jsonb)
$$;

create function faculty.submit(target text, request_key uuid, signature text, path text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    settings faculty.editions%rowtype;
    previous faculty.requests%rowtype;
    institution faculty.groups%rowtype;
    names text[];
    operation_id uuid;
begin
    select * into settings from faculty.editions where edition = target for share;
    -- Serializar únicamente los reintentos del mismo envío.
    perform pg_advisory_xact_lock(hashtextextended(target || request_key::text, 0));
    select * into previous from faculty.requests where edition = target and idempotency_key = request_key;
    if found then
        if previous.fingerprint <> signature then return jsonb_build_object('error','key_conflict'); end if;
        select * into strict institution from faculty.groups where id = previous.group_id;
        return jsonb_build_object('folio', institution.folio, 'replay', true);
    end if;
    if settings.is_open is not true then return jsonb_build_object('error','closed'); end if;
    if settings.unit_amount is distinct from (data->>'unitAmount')::integer or
        settings.privacy_version is distinct from data->>'privacyVersion' or
        target is distinct from data->>'edition' then
        return jsonb_build_object('error','review_changed', 'status', faculty.status(target));
    end if;
    if (data->'privacy') is distinct from 'true'::jsonb then
        return jsonb_build_object('error','invalid_submission');
    end if;
    names := array(select jsonb_array_elements_text(data->'roster'));
    if data->>'kind' = 'initial' then
        insert into faculty.groups (edition, contact) values (target, data->'contact') returning * into institution;
    elsif data->>'kind' = 'expansion' then
        select * into institution from faculty.groups where edition = target and folio = (data->>'folio')::uuid;
        if not found then return jsonb_build_object('error','invalid_folio'); end if;
    else
        return jsonb_build_object('error','invalid_submission');
    end if;
    insert into faculty.requests (edition, group_id, kind, roster, unit_amount, privacy_version,
        receipt_path, idempotency_key, fingerprint) values (target, institution.id, data->>'kind', names,
        settings.unit_amount, settings.privacy_version, path, request_key, signature) returning id into operation_id;
    insert into faculty.receipt_outbox (request_id) values (operation_id);
    return jsonb_build_object('folio', institution.folio, 'replay', false);
end
$$;

create function faculty.claim_receipts() returns table (id uuid, folio uuid, recipient text, kind text, people integer)
language sql security definer set search_path = '' as $$
    with pending as (
        select request_id from faculty.receipt_outbox where delivered_at is null and next_attempt <= now()
            and attempts < 8 and (first_attempt is null or first_attempt > now() - interval '23 hours')
        order by next_attempt limit 8 for update skip locked
    ), claimed as (
        update faculty.receipt_outbox o set attempts = o.attempts + 1, first_attempt = coalesce(first_attempt, now()),
            next_attempt = now() + interval '2 minutes' * (2 ^ least(o.attempts, 6))
        from pending p where p.request_id = o.request_id returning o.request_id
    )
    select r.id, g.folio, g.contact->>'email', r.kind, r.people from claimed c
    join faculty.requests r on r.id = c.request_id join faculty.groups g on g.id = r.group_id
$$;
create function faculty.complete_receipt(target uuid) returns void
language sql security definer set search_path = '' as $$
    update faculty.receipt_outbox set delivered_at = now() where request_id = target and delivered_at is null
$$;

-- Ambos formularios usan el mismo bucket privado y el mismo recolector.
create or replace function delegation.orphaned_receipts() returns table (path text)
language sql security definer set search_path = '' as $$
    select o.name from storage.objects o
    where o.bucket_id = 'delegation-receipts' and o.created_at < now() - interval '1 hour'
      and not exists (select from delegation.submissions s where s.receipt_path = o.name)
      and not exists (select from faculty.requests r where r.receipt_path = o.name)
    order by o.created_at limit 50
$$;

create role faculty_intake nologin;
grant usage on schema faculty to faculty_intake, delegation_worker;
grant usage on schema delegation to faculty_intake;
grant execute on function delegation.rate_limit(text) to faculty_intake;
revoke execute on all functions in schema faculty from public, anon, authenticated, service_role;
grant execute on function faculty.status(text), faculty.submit(text,uuid,text,text,jsonb) to faculty_intake;
grant execute on function faculty.claim_receipts(), faculty.complete_receipt(uuid) to delegation_worker;
