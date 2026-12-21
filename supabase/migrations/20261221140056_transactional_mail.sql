-- No historical backfill. Only explicitly enrolled editions produce mail.
create schema mail;
revoke all on schema mail from public, anon, authenticated, service_role;
create table mail.settings (
    edition text primary key references delegation.editions,
    mode text not null check (mode in ('test','live')),
    check (edition <> 'staging-2027' or mode = 'test'),
    unique(edition,mode)
);
create table mail.jobs (
    id uuid primary key default gen_random_uuid(),
    edition text not null,
    mode text not null,
    foreign key (edition,mode) references mail.settings(edition,mode),
    kind text not null check (kind in ('registration','faculty','assignment','approval','resend')),
    submission bigint references delegation.submissions,
    representation uuid,
    payment uuid references faculty.requests,
    group_id uuid references faculty.groups,
    recipient text not null,
    actor uuid,
    created_at timestamptz not null default clock_timestamp(),
    state text not null default 'pending' check (state in
      ('pending','sending','accepted','delivered','bounced','failed','obsolete','blocked','review')),
    attempts integer not null default 0,
    next_attempt timestamptz not null default now(),
    started_at timestamptz,
    provider_id text unique,
    code_count integer,
    reason text,
    updated_at timestamptz not null default now()
);
alter table mail.settings enable row level security;
alter table mail.jobs enable row level security;
create index mail_due on mail.jobs(edition,next_attempt) where state in ('pending','sending');
create index mail_assignment on mail.jobs(submission,recipient) where kind='assignment';
create index mail_group on mail.jobs(group_id,created_at);
create unique index mail_paid on mail.jobs(payment) where kind='approval';

-- Route new receipts through just one queue, leaving unenrolled editions unchanged.
create function mail.receipt() returns trigger language plpgsql security definer set search_path='' as $$
begin
    if tg_table_schema='delegation' then
        insert into mail.jobs(edition,mode,kind,submission,recipient)
        select s.edition,m.mode,'registration',s.internal_number,new.recipient
        from delegation.submissions s join mail.settings m using(edition)
        where s.internal_number=new.submission;
    else
        insert into mail.jobs(edition,mode,kind,payment,group_id,recipient)
        select r.edition,m.mode,'faculty',r.id,g.id,g.contact->>'email'
        from faculty.requests r join mail.settings m using(edition)
        join faculty.groups g on g.id=r.group_id where r.id=new.request_id;
    end if;
    if found then return null; end if;
    return new;
end $$;
create trigger route_mail before insert on delegation.receipt_outbox for each row execute function mail.receipt();
create trigger route_mail before insert on faculty.receipt_outbox for each row execute function mail.receipt();

create function mail.placement() returns trigger language plpgsql security definer set search_path='' as $$
declare
    person delegation.submissions%rowtype;
begin
    if tg_op='UPDATE' and old.confirmed=new.confirmed and old.representation=new.representation then return null; end if;
    select s.* into person from delegation.submissions s join mail.settings using(edition)
    where s.internal_number=coalesce(new.submission,old.submission);
    if not found then return null; end if;
    update mail.jobs set state='obsolete',updated_at=now()
    where submission=person.internal_number and kind='assignment' and state='pending';
    if tg_op<>'DELETE' and new.confirmed and person.cancelled_at is null and person.payment_status='approved' then
        insert into mail.jobs(edition,mode,kind,submission,representation,recipient)
        select distinct person.edition,m.mode,'assignment',person.internal_number,new.representation,lower(trim(p->>'email'))
        from jsonb_array_elements(person.payload->'participants') p cross join mail.settings m
        where m.edition=person.edition and nullif(trim(p->>'email'),'') is not null;
    end if;
    return null;
end $$;
create trigger assignment_mail after insert or update or delete on delegation.placements
for each row execute function mail.placement();

create function mail.approval() returns trigger language plpgsql security definer set search_path='' as $$
begin
    insert into mail.jobs(edition,mode,kind,payment,group_id,recipient,code_count)
    select g.edition,m.mode,'approval',new.id,g.id,g.contact->>'email',new.people
    from faculty.groups g join mail.settings m using(edition)
    where g.id=new.group_id and g.cancelled_at is null on conflict do nothing;
    return null;
