# Reglas de negocio del registro

## Definido para el nuevo proyecto

- La hoja maestra contiene una fila por representación en un comité. Sus cuatro columnas son **Comité**, **Nombre de la representación**, **Tipo de representación** y **Admite codelegación**.
- PostgreSQL incorpora **Disponible**, un indicador propio del sistema. Al insertar una representación nueva, su valor inicial es `true`.
- Una representación puede ser un país, una organización, una persona u otra entidad que se pueda representar en un comité.
- Registros y asignaciones se conservan en tablas separadas. El registro recibe la solicitud. La asignación vincula una representación mediante una reserva provisional o una confirmación.
- Una delegación oficial tiene su propio expediente de faculty. Cada alta o ampliación conserva su pago y sus integrantes previstos. Los códigos acreditan el pago colectivo al registrarse individualmente o en codelegación.
- El folio acredita la recepción. El pago, la reserva y la confirmación de la asignación tienen estados propios.

El [ensayo de staging](operations.md#ensayo-integral-de-staging) implementa revisión de pagos, emisión de códigos y asignaciones con datos sintéticos. Consulta los contratos de [delegaciones](delegation-registration.md) y [faculty](faculty-registration.md) para los datos y validaciones implementados.

## Reglas históricas que sirven de referencia

| Tema | Comportamiento observado |
| --- | --- |
| Modalidad | Inscripción individual o en codelegación de dos personas. |
| Delegación oficial | Grupo institucional con faculty. Independiente de la modalidad individual o en pareja. |
| Faculty | Registro de la institución y su lista de integrantes con mínimo cuatro personas. |
| Preferencias | Tres comités ordenados. La interfaz pedía tres representaciones por comité y la API permitía omitir la tercera. |
| Edad | 11 a 26 años en el formulario de delegación. La UI de faculty usaba el mismo rango para integrantes. |
| Comprobante | PDF o imagen de hasta 5 MiB. Para integrantes de una delegación oficial, la imagen provenía de Finanzas vía el faculty. |
| Recepción, pago y asignación | La recepción persistida, la revisión financiera y la asignación ocurrían en etapas distintas. |

Ver detalles y fuentes en [Sistema heredado](legacy-system.md).

## Decisiones pendientes

| Decisión | Por qué importa |
| --- | --- |
| Configuración de la edición real | Confirmar catálogo, tarifas, fechas, documentos y reglas que regirán la apertura. |
| Operación de Finanzas en producción | Confirmar responsables y permisos para revisar expedientes, acreditar pagos, descargar comprobantes y gestionar asignaciones. |
| Privacidad y retención | Confirmar los avisos, la autorización de menores y el acceso y la conservación de los datos del registro real. |

Una preferencia expresa interés por una representación. Las reservas provisionales consumen cupo y mantienen visible la opción para preferencias. PostgreSQL administra la disponibilidad y aplica las restricciones de cupo al asignar.
