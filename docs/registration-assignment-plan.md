# Plan de registro y asignaciones de SMMUN 2027

**Borrador para revisión de la edición Our Spark.** Las reglas acordadas provienen de la [especificación de asignaciones](https://app.notion.com/p/422e8aef8ea181228d4cc66b71f6bb4f). El plan parte de `dev` en `645a468`, que ya contiene importación por CSV, sincronización de Sheets, lectura autenticada del catálogo y una portada con el registro cerrado. La [nota de migración](https://app.notion.com/p/41ce8aef8ea181bb9a2bd189fb5291c9) documenta el ensayo del catálogo en `smmun-staging`. La última nota consultada deja pendiente la activación del horario de sincronización. Este plan cubre el registro individual. Los grupos oficiales y faculty requieren una decisión de alcance. Las codelegaciones se diseñarán después.

## 1. Recorrido de una inscripción

| Paso | Comportamiento |
| --- | --- |
| Apertura | El equipo habilita la edición desde el panel según el permiso que se acuerde. El servidor comprueba el estado y horario de la edición en el momento de aceptar la solicitud. |
| Registro | El participante completa sus datos y ordena tres comités y sus opciones de representación. El servidor valida pertenencia, orden, modalidad y duplicados de preferencias. La cantidad obligatoria de representaciones por comité se acuerda para 2027. |
| Recepción | PostgreSQL guarda el registro y las preferencias y lo deja listo para el lote. El participante recibe el folio y una confirmación de recepción con los pasos pendientes. Un reintento con la misma clave y contenido recupera ese folio. Si cambia el contenido, la API comunica el conflicto. |
| Propuesta | Al acumular diez registros nuevos o al pulsar **Asignar registros pendientes**, el sistema calcula un lote y reserva los lugares propuestos. Las solicitudes sin solución siguen visibles en el panel. |
| Revisión | Finanzas revisa el registro y la propuesta. Finanzas o Manuel pueden corregir una propuesta pendiente. Si el cambio sale de las preferencias, se exige y se guarda una justificación. |
| Confirmación | Finanzas confirma la asignación. PostgreSQL ocupa la representación y actualiza `disponible` a `false` en la misma transacción. La revisión del pago se refleja por separado y el requisito para confirmar se acuerda con Finanzas. |
| Cancelación | Al cancelar el registro, la asignación deja de estar activa y libera el lugar, tanto si estaba reservado como si estaba ocupado. La auditoría conserva el vínculo anterior, quién lo cambió y cuándo. |

El registro tiene los estados **Recibido**, **En revisión**, **Aprobado**, **Rechazado** y **Cancelado**. La asignación activa está **Pendiente de aprobación** o **Confirmada**. Un registro aparece **Sin asignar** por ausencia de asignación activa. El resultado de un lote permite distinguir una solicitud nueva de un caso procesado sin solución.

| Estado efectivo de la representación | `disponible` | Elegible en el algoritmo |
| --- | --- | --- |
| Libre | `true` | Sí, si coincide con una preferencia válida |
| Reservada | `true` | No |
| Ocupada | `false` | No |

**Propuesta para el formulario.** Ofrecer las representaciones libres y reservadas como preferencias y omitir las ocupadas de nuevas listas. Si la disponibilidad cambia mientras se llena el formulario, conservar la preferencia enviada si la representación sigue perteneciendo a la edición y el comité. Así una actualización de cupo no obliga a llenar otra vez el formulario. El candidato se valida de nuevo al asignar y la interfaz explica que elegir una opción no reserva un lugar. Validar con el equipo el comportamiento si el catálogo deja de ofrecer tres comités válidos.

## 2. Algoritmo y ejecución por lotes

### Opción C

Resolver el lote completo con un objetivo por nivel. Cada nivel se aplica entre las soluciones equivalentes del nivel anterior.

1. Aplicar las restricciones. Cada registro elegible tiene a lo sumo una asignación activa y cada representación libre admite una asignación. Los candidatos automáticos salen de los pares comité–representación elegidos en la misma edición. Las reservas y confirmaciones previas se cuentan y se conservan. Un caso sin alternativa queda en revisión.
2. Maximizar cuántos registros reciben una opción válida. Este paso es la formalización propuesta para evitar que el balance deje vacantes que podrían utilizarse.
3. Minimizar la diferencia de ocupación proporcional entre comités. Medir cada comité con `(reservas + confirmaciones + propuestas del lote) / capacidad`. En el alcance individual, cada representación de la edición equivale a una plaza. Excluir comités sin plazas. Por ejemplo, con 16/20 y 16/40 plazas activas, el algoritmo puede favorecer al segundo comité mediante una segunda o tercera preferencia válida. No hay pesos, prioridades ni metas distintas por comité.
4. Entre soluciones de igual balance, favorecer mejores preferencias. Como regla inicial para comparar con casos reales, maximizar primero las primeras opciones de comité, luego las segundas, y aplicar el mismo orden a las representaciones dentro del comité correspondiente.
5. Como desempate final propuesto, usar el orden de recepción persistida de los registros y sus identificadores estables. Probar que el mismo lote produce el mismo resultado aunque cambie el orden en que se leen las filas.

Probar la suma de desviaciones cuadráticas respecto de la ocupación global propuesta en Notion y contrastarla con la diferencia entre el comité más y menos ocupado. Empezar con lotes sintéticos pequeños y un resultado óptimo calculado por enumeración para cada caso. Para la métrica cuadrática, evaluar un flujo de costo mínimo con costos marginales por plaza. La ocupación global queda fija una vez que se maximiza el número de asignaciones, lo que permite calcular el aumento o la disminución del desequilibrio al sumar una plaza a cada comité. Elegir el método de producción tras verificar exactitud y tiempos con el tamaño esperado del catálogo y del lote. Guardar métricas, origen, versión del algoritmo e incidencias de cada corrida.

### Disparo, reintentos y cierre

- **Umbral.** Registrar en PostgreSQL el trabajo pendiente en la misma transacción que acepta cada inscripción. Contar registros nuevos válidos por edición. El décimo deja el lote listo para ejecución. El botón en el panel utiliza el mismo mecanismo con cualquier cantidad de pendientes elegibles.
- **Corte del lote.** Se propone incluir todos los nuevos elegibles al tomar el lote, aunque sean más de diez. Identificar sus registros exactos. Solo un resultado persistido descuenta esos registros del contador, aun cuando parte del lote quede sin solución. Los reenvíos idempotentes quedan excluidos del conteo y las llegadas posteriores se acumulan para la siguiente corrida.
- **Concurrencia.** Permitir una corrida a la vez por edición con una toma de trabajo que se pueda recuperar tras un fallo y una verificación de qué ejecución puede escribir. Calcular fuera de los bloqueos de escritura. Al guardar, usar una transacción corta, coordinar los cambios de catálogo por edición con el bloqueo existente y revalidar elegibilidad, capacidad y ocupación. Si cambió la entrada, recalcular sin consumir el lote. Las restricciones de unicidad son la última defensa contra sobreasignaciones. [Bloqueos en PostgreSQL 17](https://www.postgresql.org/docs/17/explicit-locking.html)
- **Incidencias.** Se propone mantener los casos sin solución separados del contador y volver a considerarlos con el botón manual o cuando el equipo decida reintentar después de liberar o importar plazas. Registrar si el problema fue falta de opciones libres o competencia dentro del lote.
- **Cierre.** Se propone cerrar la recepción en servidor y encolar una corrida final aunque queden menos de diez registros nuevos. Mantener activas la revisión de Finanzas, la cancelación y la resolución de incidencias ya recibidas.

Como primer diseño, usar una tabla de trabajo durable y un procesador en Edge Functions, con Supabase Cron para recoger lotes listos y recuperar ejecuciones interrumpidas. Verificar sus límites y el tiempo de respuesta requerido en staging antes de elegir el intervalo. La recepción y el botón manual devuelven su propio resultado sin esperar al cálculo. [Supabase Cron](https://supabase.com/docs/guides/cron)

## 3. Modelo y panel

- **Datos.** Mantener `catalog.representations` como catálogo. Diseñar entidades para edición y controles de recepción, registros y preferencias ordenadas, asignaciones activas, corridas y auditoría. Incorporar pago y comprobante según la regla aprobada. Usar referencias al UUID del catálogo y restricciones que impidan cruzar ediciones o repetir posiciones de preferencia. Aplicar unicidad de asignación activa por registro y representación. Derivar la reserva del vínculo activo y conservar `disponible` con las transiciones acordadas. Antes de añadir la regla de consistencia, comprobar los datos existentes con `disponible = false` y conciliar cualquier fila sin asignación de la edición. [Índices únicos y parciales en PostgreSQL 17](https://www.postgresql.org/docs/17/indexes-partial.html)
- **Operaciones.** Crear transacciones para aceptar una solicitud, persistir propuestas, aprobar, reasignar y cancelar. Al reasignar, mover la reserva y liberar el lugar anterior en una sola transacción. Si el destino ya fue tomado, conservar la propuesta anterior y mostrar un conflicto. Rechazar o reabrir solicitudes y modificar asignaciones confirmadas requiere definir primero las transiciones con Finanzas.
- **Panel.** Reutilizar el panel Svelte y Supabase Auth. Mantener **Catálogo** y agregar **Registros** con búsqueda, folio, estado y controles de edición, y **Asignaciones** con contador, botón manual, preferencias originales, propuestas, confirmadas, incidencias, ocupación e historial. Incluir la revisión de Finanzas en el detalle del registro y de la propuesta. Toda acción se autoriza en servidor. Definir quién puede abrir o cerrar la edición, disparar lotes y cancelar registros. Manuel y Finanzas pueden corregir propuestas. Solo Finanzas puede confirmarlas. El permiso actual de lectura de catálogo sigue limitado al catálogo.
- **Recepción y datos privados.** Mantener SvelteKit estático para el frontend y proponer Edge Functions para la ingesta y las operaciones del panel. La API pública entrega únicamente opciones del catálogo y la confirmación del envío. Los datos internos quedan en esquemas privados con permisos mínimos y RLS donde corresponda. Si se solicitan comprobantes, usar Storage privado, acceso autorizado y temporal, y conciliación de archivos sin registro asociado. Si se acuerda correo, usar un trabajo durable independiente del flujo de aprobación. [Seguridad de la API de Supabase](https://supabase.com/docs/guides/api/securing-your-api) · [Supabase Storage](https://supabase.com/docs/guides/storage/buckets/fundamentals)

## 4. Orden de implementación y aceptación

| Entrega | Criterio para darla por lista |
| --- | --- |
| 1. Contrato y modelo relacional | Documentar campos, roles y transiciones aprobadas. Aplicar migraciones en Supabase local y comprobar referencias entre edición, registro y catálogo, unicidad y permisos. |
| 2. Registro individual | Con datos sintéticos, abrir y cerrar la edición, cargar preferencias del catálogo, enviar y recuperar el mismo folio tras un doble envío o una respuesta perdida. Verificar errores de campos, teclado, foco y móvil. Comprobar carga y acceso a archivos si forman parte de la edición. |
| 3. Optimizador y lotes | Comparar el cálculo con resultados esperados en un comité muy lleno, comités de distinto tamaño, dos personas con la misma opción, un comité sin plazas y registros sin alternativa. Probar 9/10 nuevos, ejecución manual, llegadas durante una corrida, reintentos y una corrida interrumpida. |
| 4. Panel y Finanzas | Una cuenta de Finanzas confirma y una técnica corrige propuestas sin tener acceso a confirmar. Al reasignar a un destino que ya fue tomado se conserva el original. Cancelar libera tanto reservas como confirmaciones. Reimportar Sheets conserva UUID y estado efectivo. Verificar accesos anónimos y roles sin permiso. |
| 5. Ensayo de apertura y cierre | Pasar tipos, build y pruebas en `verify`. Recorrer en `smmun-staging` la apertura, el envío, la corrida automática y manual, la aprobación y el cierre con datos sintéticos. Verificar alertas, recuperación y la ubicación de cada entorno. Promover con PR `dev` → `stage` → `main` según el flujo del repositorio. |

## 5. Decisiones para la siguiente revisión

| Cuándo | Decisión | Punto de partida para discutir |
| --- | --- | --- |
| Antes del formulario | Campos obligatorios, edades, fechas, tarifas, documentos, cantidad de representaciones por comité y tratamiento de grupos oficiales y faculty. | Acordar una ficha de la edición. Consultar el [registro histórico](https://app.notion.com/p/41ce8aef8ea181b3a676feb85b09840c) como antecedente de formatos y casos. |
| Antes de las acciones de Finanzas | Relación entre pago, aprobación del registro y confirmación de asignación. Manejo de comprobantes, rechazo, reapertura y reasignación confirmada. | Empezar con revisar pago y confirmar asignación como acciones distintas. Acordar si la confirmación exige pago validado y cuándo se libera una reserva por rechazo. |
| Antes de cerrar el optimizador | Métrica de balance, comparación de preferencias, desempate y política de reintentos. | Validar la regla por niveles con ejemplos de los comités de SMMUN y revisar las propuestas de corte y cierre del lote. |
| Antes de operar | Permisos del panel, plazos, canal para comunicar confirmaciones y configuración de staging y producción. | Revisar el flujo con Finanzas y el equipo técnico. Acordar quién resuelve incidencias y quién abre, cierra o cancela. |
