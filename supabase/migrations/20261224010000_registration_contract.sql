-- El identificador interno de la edición se conserva en catálogo, pagos y panel.
create table delegation.registration_settings (
    edition text primary key,
    public_name text not null check (public_name ~ '\S' and public_name = btrim(public_name)),
    clabe text check (clabe ~ '^[0-9]{18}$'),
    max_receipt_bytes integer not null default 10000000 check (max_receipt_bytes between 1 and 10000000),
    receipt_extensions text[] not null default '{pdf,jpg,jpeg,png,webp}' check (
        cardinality(receipt_extensions) > 0 and array_ndims(receipt_extensions)=1
        and receipt_extensions <@ array['pdf','jpg','jpeg','png','webp'])
);
alter table delegation.registration_settings enable row level security;
insert into delegation.registration_settings(edition, public_name) values
    ('staging-2027','SMMUN 2027 · Prueba'), ('smmun-2027','SMMUN 2027');

alter table delegation.editions
    alter column rules_url drop not null,
    alter column finance_email drop not null,
    alter column medical_consent drop not null,
    alter column guardian_consent drop not null,
    alter column privacy_version drop not null,
    add constraint open_versions check (not is_open or (rules_version ~ '\S' and consent_version ~ '\S')) not valid,
    add column upcoming boolean not null default false,
    add column min_age integer not null default 11 check (min_age > 0 and min_age < extract(year from starts_on)),
    add column max_age integer check (max_age >= min_age and max_age < extract(year from starts_on)),
    add column max_committee_preferences integer not null default 3 check (max_committee_preferences > 0),
    add column max_delegation_preferences integer not null default 3 check (max_delegation_preferences > 0);
update delegation.editions set consent_version = 'general-1';
alter table delegation.editions alter column consent_version set default 'general-1';

-- Sin una excepción, las cuatro modalidades siguen la convocatoria y el cupo.
create table delegation.modality_limits (
    edition text references delegation.editions on delete cascade,
    people smallint check (people in (1,2)),
    official boolean,
    state text not null check (state in ('closed','upcoming','waitlist')),
    primary key (edition,people,official)
);
alter table delegation.modality_limits enable row level security;

alter table faculty.editions
    drop constraint editions_check,
    drop constraint editions_privacy_url_check,
    add constraint faculty_privacy_url check (privacy_url ~ '^(https?://[^/[:space:]]+|/[^/])'),
    add constraint faculty_open_settings check (not is_open or
        (unit_amount is not null and instructions is not null and privacy_url is not null)),
    add column upcoming boolean not null default false,
    add column min_roster_size integer not null default 4 check (min_roster_size between 1 and 1000),
    add column min_expansion_size integer not null default 1 check (min_expansion_size between 1 and 1000);

alter table faculty.requests
    alter column privacy_version drop not null,
    add column consent boolean check (consent is true or consent is null),
    add column roster_members jsonb check (jsonb_typeof(roster_members)='array' and jsonb_array_length(roster_members)=cardinality(roster)),
    drop constraint requests_roster_size,
    add constraint requests_roster_size check (cardinality(roster)>0 and (manual_actor is null or kind='initial'));

alter table delegation.official_codes
    add column first_name text,
    add column last_name text,
    add constraint complete_code_name check (
        (first_name is null and last_name is null) or
        (first_name is not null and last_name is not null and first_name ~ '\S' and last_name ~ '\S'));

-- Cada dirección se entrega por separado, incluso para ediciones sin mail.settings.
alter table delegation.receipt_outbox drop constraint receipt_outbox_pkey, add primary key (submission,recipient);

create or replace function delegation.claim_receipts()
returns table (folio uuid, recipient text, waitlisted boolean)
language sql security definer set search_path = '' as $$
    with pending as (
        select o.submission, o.recipient
        from delegation.receipt_outbox o
        where o.delivered_at is null and o.next_attempt <= now() and o.attempts < 8
        order by o.next_attempt
        limit 8 for update skip locked
    ), claimed as (
        update delegation.receipt_outbox o
        set attempts = o.attempts + 1,
            next_attempt = now() + interval '2 minutes' * (2 ^ least(o.attempts, 6))
        from pending
        where o.submission = pending.submission and o.recipient = pending.recipient
        returning o.submission, o.recipient
    ), expired as (
        delete from delegation.rate_limits where window_start < now() - interval '1 hour'
    )
    select s.folio, c.recipient, s.waitlisted from claimed c
    join delegation.submissions s on s.internal_number = c.submission
$$;

