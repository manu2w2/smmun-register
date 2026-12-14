-- Preserve the existing validation digest. A NULL pair means a legacy issue.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists supabase_vault with schema vault;

alter table delegation.official_codes
    add column sealed_code bytea,
    add column sealing_key uuid,
    add constraint complete_sealed_code check ((sealed_code is null) = (sealing_key is null));

-- Never put key material in migrations. On rotation rename the old Vault secret
-- and provision a new active one. Existing rows keep referencing the original UUID.
do $$
begin
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'staging_finance_active');
end
$$;

-- Keep issuance, sealing and payment approval in the same transaction.
alter function public.staging_panel_action(text,text,jsonb) set schema delegation;
alter function delegation.staging_panel_action(text,text,jsonb) rename to staging_unsealed_action;
revoke all on function delegation.staging_unsealed_action(text,text,jsonb) from public, anon, authenticated, service_role;

create function delegation.staging_finance_action(operation text, subject text, input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    result jsonb;
    key_id uuid;
    passphrase text;
    sealed_count integer;
begin
    -- The wrapped function verifies the active operator and locks the edition.
    result := delegation.staging_unsealed_action(operation, subject, input);
    if operation = 'faculty_approve' and jsonb_array_length(result->'codes') > 0 then
        select id, decrypted_secret into strict key_id, passphrase
        from vault.decrypted_secrets where name = 'staging_finance_active';
        update delegation.official_codes c
        set sealed_code = extensions.pgp_sym_encrypt(item->>'code', passphrase, 'cipher-algo=aes256'),
            sealing_key = key_id
        from jsonb_array_elements(result->'codes') item
        where c.edition = 'staging-2027' and c.faculty_request_id = subject::uuid
          and c.digest = encode(sha256(convert_to(item->>'code','UTF8')), 'hex')
          and c.sealed_code is null;
        get diagnostics sealed_count = row_count;
        if sealed_count <> jsonb_array_length(result->'codes') then
            raise exception 'incomplete_code_storage';
        end if;
    end if;
    return result;
end
$$;

create function delegation.finance_codes(payment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    operator_id uuid := delegation.require_staging_operator();
    result jsonb;
    item record;
    original text;
begin
    perform 1 from faculty.requests where id = payment_id and edition = 'staging-2027'
        and payment_status in ('approved','refunded');
    if not found then raise invalid_parameter_value; end if;
    result := '[]';
    for item in
        select c.*, k.decrypted_secret from delegation.official_codes c
        left join vault.decrypted_secrets k on k.id = c.sealing_key
        where c.faculty_request_id = payment_id and c.edition = 'staging-2027'
        order by c.roster_name, c.digest
    loop
        original := extensions.pgp_sym_decrypt(item.sealed_code, item.decrypted_secret);
        if item.sealed_code is not null and
            encode(sha256(convert_to(original,'UTF8')), 'hex') is distinct from item.digest then
            raise exception 'code_unavailable';
        end if;
        result := result || jsonb_build_array(jsonb_build_object(
            'name', item.roster_name, 'code', original,
            'status', case when item.revoked then 'Revocado'
                when item.submission is not null then 'Utilizado' else 'Disponible' end));
    end loop;
    insert into delegation.panel_audit(actor,operation,subject)
        values(operator_id,'faculty_codes',payment_id::text);
    return result;
end
$$;

-- Bind function references at definition time without exposing the private schema.
create function public.staging_panel_action(operation text, subject text, input jsonb default '{}')
returns jsonb language sql security invoker set search_path = ''
return delegation.staging_finance_action(operation, subject, input);
create function public.staging_finance_codes(payment_id uuid)
returns jsonb language sql security invoker set search_path = ''
return delegation.finance_codes(payment_id);

revoke all on function public.staging_panel_action(text,text,jsonb), public.staging_finance_codes(uuid),
    delegation.staging_finance_action(text,text,jsonb), delegation.finance_codes(uuid)
    from public, anon, authenticated, service_role;
grant execute on function public.staging_panel_action(text,text,jsonb), public.staging_finance_codes(uuid),
    delegation.staging_finance_action(text,text,jsonb), delegation.finance_codes(uuid) to authenticated;
