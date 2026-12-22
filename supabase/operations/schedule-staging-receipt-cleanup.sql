-- Habilita solo la limpieza de comprobantes. El worker requiere DELEGATION_RECEIPT_MODE=cleanup.
begin;
do $check$
begin
    if not exists (select from vault.decrypted_secrets where name='staging_receipt_cleanup_url'
        and decrypted_secret='https://thospiqlsgtsxzkbpkux.supabase.co/functions/v1/delegation-receipts')
       or not exists (select from vault.decrypted_secrets where name='staging_receipt_cleanup_secret'
        and length(decrypted_secret)>=32) then
        raise exception 'Comprueba el destino y las credenciales de limpieza de staging';
    end if;
end
$check$;
select cron.schedule('staging-receipt-cleanup','*/10 * * * *',$job$
    select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name='staging_receipt_cleanup_url'),
        headers := jsonb_build_object(
            'Content-Type','application/json',
            'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                where name='staging_receipt_cleanup_secret')),
        body := '{}'::jsonb
    );
$job$);
commit;