drop function delegation.complete_receipt(uuid);
create function delegation.complete_receipt(target uuid, address text) returns void
language sql security definer set search_path = '' as $$
    update delegation.receipt_outbox o set delivered_at = now()
    from delegation.submissions s
    where s.folio = target and s.internal_number = o.submission and o.recipient = address and o.delivered_at is null
$$;

revoke all on function delegation.complete_receipt(uuid,text) from public,anon,authenticated,service_role;
grant execute on function delegation.complete_receipt(uuid,text) to delegation_worker;

create function delegation.settings(target text) returns jsonb
language sql stable security definer set search_path='' as $$
    select jsonb_build_object('edition',coalesce(c.public_name,target),'clabe',c.clabe,
        'requirements',jsonb_build_object('maxReceiptBytes',coalesce(c.max_receipt_bytes,10000000),
            'receiptExtensions',coalesce(c.receipt_extensions,array['pdf','jpg','jpeg','png','webp'])))
    from (select target as edition) e left join delegation.registration_settings c using(edition)
$$;

create function delegation.payment_revision(settings jsonb, instructions text) returns text
language sql immutable set search_path='' as $$
    select encode(sha256(convert_to(jsonb_build_array(settings->'clabe',instructions,
        settings#>'{requirements,maxReceiptBytes}',
        (select jsonb_agg(distinct ext order by ext) from jsonb_array_elements(settings#>'{requirements,receiptExtensions}') ext)
    )::text,'UTF8')),'hex')
$$;

create or replace function faculty.status(target text) returns jsonb
language sql stable security definer set search_path='' as $$
    with config as (select delegation.settings(target) as base)
    select case when f.is_open then base || jsonb_build_object(
        'open',true,'state','open','unitAmount',f.unit_amount,'instructions',f.instructions,
        'paymentRevision',delegation.payment_revision(base,f.instructions),'privacyUrl',f.privacy_url,
        'requirements',(base->'requirements') || jsonb_build_object(
            'minRosterSize',f.min_roster_size,'minExpansionSize',f.min_expansion_size))
        else jsonb_build_object('open',false,'state',case when f.upcoming then 'upcoming' else 'closed' end) end
    from config left join faculty.editions f on f.edition=target
$$;

create function faculty.fees(target text) returns jsonb
language sql stable security definer set search_path='' as $$
    select jsonb_build_object('edition',delegation.settings(target)->>'edition',
        'individual',d.individual_amount,'codelegation',d.pair_amount,
        'officialPerPerson',f.unit_amount,'minRosterSize',coalesce(f.min_roster_size,4))
    from (select target as edition) e left join faculty.editions f using(edition)
    left join delegation.editions d using(edition)
$$;

-- La presentación de las preferencias no modifica los identificadores de Sheets.
create table catalog.committee_labels (
    committee text primary key, name text not null check (name ~ '\S'), emoji text not null check (emoji ~ '\S')
);
create table catalog.representation_labels (
    name text primary key, abbreviation text not null check (abbreviation ~ '\S'), emoji text not null check (emoji ~ '\S')
);
alter table catalog.committee_labels enable row level security;
alter table catalog.representation_labels enable row level security;
insert into catalog.committee_labels values
    ('CDPD', 'Comité sobre los Derechos de las Personas con Discapacidad', '♿'),
    ('COMEST', 'Comisión Mundial de Ética del Conocimiento Científico y la Tecnología', '🔬'),
    ('Corte IDH', 'Corte Interamericana de Derechos Humanos', '⚖️'),
    ('CSNU', 'Consejo de Seguridad de las Naciones Unidas', '🕊️'),
    ('FIDA', 'Fondo Internacional de Desarrollo Agrícola', '🌾'),
    ('ICRC', 'International Committee of the Red Cross', '⛑️'),
    ('MAJOR', 'Grupo Principal de las Naciones Unidas para la Infancia y la Juventud', '🌐'),
    ('UNAOC', 'Alianza de Civilizaciones de las Naciones Unidas', '🤝');
insert into catalog.representation_labels values
    ('Abdallah bin Bayyah ( presidente del Abu Dhabi Forum for Peace y copresidente de Religions for Peace.)', 'Abdallah bin Bayyah', '🎙️'),
    ('Academia Mundial de Ciencias (TWAS)', 'TWAS', '🔬'),
    ('Ahmed Al-Tayeb (gran imán de al-Azhar) / Ahmed Al-Tayeb (Grand Imam of Al-Azhar)', 'Ahmed Al-Tayeb', '🎙️'),
    ('Amita Dhanda (India)', 'Amita Dhanda', '🧑‍🏫'),
    ('Asociación Médica Mundial (AMM)', 'AMM', '🔬'),
    ('BBC News / BBC News', 'BBC News', '📰'),
    ('Bartolomé I (Dimítrios Archontónis) / Bartholomew I (Dimitrios Archontonis)', 'Bartolomé I', '🎙️'),
    ('Catalina Devandas Aguilar (Costa Rica)', 'Catalina Devandas Aguilar', '🧑‍🏫'),
    ('Centro Internacional de Diálogo (KAICIID) / KAICIID International Dialogue Centre', 'KAICIID', '🏛️'),
    ('Charles Ngwena (Sudáfrica)', 'Charles Ngwena', '🧑‍🏫'),
    ('Comité de Datos del Consejo Científico Internacional (CODATA)', 'CODATA', '🔬'),
    ('Comité por la Libertad y la Responsabilidad en la Ciencia (CFRS)', 'CFRS', '🔬'),
    ('Consejo de Organizaciones Internacionales de las Ciencias Médicas (CIOMS)', 'CIOMS', '🔬'),
    ('David Miscavige / David Miscavige', 'David Miscavige', '🎙️'),
    ('Diane Nelson Bryen (Estados Unidos de América)', 'Diane Nelson Bryen', '🧑‍🏫'),
    ('Eilionóir Flynn (Irlanda)', 'Eilionóir Flynn', '🧑‍🏫'),
    ('Estado de Israel', 'Israel', '🇮🇱'),
    ('Estado de Israel / State of Israel', 'Israel', '🇮🇱'),
    ('Estados Unidos Mexicanos', 'México', '🇲🇽'),
    ('Estados Unidos de América', 'Estados Unidos', '🇺🇸'),
    ('Estados Unidos de América / United States of America', 'Estados Unidos', '🇺🇸'),
    ('Federación de Rusia', 'Rusia', '🇷🇺'),
    ('Federación de Rusia / Russian Federation', 'Rusia', '🇷🇺'),
    ('Foro Económico Mundial (WEF)', 'WEF', '🔬'),
    ('Gerard Quinn (Irlanda)', 'Gerard Quinn', '🧑‍🏫'),
    ('Gertrude Oforiwa Fefoame (Ghana)', 'Gertrude Oforiwa Fefoame', '🧑‍🏫'),
    ('Heba Hagrass (Egipto)', 'Heba Hagrass', '🧑‍🏫'),
    ('Iniciativa de Religiones Unidas (URI) / United Religions Initiative', 'URI', '🏛️'),
    ('Japón', 'Japón', '🇯🇵'),
    ('Juan Bornman (Sudáfrica)', 'Juan Bornman', '🧑‍🏫'),
    ('Juan Ernesto Méndez (Argentina)', 'Juan Ernesto Méndez', '🧑‍🏫'),
    ('Laverne Jacobs (Canadá)', 'Laverne Jacobs', '🧑‍🏫'),
    ('Malala Yousafzai / Malala Yousafzai', 'Malala Yousafzai', '🎙️'),
    ('Mama Fatima Singhateh (Gambia)', 'Mama Fatima Singhateh', '🧑‍🏫'),
    ('Markus Schefer (Suiza)', 'Markus Schefer', '🧑‍🏫'),
    ('María Soledad Cisternas Reyes (Chile)', 'María Soledad Cisternas Reyes', '🧑‍🏫'),
    ('Michelle McCarthy (Reino Unido de Gran Bretaña e Irlanda del Norte)', 'Michelle McCarthy', '🧑‍🏫'),
    ('Misión Permanente de Observación de la Santa Sede ante las Naciones Unidas / Permanent Observer Mission of the Holy See to the United Nations', 'Misión Permanente de Observación de la Santa Sede ante las Naciones Unidas', '🏛️'),
    ('Miyeon Kim (República de Corea)', 'Miyeon Kim', '🧑‍🏫'),
    ('Network for Religious and Traditional Peacemakers / Red de Pacificadores Religiosos y Tradicionales', 'Network for Religious and Traditional Peacemakers', '🏛️'),
    ('Nueva Zelanda', 'Nueva Zelanda', '🇳🇿'),
    ('Oficina del Alto Comisionado de las Naciones Unidas para los Derechos Humanos (ACNUDH)', 'ACNUDH', '🔬'),
    ('Organización Internacional de Normalización (ISO)', 'ISO', '🔬'),
    ('Organización Mundial de la Propiedad Intelectual (OMPI)', 'OMPI', '🔬'),
    ('Pat Mirenda (Canadá)', 'Pat Mirenda', '🧑‍🏫'),
    ('Patsie Frawley (Australia)', 'Patsie Frawley', '🧑‍🏫'),
    ('Programa Gestión de las Transformaciones Sociales (MOST)', 'MOST', '🔬'),
    ('Protection officer / security personnel', 'Protection officer', '🛡️'),
    ('Reem Alsalem (Jordania)', 'Reem Alsalem', '🧑‍🏫'),
    ('Reino Unido de Gran Bretaña e Irlanda del Norte', 'Reino Unido', '🇬🇧'),
    ('Reino de Bahrein', 'Baréin', '🇧🇭'),
    ('Reino de Camboya', 'Camboya', '🇰🇭'),
    ('Reino de Dinamarca', 'Dinamarca', '🇩🇰'),
    ('Reino de España / Kingdom of Spain', 'España', '🇪🇸'),
    ('Reino de la Arabia Saudita / Kingdom of Saudi Arabia', 'Arabia Saudita', '🇸🇦'),
    ('Religion News Service / Religion News Service', 'Religion News Service', '📰'),
    ('Religiones por la Paz / Religions for Peace', 'Religiones por la Paz', '🏛️'),
    ('República Bolivariana de Venezuela', 'Venezuela', '🇻🇪'),
    ('República Democrática Federal de Etiopía', 'Etiopía', '🇪🇹'),
    ('República Democrática del Congo', 'R. D. del Congo', '🇨🇩'),
    ('República Federal de Alemania', 'Alemania', '🇩🇪'),
    ('República Federal de Nigeria / Federal Republic of Nigeria', 'Nigeria', '🇳🇬'),
    ('República Federal de Somalia', 'Somalia', '🇸🇴'),
    ('República Federativa del Brasil', 'Brasil', '🇧🇷'),
    ('República Francesa', 'Francia', '🇫🇷'),
    ('República Francesa / French Republic', 'Francia', '🇫🇷'),
    ('República Islámica del Irán / Islamic Republic of Iran', 'Irán', '🇮🇷'),
    ('República Islámica del Pakistán / Islamic Republic of Pakistan', 'Pakistán', '🇵🇰'),
    ('República Italiana', 'Italia', '🇮🇹'),
    ('República Kirguisa', 'Kirguistán', '🇰🇬'),
    ('República Popular China', 'China', '🇨🇳'),
    ('República Popular China / People''s Republic of China', 'China', '🇨🇳'),
    ('República Socialista de Vietnam', 'Vietnam', '🇻🇳'),
    ('República de Cabo Verde', 'Cabo Verde', '🇨🇻'),
    ('República de Colombia', 'Colombia', '🇨🇴'),
    ('República de Cuba', 'Cuba', '🇨🇺'),
    ('República de Ghana', 'Ghana', '🇬🇭'),
    ('República de Haití', 'Haití', '🇭🇹'),
    ('República de Kenia', 'Kenia', '🇰🇪'),
    ('República de Liberia', 'Liberia', '🇱🇷'),
    ('República de Madagascar', 'Madagascar', '🇲🇬'),
    ('República de Malí', 'Malí', '🇲🇱'),
    ('República de Panamá', 'Panamá', '🇵🇦'),
    ('República de Sudáfrica / Republic of South Africa', 'Sudáfrica', '🇿🇦'),
    ('República de Sudán del Sur', 'Sudán del Sur', '🇸🇸'),
    ('República de Trinidad y Tabago', 'Trinidad y Tobago', '🇹🇹'),
    ('República de Zimbabwe', 'Zimbabue', '🇿🇼'),
    ('República de la India / Republic of India', 'India', '🇮🇳'),
    ('República del Camerún', 'Camerún', '🇨🇲'),
    ('República del Perú', 'Perú', '🇵🇪'),
    ('República Árabe de Egipto / Arab Republic of Egypt', 'Egipto', '🇪🇬'),
    ('Robert D. Dinerstein (Estados Unidos de América)', 'Robert D. Dinerstein', '🧑‍🏫'),
    ('Rosemary Kayess (Australia)', 'Rosemary Kayess', '🧑‍🏫'),
    ('Stephanie Ortoleva (Estados Unidos de América)', 'Stephanie Ortoleva', '🧑‍🏫'),
    ('Tanenbaum / Tanenbaum', 'Tanenbaum', '🏛️'),
    ('Tenzin Gyatso (XIV dalái lama) / Tenzin Gyatso (14th Dalai Lama)', 'Tenzin Gyatso', '🎙️'),
    ('The Interfaith Observer / The Interfaith Observer', 'The Interfaith Observer', '📰'),
    ('Theresia Degener (Alemania)', 'Theresia Degener', '🧑‍🏫'),
    ('Ucrania', 'Ucrania', '🇺🇦'),
    ('World Council of Churches / Consejo Mundial de Iglesias', 'World Council of Churches', '🏛️');

create or replace function delegation.snapshot(target text, people_count integer) returns jsonb
language sql stable security definer set search_path='' as $$
    with occupancy as (
        select lower(r.committee) committee, sum(p.people) as people
        from delegation.placements p join catalog.representations r on r.id = p.representation
        where r.edition = target group by lower(r.committee)
    ), visible as (
        select r.id, r.committee, r.representation_name as name, r.representation_type as type,
            coalesce(c.name,r.committee) as "committeeName", coalesce(c.emoji,'🌐') as "committeeEmoji",
            coalesce(l.abbreviation,r.representation_name) as abbreviation,
            coalesce(l.emoji,case r.representation_type
                when 'Persona experta' then '🧑‍🏫' when 'Human rights and dignity' then '🤝'
                when 'Security and operations' then '🛡️' when 'Specialists' then '🧑‍🔬'
                when 'Supplies' then '📦' when 'Health sector' then '🩺' else c.emoji end,'🌐') as emoji,
            p.placements < r.assignment_capacity and coalesce(o.people,0) + people_count <= 45 as fits
        from catalog.representations r
        cross join lateral (select count(*) placements, count(*) filter (where confirmed) confirmed
            from delegation.placements where representation=r.id) p
        left join occupancy o on o.committee = lower(r.committee)
        left join catalog.committee_labels c on c.committee=r.committee
        left join catalog.representation_labels l on l.name=r.representation_name
        where r.edition=target and r.disponible and p.confirmed < r.assignment_capacity
          and (people_count=1 or r.allows_co_delegation)
    ), config as (select delegation.settings(target) as base)
    select base || jsonb_build_object(
        'open',e.is_open,'startsOn',e.starts_on,
        'amount',case people_count when 1 then e.individual_amount else e.pair_amount end,
        'instructions',e.payment_instructions,'privacyUrl',e.privacy_url,
        'paymentRevision',delegation.payment_revision(base,e.payment_instructions),
        'rulesUrl',case when e.rules_url ~* '^(/($|[^/\\[:space:]][^\\[:space:]]*)|https?://[^/\\[:space:]]+[^\\[:space:]]*)$' then e.rules_url end,
        'rulesVersion',e.rules_version,'consentVersion',e.consent_version,
        'requirements',(base->'requirements') || jsonb_build_object('minAge',e.min_age,'maxAge',e.max_age,
            'maxCommitteePreferences',e.max_committee_preferences,'maxDelegationPreferences',e.max_delegation_preferences),
        'hasCapacity',exists(select from visible where fits),
        'options',coalesce((select jsonb_agg(to_jsonb(v)-'fits' order by committee,name) from visible v),'[]')
    ) from delegation.editions e cross join config where e.edition=target
$$;

create function delegation.status(target text, people_count integer default null, official boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
    settings delegation.editions;
    mode text;
    details jsonb;
    paid boolean;
begin
    select * into settings from delegation.editions where edition=target;
    if settings.is_open is not true then
        return jsonb_build_object('open',false,'state',case when settings.upcoming then 'upcoming' else 'closed' end);
    end if;
    if people_count is null then
        -- El cupo de una modalidad no depende de quién cubra el pago.
        with capacities as materialized (
            select n, (delegation.snapshot(target,n)->>'hasCapacity')::boolean as available
            from generate_series(1,2) n
        ), modes as (
            select coalesce(m.state,case when available then 'open' else 'waitlist' end) as state
            from capacities cross join (values(true),(false)) t(b)
            left join delegation.modality_limits m on m.edition=target and m.people=n and m.official=b
        )
        select state into mode from modes order by array_position(array['open','waitlist','upcoming','closed'],state) limit 1;
    else
        select m.state into mode from delegation.modality_limits m
        where m.edition=target and m.people=people_count and m.official=status.official;
        details := delegation.snapshot(target,people_count);
        mode := coalesce(mode,case when (details->>'hasCapacity')::boolean then 'open' else 'waitlist' end);
    end if;
    if mode in ('closed','upcoming') then return jsonb_build_object('open',false,'state',mode); end if;
    if people_count is null then
        return jsonb_build_object('open',true,'state',mode,'edition',delegation.settings(target)->>'edition');
    end if;
    paid := not official and mode='open';
    return (details-'hasCapacity') || jsonb_build_object('state',mode,'paymentRequired',paid,
        'amount',case when paid then details->'amount' end);
end $$;

create function delegation.code_details(target text, code_digest text) returns jsonb
language sql stable security definer set search_path='' as $$
    select jsonb_build_object('firstName',c.first_name,'lastName',c.last_name,
        'delegationName',nullif(btrim(g.contact->>'institution'),''))
    from delegation.official_codes c join delegation.editions e using(edition)
    left join faculty.groups g on g.edition=c.edition and g.id=c.official_delegation
    where e.edition=target and e.is_open and c.digest=code_digest and c.submission is null
        and not c.revoked and c.first_name is not null and g.cancelled_at is null
$$;

-- Consulta de solo lectura. Una clave ausente no demuestra un rechazo.
create function delegation.submission_status(request_key uuid) returns jsonb
language sql stable security definer set search_path='' as $$
    select coalesce((select jsonb_build_object('state','received','folio',folio,'waitlisted',waitlisted,
        'receivedOn',(received_at at time zone 'America/Merida')::date)
        from delegation.submissions where idempotency_key=request_key), '{"state":"pending"}'::jsonb)
$$;
create function faculty.submission_status(request_key uuid) returns jsonb
language sql stable security definer set search_path='' as $$
    select coalesce((select jsonb_build_object('state','received','folio',g.folio,
        'receivedOn',(r.received_at at time zone 'America/Merida')::date)
        from faculty.requests r join faculty.groups g on g.id=r.group_id
        where r.idempotency_key=request_key), '{"state":"pending"}'::jsonb)
$$;
create index submissions_lookup on delegation.submissions(idempotency_key);
create index requests_lookup on faculty.requests(idempotency_key);

revoke all on function delegation.settings(text), delegation.payment_revision(jsonb,text),
    delegation.status(text,integer,boolean), delegation.code_details(text,text), faculty.fees(text),
    delegation.submission_status(uuid), faculty.submission_status(uuid) from public, anon, authenticated, service_role;
grant execute on function delegation.settings(text) to faculty_intake, delegation_intake;
grant execute on function delegation.status(text,integer,boolean), delegation.code_details(text,text),
    delegation.submission_status(uuid) to delegation_intake;
grant execute on function faculty.fees(text), faculty.submission_status(uuid) to faculty_intake;

create or replace function delegation.submit(
    target text, request_key uuid, request_fingerprint text, receipt text, data jsonb, digests text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
    existing delegation.submissions;
    snapshot jsonb;
    people_count integer := jsonb_array_length(data->'participants');
    waiting boolean;
    official boolean := cardinality(digests)>0;
    choice jsonb;
    expected integer;
    matching integer;
    distinct_groups integer;
    roster jsonb;
    submission_number bigint;
    external_folio uuid;
    received_on date;
    age_years integer;
    person jsonb;
begin
    perform 1 from delegation.editions where edition=target for update;
    select * into existing from delegation.submissions where edition=target and idempotency_key=request_key;
    if found then
        if existing.fingerprint <> request_fingerprint then return jsonb_build_object('error','key_conflict'); end if;
        return jsonb_build_object('folio',existing.folio,'waitlisted',existing.waitlisted,'replay',true,
            'receivedOn',(existing.received_at at time zone 'America/Merida')::date);
    end if;

    snapshot := delegation.status(target,people_count,official);
    if not (snapshot->>'open')::boolean then return jsonb_build_object('error','closed'); end if;
    waiting := snapshot->>'state'='waitlist';
    if data->>'edition' is distinct from snapshot->>'edition'
        or data->'waitlisted' is distinct from to_jsonb(waiting)
        or data->>'rulesVersion' is distinct from snapshot->>'rulesVersion'
        or data->>'consentVersion' is distinct from snapshot->>'consentVersion'
        or data->>'startsOn' is distinct from snapshot->>'startsOn'
        or data->'amount' is distinct from snapshot->'amount'
        or ((snapshot->>'paymentRequired')::boolean and (snapshot->>'amount' is null or
            (data ? 'paymentRevision' and data->>'paymentRevision' is distinct from snapshot->>'paymentRevision'))) then
        return jsonb_build_object('error','review_changed');
    end if;
    if data->'consent' is distinct from 'true'::jsonb or people_count not in (1,2) then
        return jsonb_build_object('error','invalid_submission');
    end if;
    if (receipt is not null) is distinct from (snapshot->>'paymentRequired')::boolean then
        return jsonb_build_object('error','receipt_required');
    end if;
    for person in select value from jsonb_array_elements(data->'participants') loop
        age_years := extract(year from age((snapshot->>'startsOn')::date,(person->>'birthDate')::date));
        if age_years is null or age_years < (snapshot#>>'{requirements,minAge}')::integer
            or age_years > (snapshot#>>'{requirements,maxAge}')::integer then
            return jsonb_build_object('error','ineligible');
        end if;
    end loop;

    select least((snapshot#>>'{requirements,maxCommitteePreferences}')::integer,count(distinct item->>'committee'))
    into expected from jsonb_array_elements(snapshot->'options') item;
    if jsonb_array_length(data->'preferences') is distinct from expected
        or (select count(distinct p->>'committee') from jsonb_array_elements(data->'preferences') p)<>expected then
        return jsonb_build_object('error','preferences_changed');
    end if;
    for choice in select value from jsonb_array_elements(data->'preferences') loop
        select least((snapshot#>>'{requirements,maxDelegationPreferences}')::integer,count(*)),
            count(*) filter (where choice->'ids' ? (item->>'id'))
        into expected,matching from jsonb_array_elements(snapshot->'options') item
        where item->>'committee'=choice->>'committee';
        if expected=0 or jsonb_array_length(choice->'ids') is distinct from expected or matching<>expected then
            return jsonb_build_object('error','preferences_changed');
        end if;
    end loop;

    if official then
        perform 1 from delegation.official_codes where digest=any(digests) order by digest for update;
        select count(*),count(distinct official_delegation),jsonb_agg(roster_name order by array_position(digests,digest))
        into matching,distinct_groups,roster from delegation.official_codes
        where digest=any(digests) and edition=target and submission is null and not revoked and first_name is not null;
        if cardinality(digests)<>people_count or matching<>people_count or distinct_groups<>1 then
            return jsonb_build_object('error','invalid_codes');
        end if;
        data := data || jsonb_build_object('rosterNames',roster);
    end if;
    insert into delegation.submissions
        (edition,idempotency_key,fingerprint,payload,waitlisted,receipt_path,expected_amount,payment_status)
    values (target,request_key,request_fingerprint,data,waiting,receipt,
        case when receipt is not null then (snapshot->>'amount')::integer end,
        case when official then 'approved' when receipt is not null then 'in_review' end)
    returning internal_number,folio,(received_at at time zone 'America/Merida')::date
        into submission_number,external_folio,received_on;
    update delegation.official_codes set submission=submission_number where digest=any(digests);
    insert into delegation.receipt_outbox(submission,recipient)
    select distinct submission_number,lower(btrim(p->>'email')) from jsonb_array_elements(data->'participants') p;
    return jsonb_build_object('folio',external_folio,'waitlisted',waiting,'receivedOn',received_on,'replay',false);
end $$;

-- El panel conserva la excepción de alta manual con una sola persona.
create function faculty.register(target text, request_key uuid, signature text, path text, data jsonb, operator_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    settings faculty.editions;
    previous faculty.requests;
    institution faculty.groups;
    names text[];
    operation faculty.requests;
    manual boolean := operator_id is not null;
    current_status jsonb;
    minimum integer;
begin
    select * into settings from faculty.editions where edition=target for share;
    perform pg_advisory_xact_lock(hashtextextended(target || request_key::text,0));
    select * into previous from faculty.requests where edition=target and idempotency_key=request_key;
    if found then
        if previous.manual_actor is distinct from operator_id or previous.fingerprint is distinct from signature then
            return jsonb_build_object('error','key_conflict');
        end if;
        select * into strict institution from faculty.groups where id=previous.group_id;
        return jsonb_build_object('folio',institution.folio,'replay',true,
            'receivedOn',(previous.received_at at time zone 'America/Merida')::date);
    end if;
    if not manual and settings.is_open is not true then return jsonb_build_object('error','closed'); end if;
    current_status := faculty.status(target);
    if settings.unit_amount is null or settings.unit_amount is distinct from (data->>'unitAmount')::integer
        or settings.privacy_url is null
        or data->>'edition' is distinct from (case when manual then target else current_status->>'edition' end)
        or (data ? 'paymentRevision' and data->>'paymentRevision' is distinct from current_status->>'paymentRevision') then
        return jsonb_build_object('error','review_changed','status',current_status);
    end if;
    if data->'consent' is distinct from 'true'::jsonb or nullif(path,'') is null
        or (manual and (data->>'kind' is distinct from 'initial' or path !~ '^faculty/[a-f0-9-]{36}$')) then
        return jsonb_build_object('error','invalid_submission');
    end if;
    minimum := case when data->>'kind'='initial' then settings.min_roster_size
        else settings.min_expansion_size end;
    if not manual and jsonb_array_length(data->'roster')<minimum then
        return jsonb_build_object('error','review_changed','status',current_status);
    end if;
    if jsonb_typeof(data->'roster') is distinct from 'array' or jsonb_array_length(data->'roster')=0
        or exists(select from jsonb_array_elements(data->'roster') m
            where jsonb_typeof(m->'firstName') is distinct from 'string' or jsonb_typeof(m->'lastName') is distinct from 'string'
                or btrim(m->>'firstName')='' or btrim(m->>'lastName')='') then
        return jsonb_build_object('error','invalid_roster');
    end if;
    names := array(select (m->>'firstName')||' '||(m->>'lastName') from jsonb_array_elements(data->'roster') m);
    if data->>'kind'='initial' and jsonb_typeof(data->'contact')='object' then
        insert into faculty.groups(edition,contact) values(target,data->'contact') returning * into institution;
    elsif data->>'kind'='expansion' then
        select * into institution from faculty.groups where edition=target and folio=(data->>'folio')::uuid
            and cancelled_at is null for key share;
        if not found then return jsonb_build_object('error','invalid_folio'); end if;
    else
        return jsonb_build_object('error','invalid_submission');
    end if;
    insert into faculty.requests(edition,group_id,kind,roster,roster_members,unit_amount,consent,
        receipt_path,idempotency_key,fingerprint,manual_actor)
    values(target,institution.id,data->>'kind',names,data->'roster',settings.unit_amount,true,
        path,request_key,signature,operator_id) returning * into operation;
    if manual then
        insert into delegation.panel_audit(actor,operation,subject) values(operator_id,'manual_faculty',institution.folio::text);
    else
        insert into faculty.receipt_outbox(request_id) values(operation.id);
    end if;
    return jsonb_build_object('folio',institution.folio,'replay',false,
        'receivedOn',(operation.received_at at time zone 'America/Merida')::date);
end $$;
revoke all on function faculty.register(text,uuid,text,text,jsonb,uuid) from public,anon,authenticated,service_role;

create or replace function faculty.submit(target text, request_key uuid, signature text, path text, data jsonb)
returns jsonb language sql security definer set search_path='' as $$
    select faculty.register(target,request_key,signature,path,data,null)
$$;

create or replace function faculty.staging_manual_submit(operator_id uuid, request_key uuid, signature text, path text, data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
    if operator_id is null or not delegation.active_staging_operator(operator_id) then raise insufficient_privilege; end if;
    return faculty.register(delegation.panel_edition(),request_key,signature,path,data,operator_id);
end $$;

-- Mantener el sellado de códigos, permisos y auditoría del panel.
do $migration$
declare
    action text := pg_get_functiondef('delegation.staging_unsealed_action(text,text,jsonb)'::regprocedure);
    report text := pg_get_functiondef('public.panel_emergency_report(text)'::regprocedure);
    panel text := pg_get_functiondef('public.staging_panel_snapshot(text)'::regprocedure);
begin
    action := replace(action,'foreach member_name in array payment.roster loop',
        'if payment.roster_members is null then raise exception ''missing_roster_names''; end if;
            for member_index in 1..cardinality(payment.roster) loop
                member_name := payment.roster[member_index];');
    action := replace(action,'roster_name, faculty_request_id)', 'roster_name, faculty_request_id, first_name, last_name)');
    action := replace(action,'member_name,payment.id);',
        $sql$member_name,payment.id,
                    payment.roster_members->(member_index-1)->>'firstName',
                    payment.roster_members->(member_index-1)->>'lastName');$sql$);
    report := replace(report, $sql$'allergies', person.data->>'allergies',$sql$,
        $sql$'specificNeeds', person.data->>'specificNeeds',
            'allergies', person.data->>'allergies',$sql$);
    panel := replace(panel, $sql$coalesce((s.payload->>'responsible')::integer,0)$sql$, $sql$s.payload->'responsible'$sql$);
    if action not like '%payment.roster_members->%' or action not like '%first_name, last_name)%'
        or action not like '%missing_roster_names%' or report not like '%specificNeeds%' or panel not like '%s.payload->''responsible''%' then
        raise exception 'Se modificó el contrato del panel';
    end if;
    execute action;
    execute report;
    execute panel;
end $migration$;
drop function delegation.code_name(text,text);
