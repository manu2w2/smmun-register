-- A key belongs to one API across editions. A confirmed registration is its own durable result.
drop index delegation.submissions_lookup;
drop index faculty.requests_lookup;
create unique index submissions_lookup on delegation.submissions(idempotency_key);
create unique index requests_lookup on faculty.requests(idempotency_key);

create table delegation.submission_attempts (
    api text not null check (api in ('faculty','delegation')),
    request_key uuid not null,
    edition text,
    operator_id uuid,
    fingerprint text,
    ticket uuid not null default gen_random_uuid(),
    receipt_path text unique,
    rejection jsonb,
    expires_at timestamptz not null,
    primary key (api,request_key)
);
alter table delegation.submission_attempts enable row level security;
revoke all on delegation.submission_attempts from public, anon, authenticated, service_role;
create index attempts_expiration on delegation.submission_attempts(expires_at);

-- A lookup (target is null) closes an unknown key under the very same lock as reservation.
create function delegation.reserve_attempt(service text, request_id uuid, target text, actor_id uuid,
    signature text, has_file boolean, failure jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    attempt delegation.submission_attempts;
    previous jsonb;
    previous_actor uuid;
    previous_signature text;
    rejected constant jsonb := '{"state":"rejected"}';
    expired constant jsonb := '{"error":"submission_rejected"}';
begin
    if actor_id is not null and not delegation.active_staging_operator(actor_id) then
        raise insufficient_privilege;
    end if;
    perform pg_advisory_xact_lock(hashtextextended(service || '/' || request_id::text,0));
    if service='faculty' then
        select r.fingerprint,r.manual_actor,jsonb_build_object('state','received','folio',g.folio,
            'receivedOn',(r.received_at at time zone 'America/Merida')::date)
        into previous_signature,previous_actor,previous
        from faculty.requests r join faculty.groups g on g.id=r.group_id where r.idempotency_key=request_id;
    else
        select s.fingerprint,(select a.actor from delegation.panel_audit a
            where a.operation='manual_intake' and a.subject=s.folio::text limit 1),
            jsonb_build_object('state','received','folio',s.folio,'waitlisted',s.waitlisted,
                'receivedOn',(s.received_at at time zone 'America/Merida')::date)
        into previous_signature,previous_actor,previous
        from delegation.submissions s where s.idempotency_key=request_id;
    end if;
    if previous is not null then
        if previous_actor is distinct from actor_id or
           (target is not null and previous_signature is distinct from signature) then
            return '{"error":"key_conflict"}';
        end if;
        return previous;
    end if;

    select * into attempt from delegation.submission_attempts
        where api=service and request_key=request_id for update;
    if found then
        if attempt.operator_id is distinct from actor_id or (target is not null and
            attempt.fingerprint is not null and attempt.fingerprint is distinct from signature) then
            return '{"error":"key_conflict"}';
        end if;
        if attempt.rejection is null then
            if attempt.expires_at > clock_timestamp() then return '{"state":"pending"}'; end if;
            update delegation.submission_attempts set rejection=expired,expires_at=clock_timestamp()+interval '48 hours'
                where api=service and request_key=request_id;
        end if;
        if target is null then return rejected; end if;
        if service='faculty' and attempt.rejection->>'error'='review_changed' then
            return rejected || attempt.rejection || jsonb_build_object('status',faculty.status(target));
        end if;
        return rejected || coalesce(attempt.rejection,expired);
    end if;

    if target is null or failure is not null then
        insert into delegation.submission_attempts(api,request_key,operator_id,fingerprint,rejection,expires_at)
        values(service,request_id,actor_id,signature,coalesce(failure,expired),clock_timestamp()+interval '48 hours');
        if target is null then return rejected; end if;
        return rejected || failure;
    end if;
    if actor_id is not null then target := delegation.panel_edition(); end if;
    insert into delegation.submission_attempts(api,request_key,edition,operator_id,fingerprint,receipt_path,expires_at)
    values(service,request_id,target,actor_id,signature,
        case when has_file then (case when service='faculty' then 'faculty/' else '' end) || gen_random_uuid()::text end,
        clock_timestamp()+interval '2 minutes') returning * into attempt;
    return jsonb_build_object('ticket',attempt.ticket,'path',attempt.receipt_path,
        'requirements',delegation.settings(target)->'requirements');
end
$$;

-- The upload happens outside PostgreSQL. Only its still-live owner can attach it.
create function delegation.finish_attempt(service text, request_id uuid, owner_ticket uuid,
    data jsonb, digests text[], failure text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    attempt delegation.submission_attempts;
    result jsonb;
    snapshot jsonb;
begin
    perform pg_advisory_xact_lock(hashtextextended(service || '/' || request_id::text,0));
    select * into attempt from delegation.submission_attempts
        where api=service and request_key=request_id for update;
    if not found or attempt.ticket is distinct from owner_ticket then return '{"state":"pending"}'; end if;
    if attempt.rejection is not null then return '{"state":"rejected"}'::jsonb || attempt.rejection; end if;

    -- Match the assignment worker's lock order before taking the capacity/catalog snapshot.
    if service='delegation' then
        perform 1 from delegation.editions where edition=attempt.edition for update;
        perform pg_advisory_xact_lock_shared(hashtextextended('catalog.representations:' || attempt.edition,0));
    end if;
    if attempt.expires_at <= clock_timestamp() then
        result := '{"error":"submission_rejected"}';
    elsif failure is not null then
        result := jsonb_build_object('error',failure);
        if failure='invalid_receipt' and attempt.operator_id is null and data ? 'paymentRevision' then
            snapshot := case when service='faculty' then faculty.status(attempt.edition)
                else delegation.status(attempt.edition,jsonb_array_length(data->'participants'),cardinality(digests)>0) end;
            if not (snapshot->>'open')::boolean then result := '{"error":"closed"}';
            elsif snapshot->>'paymentRevision' is distinct from data->>'paymentRevision' then
                result := '{"error":"review_changed"}';
                if service='faculty' then result := result || jsonb_build_object('status',snapshot); end if;
            end if;
        end if;
    elsif attempt.operator_id is null and attempt.receipt_path is not null and not (data ? 'paymentRevision') then
        result := '{"error":"invalid_submission"}';
    elsif attempt.receipt_path is not null and not exists (
        select from storage.objects where bucket_id='delegation-receipts' and name=attempt.receipt_path
    ) then
        result := '{"error":"upload_failed"}';
    elsif service='faculty' and attempt.operator_id is not null then
        result := faculty.staging_manual_submit(attempt.operator_id,request_id,attempt.fingerprint,attempt.receipt_path,data);
    elsif service='faculty' then
        result := faculty.submit(attempt.edition,request_id,attempt.fingerprint,attempt.receipt_path,data);
    elsif attempt.operator_id is not null then
        result := delegation.staging_manual_submit(attempt.operator_id,request_id,attempt.fingerprint,
            attempt.receipt_path,data,digests);
    else
        result := delegation.submit(attempt.edition,request_id,attempt.fingerprint,attempt.receipt_path,data,digests);
    end if;
    if result ? 'error' then
        update delegation.submission_attempts set rejection=result-'status',expires_at=clock_timestamp()+interval '48 hours'
        where api=service and request_key=request_id;
        return result || '{"state":"rejected"}'::jsonb;
    end if;
    delete from delegation.submission_attempts where api=service and request_key=request_id;
    return result-'replay';
end
$$;

revoke all on function delegation.reserve_attempt(text,uuid,text,uuid,text,boolean,jsonb),
    delegation.finish_attempt(text,uuid,uuid,jsonb,text[],text) from public,anon,authenticated,service_role;
revoke execute on function delegation.submit(text,uuid,text,text,jsonb,text[]),
    delegation.staging_manual_submit(uuid,uuid,text,text,jsonb,text[]) from delegation_intake;
revoke execute on function faculty.submit(text,uuid,text,text,jsonb),
    faculty.staging_manual_submit(uuid,uuid,text,text,jsonb) from faculty_intake;

create function delegation.reserve_submission(uuid,text,uuid,text,boolean,jsonb)
returns jsonb language sql security definer set search_path='' as $$
    select delegation.reserve_attempt('delegation',$1,$2,$3,$4,$5,$6)
$$;
create function delegation.finish_submission(uuid,uuid,jsonb,text[],text)
returns jsonb language sql security definer set search_path='' as $$
    select delegation.finish_attempt('delegation',$1,$2,$3,$4,$5)
$$;
create or replace function delegation.submission_status(request_key uuid)
returns jsonb language sql security definer set search_path='' as $$
    select delegation.reserve_attempt('delegation',request_key,null,null,null,false,null)
$$;
revoke all on function delegation.reserve_submission(uuid,text,uuid,text,boolean,jsonb),
    delegation.finish_submission(uuid,uuid,jsonb,text[],text) from public,anon,authenticated,service_role;
grant execute on function delegation.reserve_submission(uuid,text,uuid,text,boolean,jsonb),
    delegation.finish_submission(uuid,uuid,jsonb,text[],text) to delegation_intake;

create function faculty.reserve_submission(uuid,text,uuid,text,boolean,jsonb)
returns jsonb language sql security definer set search_path='' as $$
    select delegation.reserve_attempt('faculty',$1,$2,$3,$4,$5,$6)
$$;
create function faculty.finish_submission(uuid,uuid,jsonb,text[],text)
returns jsonb language sql security definer set search_path='' as $$
    select delegation.finish_attempt('faculty',$1,$2,$3,$4,$5)
$$;
create or replace function faculty.submission_status(request_key uuid)
returns jsonb language sql security definer set search_path='' as $$
    select delegation.reserve_attempt('faculty',request_key,null,null,null,false,null)
$$;
revoke all on function faculty.reserve_submission(uuid,text,uuid,text,boolean,jsonb),
    faculty.finish_submission(uuid,uuid,jsonb,text[],text) from public,anon,authenticated,service_role;
grant execute on function faculty.reserve_submission(uuid,text,uuid,text,boolean,jsonb),
    faculty.finish_submission(uuid,uuid,jsonb,text[],text) to faculty_intake;

create or replace function delegation.orphaned_receipts()
returns table(path text) language plpgsql security definer set search_path='' as $$
begin
    delete from delegation.submission_attempts where rejection is not null and expires_at<=clock_timestamp();
    update delegation.submission_attempts set rejection='{"error":"submission_rejected"}',
        expires_at=clock_timestamp()+interval '48 hours'
    where rejection is null and expires_at<=clock_timestamp();
    return query select o.name from storage.objects o
    where o.bucket_id='delegation-receipts' and o.created_at < now()-interval '1 hour'
      and not exists (select from delegation.submissions s where s.receipt_path=o.name)
      and not exists (select from faculty.requests r where r.receipt_path=o.name)
      and not exists (select from delegation.submission_attempts a where a.receipt_path=o.name and a.rejection is null)
    order by o.created_at limit 50;
end
$$;
