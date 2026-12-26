# Operación de SMMUN Register

Para altas, asignaciones, pagos y reenvío por Finanzas consulta [Correos transaccionales](mail.md). El ensayo compartido conserva el modo de limpieza.

## Alcance por entorno

| Entorno | Panel y registro | Base y comprobantes |
| --- | --- | --- |
| Desarrollo local | `npm run dev` abre la demo con selector de rol. `npm run dev -- --mode hosted` permite usar una cuenta autorizada del ensayo. | Supabase local sirve para pruebas con datos sintéticos. El modo `hosted` del panel se configura con `smmun-staging`. |
| Staging | La rama `stage` se publica como Preview en Vercel. Los formularios de prueba se publican desde `stage` en `smmun-frontend`. | `smmun-staging`, edición `staging-2027`, usa el catálogo oficial. Las inscripciones y los comprobantes son ficticios. Los correos automáticos están desactivados. Se aplica la matriz de acceso del panel oficial. |
| Producción | La rama `main` se publica en Production. El panel oficial usa acceso de personal y catálogo autenticado. | Usa el proyecto `register`. La apertura del registro real y las operaciones de Finanzas requieren su configuración y validación propias. |

## Operar el panel oficial

El panel usa sesiones internas activas de Supabase Auth. Los cuatro roles pueden consultar y corregir expedientes, registrar altas manuales, ver comprobantes, operar asignaciones y espera, cambiar tarifas, consultar la auditoría y descargar el reporte completo de Emergencias. El Excel incluye datos médicos. Revisa la pertenencia al equipo antes de conceder cualquier rol.

- Tecnología y Secretaría General administran cuentas y abren o cierran los formularios.
- Finanzas y Consultorías aprueban pagos, solicitan correcciones, consultan y reenvían códigos, reembolsan y cancelan registros o delegaciones. En Usuarios y permisos consultan su propio alcance.
- Asigna el primer administrador desde Auth con `app_metadata.panel_role` igual a `technology` o `secretary_general`. Las cuentas creadas en el panel usan el correo del titular y el atributo `panel_managed`. Las cuentas antiguas administradas conservan compatibilidad con `staging_managed`.
- Aplica `20261222050000_panel_roles.sql` y publica `staging-panel-users`, `delegation-registration` y `faculty-registration` en el mismo proyecto que el panel. Los nombres históricos de funciones no determinan el destino. Mantén una única edición en `delegation.editions` por proyecto y la misma edición en `faculty.editions`, `PANEL_DELEGATION_EDITION`, `DELEGATION_EDITION` y `FACULTY_EDITION`. La consulta de operaciones falla si hay varias ediciones.
- Antes del 1 de enero de 2027, valida en el entorno oficial el dominio, el acceso por rol, los datos de la edición, el catálogo, las tarifas, los avisos, los destinatarios y la recuperación. Este despliegue no programa la apertura ni habilita correos automáticamente.

- Configura `PANEL_SUPABASE_URL` y `PANEL_SUPABASE_PUBLISHABLE_KEY` en Vercel. Usa `register` en Production y `smmun-staging` en Preview para la rama `stage`. La compilación de Vercel usa Node 24 y `npm run build:panel`.
- Desactiva el alta pública y el inicio anónimo en el proyecto oficial. Para aplicar la [configuración de Auth](../supabase/operations/panel-auth.toml), cópiala a `supabase/config.toml` dentro de un directorio operativo separado. Revisa `supabase config diff --remote=<ref> --workdir <directorio>` y aplica con `supabase config push --remote=<ref> --workdir <directorio> --yes`. En Auth, asigna `app_metadata.panel_role` mediante la API administrativa. Los valores son `technology`, `secretary_general`, `finance` y `consultants`. Para revocar acceso, establece ese atributo en `null` y revoca las sesiones correspondientes.
- Para dar de alta una cuenta, verifica el correo y crea la cuenta con contraseña inicial aleatoria y correo confirmado. Genera un enlace privado de un solo uso con `auth.admin.generateLink({ type: 'recovery', email })`. Entrega solo a su titular la URL `https://<panel>/activar/#token=<hashed_token>` con la hora de caducidad. El formulario pide una contraseña nueva. Si el enlace caduca, genera otro.
- Despliega `catalog-read` con `CATALOG_PANEL_ACCESS=staff` en el proyecto oficial, el origen canónico y un login PostgreSQL dedicado que pueda asumir `catalog_viewer`. Ensaya con cuentas sintéticas. Comprueba el cierre de sesión, la revocación de rol y la consulta de catálogo con base vacía.

