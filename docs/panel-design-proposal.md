# Diseño del panel de Finanzas de SMMUN 2027

El equipo de Finanzas debe poder identificar a quién corresponde un pago, comprobar el importe y continuar con el siguiente expediente sin perder su lugar. La propuesta prioriza el uso en laptop y abarca los problemas de navegación, claridad y comodidad detectados en el [ensayo de staging](https://smmun-register-git-stage-velocity-buck.vercel.app/panel/).

Finanzas conservará la bandeja al ampliar una ficha y elegirá cuándo pasar al siguiente pago. Asignaciones integrará «Sin plaza» y mostrará primero las preferencias declaradas. El alta manual guiará al operador en cuatro pasos. Las medidas, los textos de ejemplo y las metas de filas visibles quedan sujetos a validación.

**Primera entrega en staging.** El [plan de implementación por etapas](#plan-de-implementación-por-etapas) reúne el Resumen, la navegación y las bandejas en una misma versión. El equipo podrá localizar un pendiente, abrir la lista filtrada y encontrar el expediente desde una laptop. La ficha lateral y los cambios en la revisión de pagos llegan después.

## Alcance

- En el Resumen, mostrar «Pendientes operativos» después de Personas y Recepción, antes de «Ocupación por comité». Conservar el resto de la distribución.
- Mostrar en «Registros sin plaza» el total de expedientes activos sin representación y, debajo, cuántos son nuevos elegibles para el próximo lote.
- Organizar la navegación y los filtros para que se reconozca la siguiente acción.
- Aprovechar mejor el espacio en las tablas y mantener legibles los nombres, importes y estados.
- Conectar el pago, su comprobante y el expediente con un regreso claro a la bandeja.
- Distinguir pagos pendientes, elegibilidad para asignación y registros evaluados que siguen sin plaza.
- Simplificar la selección de representaciones y el alta manual.
- Cuidar el uso con teclado, la adaptación a pantallas pequeñas y los mensajes de error y de ausencia de datos según la [identidad Our Spark](./brand/BRAND_GUIDELINES.md).

## Maqueta interactiva

[Explorar el panel con datos ficticios](./panel-design-preview.html). En Finanzas, alternar entre «Ver bandeja completa», «Revisar» y «Ampliar ficha». La muestra permite simular una aprobación y avanzar manualmente. Desde el menú también se pueden explorar la selección de preferencias y el alta guiada. Para evaluar el Resumen, usar la [comparación específica](./panel-summary-preview.html), que sustituye el boceto inicial de esa vista.

Se representan doce pagos ficticios y un subconjunto de secciones y campos. El comprobante es una ilustración. Las acciones son locales y no escriben en staging. Para comparar el diseño se omiten la gestión de cuentas y las operaciones reales. La versión guardada usa el logo del repositorio y puede mostrar controles de texto sin los iconos de la vista interactiva del chat.

## Espacio de trabajo en laptop

En la versión `cf95099` de staging había 29 pagos en revisión. En la bandeja filtrada, la primera fila comenzaba cerca de los 540 px de altura en las tres ventanas. Allí se puede recuperar espacio agrupando los controles y evitando repetir el nombre de la sección.

| Ventana en píxeles CSS | Filas completas observadas | Meta con ficha cerrada |
|---|---:|---:|
| 1280 × 640 | 1 | 6 |
| 1366 × 768 | 3 | 8 |
| 1440 × 900 | 5 | 10 |

**Distribución propuesta.** Reservar hasta 280 px para cabecera, título, pestañas, herramientas y encabezados de tabla. Con filas de 56 px, ocho pagos ocupan 448 px y dejan 40 px de margen en una ventana de 768 px. Esta estimación supone zoom del 100 % y nombres de una línea. Permitir más altura cuando el texto lo necesite.

**Medición de la maqueta.** En la vista «Todos», con la ficha cerrada, la primera fila empezaba a 258 px del borde superior del panel. Se midieron 6 filas completas en un área de 1281 × 640, 9 en 1366 × 768 y 11 en 1440 × 900. Se comprobó que la tabla se reorganiza a 390 px de ancho. Estos resultados corresponden a la muestra, con nombres de una línea. Queda por repetir la medición con datos representativos del ensayo cuando se implemente el diseño.

| Zona | Propuesta de diseño |
|---|---|
| Navegación | Mantener el menú índigo y destacar la sección activa con una barra lateral y texto en negrita. Agrupar operación, consulta y administración. |
| Cabecera | Mostrar edición, entorno de prueba, rol y salida en una línea. Usar un solo título por sección. |
| Bandeja | Buscar por nombre, institución o folio. Mostrar filtros activos y «Limpiar filtros» junto a la búsqueda. Dejar exportación como acción secundaria. |
| Tabla | Fijar los encabezados al desplazarse. Mostrar responsable o institución, concepto, importe esperado alineado a la derecha, estado y «Revisar». Reservar el folio completo para el detalle con opción de copiar. |
| Ficha abierta | Distribución acordada en laptop de 35 % para la bandeja y 65 % para el expediente. Reservar una columna para importe y estado, y permitir que los nombres largos ocupen varias líneas. |

**Identidad y legibilidad.** Aplicar la [guía Our Spark](./brand/BRAND_GUIDELINES.md) con fondo blanco, texto índigo, Raleway de 16 px para datos principales y 14 px para texto secundario. Reservar el amarillo para la acción principal. Combinar texto e indicadores visuales de estado. Dar a cancelaciones y reembolsos un espacio separado con sus consecuencias antes de confirmar.

**Orientación.** Mostrar el estado del pago, la vigencia de la inscripción y la asignación en campos separados. Ofrecer los filtros útiles para cada tarea. Distinguir una sección vacía («Aún no hay delegaciones oficiales registradas») de una búsqueda sin coincidencias («Prueba otro nombre o limpia los filtros»). Si una consulta falla, mostrar «Reintentar» y conservar la búsqueda.

## Navegación acordada

**Bandeja con detalle lateral expandible.** Al abrir un pago, la bandeja ocupa el 35 % y la ficha el 65 % del ancho útil después de descontar el menú, los márgenes y la separación entre columnas. Así se gana espacio para leer el comprobante y los formularios. Al ampliar la ficha y volver a la vista dividida, se mantiene el mismo pago seleccionado. Cerrar la ficha devuelve el espacio a la lista con su búsqueda, filtros, posición y foco.

En el ensayo, cerrar el expediente vinculado dejaba al usuario en Registros. Solo Atrás recuperaba la búsqueda de Finanzas. Se propone que la ficha vinculada muestre «Volver al pago» y que tanto Atrás como cerrar el detalle relacionado recuperen el mismo pago. Guardar en memoria el origen, búsqueda, filtros, posición y foco. Mantener sincronizado el folio con la ficha abierta y excluir nombres y búsquedas personales de la URL. Si el enlace se abre directamente, volver a la bandeja de esa sección.

En la [maqueta de la vista dividida](./panel-design-preview.html), seleccionar el tercer pago para comprobar cómo se acomoda un nombre largo. La ficha conserva el responsable y el importe esperado junto al documento. En pantallas estrechas la ficha ocupa todo el ancho y «Ver bandeja completa» recupera la lista.

**Prueba del reparto 35/65.** En el área de 1366 × 768, la bandeja midió 373 px y el expediente 693 px, con 16 px de separación. Cupieron ocho pagos completos, incluido un nombre de dos líneas. Ampliar y reducir mantuvo la selección. En 1281 × 640 se vieron seis pagos y la barra de acciones terminó a 622 px del borde superior tras compactar la cabecera. En 390 px la ficha pasó a ocupar todo el ancho útil. Estas mediciones se hicieron con el comprobante ilustrativo y deben repetirse con documentos de distintos tamaños.

### Revisión de pagos

**El avance siempre es manual.** Al guardar, la ficha conserva el nombre, el importe y el resultado de la operación. Solo una acción del operador abre otro pago. La lista puede actualizarse sin sustituir el contenido de la ficha.

| Caso | Qué muestra la ficha | Qué ocurre en «En revisión» |
|---|---|---|
| Aprobación | «Pago aprobado» junto al nombre y el importe. | El pago sale de la lista y el contador se actualiza. |
| Corrección | «Corrección registrada. El pago sigue en revisión». | La fila permanece en la lista. |
| Error | El mensaje y los datos introducidos para resolverlo. | La selección se conserva. |

Se propone que «Siguiente pago» use el orden filtrado previo a la operación y salte los folios que ya salieron de la lista. Al final del recorrido se ofrecería «Volver a la bandeja». Llegar al final no implica que todos los pagos estén aprobados.

### Condiciones de revisión

- **Identificación.** El [origen de datos de Finanzas](../supabase/migrations/20261130144336_staging_panel_presentation.sql) devuelve el importe esperado. El equipo debe cotejarlo con el comprobante. Para los colectivos, hace falta resolver la institución por el folio de la delegación y distinguirlo del folio del pago.
- **Comprobante.** El [servidor del panel](../src/routes/panel/%5B%5Bsection%5D%5D/+page.server.ts) genera una descarga privada que caduca en 60 segundos. La vista integrada requiere acceso autorizado, opción de reintentar y descarga alternativa. Al cambiar de pago, debe desaparecer el documento anterior de inmediato.
- **Pagos colectivos.** Los [códigos de pagos colectivos](../supabase/migrations/20261130053413_staging_collective_controls.sql) solo se devuelven en la primera aprobación. Se propone conservarlos en la ficha hasta que el operador confirme que los guardó.

### Asignaciones

**La lista de espera se integra en Asignaciones.** «Sin plaza» será una pestaña de esta sección. Se retira la entrada independiente del menú lateral. Desde el resumen, el enlace a los registros sin plaza abrirá directamente la pestaña.

Propuesta de distribución con los conteos observados en el ensayo.

```text
Asignaciones
 Elegibles 1   Propuestas 0   Confirmadas 0   [Sin plaza 30]

 30 expedientes activos sin representación
 Pago en revisión 29   ·   Elegible para el próximo lote 1

 Buscar por nombre o folio     Modalidad ▾    Pertenencia ▾
 Responsable     Recepción     Pago           Siguiente acción
```

«Sin plaza» reúne los registros activos sin representación y puede incluir expedientes de «Elegibles». Es una vista de consulta y seguimiento. Sumar las pestañas contaría algunos casos dos veces. El [lote de asignación](../supabase/migrations/20261130052227_staging_batches_and_receipts.sql) distingue expedientes pendientes de su primera evaluación y expedientes ya evaluados. El indicador de espera al inscribirse no demuestra que hoy falte cupo.

Para conservar el flujo actual se propone mantener el orden de recepción, los filtros de modalidad y pertenencia y la acción «Registrar seguimiento». La nota deja constancia de la gestión sin reservar una plaza ni enviar un correo. Los enlaces existentes a `/panel/espera/` deben abrir la misma pestaña con Asignaciones resaltada, conservar el folio y permitir el seguimiento aunque falle la consulta del lote.

### Selección de representación

**Preferencias primero y buscador alternativo.** La ficha muestra los comités y las representaciones en el orden declarado. «Buscar otra representación» permite explorar el catálogo por nombre o comité desde la misma ficha. Así, quien revisa una preferencia evita recorrer las 173 opciones observadas en staging.

Ejemplo ilustrativo para una codelegación.

```text
Preferencias declaradas                       2 personas
1. CSNU
   ○ Francia                      Libre en el catálogo
     Japón                        Reservada
     México                       Solo individual

   [Buscar otra representación]
```

- Si faltan preferencias o ninguna resulta compatible, explicar la situación y mostrar el buscador directamente. Conservar el motivo obligatorio para una opción fuera de preferencias o para cambiar una asignación confirmada.
- Para orientar la selección se propone cruzar las opciones del [selector actual](../src/lib/panel/staging-presentation.ts) con la [consulta de catálogo](../supabase/migrations/20261130144336_staging_panel_presentation.sql) por identificador. Distinguir una opción reservada, una no disponible y una incompatible con parejas. Si falla la consulta, mostrar «Disponibilidad sin verificar» y ofrecer «Reintentar».
- Una representación libre puede pertenecer a un comité sin cupo suficiente. El [servidor](../supabase/migrations/20261130051229_staging_panel_operations.sql) comprueba cupo, disponibilidad y modalidad al reservar. Ante un conflicto, mantener abierta la ficha, conservar el motivo escrito y actualizar las alternativas antes de volver a intentar.

## Alta manual acordada

En una ventana de 1280 × 640, el formulario individual ocupaba 2227 px dentro de un diálogo de 543 px de alto. El [formulario de alta](../src/lib/panel/StagingManualEntry.svelte) solicita 13 datos comunes por participante. En una codelegación se repite ese bloque.

**Formulario guiado por pasos.** Abrir el alta en la vista ampliada. «Continuar» valida el paso actual. Se puede volver directamente a un paso completado y corregirlo. Guardar la inscripción solo tras revisar y confirmar el último paso.

Ejemplo de distribución para una codelegación en laptop.

```text
Registros / Alta manual                                 Cerrar
1 Modalidad ✓    2 Participantes    3 Preferencias y pago    4 Revisión

Paso 2 de 4 · Participantes
[Participante 1]   Participante 2

Nombres                        Apellidos
[                            ] [                              ]
Fecha de nacimiento            Nivel educativo
[                            ] [                            ▾ ]
Correo electrónico             Teléfono
[                            ] [                              ]
…
Anterior                                            Continuar →
```

| Sección | Contenido |
|---|---|
| Modalidad | Individual o codelegación y pertenencia a una delegación oficial. |
| Participantes | Datos agrupados por persona, contacto de emergencia, necesidades y responsable del expediente. |
| Preferencias y pago | Preferencias en orden, códigos oficiales o comprobante según corresponda. Aviso cuando la solicitud entrará en espera. |
| Revisión | Resumen con enlaces para corregir, consentimientos y acción final de registro. |

- **Navegación.** Mantener «Anterior» y «Continuar» visibles y accesibles con teclado. En codelegaciones, indicar en qué participante hay campos pendientes. Validar a ambos antes de avanzar. Mostrar «Guardar registro» en el último paso.
- **Conservación.** Mantener un único formulario con los campos, el archivo y el identificador de solicitud en memoria. Avisar antes de salir con cambios. Volver de un paso a otro conserva los datos dentro del alta abierta. No se contempla persistir información personal tras cerrar o recargar.
- **Cambio de modalidad.** Advertir antes de reiniciar preferencias y responsable, conservando los datos personales. Si cambia un comité, reiniciar solo las representaciones de ese comité.
- **Errores.** Abrir el paso afectado, explicar la corrección junto al campo y enfocar el primer error. Mantener la información ante un error de envío e impedir envíos simultáneos.

Declarar una preferencia durante el alta es distinto de reservar una plaza. Mantener las opciones que admite el [formulario de registro](../supabase/migrations/20261129023017_delegation_registration.sql), incluidas las reservadas que se puedan solicitar.

## Ajuste puntual del Resumen

**Pendientes antes de ocupación.** Se eligió la primera vista de la maqueta. El orden de lectura y de navegación con teclado será Personas y Recepción → Pendientes operativos → Ocupación por comité → Próximo lote → Actividad reciente. Se mantienen el título, las tres tarjetas de pendientes, las barras por comité, los colores y los accesos.

[Comparar el Resumen acordado con el orden de staging](./panel-summary-preview.html). La primera vista incorpora el nuevo dato de elegibilidad. La segunda conserva el orden y las cifras originales. La maqueta reproduce el área de contenido del [Resumen actual](../src/lib/panel/Overview.svelte). Omite el menú general y los identificadores de actividad. Los enlaces muestran una vista previa local del destino.

En staging a 1366 × 768, el encabezado «Pendientes operativos» empezaba cerca del píxel 632. Adelantar este bloque facilita el acceso a los pagos en laptop. La contrapartida es que la ocupación por comité aparece más abajo.

En la primera comparación local, antes de añadir la línea de elegibilidad, el encabezado de pendientes pasó de 514 a 281 px desde el inicio de la vista con 1233 px de ancho. A 390 px de ancho, la propuesta se acomodó sin desbordamiento horizontal.

En la muestra, 29 de los 30 expedientes sin plaza tenían el pago en revisión y uno era elegible. La vista previa de «Registros sin plaza» aclara ese solapamiento. En el panel, el destino acordado sigue siendo Asignaciones → Sin plaza. Los totales de pagos y expedientes usan unidades distintas y no deben sumarse ni restarse para calcular elegibilidad.

**Total y elegibles para el próximo lote.** Mantener el 30 como cifra principal de «Registros sin plaza». Debajo, en texto secundario, mostrar «1 nuevo registro elegible para el próximo lote». Toda la tarjeta abre «Sin plaza» con el conjunto completo. El bloque «Próximo lote» conserva su acceso directo a los elegibles.

La [consulta del Resumen](../supabase/migrations/20261130144336_staging_panel_presentation.sql) cuenta en `waiting` los expedientes activos sin plaza y obtiene `pending` del [estado de Asignaciones](../supabase/migrations/20261130052227_staging_batches_and_receipts.sql). Este segundo grupo reúne los expedientes del primero con pago aprobado, preferencias y primera evaluación pendiente. Reutilizar la misma cifra en ambos bloques. Un expediente ya evaluado puede seguir sin plaza y volver a considerarse en un lote manual.

En la maqueta actualizada, el contenido de la tarjeta cupo sin recortes a 1233 y 390 px de ancho. Al pulsarla apareció la vista previa «Asignaciones · Sin plaza». La navegación real queda pendiente de validar en staging.

## Plan de implementación por etapas

**Las etapas 1 y 2 se validan juntas en staging.** Preparar y comprobar los cambios por separado en desarrollo para poder aislar fallos. Revisarlos juntos en la misma vista previa de la rama `stage`. Mantener en esta primera entrega los diálogos, las operaciones, los permisos y el acceso independiente a Lista de espera. La maqueta ilustra también funciones de las etapas 3 a 6.

**Antes del primer cambio.** Registrar la versión de `dev` y la de la vista previa de `stage`. Repetir el recorrido Resumen → Pagos en revisión → expediente → regreso en las tres ventanas del ensayo. Capturar el orden de lectura, las filas completas y si se recuperan búsqueda, filtros y foco. Usar el mismo conjunto sintético en cada comparación, con un nombre largo, un pago colectivo, una codelegación y casos sin plaza en distintos estados. Las cifras de `cf95099` son una referencia histórica.

### 1. Resumen

En [Overview.svelte](../src/lib/panel/Overview.svelte) y [panel.css](../src/lib/panel/panel.css), adelantar los pendientes en el orden de la página y añadir el dato de elegibilidad a «Registros sin plaza». Reutilizar `waiting` y `pending`. La [demo](../src/lib/panel/DemoSection.svelte) usa otra definición de espera. Mantener su etiqueta y evitar presentar esos conteos como equivalentes sin comprobar los datos.

**Prueba de salida.** Desde el Resumen, cotejar el total con los expedientes activos sin representación y los nuevos elegibles con «Próximo lote». Probar 0, 1 y varios, también con un expediente ya evaluado. Abrir las tres tarjetas con teclado y comprobar las bandejas de destino. Mantener el enlace actual a `/panel/espera/` hasta la etapa 4.

### 2. Navegación y bandejas

**Navegación común.** Compactar la [cabecera y el menú](../src/routes/panel/%5B%5Bsection%5D%5D/+page.svelte). Dar prioridad al título y la sección activa. Asociar los grupos e iconos con cada sección para que quitar una entrada después no desplace las demás. Se propone agrupar Resumen, Registros, Delegaciones oficiales, Finanzas, Asignaciones y Lista de espera en Operación, Catálogo y Auditoría en Consulta, y Configuración y Usuarios y permisos en Administración.

**Bandejas compartidas.** Aplicar en [Listing.svelte](../src/lib/panel/Listing.svelte) una distribución común para búsqueda, filtros disponibles, recuento, limpieza y exportación. Revisar encabezados, espaciado, foco y adaptación a móvil. Cada sección conserva sus filtros, unidades y acciones propias. Probar también las vistas sin filtros específicos, como Delegaciones oficiales, para evitar espacios vacíos.

**Finanzas.** Priorizar responsable o institución, concepto, importe esperado, estado y «Revisar». Conservar la búsqueda por folio aunque se simplifiquen las columnas. La [presentación de datos](../src/lib/panel/staging-presentation.ts) ya vincula a los participantes con su responsable. Para pagos colectivos resolver la institución por el folio de delegación. Mantener disponibles el folio de pago y el vinculado, tanto al abrir el detalle como al exportar.

**Prueba de salida.** Buscar por nombre, institución y folio, limpiar filtros y entrar desde «Pagos en revisión». Comparar con la referencia de 1, 3 y 5 filas completas. Las metas respectivas son 6, 8 y 10 con la ficha cerrada y nombres de una línea. Comprobar que los nombres largos se leen completos y que Registros, Catálogo y Auditoría conservan sus filtros y accesos.

**Aceptación conjunta de la primera entrega.** En la misma versión de staging, empezar en el Resumen y realizar estos recorridos con datos ficticios.

| Recorrido | Resultado que debe observarse |
|---|---|
| Pagos en revisión → Finanzas → buscar una institución → abrir y cerrar un pago | El estado aparece aplicado, la institución corresponde al pago y el cierre devuelve el foco a la fila sin perder la búsqueda. |
| Propuestas por aprobar → Asignaciones → limpiar filtros | El primer recuento corresponde al estado solicitado. La limpieza recupera la lista completa y permite buscar de nuevo. |
| Registros sin plaza → Lista de espera y Próximo lote → Elegibles | Cada acceso abre el conjunto correspondiente. Verificar los totales con la misma muestra y sin cambios de estado entre consultas. |
| Recorrer las bandejas desde el menú y exportar una selección filtrada | La sección activa es identificable, el teclado alcanza los controles y la exportación conserva los registros filtrados y sus identificadores. |

Registrar los resultados en las tres resoluciones de laptop, en móvil de 390 px y con zoom al 200 %. Medir las filas únicamente al 100 %. Corregir los fallos del recorrido antes de introducir la ficha lateral.

### 3. Ficha 35/65 y revisión manual

Usar la selección y el orden filtrado de la etapa 2. Primero comprobar el recorrido hasta el expediente vinculado y su regreso. Después conectar el comprobante y las acciones. En [StagingOperations.svelte](../src/lib/panel/StagingOperations.svelte) el envío compartido cierra el diálogo tras un resultado correcto. Separar el resultado de la revisión de pagos para que siga visible aunque el pago salga del filtro. Mantener el cierre habitual de las otras operaciones.

**Prueba de salida.** Recorrer ocho pagos con ratón y teclado. Ampliar, volver, abrir un expediente y recuperar la selección. Probar aprobación, corrección, fallo, final de lista y códigos colectivos con datos sintéticos. Ningún guardado debe abrir otro pago. Comprobar que la vista privada elimina el comprobante anterior al cambiar de folio y que la descarga autorizada sigue disponible si falla la vista.

### 4. Asignaciones y «Sin plaza»

Integrar la vista de espera, el acceso desde el Resumen y los enlaces antiguos en la misma entrega. Reutilizar la consulta de espera y sus permisos. En el [servidor de la página](../src/routes/panel/%5B%5Bsection%5D%5D/+page.server.ts), distinguir un error al consultar el lote de un fallo al cargar los expedientes. Retirar la entrada lateral solo cuando la pestaña permita consultar y registrar seguimiento.

**Prueba de salida.** Abrir un folio por el enlace antiguo y desde la tarjeta. Ambos caminos deben mostrar Asignaciones activa y el mismo expediente al seleccionarlo. Contrastar los recuentos con la etapa 1, probar los filtros y registrar seguimiento con el estado del lote temporalmente inaccesible. Comprobar que la nota no reserva una plaza.

### 5. Preferencias y buscador de representaciones

En la ficha de Asignaciones, mostrar las preferencias en su orden y consultar la disponibilidad por identificador. Incluir el buscador alternativo y los motivos de excepción. Conservar la comprobación de cupo y compatibilidad en el servidor. Mantener separadas las reglas para solicitar una preferencia en el alta y para reservar una plaza.

**Prueba de salida.** Probar una preferencia libre, una ocupada, una incompatible con parejas, una solicitud sin preferencias y una reserva concurrente. Comprobar que el buscador permite continuar, que el motivo se conserva tras un conflicto y que la consulta fallida se distingue de la falta de cupo.

### 6. Alta manual guiada

Reutilizar la vista ampliada de la etapa 3 y el [formulario de staging](../src/lib/panel/StagingManualEntry.svelte). Distribuir sus campos en los cuatro pasos acordados. Mantener el identificador de solicitud, el archivo y las validaciones del servidor. Enviar una sola vez desde Revisión. Esta etapa puede prepararse tras la 3, independientemente del buscador de reservas.

**Prueba de salida.** Completar un alta individual y una codelegación. Volver desde Revisión para corregir al segundo participante y verificar el comprobante. Probar el límite de 4 MB, códigos oficiales, espera, reintento y doble clic. Verificar un único folio por solicitud y la advertencia al salir con cambios.

### Validación y entrega

- **En cada etapa.** Ampliar las [pruebas del panel](../tests/panel.test.mjs) para las reglas afectadas. Ejecutar `npm run check`, `npm run panel:test`, `npm run build` y `npm run build:panel`. Revisar en navegador carga, error, teclado, foco, móvil y zoom. Registrar por separado las pruebas locales y las de integración continua, incluidas las que no se hayan podido ejecutar.
- **Según el flujo.** Para pagos y asignaciones, usar [staging_panel.sql](../supabase/tests/staging_panel.sql) con datos sintéticos locales siguiendo [CI](../.github/workflows/ci.yml). Para comprobantes y alta, añadir las validaciones aplicables y `npm run db:test:http` en el entorno desechable. No se prevén cambios de esquema. Si se necesita cambiar una consulta, documentar el contrato, los permisos y la reversión antes de integrarla.
- **En staging.** Seguir el [flujo de promoción](./operations.md) de `dev` a `stage` con revisión y `verify` en verde. Anotar versión, rol, ventana, escenario, resultado y evidencia sin datos personales. La demo local y la maqueta sirven para revisar la presentación. Validar permisos y operaciones en el entorno correspondiente. El ensayo alojado `verify_staging.mjs` crea datos y cambia la recepción. Reservarlo para una ejecución autorizada.
- **Ante una regresión.** Detener la entrega afectada si se pierde un expediente, se muestra un comprobante ajeno, cambia un permiso o se duplica una operación. Corregir o revertir el cambio de interfaz y repetir el recorrido. Revertir la interfaz conserva las operaciones ya guardadas. Comprobar su estado antes de cualquier reintento.
- **Cierre.** Ejecutar la prueba con el comité y comparar los resultados con la referencia inicial. La publicación en producción queda fuera de este plan de staging.

## Cómo evaluar la propuesta

Las mediciones del ensayo describen el panel actual. Los siguientes criterios quedan pendientes de comprobar con la propuesta implementada.

- **Resumen.** Comprobar que los tres pendientes aparecen antes de los comités tanto en pantalla como al recorrer los enlaces con Tab. Verificar que cada acceso abre la bandeja con el filtro correspondiente. Probar cero, uno y varios registros nuevos elegibles, comprobar la concordancia del texto y cotejar ambas cifras con Asignaciones. Distinguir un error de consulta de un cero confirmado.
- **Revisión continua.** Recorrer ocho pagos con teclado y ratón. Tras una aprobación o corrección, comprobar que el resultado corresponde a la misma persona hasta avanzar manualmente. Abrir el expediente vinculado y regresar sin repetir la búsqueda.
- **Comprobantes.** Probar carga lenta, enlace vencido, archivo ausente y cambio rápido de pago. Nunca debe mostrarse el comprobante anterior bajo otro nombre. Ensayar la entrega única de códigos con datos sintéticos.
- **Asignaciones.** Desde el resumen, localizar un elegible y un expediente sin plaza. Probar una opción reservada, una pareja incompatible, una excepción y un conflicto de cupo. Verificar que el seguimiento siga disponible.
- **Alta.** Ensayar individual y codelegación, con y sin delegación oficial. Corregir un dato desde Revisión, comprobar que se conserva el archivo aplicable e identificar errores de la segunda persona. Verificar que el envío produce un solo registro.
- **Accesibilidad.** Probar las tres ventanas del ensayo, zoom al 200 % y móvil de 390 px. Cuando la vista dividida deje de ser legible, abrir la ficha a pantalla completa y conservar el regreso a la lista. Revisar foco visible, Escape, lectura de errores, contraste AA y acceso a los controles sin que las barras fijas los tapen.
- **Prueba con el comité.** Pedir a operadores de Finanzas que revisen un pago, localicen un caso pendiente de asignación y corrijan un alta sin instrucciones. Comparar pasos, errores y solicitudes de ayuda con la versión de staging. Validar únicamente con datos ficticios.

## Alcance aprobado

Se aprobó implementar las etapas 1 y 2 juntas. El expediente lateral, la revisión manual, la integración de la espera, el selector y el alta guiada quedan para entregas posteriores. Las mediciones de la demo y las pruebas en staging se registran por separado.