end $$;
create trigger approval_mail after update of payment_status on faculty.requests
for each row when (new.payment_status='approved' and old.payment_status is distinct from new.payment_status)
execute function mail.approval();

-- A random handle lets the UI request a single available code without exposing digests.
alter table delegation.official_codes add column display_id uuid not null default gen_random_uuid() unique;

create view mail.available with (security_invoker=true) as
select c.* from delegation.official_codes c join faculty.requests r
on r.id=c.faculty_request_id and r.edition=c.edition and r.group_id=c.official_delegation
where r.payment_status='approved' and not c.revoked and c.submission is null;

create function mail.finance_group(reference uuid, by_payment boolean)
returns faculty.groups language plpgsql set search_path='' as $$
declare
    institution faculty.groups%rowtype;
begin
    if not exists (select from auth.users where id=auth.uid() and deleted_at is null
        and not coalesce(is_anonymous,false) and (banned_until is null or banned_until<=now())
        and raw_app_meta_data->>'panel_role'='finance') then raise insufficient_privilege; end if;
    select g.* into institution from faculty.groups g
    where (case when by_payment then exists (
        select from faculty.requests r where r.group_id=g.id and r.id=reference and r.payment_status in ('approved','refunded'))
        else g.folio=reference end)
    and (case when g.edition='staging-2027' then delegation.active_staging_operator(auth.uid())
        else exists (select from mail.settings m where m.edition=g.edition) end);
    if not found then raise insufficient_privilege; end if;
    return institution;
end $$;

-- Same rule in the preview and under the group lock at confirmation.
create function mail.hold(group_key uuid) returns text language sql stable set search_path='' as $$
    select case
        when bool_or(state in ('pending','sending')) then 'pending'
        when bool_or(state in ('accepted','delivered') and updated_at>now()-interval '1 minute') then 'recent'
    end from mail.jobs where group_id=group_key and kind in ('approval','resend')
$$;

