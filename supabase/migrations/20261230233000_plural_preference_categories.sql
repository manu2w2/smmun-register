-- El selector agrupa las preferencias por tipo. Las reglas de cupo y los emojis usan el tipo original.
do $migration$
declare
    snapshot_sql text := pg_get_functiondef('delegation.snapshot(text,integer)'::regprocedure);
    category constant text := 'r.representation_type as type';
begin
    if strpos(snapshot_sql,category)=0 then
        raise exception 'Cambió la consulta de categorías de delegaciones';
    end if;
    execute replace(snapshot_sql,category,$sql$case translate(lower(btrim(r.representation_type)), 'áéíóú', 'aeiou')
                when 'pais' then case when r.committee='CSNU' then 'Países y candidatas' else 'Países' end
                when 'miembro permanente' then 'Miembros permanentes'
                when 'persona experta' then 'Personas expertas'
                when 'region' then 'Regiones'
                when 'organizacion cientifica / programa de la unesco' then 'Organizaciones científicas / programas de la UNESCO'
                when 'organizacion' then 'Organizaciones'
                when 'lider' then 'Líderes'
                when 'medio de comunicacion' then 'Medios de comunicación'
                when 'representante' then 'Representantes'
                else r.representation_type
            end as type$sql$);
end $migration$;