## Promover cambios

1. Integra el trabajo en `dev` con commits que identifiquen el cambio. Comprueba `npm run check`, `npm run build` y, si cambias la base, `npm run db:check` con Supabase local iniciado.
2. Abre un pull request de `dev` a `stage`. Revisa el check `verify`, el resultado esperado y las migraciones incluidas. Usa un merge commit para la promoción.
3. Abre un pull request de `stage` a `main` cuando el alcance esté validado en staging. GitHub exige un pull request con `verify` en verde en `stage` y `main`. El workflow comprueba la rama de origen de cada promoción.

Mantén `dev` y CI con datos sintéticos. Para un staging alojado, usa credenciales y base de datos distintas de producción. Antes de configurar despliegues, identifica el proyecto de destino y la forma de revertir cada cambio.

## Verificar cambios por flujo

| Flujo | Comprobaciones |
| --- | --- |
| Panel | Ejecuta `npm run check` y `npm run panel:test`. Compila con `npm run build` para Pages y `npm run build:panel` para Vercel. Revisa carga, errores, foco, teclado y comportamiento móvil. |
| Catálogo | Ejecuta `npm run catalog:test-sync`, `npm run catalog:test-read` y las pruebas SQL de `verify`. Comprueba reimportación, ausencias y conservación de `disponible`. |
| Recepción y comprobantes | Ejecuta las pruebas de validación de la función y `npm run db:test:http` para comprobar recepción, reintento y descarga autorizada en un stack desechable. En los cambios de idempotencia, prueba envíos concurrentes y un reintento tras perder la respuesta. Comprueba que una sesión sin permisos no acceda a datos internos. |
| Migraciones, pagos o asignaciones | Ejecuta las pruebas SQL pertinentes del [workflow de CI](../.github/workflows/ci.yml). Usa datos sintéticos para comprobar permisos, transacciones y reservas. |

Si Windows rechaza los enlaces simbólicos del adaptador de Vercel, consulta `build:panel` en el check `verify` del commit revisado. Registra por separado las comprobaciones locales y las de CI.

## Consultar códigos colectivos en staging

Aplica la migración de Finanzas antes de habilitar esta versión en el ensayo. Cada aprobación nueva guarda la huella de validación y una copia cifrada por integrante en la misma transacción. La ficha consulta los códigos de ese pago y registra el acceso sin sus valores. Si aparece «Original no disponible», el código es anterior al cambio. Conserva su estado y no se vuelve a emitir.

La migración genera una clave en Supabase Vault. Para rotarla, renombra el secreto activo mediante Vault y crea uno nuevo de alta entropía con el nombre `staging_finance_active` en una misma transacción. Conserva los secretos anteriores con sus UUID y verifica que se pueda leer un pago anterior y otro posterior a la rotación. Prueba la recuperación de Vault junto con la base en un entorno aislado. Una clave ausente debe impedir la operación afectada. No copies originales en registros ni exportaciones. La entrega al faculty se valida en un entorno aislado siguiendo la [guía de correo](mail.md).

## Operar la sincronización en staging