create function mail.overview(reference uuid,by_payment boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    g faculty.groups%rowtype := mail.finance_group(reference,by_payment);
    codes jsonb;
    history jsonb;
begin
    select coalesce(jsonb_agg(jsonb_build_object(
        'id',c.display_id,'name',c.roster_name,'registration',s.folio,
        'current',by_payment and c.faculty_request_id=reference,
        'recoverable',c.sealed_code is not null,
        'status',case when c.revoked or r.payment_status='refunded' or g.cancelled_at is not null then 'Revocado'
            when c.submission is not null then 'Utilizado' else 'Disponible' end
    ) order by r.received_at,c.roster_name,c.display_id),'[]') into codes
    from delegation.official_codes c join faculty.requests r on r.id=c.faculty_request_id
    left join delegation.submissions s on s.internal_number=c.submission
    where c.edition=g.edition and c.official_delegation=g.id and r.group_id=g.id and r.payment_status in ('approved','refunded');

    select coalesce(jsonb_agg(jsonb_build_object(
        'id',j.id,'kind',j.kind,'time',j.created_at,'state',j.state,'count',j.code_count,
        'current',by_payment and j.payment=reference,
        'actor',case when j.kind='approval' then 'Automático' else coalesce(u.email,j.actor::text) end
    ) order by j.created_at desc),'[]') into history
    from mail.jobs j left join auth.users u on u.id=j.actor
    where j.group_id=g.id and j.kind in ('approval','resend');
    return jsonb_build_object('group',g.folio,'name',g.contact->>'institution','recipient',g.contact->>'email',
        'codes',codes,'history',history,'hold',mail.hold(g.id),
        'enabled',g.cancelled_at is null and exists(select from mail.settings where edition=g.edition));
end $$;

create function public.faculty_mail_overview(reference uuid,by_payment boolean)
returns jsonb language sql security invoker set search_path=''
return mail.overview(reference,by_payment);

create function mail.copy_code(reference uuid,by_payment boolean,handle uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
    g faculty.groups%rowtype := mail.finance_group(reference,by_payment);
    original text;
    expected text;
begin
    select extensions.pgp_sym_decrypt(c.sealed_code,k.decrypted_secret),c.digest into original,expected
    from mail.available c join vault.decrypted_secrets k on k.id=c.sealing_key
    where c.display_id=handle and c.official_delegation=g.id and c.edition=g.edition and g.cancelled_at is null;
    if original is null or encode(sha256(convert_to(original,'UTF8')),'hex') is distinct from expected then
        raise exception 'code_unavailable';
    end if;
    insert into delegation.panel_audit(actor,operation,subject,detail)
    values(auth.uid(),'faculty_copy',g.folio::text,jsonb_build_object('handle',handle));
    return original;
end $$;

create function public.faculty_copy_code(reference uuid,by_payment boolean,handle uuid)
returns text language sql security invoker set search_path=''
return mail.copy_code(reference,by_payment,handle);

create function mail.resend(reference uuid, request_id uuid, by_payment boolean, expected_count integer)
returns text language plpgsql security definer set search_path='' as $$
declare
    operator_id uuid := auth.uid();
    institution faculty.groups%rowtype := mail.finance_group(reference,by_payment);
    total integer;
begin
    perform 1 from faculty.groups where id=institution.id and cancelled_at is null for update;
    if not found or not exists(select from mail.settings where edition=institution.edition)
        then return 'unavailable'; end if;
    if exists(select from mail.jobs where id=request_id) or mail.hold(institution.id) is not null
        then return 'duplicate'; end if;
    select count(*) into total from mail.available where official_delegation=institution.id;
    if total=0 then return 'empty'; end if;
    if total is distinct from expected_count then return 'changed'; end if;
    insert into mail.jobs(id,edition,mode,kind,group_id,recipient,actor,code_count)
    select request_id,m.edition,m.mode,'resend',institution.id,institution.contact->>'email',operator_id,total
    from mail.settings m where m.edition=institution.edition;
    insert into delegation.panel_audit(actor,operation,subject,detail)
    values(operator_id,'faculty_resend',institution.folio::text,jsonb_build_object('job',request_id,'count',total));
    return 'queued';
end $$;
create function public.resend_faculty_codes(reference uuid,request_id uuid,by_payment boolean,expected_count integer)
returns text language sql security invoker set search_path=''
return mail.resend(reference,request_id,by_payment,expected_count);

-- Re-evaluate current facts before every attempt. Raw codes never enter the queue.
create function mail.payload(j mail.jobs) returns jsonb language plpgsql set search_path='' as $$
declare
    content jsonb;
    items jsonb;
begin
    if j.kind in ('registration','assignment') then
        select jsonb_build_object('folio',s.folio,'waitlisted',s.waitlisted,
            'committee',r.committee,'representation',r.representation_name,
            'correction',exists(select from mail.jobs prior where prior.kind='assignment'
                and prior.submission=s.internal_number and prior.recipient=j.recipient
                and prior.state in ('accepted','delivered') and prior.created_at<j.created_at))
        into content from delegation.submissions s
        left join delegation.placements p on p.submission=s.internal_number and p.confirmed
        left join catalog.representations r on r.id=p.representation and r.edition=s.edition
        where s.internal_number=j.submission and s.edition=j.edition and s.cancelled_at is null
          and (j.kind='registration' or (s.payment_status='approved' and r.id=j.representation));
        return content;
    end if;
    select jsonb_build_object('folio',g.folio,'people',r.people,'operation',r.kind,'paid',r.payment_status='approved')
    into content from faculty.groups g left join faculty.requests r on r.id=j.payment and r.group_id=g.id
    where g.id=j.group_id and g.edition=j.edition and g.cancelled_at is null
      and g.contact->>'email'=j.recipient and (j.kind='resend' or
        (j.kind='faculty' and r.payment_status in ('in_review','approved')) or (j.kind='approval' and r.payment_status='approved'));
    if content is null or j.kind='faculty' then return content; end if;
    with originals as materialized (
        select c.roster_name,c.digest,extensions.pgp_sym_decrypt(c.sealed_code,k.decrypted_secret) as code
        from mail.available c left join vault.decrypted_secrets k on k.id=c.sealing_key
        where c.edition=j.edition and c.official_delegation=j.group_id
          and (j.payment is null or c.faculty_request_id=j.payment)
    )
    select jsonb_agg(jsonb_build_object('name',roster_name,'code',
        case when encode(sha256(convert_to(code,'UTF8')),'hex')=digest then code end)
        order by roster_name,digest) into items from originals;
    if items is null then
        if j.kind='approval' and not exists(select from delegation.official_codes where faculty_request_id=j.payment)
            then raise exception 'missing_codes'; end if;
        return null;
    end if;
    if exists(select from jsonb_array_elements(items) item where item->>'code' is null)
        or (j.kind='approval' and (select count(*) from delegation.official_codes where faculty_request_id=j.payment)
            <> (content->>'people')::integer) then raise exception 'missing_codes'; end if;
    return content || jsonb_build_object('codes',items);
end $$;

create function mail.claim(target text, run_mode text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
    j mail.jobs%rowtype;
    content jsonb;
begin
    select q.* into j from mail.jobs q
    where q.edition=target and q.mode=run_mode and q.state in ('pending','sending') and q.next_attempt<=now()
    order by q.next_attempt,q.created_at limit 1 for update of q skip locked;
    if not found then return null; end if;
    if j.attempts>=8 or j.started_at<now()-interval '23 hours' then
        update mail.jobs set state='review',updated_at=now(),reason='retry_limit' where id=j.id;
        return '{"skip":true}';
    end if;
    begin
        content:=mail.payload(j);
    exception when others then
        update mail.jobs set state='review',updated_at=now(),reason='payload_unavailable' where id=j.id;
        return '{"skip":true}';
    end;
    if content is null then
        update mail.jobs set state='obsolete',updated_at=now() where id=j.id;
        return '{"skip":true}';
    end if;
    update mail.jobs set state='sending',attempts=attempts+1,started_at=coalesce(started_at,now()),
        updated_at=now(),next_attempt=now()+interval '2 minutes',code_count=jsonb_array_length(content->'codes')
    where id=j.id;
    return content || jsonb_build_object('id',j.id,'kind',j.kind,'recipient',j.recipient,'attempt',j.attempts+1);
end $$;

create function mail.finish(job uuid,attempt integer,outcome text,provider text,detail text)
returns void language plpgsql security definer set search_path='' as $$
begin
    if outcome not in ('pending','accepted','failed','blocked','review') then raise invalid_parameter_value; end if;
    update mail.jobs set state=outcome,provider_id=provider,reason=detail,updated_at=now(),
        next_attempt=now()+interval '1 minute' * power(2,attempt-1)
    where id=job and state='sending' and attempts=attempt;
end $$;

-- A webhook may arrive before the provider ID is saved. Ask Resend to retry then.
create function mail.delivery(provider text,outcome text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
    if outcome not in ('delivered','bounced','failed') then raise invalid_parameter_value; end if;
    update mail.jobs set state=outcome,updated_at=now()
    where provider_id=provider and (state='accepted' or (state='delivered' and outcome='bounced'));
    return exists(select from mail.jobs where provider_id=provider);
end $$;

revoke all on all functions in schema mail from public,anon,authenticated,service_role;
revoke all on function public.faculty_mail_overview(uuid,boolean),public.faculty_copy_code(uuid,boolean,uuid),public.resend_faculty_codes(uuid,uuid,boolean,integer) from public,anon,service_role;
grant usage on schema mail to delegation_worker,authenticated;
grant execute on function mail.overview(uuid,boolean),public.faculty_mail_overview(uuid,boolean),
    mail.copy_code(uuid,boolean,uuid),public.faculty_copy_code(uuid,boolean,uuid),mail.resend(uuid,uuid,boolean,integer),public.resend_faculty_codes(uuid,uuid,boolean,integer) to authenticated;
grant execute on function mail.claim(text,text),mail.finish(uuid,integer,text,text,text),mail.delivery(text,text)
    to delegation_worker;
