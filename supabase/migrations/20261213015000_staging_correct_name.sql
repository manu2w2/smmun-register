-- Corrección del expediente sintético sin alterar la solicitud de pago ni su huella.
create function public.staging_correct_name(
    registration uuid, person_index integer, expected_name text, given_names text, surnames text
) returns void language plpgsql security definer set search_path = '' as $$
declare
    operator_id uuid := delegation.require_staging_operator();
    entry delegation.submissions%rowtype;
    person jsonb;
begin
    if person_index is null or person_index not in (0,1)
       or given_names is null or surnames is null
       or length(btrim(given_names)) not between 1 and 1000
       or length(btrim(surnames)) not between 1 and 1000
       or given_names ~ '[[:cntrl:]]' or surnames ~ '[[:cntrl:]]' then
        raise invalid_parameter_value;
    end if;
    select * into strict entry from delegation.submissions
      where edition='staging-2027' and folio=registration and cancelled_at is null for update;
    person := entry.payload->'participants'->person_index;
    if jsonb_typeof(person) is distinct from 'object' or
       concat_ws(' ',person->>'firstName',person->>'lastName') is distinct from expected_name then
        raise exception 'stale_registration' using errcode='P0001';
    end if;
    update delegation.submissions set payload=jsonb_set(entry.payload,
        array['participants',person_index::text],
        person || jsonb_build_object('firstName',btrim(given_names),'lastName',btrim(surnames)),false)
      where internal_number=entry.internal_number;
    insert into delegation.panel_audit(actor,operation,subject,detail)
      values (operator_id,'correct_name',registration::text,jsonb_build_object('participant',person_index+1));
end
$$;
revoke all on function public.staging_correct_name(uuid,integer,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.staging_correct_name(uuid,integer,text,text,text) to authenticated;
