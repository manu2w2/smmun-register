begin;

do $test$
declare
    target constant text := 'test-emergency-report';
    staff uuid := gen_random_uuid();
    role_name text;
    registration bigint;
    institution uuid;
    seat uuid;
    report jsonb;
    participant jsonb := '{"firstName":"Ana","lastName":"Prueba","birthDate":"2005-01-01",
        "emergencyName":"Eva","emergencyRelation":"Tía","emergencyPhone":"0012345678",
        "specificNeeds":"Apoyo","allergies":"Cacahuate","accessibility":"Intérprete","medical":"Observación",
        "phone":"+52 1234567890","email":"ana@example.test","level":"Otro equivalente","otherLevel":"Bachillerato técnico"}';
begin
    if has_function_privilege('anon', 'public.panel_emergency_report(text)', 'execute')
        or not has_function_privilege('authenticated', 'public.panel_emergency_report(text)', 'execute') then
        raise exception 'Permisos incorrectos para el reporte';
    end if;

    insert into delegation.editions values (target,false,'2027-05-14',10000,20000,
        'Prueba','finanzas@example.test','https://example.test','https://example.test','v1','v1','v1','Prueba','Prueba');
    insert into faculty.editions values (target,false,10000,'Prueba','https://example.test','v1');
    insert into faculty.groups(edition,contact) values(target,'{"institution":"Instituto Prueba"}')
        returning id into institution;
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted)
    values (target,gen_random_uuid(),'prueba',jsonb_build_object('participants',
        jsonb_build_array(participant, '{"firstName":"Leo","lastName":"Prueba","emergencyPhone":"0999999999"}'::jsonb),
        'preferences','[{"committee":"Preferencia"}]'::jsonb),true)
        returning internal_number into registration;
    insert into delegation.submissions(edition,idempotency_key,fingerprint,payload,waitlisted,cancelled_at)
    values (target,gen_random_uuid(),'prueba','{"participants":[{"firstName":"Cancelado"}]}',true,now());
    insert into delegation.official_codes(digest,edition,official_delegation,roster_name,submission)
    values (repeat('a',64),target,institution,'Ana',registration),
           (repeat('b',64),target,institution,'Leo',registration);

    perform set_config('request.jwt.claim.sub',staff::text,true);
    insert into auth.users(id,raw_app_meta_data,is_anonymous) values(staff,'{}',false);
    begin
        perform public.panel_emergency_report(target);
        raise exception 'Una cuenta ajena al panel pudo ver los datos';
    exception when insufficient_privilege then null; end;

    foreach role_name in array array['technology','secretary_general','finance','consultants'] loop
        update auth.users set raw_app_meta_data=jsonb_build_object('panel_role',role_name) where id=staff;
        report := public.panel_emergency_report(target);
        if jsonb_array_length(report) <> 2 or report->0 is distinct from '{
            "name":"Ana Prueba","committee":null,"delegation":"Instituto Prueba",
            "emergencyName":"Eva","emergencyRelation":"Tía","emergencyPhone":"0012345678",
            "specificNeeds":"Apoyo","allergies":"Cacahuate","accessibility":"Intérprete","medical":"Observación",
            "phone":"+52 1234567890","email":"ana@example.test","level":"Bachillerato técnico"}'::jsonb
            or report->1->>'emergencyPhone' is distinct from '0999999999' then
            raise exception 'Datos inesperados para el rol %', role_name;
        end if;
    end loop;

    insert into catalog.representations(edition,committee,representation_name,representation_type,allows_co_delegation)
    values(target,'Comité confirmado','País Prueba','País',true) returning id into seat;
    insert into delegation.placements(representation,submission,people) values(seat,registration,2);
    if public.panel_emergency_report(target)->0->>'committee' is not null then
        raise exception 'La propuesta se mostró como una asignación';
    end if;
    update delegation.placements set confirmed=true where submission=registration;
    report := public.panel_emergency_report(target);
    if report->0->>'committee' is distinct from 'Comité confirmado'
        or report->1->>'committee' is distinct from 'Comité confirmado' then
        raise exception 'El comité asignado no apareció para ambas personas';
    end if;

    update auth.users set is_anonymous=true where id=staff;
    begin
        perform public.panel_emergency_report(target);
        raise exception 'Una cuenta anónima pudo ver los datos';
    exception when insufficient_privilege then null; end;

    update auth.users set is_anonymous=false, banned_until=now() + interval '1 hour' where id=staff;
    begin
        perform public.panel_emergency_report(target);
        raise exception 'Una cuenta suspendida pudo ver los datos';
    exception when insufficient_privilege then null; end;
end;
$test$;

rollback;
