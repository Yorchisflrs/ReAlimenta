# Correcciones de revisión del 5 de diciembre de 2026

Se retiran la búsqueda de direcciones y los cálculos de rutas y semáforo. Sus endpoints responden 404 tanto con sesión como sin ella; se eliminan las llamadas y el código del proveedor. Se conservan las direcciones escritas, los puntos manuales del mapa y los datos históricos de la base. La coordinación del tiempo de llegada sigue siendo una declaración de quien solicita el recojo.

La portada deja de mostrar «MVP académico». Todas las vistas incorporan enlaces a Preguntas frecuentes, Contacto y Términos. Contacto permite que una cuenta autenticada envíe una consulta a las notificaciones del equipo administrador, con límite de cinco consultas por hora. No envía correos ni expone direcciones personales.

El registro manual y la finalización del registro con Google requieren abrir el texto de términos, llegar al final y marcar por separado la aceptación. El servidor exige la versión vigente y guarda su aceptación en auditoría con la fecha del evento. El desplazamiento de la ventana verifica que el contenido se presentó, pero no demuestra comprensión o lectura humana.

Las observaciones de seguimiento pueden quedar vacías o tener texto corto. Un reporte de incidencia conserva título y descripción obligatorios claramente identificados. Si otra persona actualiza el seguimiento, el formulario conserva el texto escrito y permite revisar y reintentar con la versión actualizada.

## Criterios de accesibilidad utilizados

| Decisión | Referencia y alcance |
|---|---|
| Contraste de texto normal ≥ 4,5:1 | WCAG 2.2, 1.4.3, nivel AA. El texto grande tiene umbral 3:1. |
| Controles identificables por contraste ≥ 3:1 | WCAG 2.2, 1.4.11, nivel AA. Aplica a información visual necesaria, no a todo borde decorativo. |
| Objetivos táctiles de 44 × 44 píxeles CSS | Se adopta el objetivo mejorado 2.5.5, nivel AAA; WCAG 2.2 AA establece 24 × 24 en 2.5.8, con excepciones de separación y contexto. |
| Texto de campos de 16 px y ayudas de 14 px | Elección de legibilidad del proyecto. WCAG no prescribe un mínimo de 12 px; 1.4.4 exige ampliar texto al 200 % sin perder contenido o funcionalidad. |
| Foco visible y movimiento reducido | Los controles conservan indicador de foco y se respeta la preferencia de movimiento reducido. |

Los controles para ver contraseñas están centrados en el campo y tienen 44 × 44 píxeles CSS. Las reglas y pruebas verifican partes concretas del diseño; no constituyen una certificación de conformidad integral con WCAG.

Fuentes primarias:

- [W3C: contraste mínimo](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
- [W3C: contraste no textual](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
- [W3C: tamaño de objetivo mejorado](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html).
- [W3C: tamaño de objetivo mínimo](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
- [W3C: ampliar texto](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html).

Verificación: pruebas de API y MySQL en bases temporales; pruebas de navegador de lectura de términos, controles de contraseña, notas opcionales, concurrencia, reportes de incidencias, publicación, solicitud y recepción. La versión pública debe comprobarse después del despliegue.
