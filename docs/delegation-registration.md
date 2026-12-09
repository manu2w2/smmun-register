# Registro público de delegaciones

La ruta `/registro/delegaciones/` de `smmun-frontend` consulta la función `delegation-registration`. El acceso administrativo corresponde al despliegue de `smmun-register`. El registro inicia cerrado cuando falta una edición configurada.

## Desarrollo y staging

1. Usa un destino aislado con datos sintéticos. Aplica la migración de delegaciones y carga una edición de prueba en `delegation.editions` junto con representaciones sintéticas del catálogo. [Pruebas SQL](../supabase/tests/delegation_registration.sql)
2. Crea logins PostgreSQL dedicados con membresía en `delegation_intake` y `delegation_worker` respectivamente, con TLS en staging. Configura `DELEGATION_DATABASE_URL` y `DELEGATION_WORKER_DATABASE_URL` en las funciones correspondientes. Fija `DELEGATION_EDITION` al identificador de la edición y `DELEGATION_ORIGIN` al origen exacto del frontend. Los importes se expresan en centavos MXN. Las URLs de documentos y las versiones de las aceptaciones forman parte de la configuración privada de edición.
3. Inicia o compila el frontend con `VITE_DELEGATION_API_URL` como variable de proceso, por ejemplo `$env:VITE_DELEGATION_API_URL = 'http://127.0.0.1:54321/functions/v1/delegation-registration'` en PowerShell. Así Vite recibe la URL y SvelteKit permite su origen en CSP. Usa `npm run check` y `npm run build` en ambos repositorios.
4. Provisiona `DELEGATION_RECEIPT_FROM`, `RESEND_API_KEY` y un `DELEGATION_WORKER_SECRET` aleatorio en staging. Invoca `delegation-receipts` por POST con el secreto como bearer desde Supabase Cron y Vault cada minuto. Prueba con un destinatario sintético controlado. El trabajador devuelve solo contadores y reintenta cada acuse hasta ocho veces dentro de la ventana de deduplicación de Resend. Revisa los acuses agotados en `delegation.receipt_outbox` antes de cualquier reenvío manual.

## Contrato e integración

El [script de programación de staging](../supabase/operations/schedule-delegation-receipts.sql) comprueba el destino y los secretos antes de habilitar Cron.

- `GET status?people=1|2` devuelve apertura, configuración pública, opciones visibles y cupo por modalidad. Cupo considera las plazas y personas de asignaciones activas. Las reservas provisionales siguen visibles como opciones.
- `POST code` recibe un código y devuelve el nombre existente para autocompletar. El flujo de Finanzas en staging genera códigos al aprobar pagos colectivos y guarda sus hashes SHA-256 para validarlos en `delegation.official_codes`. El consumo se hace al aceptar en PostgreSQL, validando que los dos códigos de una pareja sean de la misma DO.
- `POST submit` recibe multipart con `payload` JSON, `receipt` opcional y `Idempotency-Key` UUID. Una recepción devuelve folio y estado de espera. Si el cupo, las preferencias, la fecha, la tarifa o las versiones indicadas cambian, el servidor devuelve un conflicto para volver a revisión. El comprobante permanece en el bucket privado. El trabajador elimina archivos con más de una hora que carezcan de solicitud asociada.
- Un envío nuevo devuelve HTTP 201 tras guardar la solicitud. Si la respuesta se pierde, reenvía la misma clave y el mismo contenido, incluido el comprobante. El reintento devuelve HTTP 200 con el folio y el estado de espera originales. La misma clave con contenido distinto devuelve HTTP 409 con `key_conflict`. Verifica el envío original antes de iniciar una solicitud distinta con otra clave.
- Los pagos independientes, inscripciones y asignaciones pueden integrarse mediante `delegation.submissions`, el catálogo y `delegation.placements`. Las operaciones internas de apertura, aprobación y asignación necesitan sus propias autorizaciones. Toda escritura de asignaciones debe bloquear primero la fila de edición, verificar pago y capacidad, y actualizar `placements` en la misma transacción. La apertura real requiere integrar esos recorridos, validar documentos, autorización de menores, retención y acceso a datos sensibles, y completar la prueba alojada.

[Configuración de Edge Functions](https://supabase.com/docs/guides/functions/function-configuration) · [Buckets privados](https://supabase.com/docs/guides/storage/buckets/fundamentals) · [Deduplicación de Resend](https://resend.com/docs/dashboard/emails/idempotency-keys)
