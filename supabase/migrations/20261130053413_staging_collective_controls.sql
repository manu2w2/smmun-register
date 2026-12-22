alter table faculty.groups add column cancelled_at timestamptz;
alter table delegation.official_codes add column faculty_request_id uuid references faculty.requests;
create index official_codes_faculty_request on delegation.official_codes (faculty_request_id);

-- Una asociación histórica es verificable si el nombre fue incluido en una sola operación aprobada.
with resolved as (
    select c.digest, (array_agg(r.id))[1] as request_id
    from delegation.official_codes c join faculty.requests r
      on r.edition=c.edition and r.group_id=c.official_delegation and r.payment_status='approved'
      and c.roster_name=any(r.roster)
    where c.edition='staging-2027' and c.faculty_request_id is null
    group by c.digest having count(*)=1
)
update delegation.official_codes c set faculty_request_id=resolved.request_id
from resolved where c.digest=resolved.digest;

alter function public.staging_panel_action(text,text,jsonb) set schema delegation;
alter function delegation.staging_panel_action(text,text,jsonb) rename to staging_panel_registration_action;
revoke all on function delegation.staging_panel_registration_action(text,text,jsonb) from public, anon, authenticated, service_role;

create function public.staging_panel_action(operation text, subject text, input jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    target constant text := 'staging-2027';
    operator_id uuid := delegation.require_staging_operator();
    payment faculty.requests%rowtype;
    institution faculty.groups%rowtype;
    member_name text;
    code text;
    codes jsonb := '[]';
    reason text := nullif(left(btrim(input->>'reason'),500),'');
    registrations bigint[];
begin
    if operation not in ('faculty_approve','faculty_refund','faculty_correction','faculty_cancel','waitlist_note') then
        return delegation.staging_panel_registration_action(operation,subject,input);
    end if;

    perform 1 from delegation.editions where edition=target for update;
    perform pg_advisory_xact_lock(hashtextextended('catalog.representations:' || target, 0));
    if operation='waitlist_note' then
        if reason is null or not exists (select from delegation.submissions s
            where s.folio=subject::uuid and s.edition=target and s.cancelled_at is null
            and not exists (select from delegation.placements p where p.submission=s.internal_number)) then
            raise invalid_parameter_value;
        end if;
    elsif operation='faculty_cancel' then
        if reason is null then raise invalid_parameter_value; end if;
        select * into strict institution from faculty.groups where edition=target and folio=subject::uuid for update;
        select array_agg(distinct submission) into registrations from delegation.official_codes
        where edition=target and official_delegation=institution.id and submission is not null;
        update catalog.representations r set disponible=true
        from delegation.placements p where r.id=p.representation and p.confirmed and p.submission=any(registrations);
        delete from delegation.placements where submission=any(registrations);
        update delegation.submissions set cancelled_at=now() where internal_number=any(registrations) and cancelled_at is null;
        update delegation.official_codes set revoked=true where edition=target and official_delegation=institution.id;
        update faculty.groups set cancelled_at=coalesce(cancelled_at,now()) where id=institution.id;
    else
        select * into strict payment from faculty.requests where id=subject::uuid and edition=target for update;
        select * into strict institution from faculty.groups where id=payment.group_id for update;
        if operation='faculty_approve' and payment.payment_status='in_review' and institution.cancelled_at is null then
            update faculty.requests set payment_status='approved' where id=payment.id;
            foreach member_name in array payment.roster loop
                code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
                insert into delegation.official_codes (digest, edition, official_delegation, roster_name, faculty_request_id)
                values (encode(sha256(convert_to(code,'UTF8')),'hex'),target,payment.group_id,member_name,payment.id);
                codes := codes || jsonb_build_array(jsonb_build_object('name',member_name,'code',code));
            end loop;
        elsif operation='faculty_refund' and payment.payment_status='approved' and reason is not null then
            if exists (select from delegation.official_codes c where c.edition=target
                and c.official_delegation=payment.group_id and (c.faculty_request_id=payment.id or c.faculty_request_id is null)
                and not c.revoked and (c.submission is not null or c.faculty_request_id is null)) then
                raise invalid_parameter_value;
            end if;
            update delegation.official_codes set revoked=true where faculty_request_id=payment.id;
            update faculty.requests set payment_status='refunded' where id=payment.id;
        elsif operation='faculty_correction' and payment.payment_status='in_review' and reason is not null then
            null;
        elsif operation <> 'faculty_approve' or payment.payment_status <> 'approved' then
            raise invalid_parameter_value;
        end if;
    end if;
    insert into delegation.panel_audit (actor,operation,subject,detail)
    values (operator_id,operation,subject,jsonb_strip_nulls(jsonb_build_object('reason',reason)));
    return jsonb_build_object('codes',codes);
end
$$;
revoke all on function public.staging_panel_action(text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.staging_panel_action(text,text,jsonb) to authenticated;

create or replace function faculty.submit(target text, request_key uuid, signature text, path text, data jsonb)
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
        select * into institution from faculty.groups where edition = target and folio = (data->>'folio')::uuid
          and cancelled_at is null for key share;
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
