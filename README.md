# SMMUN Register · Our Spark

Backend de registro y panel interno del Modelo de Naciones Unidas del Sureste Mexicano. Usa PostgreSQL y Supabase para el catálogo, las inscripciones y los comprobantes. El panel de control se construye con SvelteKit y se aloja en Vercel.

| Componente | Función |
| --- | --- |
| Catálogo | Sincroniza desde Google Sheets el comité, la representación, su tipo y la compatibilidad con codelegaciones. PostgreSQL administra la disponibilidad y conserva los identificadores al reimportar. |
| Registro de delegaciones | Guarda solicitudes individuales y codelegaciones, con folio, preferencias y comprobante o código oficial según el caso. |
| Registro de faculty | Guarda el alta y las ampliaciones de delegaciones oficiales y sus pagos colectivos. |
| Panel interno | Consulta expedientes, revisa pagos y comprobantes privados, emite códigos, gestiona asignaciones, lista de espera, recepción, usuarios y auditoría según los permisos de la sesión. |

## Staging alojado

| Punto de acceso | Uso |
| --- | --- |
| [Panel Our Spark](https://smmun-register-git-stage-velocity-buck.vercel.app/panel/) | Preview autenticado de Vercel. El inicio de sesión del panel usa Supabase Auth. |
| [Delegaciones](https://manu2w2.github.io/smmun-frontend/registro/delegaciones/) | Registro público sintético para participantes. |
| [Faculty](https://manu2w2.github.io/smmun-frontend/registro/faculty/) | Alta y ampliación de delegaciones oficiales de prueba. |

Los formularios y el panel de prueba apuntan a `smmun-staging`, edición `staging-2027`. Usa datos y comprobantes ficticios. El ensayo automatiza la sincronización de Sheets, los lotes de asignación y la limpieza de comprobantes huérfanos. Los correos automáticos están desactivados. [Operación del ensayo](docs/operations.md#ensayo-integral-de-staging).

## Desarrollo local

Usa Node.js **24.18.0** y npm **11.16.0**. El lockfile fija SvelteKit **3.3.1** y Supabase CLI **3.2.0**.

```bash
npm ci
npm run dev
```

Vite escucha en `localhost:5173`. Abre el [panel local](http://localhost:5173/panel/) para recorrer la demo con datos ficticios y selector de rol. Para probar el panel autenticado en local, define `PANEL_SUPABASE_URL` y `PANEL_SUPABASE_PUBLISHABLE_KEY` con los valores de staging y ejecuta `npm run dev -- --mode hosted`. [Configuración del panel](docs/operations.md#operar-el-panel-oficial).

Para la consulta de catálogo con inicio de sesión separado en desarrollo, copia `.env.example` a `.env.development.local` y completa `VITE_CATALOG_SUPABASE_PUBLISHABLE_KEY` con la clave publicable de staging. Mantén las credenciales de PostgreSQL, Google y cuentas de prueba fuera de Git.

### Base de datos y catálogo local

Inicia Docker y comprueba que Python 3 esté disponible como `python` para la importación por CSV.

```bash
npm run db:start
npm run db:check
npm run db:migrate
npm run catalog:import -- --edition prueba --csv fixtures/catalogo.csv
npm run catalog:import -- --edition prueba --csv fixtures/catalogo.csv --apply
```

El primer comando de importación muestra altas, cambios y ausencias. La importación con `--apply` escribe los cambios y conserva `disponible` en las filas existentes. Supabase expone la API local en el puerto `54321` y Studio en el `54323`. Usa `npm run db:status` para consultar el estado y `npm run db:stop` para detener el stack.

Para consultar el catálogo local en el navegador, ejecuta `npm run build` y luego `npm run catalog:panel`. Abre [la consulta local](http://127.0.0.1:8765/catalogo/). En Windows, si falla la descarga del runtime de funciones, el arranque reducido `npm run db:start -- --exclude edge-runtime,vector,logflare` sirve para PostgreSQL y el catálogo. El arranque completo permite probar Edge Functions. [Importación y sincronización](docs/catalog-sync.md).

## Verificación y publicación

```bash
npm run check
npm run panel:test
npm run build
npm run build:panel
```

`npm run build` genera la portada estática. Para revisarla en el navegador, usa `npm run preview`. `npm run build:panel` compila el panel para Vercel. GitHub Actions ejecuta el check `verify`, que también levanta Supabase local y prueba migraciones, catálogo, inscripciones y lotes con datos sintéticos.

Integra los cambios en `dev` y promueve por pull request de `dev` a `stage` y de `stage` a `main`, con `verify` en verde. La portada estática se publica desde `dev`. [GitHub Pages de SMMUN Register](https://manu2w2.github.io/smmun-register/). Los formularios de prueba se publican desde `stage` del repositorio del frontend. [Flujo de promoción](docs/operations.md#promover-cambios).

## Documentación y repositorios

- [Reglas de negocio](docs/business-rules.md) y [arquitectura](docs/architecture.md).
- [Registro de delegaciones](docs/delegation-registration.md), [registro de faculty](docs/faculty-registration.md) y [operación del panel](docs/operations.md).
- [Modelo de datos](docs/data-model.md), [contrato de lectura del catálogo](docs/catalog-read-api.md), [contrato preliminar de API](docs/api-contract.md) y [plan de migración](docs/migration-plan.md).
- [Identidad visual Our Spark](docs/brand/BRAND_GUIDELINES.md), [kit de marca](docs/brand/KIT_README.md) y [reglas del repositorio](AGENTS.md).
- [Frontend de staging](https://github.com/manu2w2/smmun-frontend), [repositorio del sitio institucional](https://github.com/brunoanc/smmun-frontend) e [infraestructura heredada](https://github.com/brunoanc/smmun-gcp). [Contexto del sistema anterior](docs/legacy-system.md).
