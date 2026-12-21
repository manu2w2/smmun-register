# Correos transaccionales de SMMUN 2027

## Antes de habilitar

El despliegue de la migración no activa una edición. El proyecto de ensayo compartido sigue en modo `cleanup` sin permisos de envío. No reutilices credenciales, datos ni llaves de ensayo en producción.

1. Confirma el proyecto y la edición. En el servidor oficial comprueba que el panel realmente guarda las confirmaciones en `delegation.placements` y que el pago de faculty pasa de `in_review` a `approved` en una transacción que también crea y cifra códigos en `delegation.official_codes` con `faculty_request_id`. Las operaciones del panel de ensayo usan `staging-2027`. Si faltan equivalentes oficiales, detén la apertura. El reenvío por folio no sustituye esas operaciones.
2. En [Resend](https://resend.com/docs/guides/dns/cloudflare) verifica `smmun.com`. Pide al encargado de Cloudflare que publique los registros de envío generados por Resend. Conserva los MX de Zoho en el dominio raíz. Comprueba que Finanzas recibe respuestas y que el logo de `https://smmun.com/brand/logos/primary.png` está publicado. Confirma la cuota disponible y el volumen de la apertura.
3. Revisa los pendientes anteriores en `delegation.receipt_outbox` y `faculty.receipt_outbox` antes de sustituir el trabajador. Concilia esos acuses con el proveedor. La versión nueva procesa solo `mail.jobs`. Los registros sin edición habilitada conservan el flujo de almacenamiento anterior y no se despachan con la nueva versión.
4. Aplica las migraciones y despliega `delegation-receipts` con el ajuste de JWT del repositorio. Usa un login PostgreSQL dedicado con membresía heredada en `delegation_worker`, conexión TLS y sin acceso directo a tablas de códigos. Mantén los secretos fuera del cliente y de los registros.
5. Configura el endpoint firmado de Resend en `https://<proyecto>.supabase.co/functions/v1/delegation-receipts/events` para `email.delivered`, `email.bounced` y `email.failed`. Usa una cuenta o entorno de envío dedicado para evitar eventos ajenos. La función rechaza firmas inválidas y solicita reintento si el identificador aún no está registrado.

| Variable del servidor | Uso |
| --- | --- |
| `DELEGATION_EDITION` | Edición exacta, la misma en registro y correo |
| `DELEGATION_WORKER_DATABASE_URL` | Conexión privada del trabajador |
| `DELEGATION_WORKER_SECRET` | Secreto aleatorio largo para el POST de Cron |
| `DELEGATION_RECEIPT_FROM` | `SMMUN 2027 <secretariadefinanzas@smmun.com>` |
| `RESEND_API_KEY` | Clave de envío limitada al dominio |
| `RESEND_WEBHOOK_SECRET` | Secreto de firma del endpoint |
| `DELEGATION_RECEIPT_MODE` | `test` en entorno aislado, `live` en producción autorizada, `cleanup` en ensayo compartido |
| `MAIL_TEST_RECIPIENTS` | Direcciones individuales autorizadas separadas por comas. Una lista vacía bloquea el modo de prueba |

## Prueba aislada y promoción

En una base de prueba separada con datos ficticios, habilita una edición existente mediante `insert into mail.settings(edition,mode) values ('staging-2027','test');` si se usa la edición sintética del panel. No ejecutes este paso en el ensayo compartido. La edición de prueba no admite el modo real. La relación entre cada aviso y su modo impide convertir pendientes de prueba en correos reales.

Prueba el registro de una pareja con un integrante autorizado y otro fuera de la lista. Solo el responsable recibe acuse. Al confirmar, comprueba un envío y un bloqueo. Repite con ambos autorizados y comprueba dos mensajes independientes, una actualización por destinatario y ningún duplicado al repetir la confirmación. Verifica la lista de espera y las respuestas en Zoho.

Prueba el alta, la ampliación y la aprobación. Cada pago envía solo sus códigos. En Finanzas, usa la ficha de pago en ensayo aislado o el folio de grupo en el panel oficial. El servidor resuelve el contacto original y reúne solo códigos disponibles de pagos aprobados. Comprueba el historial de `faculty_resend`, que las cuentas sin rol no tengan acceso y que una clave ausente produzca revisión. Valida la lectura en celular con imágenes desactivadas.

Con autorización para el destino, usa una edición oficial separada en `mail.settings` con modo `live`. Nunca cambies una edición sintética a producción. Configura en Vault `delegation_receipts_url` con la URL de la función sin `/events` y `delegation_worker_secret` con el mismo secreto del trabajador. Comprueba la invocación autenticada antes de activar [Cron](../supabase/operations/schedule-delegation-receipts.sql) con psql y las variables `-v project_ref=<referencia>` y `-v edition=<edición>` conectando al destino verificado. Mantén la recepción cerrada hasta comprobar el recorrido. La función procesa hasta 30 trabajos por minuto con el horario previsto, según la latencia. Valida la capacidad con carga sintética antes de abrir.

## Seguimiento y recuperación

En Finanzas, abre el pago colectivo en el ensayo o consulta el folio del grupo en el panel oficial. El resumen incluye todos los pagos y ampliaciones del grupo. «Solo este pago» limita la tabla, sin cambiar el alcance del reenvío. Los códigos se ocultan y la copia individual se valida y registra en el servidor. El historial muestra quién solicitó el envío, fecha y hora del centro de México, cantidad y estado. «Entregado» indica aceptación del servidor de destino.

Mientras haya una aprobación o un reenvío en cola o en proceso, no se puede solicitar otro reenvío. Al aceptar o entregar un mensaje se aplica una espera de un minuto. Las aprobaciones independientes siguen generando sus propios avisos. Si cambia el total disponible entre la consulta y la confirmación, actualiza la ficha y vuelve a confirmar. La demo simula el recorrido en segundos, sin conectarse al proveedor, y se restablece al cambiar de rol o recargar.

Desde una sesión administrativa consulta solo metadatos.

```sql
select edition, kind, state, reason, count(*), min(created_at) as oldest
from mail.jobs group by edition, kind, state, reason order by oldest;
```

- `accepted` significa que Resend devolvió un identificador. `delivered` confirma recepción en el servidor de destino. Revisa buzón y spam por separado.
- `blocked` indica un destinatario excluido. `obsolete` descarta solicitudes sin vigencia. Investiga `failed`, `bounced` y `review` por identificador sin copiar cuerpos, códigos ni credenciales.
- Ante caídas, el trabajador reintenta con la misma clave y espera creciente. A los ocho intentos o tras 23 horas desde el primero, pasa a revisión. Si cambió el contenido o se perdió la respuesta, concilia con Resend antes de autorizar otro envío.
- Ante un destino incorrecto, pausa el trabajo de Cron y espera a que terminen las invocaciones en curso. Conserva la cola y la recepción de eventos. Revisa la antigüedad de los pendientes, concilia los resultados ambiguos y comprueba la vigencia antes de reanudar. No restaures el trabajador anterior sin reconciliar ambas colas.
