---
name: smmun-register-verification
description: Verifica cambios de SMMUN Register por flujo y entorno. Usa esta skill al cambiar el panel, la recepción, los comprobantes, el catálogo, las migraciones o la configuración de promoción del registro.
---

# Verificar SMMUN Register

Lee `AGENTS.md` y el alcance por entorno de `docs/operations.md` desde la raíz del repositorio. Confirma qué rama y destino estás verificando.

| Cambio | Comprobaciones |
| --- | --- |
| Panel SvelteKit | `npm run check`, `npm run panel:test` y las compilaciones del destino afectado. Usa `npm run build` para Pages y `npm run build:panel` para Vercel. Para el panel, comprueba los estados de carga y error, foco, teclado y móvil del flujo modificado. |
| Catálogo | `npm run catalog:test-sync`, `npm run catalog:test-read` y las pruebas SQL indicadas en `verify`. Al cambiar la importación, comprueba reimportación, ausencias y preservación de `disponible`. |
| Recepción y comprobantes | Ejecuta las pruebas de validación de la función modificada y `npm run db:test:http`. Este último comando usa un stack desechable separado para comprobar recepción, reintento y descarga autorizada. |
| Migraciones, pagos o asignaciones | Ejecuta las pruebas SQL pertinentes de `.github/workflows/ci.yml`. Usa datos sintéticos para verificar permisos, transacciones y reservas. |

Si Windows impide crear los enlaces simbólicos del adaptador de Vercel, consulta el resultado de `build:panel` en el job `verify` del commit revisado. Distingue esa evidencia de las pruebas ejecutadas localmente.

`scripts/verify_staging.mjs` cambia datos y la apertura de la edición sintética. Úsalo solo al ensayar el entorno alojado con autorización y credenciales de prueba. Consulta `docs/operations.md` para sus requisitos y efectos.
