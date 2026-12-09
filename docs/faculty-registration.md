# Registro público de faculty

El sitio institucional publica `/registro/faculty/`. El alta requiere cuatro integrantes o más y entrega un folio externo aleatorio. Una ampliación añade al menos un integrante a la misma DO y aplica la tarifa vigente al enviarla. Cada operación conserva sus integrantes previstos, comprobante privado, tarifa en centavos MXN, importe y versión del aviso de privacidad. La recepción deja el pago En revisión. Finanzas acredita pagos y emite códigos en el ensayo de staging, donde los acuses automáticos están desactivados.

## Configuración de desarrollo y staging

1. Aplica la migración en un destino aislado y crea un login PostgreSQL miembro de `faculty_intake`. Usa TLS en staging. Configura `FACULTY_DATABASE_URL`, `FACULTY_EDITION` y `FACULTY_ORIGIN` en la Edge Function `faculty-registration`.
2. Configura `faculty.editions` con la misma edición, tarifa por persona en centavos, instrucciones de pago, URL HTTPS y versión del aviso. La edición empieza cerrada. El campo `is_open` es independiente de la recepción de delegaciones. Usa datos sintéticos en staging.
3. Antes de ejecutar o compilar el sitio público, exporta `VITE_FACULTY_API_URL` apuntando a `/functions/v1/faculty-registration` en el mismo entorno. La compilación añade su origen a la política CSP.
4. Despliega la versión actualizada de `delegation-receipts` después de migrar la base. Reutiliza su programación Cron y credenciales de Resend. El correo se dirige al contacto original y se deduplica por operación. Comprueba reintentos agotados en `faculty.receipt_outbox` antes de reenviar por correo. [Configuración del trabajador](delegation-registration.md#desarrollo-y-staging)

## Contrato de recepción

- `GET status` informa la apertura y las condiciones vigentes.
- `POST submit` recibe multipart con `payload`, `receipt` y la cabecera `Idempotency-Key` con un UUID. `payload` incluye `kind` (`initial` o `expansion`), `edition`, `unitAmount`, `privacy`, `privacyVersion` y `roster`. El alta envía `contact` con `firstName`, `lastName`, `email`, `phone`, `institution` y `position`. La ampliación envía `folio`.
- Un envío nuevo devuelve HTTP 201 con `folio` y `paymentStatus` tras guardar la solicitud. Si la respuesta se pierde, reenvía la misma clave y el mismo contenido, incluido el comprobante. El reintento devuelve HTTP 200 con el mismo folio. La misma clave con contenido distinto devuelve HTTP 409 con `key_conflict`. Un cambio de tarifa o aviso devuelve `review_changed` y las condiciones actualizadas para revisión. El comprobante permanece en el bucket privado compartido.
