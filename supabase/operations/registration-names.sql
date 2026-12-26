\set ON_ERROR_STOP on
-- Ejecutar con psql en un directorio privado. La segunda pasada requiere -v apply=1.
begin;
create temp table pending_names on commit drop as
    select c.display_id as source_id, 0::bigint as member, c.roster_name as full_name
    from delegation.official_codes c
    where c.edition=:'edition' and not c.revoked and c.submission is null and c.first_name is null
    union all
    select r.id, m.position, m.name
    from faculty.requests r cross join lateral unnest(r.roster) with ordinality m(name,position)
    where r.edition=:'edition' and r.payment_status='in_review' and r.roster_members is null;

\if :{?apply}
create temp table reviewed_names (
    source_id uuid, member bigint, full_name text not null,
    first_name text not null check (first_name ~ '\S' and first_name=btrim(first_name)),
    last_name text not null check (last_name ~ '\S' and last_name=btrim(last_name)),
    primary key(source_id,member),
    check (regexp_replace(first_name||' '||last_name, '\s+', ' ', 'g') =
           regexp_replace(btrim(full_name), '\s+', ' ', 'g'))
) on commit drop;
\copy reviewed_names from 'registration-names.csv' csv header
do $$
begin
    if exists(select from pending_names full join reviewed_names using(source_id,member,full_name)
        where pending_names.source_id is null or reviewed_names.source_id is null) then
        raise exception 'La lista cambió o está incompleta. Vuelve a exportar y revisar los nombres.';
    end if;
end $$;
update delegation.official_codes c set first_name=n.first_name, last_name=n.last_name
from reviewed_names n where n.member=0 and c.display_id=n.source_id and c.first_name is null;
update faculty.requests r set roster_members=names.members
from (
    select source_id, jsonb_agg(jsonb_build_object('firstName',first_name,'lastName',last_name) order by member) members
    from reviewed_names where member>0 group by source_id
) names where r.id=names.source_id and r.roster_members is null;
\else
\copy (select *,null as first_name,null as last_name from pending_names order by source_id,member) to 'registration-names.csv' csv header
\endif
commit;
