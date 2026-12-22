-- Solo las altas de ensayo autorizadas pueden registrar de 1 a 3 integrantes.
alter table faculty.requests
    add column manual_actor uuid,
    drop constraint requests_check,
    add constraint requests_roster_size check (
        cardinality(roster) >= case when kind='initial' and manual_actor is null then 4 else 1 end
        and (manual_actor is null or (edition='staging-2027' and kind='initial'))
    );

create function faculty.staging_manual_submit(operator_id uuid, request_key uuid, signature text, path text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    target constant text := 'staging-2027';
    settings faculty.editions%rowtype;
    previous faculty.requests%rowtype;
    institution faculty.groups%rowtype;
    names text[];
begin
    if not delegation.active_staging_operator(operator_id) then raise insufficient_privilege; end if;
    select * into strict settings from faculty.editions where edition=target for share;
    perform pg_advisory_xact_lock(hashtextextended(target || request_key::text, 0));
    select * into previous from faculty.requests where edition=target and idempotency_key=request_key;
    if found then
        if previous.manual_actor is distinct from operator_id or previous.fingerprint is distinct from signature then
            return jsonb_build_object('error','key_conflict');
        end if;
        select * into strict institution from faculty.groups where id=previous.group_id;
        return jsonb_build_object('folio',institution.folio,'replay',true);
    end if;
    if settings.unit_amount is null or settings.unit_amount is distinct from (data->>'unitAmount')::integer
        or nullif(settings.privacy_version,'') is null or settings.privacy_version is distinct from data->>'privacyVersion'
        or settings.privacy_url is null or target is distinct from data->>'edition' then
        return jsonb_build_object('error','review_changed');
    end if;
    if data->>'kind' is distinct from 'initial' or data->'privacy' is distinct from 'true'::jsonb
        or jsonb_typeof(data->'contact') is distinct from 'object' or jsonb_typeof(data->'roster') is distinct from 'array'
        or path is null or path !~ '^faculty/[a-f0-9-]{36}$' then
        return jsonb_build_object('error','invalid_submission');
    end if;
    names := array(select jsonb_array_elements_text(data->'roster'));
    if cardinality(names) < 1 or exists (select from unnest(names) n where nullif(btrim(n),'') is null) then
        return jsonb_build_object('error','invalid_roster');
    end if;
    insert into faculty.groups(edition,contact) values(target,data->'contact') returning * into institution;
    insert into faculty.requests(edition,group_id,kind,roster,unit_amount,privacy_version,
        receipt_path,idempotency_key,fingerprint,manual_actor)
    values(target,institution.id,'initial',names,settings.unit_amount,settings.privacy_version,
        path,request_key,signature,operator_id);
    insert into delegation.panel_audit(actor,operation,subject)
    values(operator_id,'manual_faculty',institution.folio::text);
    return jsonb_build_object('folio',institution.folio,'replay',false);
end
$$;
revoke all on function faculty.staging_manual_submit(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function faculty.staging_manual_submit(uuid,uuid,text,text,jsonb) to faculty_intake;
