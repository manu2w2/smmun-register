# SMMUN 2027 — Our Spark | Identidad visual

## Fuente y alcance
La fuente oficial es `Identidad Grafica Our Spark.pdf` (9 páginas). Los colores, familias tipográficas, versiones del logo y ejemplos visuales proceden de ella. Los roles de color, escalas, componentes, espaciados y reglas técnicas de este archivo son propuestas de implementación, no normas aprobadas por el manual.

## Identidad
Marca: SMMUN. Edición: SMMUN 2027. Nombre: Our Spark. Dirección artística: espacio profundo, estrellas, luz, conexión y expresión humana; juvenil, editorial, elegante e institucional. La interpretación de las estrellas como conexión humana es una lectura conceptual, no un lema oficial. Evitar estética de videojuegos, agencia aeroespacial, cyberpunk o tecnología genérica.

## Paleta oficial (p. 2)
| Color | HEX | Rol sugerido |
|---|---|---|
| Índigo | #190F5B | Base institucional |
| Azul petróleo | #00608A | Superficies secundarias |
| Cian | #67E3FF | Enlaces, foco, detalles |
| Coral | #FF6B6B | Acentos y errores |
| Amarillo | #FDCA40 | Énfasis y CTA |
| Rosa | #FF57B6 | Acento expresivo |

Blanco #FFFFFF complementario, visible en el manual. Predominan fondos oscuros. No dar igual protagonismo a los seis colores. Usar texto índigo sobre amarillo/cian y verificar contraste de cada combinación. El degradado de referencia recorre rosa, coral, amarillo, cian; ángulo y paradas CSS son aproximados. Usarlo en líneas delgadas, separadores y subrayados, no en todos los componentes.

## Tipografía (p. 2)
- Raleway: principal para títulos, navegación, etiquetas, cuerpo y UI. Pesos sugeridos 400/500 para cuerpo, 600 para subtítulos, 700/800 para títulos.
- Caveat: manuscrita para Our Spark, notas y frases breves; nunca información funcional extensa.
- Binate Display: editorial para citas y frases. El PDF contiene Regular, Bold, Italic y Bold Italic. Si no está disponible, usar Raleway temporalmente. No extraer fuentes incrustadas; instalar recursos autorizados. No introducir otras familias de marca.

## Elementos (p. 3)
Doce motivos: destello radial con puntos, rombo vertical, estrella de cuatro puntas dentro de círculo, estrella con dos órbitas elípticas, planeta con anillo, destello lineal fino, estrella lineal segmentada, estrella sólida multipunta, estrella curva de cuatro puntas, destello alargado, estrella solar y chispa irregular. Constelación blanca de puntos y estrellas conectados por líneas finas. Consultar `elements-reference.png`; es una página de referencia, no una colección de SVG originales. Solicitar los vectores separados al equipo de diseño. No usar emojis ni iconos infantiles como sustitutos.

## Fondos (pp. 1–5, 9)
Campos estelares finos, nebulosas suaves, índigo/violeta/azul oscuro, iluminación ambiental rosa/cian/amarillo. Portada: planeta oscuro parcialmente visible desde abajo, horizonte luminoso y logo blanco centrado. Reservar espacio negativo y áreas oscuras para texto. Los fondos extraídos son capas originales del PDF; su composición y recorte pueden diferir de la página final. No saturar la UI con imágenes. Aplicar overlay oscuro cuando sea necesario.

## Logo (pp. 4–5)
Principal blanco/plateado, seis variaciones: violeta, azul, cian, coral, amarillo y rosa. Archivos PNG originales recuperados con transparencia en `static/brand/logos/`. Mantener laurel, letras SM/MUN, silueta geográfica y proporciones. No redibujar, recortar el contenido, recolorear ni aplicar efectos fuertes. Reservar espacio libre; el área de protección y tamaño mínimo no están definidos oficialmente. Usar principal en comunicaciones institucionales. El archivo `our-spark-wordmark.png` conserva el identificador manuscrito con brillo de la portada.

## Composición
Títulos grandes en Raleway Bold, texto blanco, palabra destacada amarilla, icono astronómico junto al encabezado y separador multicolor delgado. Jerarquía clara, espacio negativo y alineación consistente. En redes (p. 6), alternar piezas informativas, institucionales, emocionales y fotográficas. Usar postales, sobres, papel blanco/crema, fotografías instantáneas, clips, sellos, calendarios, pequeñas rotaciones y superposiciones. Merch (pp. 7–8): prendas oscuras con logo o constelación blanca, identificadores pequeños al frente y composiciones mayores atrás; bolsa blanca con logo rosa, tazas oscuras, libreta con portada cósmica. No copiar citas ni inventar lemas como oficiales.

## Implementación digital propuesta
- Landing: mayor intensidad cósmica; comités: media; registro: media-baja; portal y paneles administrativos/Finanzas: baja. La identidad no debe alterar la lógica ni estados del sistema.
- Superficies oscuras sólidas, bordes discretos, radios 4–16px, sombras suaves, espaciado 4/8/12/16/24/32/48/64/96px. Contenedor máximo 1280px. Evitar exceso de tarjetas, glassmorphism, neón, animación y degradados.
- Escala escritorio/móvil: hero 64/40, H1 48/32, H2 36/28, H3 24/22, H4 20/18, cuerpo 16/16, secundario 14/14, etiquetas 12/12. Interlineado de cuerpo 1.5–1.65.
- CTA amarillo con índigo; secundario borde y texto cian. Formularios con etiquetas visibles, foco cian y mensajes claros; tablas con separación discreta y sin fondos decorativos. Estados: verde auxiliar para éxito, amarillo para espera/advertencia, coral para error, cian para información. Acompañar con texto o icono; no depender solo del color.
- WCAG AA: comprobar contraste 4.5:1 para texto normal y 3:1 para texto grande y límites relevantes de componentes. Navegación por teclado, foco visible, nombres accesibles, errores asociados a campos. Respetar prefers-reduced-motion. Animaciones opcionales suaves, sin parpadeos invasivos.
- Usar tokens centralizados y componentes reutilizables. Los estilos de ejemplo se aplican bajo `.our-spark` para reducir conflictos. Adaptarlos al stack real.

## Control de calidad
Antes de entregar: verificar colores, fuentes, logo original, legibilidad, coherencia, funcionamiento, móvil/escritorio, teclado, carga/error/vacío y movimiento reducido. Identificar cualquier desviación del manual. No modificar la identidad sin aprobación.

## Pendientes
No definidos en PDF: CMYK/Pantone, reglas exactas de logo, paradas de degradado, escala digital, estados UI y animaciones. Faltan archivos de diseño vectoriales separados y fuentes autorizadas. Los PNG y fondos recuperados no sustituyen los archivos maestros para imprenta.
