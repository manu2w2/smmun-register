-- Reject retries while holding the group row lock, before changing seats, codes or audit.
do $migration$
declare
    definition text := pg_get_functiondef('delegation.staging_unsealed_action(text,text,jsonb)'::regprocedure);
    original constant text := 'select * into strict institution from faculty.groups where edition=target and folio=subject::uuid for update;';
begin
    if array_length(string_to_array(definition, original), 1) is distinct from 2 then
        raise exception 'Unexpected group lock in delegation.staging_unsealed_action';
    end if;
    execute replace(definition, original, original || $guard$
        if institution.cancelled_at is not null then raise invalid_parameter_value; end if;$guard$);
end
$migration$;
