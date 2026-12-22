-- One panel per project. Never guess an edition when more than one is present.
create function delegation.panel_edition() returns text
language plpgsql stable security definer set search_path='' as $$
declare selected text;
begin
    select edition into strict selected from delegation.editions;
    return selected;
end $$;

create function delegation.staff_role(candidate uuid) returns text
language sql stable security definer set search_path='' as $$
    select u.raw_app_meta_data->>'panel_role' from auth.users u
    where u.id=candidate and not coalesce(u.is_anonymous,false) and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and u.raw_app_meta_data->>'panel_role' in ('technology','secretary_general','finance','consultants')
$$;
revoke all on function delegation.panel_edition(), delegation.staff_role(uuid)
    from public,anon,authenticated,service_role;

-- Keep the RPC names so the preview and the official deployment share one contract.
create or replace function delegation.active_staging_operator(candidate uuid) returns boolean
language sql stable security definer set search_path='' as $$
    select delegation.staff_role(candidate) is not null
$$;

create or replace function delegation.require_staging_operator() returns uuid
language plpgsql stable set search_path='' as $$
begin
    if not delegation.active_staging_operator(auth.uid()) then raise insufficient_privilege; end if;
    return auth.uid();
end $$;

alter table faculty.requests drop constraint requests_roster_size,
    add constraint requests_roster_size check (
        cardinality(roster) >= case when kind='initial' and manual_actor is null then 4 else 1 end
        and (manual_actor is null or kind='initial'));

-- Replace only the edition literal in the existing operator functions. Do not
-- change the staging mail suppression triggers or the Vault key identifiers.
do $migration$
declare
    routine regprocedure;
    definition text;
begin
    foreach routine in array array[
        'delegation.staging_receipt_visible(text)'::regprocedure,
        'delegation.staging_manual_status(uuid,integer)'::regprocedure,
        'delegation.staging_manual_submit(uuid,uuid,text,text,jsonb,text[])'::regprocedure,
        'faculty.staging_manual_submit(uuid,uuid,text,text,jsonb)'::regprocedure,
        'delegation.staging_panel_registration_action(text,text,jsonb)'::regprocedure,
        'delegation.staging_unsealed_action(text,text,jsonb)'::regprocedure,
        'delegation.staging_finance_action(text,text,jsonb)'::regprocedure,
        'delegation.finance_codes(uuid)'::regprocedure,
        'delegation.run_staging_batch(boolean,uuid)'::regprocedure,
        'delegation.assignment_desk()'::regprocedure,
        'public.staging_panel_assignment_status()'::regprocedure,
        'public.staging_panel_receipt_path(text,uuid)'::regprocedure,
        'public.staging_panel_snapshot(text)'::regprocedure,
        'public.staging_correct_name(uuid,integer,text,text,text)'::regprocedure
    ] loop
        definition := pg_get_functiondef(routine);
        if position(quote_literal('staging-2027') in definition)=0 then
            raise exception 'Unexpected edition binding in %',routine;
        end if;
        definition := replace(definition,quote_literal('staging-2027'),'delegation.panel_edition()');
        if routine='delegation.finance_codes(uuid)'::regprocedure then
            definition := replace(definition,'operator_id uuid := delegation.require_staging_operator();',
                'operator_id uuid := delegation.require_finance();');
            if position('delegation.require_finance()' in definition)=0 then raise exception 'Missing finance guard'; end if;
        end if;
        execute definition;
    end loop;
end $migration$;

create function delegation.require_finance() returns uuid
language plpgsql stable set search_path='' as $$
begin
    if coalesce(delegation.staff_role(auth.uid()),'') not in ('finance','consultants') then
        raise insufficient_privilege;
    end if;
    return auth.uid();
end $$;
revoke all on function delegation.require_finance() from public,anon,authenticated,service_role;

create or replace function delegation.review_action(operation text, subject text, input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    actor uuid := delegation.require_staging_operator();
    current_seat uuid;
    approved boolean;
    target text := delegation.panel_edition();
begin
    if operation in ('faculty_open','delegation_open') then
        if delegation.staff_role(actor) not in ('technology','secretary_general') then raise insufficient_privilege; end if;
    elsif operation in ('participant_approve','participant_refund','participant_correction',
                         'faculty_approve','faculty_refund','faculty_correction','cancel','faculty_cancel') then
        perform delegation.require_finance();
    elsif operation in ('reserve','confirm') then
        perform 1 from delegation.editions where edition=target for update;
        select p.representation,p.confirmed into current_seat,approved
        from delegation.submissions s left join delegation.placements p on p.submission=s.internal_number
        where s.edition=target and s.folio=subject::uuid;
        if current_seat::text is distinct from input->>'expected' then raise exception 'stale_assignment'; end if;
        if operation='confirm' and approved then return jsonb_build_object('codes','[]'::jsonb); end if;
        if operation='reserve' and coalesce(approved,false) is distinct from
            coalesce((input->>'wasConfirmed')::boolean,false) then raise exception 'stale_assignment'; end if;
    elsif operation is null or operation not in ('tariffs','waitlist_note') then
        raise insufficient_privilege;
    end if;
    return delegation.staging_finance_action(operation,subject,input - 'expected' - 'wasConfirmed');
end $$;

create or replace function mail.finance_group(reference uuid, by_payment boolean)
returns faculty.groups language plpgsql set search_path='' as $$
declare institution faculty.groups%rowtype;
begin
    perform delegation.require_finance();
    select g.* into institution from faculty.groups g
    where g.edition=delegation.panel_edition()
      and (case when by_payment then exists (
        select from faculty.requests r where r.group_id=g.id and r.id=reference and r.payment_status in ('approved','refunded'))
        else g.folio=reference end)
      and (g.edition='staging-2027' or exists (select from mail.settings m where m.edition=g.edition));
    if not found then raise insufficient_privilege; end if;
    return institution;
end $$;
