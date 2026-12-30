insert into catalog.representation_labels (name, abbreviation, emoji)
values
    ('Centro Internacional para la Religión y la Diplomacia (ICRD) / International Center for Religion and Diplomacy', 'ICRD', '🏛️'),
    ('Agustina Palacios (Argentina)', 'Agustina Palacios', '🧑‍🏫'),
    ('Amalia Gamio Ríos (México)', 'Amalia Gamio Ríos', '🧑‍🏫')
on conflict (name) do update set abbreviation=excluded.abbreviation, emoji=excluded.emoji;

-- Los nombres de la hoja identifican las filas al sincronizar. Solo cambia la presentación.
create function catalog.preference_name(edition text, committee text, name text) returns text
language sql stable strict set search_path='' as $$
    select case
        when committee='FIDA' and name='República de la India / Republic of India' then 'República de la India'
        when committee='FIDA' and name='Nueva Zelanda' then 'Nueva Zelandia'
        when committee='UNAOC' and name='Abdallah bin Bayyah ( presidente del Abu Dhabi Forum for Peace y copresidente de Religions for Peace.)'
            then 'Abdallah bin Bayyah (presidente del Abu Dhabi Forum for Peace y copresidente de Religions for Peace)'
        when committee='UNAOC' then regexp_replace(name, '^(.+) / \1$', '\1')
        -- Columna Candidato de la pestaña CSNU de Delegaciones SMMUN 2027.
        when committee='CSNU' and edition in ('smmun-2027','staging-2027') then
            concat_ws(' — ', name, case name
                when 'Reino de Bahrein' then 'Lana Zaki Nusseibeh (Emiratos Árabes Unidos)'
                when 'República de Colombia' then 'Esperanza Hernández Delgado (Colombia)'
                when 'Reino de Dinamarca' then 'Ana María Beatriz Cetto Kramis (México)'
                when 'República Kirguisa' then 'Amina J. Mohammed (Nigeria)'
                when 'República de Liberia' then 'Gilbert F. Houngbo (Togo)'
                when 'República de Panamá' then 'Agustín Lao-Montes (Puerto Rico)'
                when 'República Democrática del Congo' then 'Tedros Adhanom Ghebreyesus (Etiopía)'
                when 'República Federal de Somalia' then 'Sima Sami Bahous (Jordania)'
                when 'República de Trinidad y Tabago' then 'Mia Mottley (Barbados)'
                when 'República de Zimbabwe' then 'Ailton Krenak (Brasil)'
            end)
        else name
    end
$$;
revoke all on function catalog.preference_name(text,text,text) from public,anon,authenticated,service_role;
grant execute on function catalog.preference_name(text,text,text) to postgres;

-- La recepción pública, las altas manuales y el acuse muestran las mismas preferencias.
do $migration$
declare
    snapshot_sql text := pg_get_functiondef('delegation.snapshot(text,integer)'::regprocedure);
    mail_sql text := pg_get_functiondef('mail.payload(mail.jobs)'::regprocedure);
    label constant text := 'catalog.preference_name(r.edition,r.committee,r.representation_name)';
    abbreviation constant text := 'coalesce(l.abbreviation,r.representation_name) as abbreviation';
begin
    if strpos(snapshot_sql,'r.representation_name as name')=0 or strpos(snapshot_sql,abbreviation)=0
        or strpos(mail_sql,'array(select r.representation_name')=0 then
        raise exception 'Cambió la consulta de preferencias de delegaciones';
    end if;
    -- Usa RD Congo en ambos comités para distinguirlo de la República del Congo.
    snapshot_sql := replace(snapshot_sql,abbreviation,$sql$case
                when r.committee='CSNU' and r.representation_name='Reino de Bahrein' then 'Bahrein'
                when r.committee='CSNU' and r.representation_name='República de Trinidad y Tabago' then 'Trinidad y Tabago'
                when r.committee in ('CSNU','FIDA') and r.representation_name='República Democrática del Congo' then 'RD Congo'
                when r.committee='FIDA' and r.representation_name='Nueva Zelanda' then 'Nueva Zelandia'
                when r.committee in ('CSNU','FIDA') and r.representation_name='República de Zimbabwe' then 'Zimbabwe'
                else coalesce(l.abbreviation,r.representation_name)
            end as abbreviation$sql$);
    execute replace(snapshot_sql,'r.representation_name as name',label || ' as name');
    execute replace(mail_sql,'array(select r.representation_name','array(select ' || label);
end $migration$;
