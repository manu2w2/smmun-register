# Instrucciones para smmun-register

Este repositorio contiene el backend de registro y el panel interno del Modelo de Naciones Unidas del Sureste Mexicano (SMMUN). Los formularios públicos viven en `smmun-frontend`. Antes de modificar un flujo, consulta el [README](README.md), las [reglas de negocio](docs/business-rules.md) y el [alcance por entorno](docs/operations.md#alcance-por-entorno).

## Alcance y decisiones

- La hoja maestra del catálogo tiene cuatro columnas: comité, nombre de la representación, tipo de representación y admite codelegación. PostgreSQL agrega y administra `disponible`. Cada fila nueva empieza en `true`.
- Mantén separados el catálogo, las solicitudes de registro y las asignaciones. Conserva los controles de acceso de Finanzas y la separación entre datos sintéticos y operativos. Documenta las decisiones nuevas y su motivo en [Arquitectura](docs/architecture.md).
- Distingue las reglas de la edición nueva de las observadas en el registro heredado. No reutilices tarifas, comités, reglas de ValladolidMUN ni textos de aceptación como si estuvieran aprobados para SMMUN.
- Conserva la semántica de la confirmación. Una solicitud recibida puede seguir pendiente de pago, procesamiento o asignación.
- Reutiliza convenciones y componentes cuando encajen. Conserva la identidad visual de SMMUN y comprueba navegación con teclado, mensajes de error, foco y comportamiento móvil cuando cambies formularios.

## Datos y entornos

- Versiona el esquema, permisos y cambios de configuración reproducibles. Verifica las instrucciones contra la versión elegida de la CLI.
- Usa datos sintéticos en desarrollo y CI. Mantén secretos, comprobantes, exportaciones y datos personales fuera de Git y de los logs.
- Mantén privado el acceso a solicitudes, asignaciones, archivos y operaciones internas. Aplica permisos mínimos y RLS donde corresponda. La ingesta pública se valida en servidor.
- No cambies producción ni ejecutes operaciones destructivas sin autorización. Verifica el proyecto de destino antes de cualquier operación remota.
- Comprueba la documentación oficial vigente al elegir una API o herramienta de Supabase o PostgreSQL.

## Identidad visual: SMMUN 2027 — Our Spark

- Antes de cualquier tarea visual o de frontend, lee [BRAND_GUIDELINES.md](docs/brand/BRAND_GUIDELINES.md) y consulta [Identidad Grafica Our Spark.pdf](docs/brand/Identidad%20Grafica%20Our%20Spark.pdf) como referencia visual autoritativa. El PDF prevalece sobre los valores de implementación propuestos. Usa [assets.json](docs/brand/assets.json) para localizar los recursos extraídos.
- Reutiliza `src/styles/tokens.css`, `src/styles/typography.css` y los componentes existentes cuando encajen; adapta su integración a la arquitectura del proyecto sin duplicar sistemas ni sobrescribir estilos globales a ciegas.
- Conserva los seis colores oficiales y las familias Raleway, Caveat y Binate Display. No introduzcas variantes de marca sin aprobación. Usa los logos originales de `static/brand/logos/`; nunca los redibujes ni recolorees.
- Las páginas públicas pueden ser inmersivas; registro, asignaciones y Finanzas deben priorizar la usabilidad y la accesibilidad. Conserva funcionalidad, permisos, datos y lógica de negocio al cambiar la apariencia.
- Usa blanco #FFFFFF como fondo principal de acceso, activación, recuperación de cuenta y áreas de trabajo del panel. Reutiliza los tokens claros de la guía de identidad.
- Antes de implementar, inspecciona el stack e integra los cambios de forma incremental. Verifica diseño responsivo, teclado, foco, contraste, estados de error, carga y vacío, y movimiento reducido. Informa desviaciones o recursos faltantes.

## Verificación y comunicación

- Responde y documenta en español. Mantén los identificadores técnicos y nombres de código en inglés cuando corresponda.
- Inspecciona el estado y las instrucciones locales antes de editar. Conserva el trabajo existente y evita agregar dependencias sin una necesidad concreta.
- Revisa las diferencias y ejecuta las verificaciones pertinentes. Para cambios de datos, cubre las restricciones o riesgos afectados, como reimportación, disponibilidad, concurrencia y permisos. Informa el resultado y sus límites.
- Usa [`smmun-register-verification`](.agents/skills/smmun-register-verification/SKILL.md) para elegir las comprobaciones por flujo y entorno.
- Integra el trabajo en `dev`. Promueve a `stage` desde `dev` y a `main` desde `stage` con pull requests y el check `verify` en verde. Usa commits específicos por cambio.
- Actualiza el README cuando cambien los requisitos locales o los comandos que realmente funcionan.
