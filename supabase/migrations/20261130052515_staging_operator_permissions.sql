create function delegation.active_staging_operator(candidate uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select from auth.users u where u.id=candidate
          and not coalesce(u.is_anonymous,false) and u.deleted_at is null
          and (u.banned_until is null or u.banned_until <= now())
          and u.raw_app_meta_data @> '{"panel_role":"finance","staging_operator":true}'
    )
$$;

create or replace function delegation.require_staging_operator() returns uuid
language plpgsql stable set search_path = '' as $$
begin
    if not delegation.active_staging_operator(auth.uid())
        or not exists (select from delegation.editions where edition='staging-2027') then
        raise insufficient_privilege;
    end if;
    return auth.uid();
end
$$;

create or replace function delegation.staging_receipt_visible(object_name text) returns boolean
language sql stable security definer set search_path = '' as $$
    select delegation.active_staging_operator(auth.uid()) and (
        exists (select from delegation.submissions s where s.edition='staging-2027' and s.receipt_path=object_name)
        or exists (select from faculty.requests r where r.edition='staging-2027' and r.receipt_path=object_name)
    )
$$;

create function delegation.staging_manual_status(operator_id uuid, people integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not delegation.active_staging_operator(operator_id) then raise insufficient_privilege; end if;
    return delegation.snapshot('staging-2027',people);
end
$$;

create function delegation.staging_manual_submit(operator_id uuid, request_key uuid, fingerprint text,
    receipt text, data jsonb, digests text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    was_open boolean;
    result jsonb;
begin
    if not delegation.active_staging_operator(operator_id) then raise insufficient_privilege; end if;
    select is_open into strict was_open from delegation.editions where edition='staging-2027' for update;
    if not was_open then
        update delegation.editions set is_open=true where edition='staging-2027';
    end if;
    result := delegation.submit('staging-2027',request_key,fingerprint,receipt,data,digests);
    if not was_open then
        update delegation.editions set is_open=false where edition='staging-2027';
    end if;
    if result ? 'folio' and not coalesce((result->>'replay')::boolean,false) then
        insert into delegation.panel_audit(actor,operation,subject)
        values (operator_id,'manual_intake',result->>'folio');
    end if;
    return result;
end
$$;

revoke all on function delegation.active_staging_operator(uuid), delegation.staging_manual_status(uuid,integer),
    delegation.staging_manual_submit(uuid,uuid,text,text,jsonb,text[]) from public, anon, authenticated, service_role;
grant execute on function delegation.staging_manual_status(uuid,integer),
    delegation.staging_manual_submit(uuid,uuid,text,text,jsonb,text[]) to delegation_intake;
