-- Use the same operator guard and edition lock as reservation and confirmation.
do $migration$
declare
    review text := pg_get_functiondef('delegation.review_action(text,text,jsonb)'::regprocedure);
    desk text := pg_get_functiondef('delegation.assignment_desk()'::regprocedure);
begin
    review := replace(review, $old$elsif operation in ('reserve','confirm') then$old$, $new$
    elsif operation in ('cancel_assignment','delete_registration') then
        if operation='delete_registration' and (
            delegation.staff_role(actor) not in ('technology','secretary_general')
            or subject is null or input->>'confirmation' is distinct from subject
        ) then raise insufficient_privilege; end if;
        perform 1 from delegation.editions where edition=target for update;
        declare
            person delegation.submissions%rowtype;
        begin
            select * into strict person from delegation.submissions s
                where s.edition=target and s.folio=subject::uuid for update;
            select p.representation,p.confirmed into current_seat,approved
                from delegation.placements p where p.submission=person.internal_number for update;
            if operation='cancel_assignment' and (approved is not true or person.cancelled_at is not null
                or person.payment_status is distinct from 'approved'
                or current_seat::text is distinct from input->>'expected') then
                raise exception 'stale_assignment';
            end if;
            perform 1 from mail.jobs j where j.submission=person.internal_number
                and (operation='delete_registration' or j.kind='assignment')
                and j.state in ('pending','sending') for update;
            if exists(select from mail.jobs j where j.submission=person.internal_number
                and (operation='delete_registration' or j.kind='assignment') and j.state='sending') then
                raise exception 'mail_sending';
            end if;

            if operation='cancel_assignment' then
                -- Keep the reservation. The placement trigger invalidates pending notifications.
                update delegation.placements set confirmed=false where submission=person.internal_number;
            else
                delete from delegation.placements where submission=person.internal_number;
                delete from mail.jobs where submission=person.internal_number;
                delete from delegation.receipt_outbox where submission=person.internal_number;
                update delegation.official_codes set revoked=true, submission=null
                    where submission=person.internal_number;
                update delegation.assignment_runs set missed=array_remove(missed,person.folio)
                    where person.folio=any(missed);
                -- Storage's existing orphan cleanup collects the unreferenced receipt.
                delete from delegation.submissions where internal_number=person.internal_number;
            end if;
            if approved then
                update catalog.representations r set disponible=(
                    select count(*) from delegation.placements p where p.representation=r.id and p.confirmed
                ) < r.assignment_capacity where r.id=current_seat and r.edition=target;
            end if;
            insert into delegation.panel_audit(actor,operation,subject,detail)
            values(actor,operation,subject,jsonb_build_object('previous_representation',current_seat,'wasConfirmed',approved));
            return jsonb_build_object('codes','[]'::jsonb);
        end;
    elsif operation in ('reserve','confirm') then$new$);
    desk := replace(desk, $old$a.operation in ('confirm','reserve')$old$,
        $new$a.operation in ('confirm','reserve','cancel_assignment')$new$);
    if review not like '%mail_sending%' or desk not like '%cancel_assignment%' then
        raise exception 'Cambió el contrato de asignaciones';
    end if;
    execute review;
    execute desk;
end $migration$;
