begin;
do $$
declare
    key uuid := gen_random_uuid();
    ticket uuid;
    claim jsonb;
    response jsonb;
begin
    assert not has_table_privilege('anon','delegation.submission_attempts','select');
    assert not has_function_privilege('authenticated','delegation.submission_status(uuid)','execute');
    assert not has_function_privilege('faculty_intake','delegation.reserve_submission(uuid,text,uuid,text,boolean,jsonb)','execute');
    assert not has_function_privilege('delegation_intake','delegation.submit(text,uuid,text,text,jsonb,text[])','execute');
    assert not has_function_privilege('faculty_intake','faculty.submit(text,uuid,text,text,jsonb)','execute');

    assert delegation.submission_status(key)='{"state":"rejected"}'::jsonb;
    assert delegation.reserve_submission(key,'test',null,'a',false,null)->>'state'='rejected';
    claim := faculty.reserve_submission(key,'test',null,'a',true,null);
    ticket := (claim->>'ticket')::uuid;
    assert ticket is not null and claim->>'path' like 'faculty/%';
    assert faculty.submission_status(key)='{"state":"pending"}'::jsonb;
    assert faculty.reserve_submission(key,'test',null,'a',true,null)='{"state":"pending"}'::jsonb;
    assert faculty.reserve_submission(key,'test',null,'b',true,null)='{"error":"key_conflict"}'::jsonb;
    assert faculty.finish_submission(key,gen_random_uuid(),'{}','{}',null)->>'state'='pending';
    response := faculty.finish_submission(key,ticket,'{"paymentRevision":"v1"}','{}',null);
    assert response='{"state":"rejected","error":"upload_failed"}'::jsonb;
    assert faculty.submission_status(key)='{"state":"rejected"}'::jsonb;

    key := gen_random_uuid();
    response := delegation.reserve_submission(key,'test',null,'birth-date',false,
        '{"error":"ineligible","field":"birthDate","index":1}');
    assert response->>'error'='ineligible';
    assert delegation.reserve_submission(key,'test',null,'birth-date',true,null)=response;

    key := gen_random_uuid();
    claim := delegation.reserve_submission(key,'test',null,'a',false,null);
    update delegation.submission_attempts set expires_at=now()-interval '1 second' where request_key=key;
    assert delegation.submission_status(key)='{"state":"rejected"}'::jsonb;
    assert delegation.finish_submission(key,(claim->>'ticket')::uuid,'{}','{}',null)->>'state'='rejected';
    assert (select expires_at>now()+interval '24 hours' from delegation.submission_attempts where request_key=key);
    update delegation.submission_attempts set expires_at=now()-interval '1 second' where request_key=key;
    perform delegation.orphaned_receipts();
    assert not exists(select from delegation.submission_attempts where request_key=key);
end $$;
rollback;
