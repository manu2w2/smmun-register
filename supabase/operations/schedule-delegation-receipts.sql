-- Ejecutar solo tras verificar la edición y el proyecto. Desde psql usar -v project_ref=... -v edition=...
-- Requiere pg_cron, pg_net y los secretos delegation_receipts_url y delegation_worker_secret en Vault.
begin;

select set_config('mail.project_ref', :'project_ref', true), set_config('mail.edition', :'edition', true);

do $check$
begin
    if current_setting('mail.project_ref') !~ '^[a-z0-9]{20}$'
        or current_setting('mail.project_ref') = 'thospiqlsgtsxzkbpkux'
        or not exists (select from mail.settings where edition=current_setting('mail.edition'))
        or (select count(*) from vault.decrypted_secrets
        where name = 'delegation_receipts_url'
          and decrypted_secret = 'https://' || current_setting('mail.project_ref') || '.supabase.co/functions/v1/delegation-receipts') <> 1
        or (select count(*) from vault.decrypted_secrets
            where name = 'delegation_worker_secret' and length(decrypted_secret) >= 32) <> 1 then
        raise exception 'Verifica el destino de correo y los secretos del trabajador en Vault';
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