1. Comprueba el nombre `smmun-staging` y la referencia `thospiqlsgtsxzkbpkux`. Revisa las migraciones aplicadas y despliega `catalog-read` después de incorporar `catalog.panel_snapshot()`. Usa el pooler de sesión o una conexión directa con TLS y un login dedicado por función. El login del sincronizador debe heredar solo `catalog_sync`. El lector debe poder asumir `catalog_viewer`. Ambos requieren `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`.
2. Configura en los secretos de Edge `CATALOG_DATABASE_URL`, `CATALOG_VIEWER_DATABASE_URL`, `CATALOG_PANEL_ORIGIN=http://localhost:5173` y `CATALOG_PANEL_ALLOWED_USER_IDS` con el UUID de la cuenta de prueba. Usa el origen exacto. Comprueba en el panel que la cuenta autorizada recibe el catálogo y que se borra al cerrar sesión.
3. Confirma la edición configurada y la pestaña sintética de staging. Con `CATALOG_MODE=preview`, invoca `catalog-sync` con POST y el encabezado privado `x-catalog-sync-secret`. Coteja los conteos con la hoja y comprueba que solo se registró la corrida. Repite en `apply`, verifica la disponibilidad de las altas y repite el lote para comprobar que todas las filas quedan iguales.
4. Verifica la cuota efectiva de Google para ese proyecto y acuerda quién revisará los avisos en el panel. En staging, habilita pg_cron y pg_net y configura en Vault `catalog_sync_url` y `catalog_sync_secret`. En la misma sesión SQL, ejecuta `SET catalog.schedule_edition = '<edición configurada en Edge>'` y el archivo [schedule-catalog-sync.sql](../supabase/operations/schedule-catalog-sync.sql). Corrobora dos disparos consecutivos de Cron, su respuesta HTTP y sus corridas `apply` completadas en el panel.
5. Para pausar, ejecuta [pause-catalog-sync.sql](../supabase/operations/pause-catalog-sync.sql). Ambos scripts actualizan el trabajo y el estado del panel en una transacción. Usa estos scripts también al reanudar. Antes de corregir la fuente, espera a que terminen las peticiones HTTP ya enviadas y comprueba que la edición no tiene una corrida en curso. Un estado `running` antiguo requiere revisar la ejecución y su bloqueo antes de continuar.
6. Con Cron pausado, corrige ausencias o concilia renombres preservando los UUID. Si ya se aplicó un lote equivocado, concilia también la disponibilidad de las filas afectadas. Puedes usar la [carga manual por CSV](#actualizar-el-catálogo) mientras investigas. Ejecuta un `preview`, revisa el resultado, restablece `apply` y valida una corrida manual antes de reprogramar. El aviso de atraso comienza de nuevo al reactivar. Verifica en el panel tanto el dato corregido como la última aplicación.

El panel actualiza la lectura cada minuto mientras está visible. Una lectura fallida conserva los últimos datos y su hora. Un aviso de atraso indica más de 40 minutos desde la activación o la última corrida terminada. Las corridas omitidas por concurrencia no reinician ese reloj. Revisa el trabajo de Cron y la respuesta de Edge cuando haya disparos sin una corrida asociada.

## Actualizar el catálogo

1. Descarga la pestaña del catálogo como CSV UTF-8 separado por comas. Guarda el archivo fuera de Git e identifica la edición correcta.
2. Ejecuta `npm run catalog:import -- --edition prueba --csv exports/catalogo.csv` contra Supabase local. Revisa `altas`, `cambios`, `iguales` y `ausentes`. El detalle incluye la línea del CSV donde corresponde.
3. Agrega `--apply` tras revisar el resultado. Si hay ausencias, confirma primero si son omisiones o renombres. Corrige el archivo o concilia el renombre conservando el UUID de la fila. Agrega `--allow-missing` junto con `--apply` únicamente si se acordó conservar esas filas tal cual y aplicar las demás.
4. Ejecuta la vista previa otra vez. Las filas presentes deben figurar como iguales. Las ausencias revisadas siguen apareciendo mientras falten en el origen.

La disponibilidad sigue en PostgreSQL. La ejecución manual de esta fase usa el stack local y la vista previa se ejecuta como consulta de solo lectura. Consulta el [contrato del catálogo](data-model.md).

## Revisar registros y asignaciones

El reporte **Emergencias** requiere la migración `panel_emergency_report`. En el proyecto oficial, configura `PANEL_DELEGATION_EDITION` con el mismo identificador que `DELEGATION_EDITION` en la función de registro. El panel del ensayo usa `staging-2027` y la demo local usa datos ficticios. Todas las cuentas internas activas del panel pueden consultar el reporte y descargar un Excel con los filtros aplicados.

En staging, Finanzas consulta los expedientes y revisa los pagos, códigos, reservas y asignaciones en las secciones correspondientes del panel. Los cuatro roles internos activos pueden descargar comprobantes. La vista previa y la descarga pasan por el servidor del panel, que comprueba el folio y el acceso al bucket privado en cada solicitud. El alta manual acepta comprobantes de hasta **4 MB** para dejar margen al resto del formulario en Vercel.

## Enlaces privados del panel

Configura el secreto de Edge Functions `PANEL_RECOVERY_USER_IDS` con los UUID de Auth de Manuel y Bruno, separados por una coma. Verifica ambas identidades en el proyecto de destino. El permiso requiere además una cuenta activa de Tecnología o Secretaría General. Sin la lista o con más de dos entradas, nadie puede generar enlaces. Si se recrea una cuenta, revisa su UUID antes de actualizar la lista.

Publica `staging-panel-users` junto con el panel. En Usuarios y permisos, los dos operadores pueden generar un enlace de un solo uso para cualquier cuenta activa del panel, incluida la propia. Las cuentas creadas fuera del panel solo admiten recuperación. La suspensión y la eliminación siguen limitadas a otras cuentas administradas. Entrega el enlace únicamente al titular y cierra la ficha para ocultarlo.

## Apertura y recuperación

- Antes de abrir, probar el catálogo, el formulario, la recepción duplicada, la revisión interna y la descarga autorizada si aplica.
- El cierre de recepción debe permitir completar el trabajo que ya se aceptó. Verificar el estado de las entregas pendientes antes de cambiar de sistema.
- Medir solicitudes recibidas, errores y antigüedad del trabajo pendiente. Usar identificadores de correlación sin incluir datos personales o URLs firmadas en logs.
- Reintentar efectos desde su estado registrado y reconciliar resultados ambiguos antes de reenviar. Verificar la recuperación de base y archivos en un entorno de prueba antes de confiar en un respaldo.

## Ensayo integral de staging

Los formularios públicos de prueba se publican desde la rama `stage` de [manu2w2/smmun-frontend](https://github.com/manu2w2/smmun-frontend) en [GitHub Pages](https://manu2w2.github.io/smmun-frontend/registro/). Usa el Preview de la rama `stage` en Vercel y las variables del proyecto `smmun-staging` (`thospiqlsgtsxzkbpkux`). La edición sintética se identifica como `staging-2027`.

- En **Delegaciones oficiales**, el alta manual del equipo admite desde un integrante, incluso con recepción pública cerrada. La vía pública aplica el mínimo configurado para el alta inicial (cuatro por defecto). Se valida el comprobante y la tarifa por persona, se registra el folio en auditoría y el pago queda en revisión hasta que Finanzas lo apruebe. La función `faculty-registration` requiere la migración `staging_manual_faculty`.
- En **Usuarios y permisos**, prueba la recuperación solo con cuentas activas de ensayo y entrega cada enlace únicamente al titular. Para eliminar otra cuenta administrada, primero suspende su acceso y después confirma la eliminación definitiva.
- El alias `test123` resuelve a la cuenta de Supabase Auth de la prueba. Entrega la contraseña de forma privada y rótala al terminar el ensayo. La cuenta de cobros necesita Finanzas o Consultorías. El permiso histórico `staging_operator` ya no determina el acceso.
- `catalog-sync` lee cada 20 minutos la pestaña `catalogo` (ID `202712120`) del archivo `Delegaciones SMMUN 2027`. Un cambio de codelegación incompatible con una pareja que ya tiene plaza rechaza la transacción. [Hoja oficial de representaciones](https://docs.google.com/spreadsheets/d/10w2QTTgQtnH27JMfhUTMVYWLfQ4gsO_4H3ZzQJlJ5JM/edit#gid=202712120)
- Antes de aplicar `shared_major_regions`, pausa la recepción, el catálogo, el lote automático y el envío de correo y comprueba que no haya trabajo en curso. Revisa las reservas o confirmaciones incompatibles de MAJOR y Corte y resuélvelas explícitamente; la migración no divide una codelegación ni la cancela. La hoja oficial ya consolida las plazas de Corte: aplica la conciliación de la migración antes de reanudar la sincronización; ejecuta un `preview` y comprueba cero ausencias y dos representaciones de Corte con capacidad de ocho. Verifica que se conserven los folios, las preferencias, las reservas y los correos anteriores antes de reactivar los trabajos.
- `staging-assignment-batches` revisa cada minuto el umbral de diez registros elegibles. El botón del panel ejecuta un lote por debajo de ese mínimo. La búsqueda evalúa estados de asignación del lote con un máximo de 256 candidatos por paso y ordena los resultados por cantidad de propuestas, ocupación proporcional y preferencia declarada. Las reservas y confirmaciones comparten los límites de cupo y los bloqueos de edición.
- Los acuses sintéticos se excluyen al recibir la solicitud. El worker se configura en `DELEGATION_RECEIPT_MODE=cleanup` con un login dedicado a limpieza y sin secretos de correo. El horario se instala con [schedule-staging-receipt-cleanup.sql](../supabase/operations/schedule-staging-receipt-cleanup.sql) tras comprobar una invocación que devuelve cero intentos de correo.
- `node scripts/verify_staging.mjs` usa `STAGING_PUBLISHABLE_KEY`, `STAGING_PANEL_EMAIL`, `STAGING_PANEL_PASSWORD_FILE`, `STAGING_ADMIN_EMAIL` y `STAGING_ADMIN_PASSWORD_FILE`. Crea folios, pagos y comprobantes ficticios y prueba el cierre de delegaciones durante unos segundos. Deja ambas recepciones abiertas al terminar. CI comprueba también el umbral y la reserva en una transacción desechable.

Para finalizar el ensayo, cierra ambas recepciones en Configuración, suspende la cuenta temporal y pausa las tareas programadas de la edición de prueba si ya no se utilizará.
