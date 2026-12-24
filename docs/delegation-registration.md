# Registro público de delegaciones

La ruta `/registro/delegaciones/` de `smmun-frontend` consulta la función `delegation-registration`. El acceso administrativo corresponde al despliegue de `smmun-register`. El registro inicia cerrado cuando falta una edición configurada.

## Desarrollo y staging

1. Usa un destino aislado con datos sintéticos. Aplica la migración de delegaciones y carga una edición de prueba en `delegation.editions` junto con representaciones sintéticas del catálogo. [Pruebas SQL](../supabase/tests/delegation_registration.sql)
2. Crea logins PostgreSQL dedicados con membresía en `delegation_intake` y `delegation_worker` respectivamente, con TLS en staging. Configura `DELEGATION_DATABASE_URL` y `DELEGATION_WORKER_DATABASE_URL` en las funciones correspondientes. Fija `DELEGATION_EDITION` al identificador de la edición y `DELEGATION_ORIGIN` al origen exacto del frontend. Los importes se expresan en centavos MXN. Las URLs de documentos y las versiones de las aceptaciones forman parte de la configuración privada de edición.
3. Inicia o compila el frontend con `VITE_DELEGATION_API_URL` como variable de proceso, por ejemplo `$env:VITE_DELEGATION_API_URL = 'http://127.0.0.1:54321/functions/v1/delegation-registration'` en PowerShell. Así Vite recibe la URL y SvelteKit permite su origen en CSP. Usa `npm run check` y `npm run build` en ambos repositorios.
4. El ensayo compartido solo limpia archivos. Para probar correo usa la [guía de envío aislado](mail.md).

## Configuración de la edición

Aplica `20261224010000_registration_contract.sql` y actualiza las dos Edge Functions y el panel antes de abrir el registro. Configura `DELEGATION_EDITION`, `FACULTY_EDITION` y el catálogo con el mismo identificador interno. La tabla `delegation.registration_settings` define el nombre público que compara el frontend con su edición. Sin fila se usa el identificador interno. El modo `mock` de Vite espera `SMMUN 2027 · Prueba` para `staging-2027`. La publicación normal espera `SMMUN 2027`.

- Verifica `clabe` con Finanzas antes de guardarla como texto de 18 dígitos. El valor inicial es nulo. Usa los campos de instrucciones de cada convocatoria para el resto de las indicaciones.
- Configura `max_receipt_bytes` (hasta 10 000 000) y `receipt_extensions` en esa misma tabla. El servidor comprueba tamaño, extensión y firma del contenido. Ambas API devuelven `paymentRevision` para detectar cambios en estos requisitos, en la cuenta y en las instrucciones aunque el total sea el mismo.
- En cada tabla de ediciones, `is_open` habilita la recepción. Con la recepción cerrada, `upcoming` permite anunciar la próxima apertura. En una convocatoria abierta, `delegation.modality_limits` permite restringir una combinación de `people` y `official` a `closed`, `upcoming` o `waitlist`. Elimina la fila para volver a calcular su disponibilidad según el cupo.
- Revisa las etiquetas de [catálogo](catalog-sync.md) y completa la [migración de nombres](faculty-registration.md#migración-de-nombres) antes de emitir o validar códigos.

## Contrato e integración

La activación requiere una edición inscrita y un proceso de envío con el mismo modo. No se importan acuses históricos.

- `GET /status` devuelve el estado general. `GET /status?people=1&official=false` consulta una modalidad. Los estados abiertos son `open` y `waitlist`. El estado completo incluye `edition`, fecha local `startsOn`, tarifas en centavos, requisitos, instrucciones, `privacyUrl`, enlace opcional `rulesUrl`, versiones de reglamento y consentimiento y el catálogo. Solo las inscripciones independientes con cupo requieren comprobante. Si falta la tarifa, el pago queda bloqueado.
- `POST /code` recibe JSON con `code`. Devuelve `firstName`, `lastName` y `delegationName` para un código disponible. En una inscripción oficial, cada participante presenta un código distinto de la misma delegación.
- `POST /submit` recibe `Idempotency-Key` (UUID) y un multipart con `payload` JSON y `receipt` cuando se exige pago. El JSON incluye `edition`, `paymentRevision`, `participants`, `codes`, `preferences`, `startsOn`, `amount`, `waitlisted`, `rulesVersion`, `consentVersion` y `consent: true`. El servidor comprueba la edad al inicio del evento (mínimo 11 por defecto, sin máximo inicial), así como las preferencias ordenadas de comités e identificadores según el catálogo vigente y los dos máximos configurables.
- Cada persona indica sus datos personales y su contacto de emergencia. `specificNeeds` admite hasta 1000 caracteres y puede quedar vacío u omitirse. `otherLevel` solo se requiere para «Otro equivalente». El reporte de emergencias conserva los campos históricos. El acuse y las notificaciones se dirigen por separado a cada correo distinto de la solicitud. El trabajador actual usa `mail.jobs`. En instalaciones con la cola anterior, la confirmación de entrega requiere `delegation.complete_receipt(folio, correo)`.
- Un alta devuelve HTTP 201 con `folio`, `waitlisted` y `receivedOn` (fecha original en Mérida). Un reintento idéntico devuelve HTTP 200. Si cambian los requisitos, el servidor solicita revisar el pago o las preferencias mediante `review_changed` o `preferences_changed`.
- Ambas API aceptan `POST /submission-status` sin cuerpo y con la misma cabecera `Idempotency-Key`. Funciona con la convocatoria cerrada y tras un cambio de edición. Una solicitud registrada devuelve `state: "received"` junto a los datos del acuse. Una clave sin resultado devuelve `state: "pending"`. El rechazo definitivo requiere el cierre atómico de la clave, aún pendiente. Mantén la clave fuera de URL y registros.
- Los pagos independientes, inscripciones y asignaciones pueden integrarse mediante `delegation.submissions`, el catálogo y `delegation.placements`. Las operaciones internas de apertura, aprobación y asignación necesitan sus propias autorizaciones. Toda escritura de asignaciones debe bloquear primero la fila de edición, verificar pago y capacidad, y actualizar `placements` en la misma transacción. La apertura real requiere integrar esos recorridos, validar documentos, autorización de menores, retención y acceso a datos sensibles, y completar la prueba alojada.

[Configuración de Edge Functions](https://supabase.com/docs/guides/functions/function-configuration) · [Buckets privados](https://supabase.com/docs/guides/storage/buckets/fundamentals) · [Deduplicación de Resend](https://resend.com/docs/dashboard/emails/idempotency-keys)
