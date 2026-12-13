# Arquitectura del nuevo registro

## Decisión registrada el 18 de noviembre de 2026

Esta sección conserva el estado inicial y las opciones evaluadas. El [alcance por entorno](operations.md#alcance-por-entorno) resume el estado operativo.

Google Sheets será la fuente para preparar el catálogo. PostgreSQL en Supabase conservará las representaciones importadas y administrará su disponibilidad. Registros y asignaciones se guardarán en tablas separadas.

La tabla madre `catalog.representations` vive en un esquema privado. La carga manual valida el CSV y llama a una función de PostgreSQL que calcula las diferencias y aplica el lote en una transacción. Centralizar la comparación y la escritura permite reutilizar ambas reglas en la [sincronización futura con Sheets](catalog-sync.md). La hoja mantiene cuatro columnas y el sistema conserva la disponibilidad. El [modelo de datos](data-model.md) describe la identidad y el tratamiento de renombres.

| Componente | Función | Estado |
| --- | --- | --- |
| Google Sheets | Preparar las cuatro columnas de catálogo. | Definido. |
| PostgreSQL en Supabase | Mantener catálogo, disponibilidad, registros y asignaciones. | Catálogo e importador CSV locales. Registros y asignaciones en diseño. |
| SvelteKit y TypeScript | Continuar con la tecnología y la identidad visual del sitio. | Portada estática y entorno de desarrollo configurados. |
| API de recepción | Validar solicitudes en servidor y guardar su aceptación con idempotencia. | Diseño pendiente. Edge Functions o FastAPI como puente son opciones. |
| Archivos y entregas | Guardar comprobantes en Storage privado y procesar correos de forma durable, si forman parte del flujo nuevo. | Storage, Queues, Cron y Resend son propuestas. |
| Panel interno | Dar a Finanzas una vista de registros y asignaciones. | Catálogo autenticado disponible en desarrollo. Ampliación acordada. |

## Asignaciones de SMMUN 2027

La especificación acordada el 23 de noviembre de 2026 incorpora registros y asignaciones al panel existente. Se harán propuestas automáticas por lotes con balance proporcional entre comités. Cada propuesta reserva un lugar mientras Finanzas la revisa. La aprobación confirma la asignación y actualiza la disponibilidad en PostgreSQL. El [plan de registro y asignaciones](registration-assignment-plan.md) reúne el diseño propuesto y los criterios para verificarlo.

## Límites de integración

El desarrollo usa el panel autenticado contra staging desde el origen fijo de Vite. La portada se prerenderiza para la publicación estática. El servidor local de Python y la función de lectura comparten una consulta SQL con los permisos del invocante. El operador activa o pausa el único trabajo de catálogo del proyecto y registra su edición en la misma transacción. Así el lector puede distinguir un atraso de una pausa sin obtener acceso a Cron o a Vault.

- La apertura del formulario y la aceptación de solicitudes deben respetar la configuración de la edición. El servidor aplica la regla aunque la interfaz tenga un estado desactualizado.
- Si la recepción inicia entregas asíncronas, la aceptación, la idempotencia y el trabajo pendiente se confirman en una sola transacción. Correos y exportaciones siguen su propio estado y se pueden recuperar por separado.
- Storage y PostgreSQL tienen operaciones separadas. El flujo de carga necesita reconciliar fallos parciales y limpiar archivos sin registro asociado.
- El catálogo puede exponer un subconjunto de campos de lectura. Para registros, comprobantes y asignaciones internas, se proponen permisos explícitos y mínimo privilegio. Aplicar RLS a las tablas de esquemas expuestos y reservar credenciales privilegiadas al servidor. [Seguridad de la API de Supabase](https://supabase.com/docs/guides/api/securing-your-api)
- Si se conserva la compilación estática de SvelteKit, los formularios envían las solicitudes a una API externa. El runtime para la recepción queda por decidir. [Prerendering de SvelteKit](https://svelte.dev/docs/kit/page-options#prerender)

## Despliegue del sitio público y del panel · 28 de noviembre de 2026

- El sitio institucional de SMMUN alojará los dos formularios públicos, registro de faculty y registro de delegaciones. Se integrarán en [smmun-frontend](https://github.com/brunoanc/smmun-frontend), que contiene las versiones archivadas como referencia.
- El panel de control tendrá un despliegue independiente desde `smmun-register`. El sitio institucional excluirá las rutas y los enlaces del panel para que la navegación pública no lleve a las herramientas del Comité Organizador. El panel requerirá autenticación y sus operaciones se autorizarán en servidor.
- El panel usa SvelteKit con Vercel y Supabase Auth. La autorización comprueba en servidor el rol administrado de cada cuenta. La primera versión ofrece acceso y catálogo de solo lectura. GitHub Pages publica la portada. Los datos sintéticos y el selector de rol se usan en el desarrollo local.

## Datos de participantes

El registro público de delegaciones y el alta manual dejan de solicitar experiencia previa en MUN. La API conserva el valor anterior en el cálculo de la huella si lo recibe en un reintento con el formato previo. Los nuevos expedientes omiten el campo y los históricos se conservan.

## Recepción de faculty

- Supabase guarda las DO y cada pago colectivo o complementario en el esquema privado `faculty`. Esto permite conservar el importe histórico sin contar a los integrantes previstos como participantes inscritos. El formulario usa una función independiente y comparte el bucket privado y el trabajador de acuses con delegaciones. [Contrato y configuración](faculty-registration.md)

## Orden de implementación

1. Preparar el repositorio, las versiones, el entorno local de Supabase y las verificaciones básicas.
2. Probar el catálogo con una hoja de ejemplo y verificar importación, reimportación y permisos.
3. Definir registros, asignaciones y reglas de la edición con el flujo real de SMMUN. Conectar la recepción y, si procede, archivos y entregas.
4. Probar el recorrido público y ampliar el panel interno con los permisos del equipo.
5. Ensayar la migración histórica si entra en alcance y preparar la apertura. [Plan de migración](migration-plan.md)

## Consola de revisión Our Spark

En desarrollo local, `/panel/` permite revisar las diez secciones y la matriz de roles con expedientes sintéticos. La selección de rol configura la presentación de la demo. En el panel oficial las secciones se sirven por sesión, el catálogo consulta Supabase y las demás secciones muestran su estado de habilitación. [Especificación funcional del registro](https://app.notion.com/p/422e8aef8ea181bd89c6f1b4bffadda2)

El Resumen compartido por la demo y Finanzas en staging coloca primero el avance de la edición. Las cifras enlazan a listados filtrados que indican su unidad de conteo. En Asignaciones, un enlace con filtros da prioridad a la bandeja y deja la ejecución del lote debajo. Los listados operativos en móvil mantienen visibles el folio y el estado, con el resto de los campos en el detalle.

### Panel y automatización en staging

La corrección de nombres se limita a operadores de Finanzas de la edición de ensayo. `staging_correct_name` bloquea la solicitud y contrasta el nombre visible antes de reemplazar únicamente nombres y apellidos del participante seleccionado. Un cambio concurrente obliga a recargar el expediente. El historial conserva el folio y la posición del integrante, sin copiar los nombres. La huella de recepción, los códigos, el pago y la plaza se conservan. La operación requiere la migración `20261213015000_staging_correct_name.sql`.

La interfaz edita tarifas en pesos. El servidor usa los campos con sufijo `_mxn` y convierte las partes enteras y decimales a centavos para conservar el contrato de PostgreSQL y evitar conversiones ambiguas desde formularios antiguos. El alta consulta la disponibilidad de las dos modalidades para conservar a los participantes en memoria al cambiar entre ellas.

Cuando se abre un pago relacionado, el listado conserva búsqueda, filtros y posición en memoria para regresar al folio. No se persisten nombres en la dirección ni en almacenamiento del navegador. La demo sigue simulando resultados y la confirmación de un pago no equivale a una asignación.

El panel usa operaciones de PostgreSQL restringidas a la edición sintética y comprueba el permiso vigente de Finanzas en Supabase Auth. Los comprobantes privados se firman por 60 segundos. El alta manual pasa por la validación de delegaciones, conserva la idempotencia y permite admitir un envío interno durante un cierre público. El estado de apertura que ven las solicitudes concurrentes se mantiene cerrado durante el alta manual.

El panel limita a 4 MB el comprobante del alta manual en el formulario y en el servidor. La carga pasa por una función de Vercel y necesita margen para los campos y el formato multipart. Los formularios públicos envían sus comprobantes directamente a Supabase y aplican su límite propio. [Límite del cuerpo de la petición en Vercel](https://vercel.com/docs/functions/limitations#request-body-size)
