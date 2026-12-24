# Registro público de faculty

El sitio institucional publica `/registro/faculty/`. Por defecto, el alta requiere cuatro integrantes o más y entrega un folio externo aleatorio. Una ampliación añade al menos un integrante a la misma DO y aplica la tarifa vigente al enviarla. Cada operación conserva sus integrantes previstos, comprobante privado, tarifa en centavos MXN, importe y aceptación general. La recepción deja el pago En revisión. Finanzas acredita pagos y emite códigos en el ensayo de staging, donde los acuses automáticos están desactivados.

## Configuración de desarrollo y staging

1. Aplica la migración en un destino aislado y crea un login PostgreSQL miembro de `faculty_intake`. Usa TLS en staging. Configura `FACULTY_DATABASE_URL`, `FACULTY_EDITION` y `FACULTY_ORIGIN` en la Edge Function `faculty-registration`.
2. Configura `faculty.editions` con la misma edición, tarifa por persona en centavos, instrucciones de pago, URL del aviso y mínimos de alta y ampliación. La edición empieza cerrada. El campo `is_open` es independiente de la recepción de delegaciones. Usa datos sintéticos en staging.
3. Antes de ejecutar o compilar el sitio público, exporta `VITE_FACULTY_API_URL` apuntando a `/functions/v1/faculty-registration` en el mismo entorno. La compilación añade su origen a la política CSP.
4. Despliega la versión actualizada de `delegation-receipts` después de migrar la base. Reutiliza su programación Cron y credenciales de Resend. El correo se dirige al contacto original y se deduplica por operación. Comprueba los reintentos agotados en `mail.jobs` antes de reenviar por correo. [Configuración del trabajador](delegation-registration.md#desarrollo-y-staging)

## Contrato de recepción

- `GET /status` informa la disponibilidad, la edición pública, `unitAmount`, `paymentRevision`, las instrucciones de pago, `privacyUrl` y los requisitos. Configura `min_roster_size` y `min_expansion_size` entre 1 y 1000. El alta manual del panel admite una persona. Revisa la [configuración compartida](delegation-registration.md#configuración-de-la-edición).
- `GET /fees` publica las tarifas en centavos y `minRosterSize` incluso antes de la apertura. Los importes sin publicar se devuelven como `null`. La cuota de codelegación es el total de la pareja.
- `POST /submit` recibe multipart con `payload`, `receipt` obligatorio y la cabecera `Idempotency-Key` con un UUID. El JSON incluye `kind` (`initial` o `expansion`), `edition`, `unitAmount`, `paymentRevision`, `consent: true` y `roster`. Cada integrante tiene `firstName` y `lastName`. El alta envía `contact` con `firstName`, `lastName`, `email`, `phone`, `institution` y `position`. La ampliación envía `folio`.
- Cada operación devuelve el folio de la institución y su propia fecha `receivedOn` en Mérida. Un cambio de tarifa, condiciones o edición devuelve `review_changed` con el estado actualizado. La [consulta de envíos](delegation-registration.md#contrato-e-integración) devuelve el acuse sin `waitlisted`.

## Migración de nombres

Los registros nuevos guardan los nombres separados en `faculty.requests.roster_members` y conservan el nombre completo en `roster` para el panel. Antes de habilitar la recepción, pausa la emisión de códigos y revisa los códigos vigentes y pagos pendientes de la edición con [registration-names.sql](../supabase/operations/registration-names.sql).

Desde un directorio privado fuera del repositorio, configura la conexión de psql al destino correspondiente y usa la ruta absoluta del script. Sustituye `staging-2027` por la edición interna del destino.

```sh
umask 077
psql -X -v edition=staging-2027 -f "$SCRIPT"
# Completa first_name y last_name en registration-names.csv con datos verificados.
psql -X -v edition=staging-2027 -v apply=1 -f "$SCRIPT"
```

La columna `member` vale cero para un código emitido y corresponde a la posición en la lista para un pago pendiente. La importación exige que el nombre reconstruido coincida con el original y que estén presentes todas las filas pendientes. No se exportan los códigos. Elimina el CSV al terminar. Los pagos antiguos sin nombres revisados no se pueden aprobar.
