# Auditoría local del registro y del panel de SMMUN

| Repositorio | Rama | Base inicial | Estado inicial |
| --- | --- | --- | --- |
| smmun-register | `dev` | `4ee0d998aa85530230e0585bbeb856615a6b0e9f` | Limpio |
| smmun-frontend | `codex/registro-cerrado` | `f092649d52704df22a6b16f54aceb181fd1760ea` | Limpio |

Los resultados finales corresponden a los cambios locales. Se conservaron las migraciones, las rutas públicas, los nombres de las funciones, incluido `staging-panel-users`, y las condiciones de publicación. No hubo despliegues.

## Register

| Prioridad y ubicación | Evidencia e impacto | Cambio y comprobación |
| --- | --- | --- |
| Alta · `scripts/verify_registration_http.mjs` | La prueba HTTP solo ejercitaba el registro individual. Una regresión de faculty podía pasar inadvertida entre la validación y el panel. | Se añadieron codelegación, código inválido, alta, reintento y ampliación de faculty, acceso manual y consulta de expedientes. El job `verify` ya ejecuta este script. |
| Media · `supabase/functions/*-registration/index.ts` | Las dos funciones repetían la comprobación del operador y la lectura del archivo. Podían divergir los roles y los criterios de aceptación. | Se probó primero la recepción ampliada y después se extrajeron las reglas a `_shared/intake.ts`. Cada función conserva su payload, su huella, sus estados HTTP y la obligatoriedad del archivo. El panel mantiene el límite manual de 4 MB. |
| Media · `src/routes/panel/[[section]]/+page.server.ts` | La carga de Registros y la acción `batch` llamaban dos veces a `auth.getUser()` por petición mediante `requireStaff` y `checkStaff`. | `requireStaff` devuelve el rol y el cliente de la misma petición. Con Auth y RPC simulados se midieron dos llamadas antes y una después en cada caso, para los cuatro roles. Sin rol se mantuvo la redirección 303. No se midió latencia alojada. |

La matriz de `tests/panel.test.mjs` cubre las operaciones comunes, las administrativas de Tecnología y Secretaría General y las financieras de Finanzas y Consultorías. SQL comprueba permisos por rol y denegación al suspender la cuenta. La prueba HTTP comprueba que Finanzas encuentra los folios en `registros` y `delegaciones`, descarga el archivo sintético y que el cliente anónimo no puede obtener la ruta ni firmar el archivo.

En la demo local a 375 × 810, los cuatro roles mostraron 31 expedientes sintéticos. La búsqueda por folio redujo la lista a una fila. Enter abrió el detalle y Escape devolvió el foco al folio. La demo comprueba la interacción visual. La autorización se comprobó por separado con SQL y HTTP.

## Frontend

| Prioridad y ubicación | Evidencia e impacto | Cambio y comprobación |
| --- | --- | --- |
| Alta · `src/routes/registro/+page.svelte` | Ante HTTP 503 la tarjeta indicaba «Próximamente», igual que ante un cierre real. | Ahora distingue carga, apertura, cierre y fallo. En Edge a 375 × 810 hubo dos GET iniciales y solo un GET adicional al reintentar con Enter. Se mantuvo el foco en la tarjeta y apareció el enlace al recuperarse. |
| Media · formularios en `src/routes/registro/` | Delegaciones podía enviar archivos superiores al límite anunciado y faculty ya comprobaba el tamaño. | Ambos usan `src/lib/registration/receipt.ts`. Se probaron 0, 1, 10 000 000 y 10 000 001 bytes. El exceso se bloqueó antes del POST y se pudo corregir. El servidor sigue validando el contenido. |
| Baja · archivos históricos y paquetes | Los ocho archivos `page.old.*` no eran entradas de SvelteKit. Las búsquedas en ambos árboles, configuración, scripts y workflows no encontraron consumidores activos ni carga dinámica. | Se retiraron las copias, el componente de faculty anterior, sus acciones, estilos, utilidades de cookies y estado, el cliente de Apps Script y su validador, el catálogo JSON antiguo y las reglas de pago sin uso. Se conservaron edición, edades y contactos usados por el sitio. |

El único uso de `country-flag-emoji-polyfill` y los usos de `intl-tel-input` pertenecían al flujo retirado. Se actualizaron el manifiesto y el lockfile, se retiró la excepción de marcos de Apps Script y se verificó una instalación limpia con Node 24 en Linux. Las versiones históricas siguen en Git.

Con servicios simulados y datos ficticios, los cuatro recorridos móviles terminaron mostrando folio. Individual consultó tres veces el estado y envió una solicitud. Codelegación oficial consultó el estado tres veces, validó dos códigos por `POST /code` y envió una solicitud. Cada recorrido de faculty hizo un `GET /status` y un `POST /submit`. Se conservaron las consultas de actualización de condiciones. Con ambas convocatorias cerradas, las tarjetas quedaron sin enlaces y las dos rutas directas no mostraron formularios ni generaron POST.

## Reproducción y límites

- Ejecutar `npm ci`, `npm run check` y `npm run build` por repositorio. En ambos pasaron check y build antes y después, sin diagnósticos de Svelte. El README del frontend describe la prueba de reintento.
- En Register, ejecutar `npm run panel:test` (17), `npm run catalog:test-sync` (6), `npm run catalog:test-read` (3) y las pruebas de validación de delegaciones y faculty y de correo indicadas en `.github/workflows/ci.yml` (10 adicionales). Pasaron antes y después. `npm run build:panel` falló en Windows por EPERM al crear symlinks y pasó en contenedores Linux con Node 24, incluido el código local final.
- Seguir `verify` en una base desechable. Pasaron migraciones, importación en simulación y aplicación, catálogo, sincronización, ambos registros, panel, correo, asignaciones y emergencias. Se usaron identificadores y puertos aislados, con las ocho suites por psql. `npm run db:test:http` pasó en otro stack desechable. No se ejecutó GitHub Actions remoto.
- **Pendiente prioritario antes de abrir**. En el frontend, `src/routes/privacidad/+page.svelte` menciona Apps Script, Sheets y Drive y describe como opcional la información médica. El flujo revisado usa funciones y almacenamiento de Supabase y pide una respuesta en esos campos, admitiendo «NA». Confirmar con la organización el tratamiento efectivo, el aviso vigente y la URL y versión que entrega cada API. No se cambió el texto institucional ni se migraron consentimientos.
- Las pruebas de navegador usaron servicios simulados y catálogo vacío. La prueba HTTP usó catálogo sintético y las funciones locales. Queda pendiente el recorrido continuo en navegador con catálogo poblado, códigos válidos y sesión real del panel alojado. El ensayo alojado requiere autorización aparte. No se verificaron servicios externos de publicación ni envíos reales de correo.
