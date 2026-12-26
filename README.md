<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="static/brand/logos/primary.png">
    <img src="static/brand/logos/purple.png" alt="Logo de SMMUN" width="84">
  </picture>
  <h1>SMMUN Register · Our Spark</h1>
  <p>Backend de registro y panel interno del Modelo de Naciones Unidas del Sureste Mexicano.</p>
  <p><strong>SvelteKit</strong> · <strong>PostgreSQL</strong> · <strong>Supabase</strong></p>
  <p>
    <a href="#staging-alojado">Staging</a> ·
    <a href="#arquitectura">Arquitectura</a> ·
    <a href="#flujos-de-operación">Flujos</a> ·
    <a href="#desarrollo-local">Desarrollo local</a>
  </p>
</div>

## Staging alojado

| Acceso | Para qué sirve |
| --- | --- |
| [Panel Our Spark](https://smmun-register-git-stage-velocity-buck.vercel.app/panel/) | Consultar expedientes, revisar pagos, gestionar asignaciones y administrar la edición según los permisos de la sesión. |
| [Registro de delegaciones](https://manu2w2.github.io/smmun-frontend/registro/delegaciones/) | Enviar una inscripción individual o en codelegación, con sus preferencias. |
| [Registro de faculty](https://manu2w2.github.io/smmun-frontend/registro/faculty/) | Dar de alta una delegación oficial o agregar integrantes mediante su folio. |

> [!NOTE]
> El ensayo usa el proyecto aislado `smmun-staging` y la edición `staging-2027`. Usa datos y comprobantes ficticios. Los correos automáticos están desactivados. [Operación del ensayo](docs/operations.md#ensayo-integral-de-staging)

## Arquitectura

![Arquitectura de SMMUN Register. Los formularios, el panel autenticado y Google Sheets llegan a Supabase por sus respectivos servicios.](assets/arquitectura.svg)

El frontend de GitHub Pages consulta el estado de apertura y envía solicitudes a las Edge Functions. El panel en Vercel usa Supabase Auth y autoriza sus operaciones en servidor. PostgreSQL conserva el catálogo, los expedientes, los pagos y las asignaciones. Storage privado guarda los comprobantes y el personal autorizado obtiene un enlace temporal para descargarlos.

### Mapa del repositorio

| Directorio | Qué encontrarás |
| --- | --- |
| [`src/routes/`](src/routes/) | Rutas del panel, inicio de sesión y API de catálogo para la sesión del panel. |
| [`src/lib/panel/`](src/lib/panel/) · [`src/lib/server/`](src/lib/server/) | Componentes de Our Spark, tablas, acceso y operaciones del servidor. |
| [`supabase/functions/`](supabase/functions/) | Recepción de delegaciones y faculty, lectura y sincronización del catálogo, gestión de usuarios de prueba y trabajador de comprobantes. |
| [`supabase/migrations/`](supabase/migrations/) | Esquemas y permisos de PostgreSQL, RPC y transacciones de recepción, pagos y asignaciones. |
| [`supabase/operations/`](supabase/operations/) | Scripts para programar y pausar trabajos de staging. |
| [`supabase/tests/`](supabase/tests/) · [`tests/`](tests/) | Verificaciones de base de datos y del panel con datos sintéticos. |
| [`scripts/`](scripts/) · [`fixtures/`](fixtures/) | Importación por CSV, consulta local del catálogo y prueba integral alojada. |

### Datos principales

| Área | Tablas y recursos |
| --- | --- |
| Representaciones | `catalog.representations` guarda la identidad, el comité, el tipo, la compatibilidad con codelegación y la disponibilidad. |
| Delegaciones | `delegation.submissions` conserva solicitudes y preferencias. `delegation.placements` guarda reservas y asignaciones. |
| Faculty | `faculty.groups` identifica las delegaciones oficiales. `faculty.requests` conserva cada alta o ampliación, su lista y su pago. |
| Acceso y seguimiento | Supabase Auth identifica al personal. Los códigos oficiales, la auditoría y el bucket privado tienen controles de acceso propios. |

[Arquitectura y decisiones](docs/architecture.md) · [Modelo de datos](docs/data-model.md) · [Lectura del catálogo](docs/catalog-read-api.md) · [API de delegaciones](docs/delegation-registration.md#contrato-e-integración) · [API de faculty](docs/faculty-registration.md#contrato-de-recepción)

## Flujos de operación

### Delegaciones y asignación

![Flujo de delegaciones. El servidor valida la solicitud, guarda folio y preferencias, y deriva los casos al lote o al seguimiento.](assets/flujo-delegaciones.svg)

El folio acredita la recepción. Un reintento idéntico con la misma clave de idempotencia recupera el resultado original. En staging, el lote automático se activa con diez inscripciones nuevas elegibles y el panel permite ejecutarlo manualmente con menos. El pago acreditado y las preferencias son requisitos para entrar al lote automático. Una propuesta reserva la representación hasta que el personal autorizado la confirme o la corrija. [Contrato de delegaciones](docs/delegation-registration.md) · [Operación del ensayo](docs/operations.md#ensayo-integral-de-staging)

### Faculty y pagos colectivos

![Flujo de faculty. Un alta y una ampliación convergen en la validación, la revisión del pago y la emisión de códigos.](assets/flujo-faculty.svg)

El mínimo del alta es configurable y empieza en cuatro integrantes. La ampliación reutiliza el folio de la delegación oficial y registra su propio pago. Cuando Finanzas acredita una operación, puede entregar los códigos de los integrantes cubiertos en ese pago. Cada integrante usa su código al registrarse en el formulario de delegaciones. [Contrato de faculty](docs/faculty-registration.md)

### Catálogo y disponibilidad

![Flujo del catálogo. La sincronización valida la hoja, compara las filas y aplica los cambios permitidos o solicita revisión.](assets/flujo-catalogo.svg)

La hoja maestra mantiene cuatro columnas. PostgreSQL asigna el UUID y gestiona `disponible`. En modo de aplicación, las altas comienzan disponibles y una reimportación conserva el UUID y la disponibilidad. Las ausencias bloquean la escritura automática para que el equipo revise posibles renombres. En staging, el catálogo se consulta cada 20 minutos. [Importación y sincronización](docs/catalog-sync.md) · [Contrato de lectura](docs/catalog-read-api.md)

## Desarrollo local

Usa Node.js **24.18.0** y npm **11.16.0**. El lockfile fija SvelteKit **3.3.1** y Supabase CLI **3.2.0**.

```bash
npm ci
npm run dev
```

Abre el [panel local](http://localhost:5173/panel/) para recorrer la demo con datos ficticios y selector de rol. Para probar el panel autenticado, copia las variables `PANEL_SUPABASE_URL` y `PANEL_SUPABASE_PUBLISHABLE_KEY` de [`.env.example`](.env.example) a `.env.local`, complétalas para `smmun-staging` y ejecuta `npm run dev -- --mode hosted`. [Alcance por entorno](docs/operations.md#alcance-por-entorno)

<details>
<summary>Base de datos y catálogo local</summary>

Inicia Docker y comprueba que Python 3 esté disponible como `python` para importar CSV.

```bash
npm run db:start
npm run db:check
npm run db:migrate
npm run catalog:import -- --edition prueba --csv fixtures/catalogo.csv
npm run catalog:import -- --edition prueba --csv fixtures/catalogo.csv --apply
```

La primera importación muestra altas, cambios y ausencias. Con `--apply` guarda las modificaciones. La API local usa el puerto `54321` y Studio el `54323`. Usa `npm run db:status` para revisar el stack y `npm run db:stop` para detenerlo.

Ejecuta `npm run build` y `npm run catalog:panel` para abrir la consulta en [localhost:8765/catalogo/](http://127.0.0.1:8765/catalogo/). En Windows, si falla la descarga de Edge Runtime, el arranque reducido `npm run db:start -- --exclude edge-runtime,vector,logflare` sirve para PostgreSQL y el catálogo. Usa el arranque completo para probar las funciones.

Para la consulta con inicio de sesión separado, copia `.env.example` a `.env.development.local` y completa `VITE_CATALOG_SUPABASE_PUBLISHABLE_KEY` con la clave publicable de staging. Guarda las credenciales de PostgreSQL, Google y cuentas de prueba fuera de Git.

</details>

## Verificación y publicación

```bash
npm run check
npm run panel:test
npm run build
npm run build:panel
```

`npm run build` genera la portada estática y `npm run preview` permite revisarla localmente. `npm run build:panel` compila el panel para Vercel y requiere permisos para crear enlaces simbólicos. Si Windows devuelve `EPERM`, usa Linux o el check `verify` de GitHub Actions para verificar esa compilación.

Con Docker activo, ejecuta `npm run db:test:http` para verificar inscripción individual, codelegación, alta y ampliación de faculty. La prueba comprueba que los reintentos recuperan el folio, que Finanzas ve los expedientes y que el comprobante permanece privado. También verifica que las altas manuales requieren autenticación. Usa datos sintéticos, crea un stack desechable en los puertos `55320`–`55322` y lo retira al terminar. El job `verify` ejecuta este recorrido y las pruebas SQL de migraciones, catálogo, registros, permisos, correos, asignaciones y emergencias.

Integra el trabajo en `dev` y promueve mediante pull requests de `dev` a `stage` y de `stage` a `main`, con `verify` en verde. Este repositorio publica la [portada estática](https://manu2w2.github.io/smmun-register/) desde `dev`. El frontend publica los formularios de prueba desde su propia rama `stage`. [Flujo de promoción](docs/operations.md#promover-cambios)

## Referencias

[Reglas de negocio](docs/business-rules.md) · [Identidad visual](docs/brand/BRAND_GUIDELINES.md) · [Operación y verificación](docs/operations.md)

[Frontend de staging](https://github.com/manu2w2/smmun-frontend) · [Repositorio institucional](https://github.com/brunoanc/smmun-frontend) · [Sistema anterior](docs/legacy-system.md) · [Infraestructura heredada](https://github.com/brunoanc/smmun-gcp) · [Plan de migración](docs/migration-plan.md)
