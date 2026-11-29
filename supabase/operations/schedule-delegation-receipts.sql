-- Ejecutar en el destino de staging verificado después de probar el trabajador manualmente.
-- Requiere pg_cron, pg_net y los secretos delegation_receipts_url y delegation_worker_secret en Vault.
begin;

do $check$
begin
    if (select count(*) from vault.decrypted_secrets
        where name = 'delegation_receipts_url'
          and decrypted_secret = 'https://thospiqlsgtsxzkbpkux.supabase.co/functions/v1/delegation-receipts') <> 1
        or (select count(*) from vault.decrypted_secrets
            where name = 'delegation_worker_secret' and length(decrypted_secret) >= 32) <> 1 then
        raise exception 'Verifica el destino de staging y los secretos del trabajador en Vault';
    end if;
end
$check$;

select cron.schedule(
    'delegation-receipts',
    '* * * * *',
    $job$
        select net.http_post(
            url := (select decrypted_secret from vault.decrypted_secrets where name = 'delegation_receipts_url'),
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                    where name = 'delegation_worker_secret')
            ),
            body := '{}'::jsonb,
            timeout_milliseconds := 90000
        );
    $job$
);

commit;
