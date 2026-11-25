# Estado técnico y calidad de REAlimenta

Revisión: 25 de noviembre de 2026. Copia revisada: `C:\xampp\htdocs\proyecto`.
Base de la revisión: commit `1b8d13e` más los cambios locales de calidad. Los resultados de cada ejecución incluyen el commit y si existen cambios sin confirmar.

## Estado que puede demostrarse

El sistema es una aplicación web con frontend HTML/CSS/JavaScript, backend Express y una base relacional MySQL/MariaDB. Tiene ocho módulos implementados: cuentas y perfil; donaciones y catálogo; solicitudes y asignación; recojo, recepción e incidencias; notificaciones; comprobantes y consulta de códigos; reportes de impacto; administración y verificación. **Implementado** significa que existe código y comportamiento comprobable, no que todas las condiciones de producción estén certificadas.

Las reglas y pantallas vigentes están en [Módulos definitivos](../Modulos_Definitivos_REAlimenta.md). La matriz [controles.json](controles.json) relaciona comprobaciones concretas con casos automatizados. El resultado actualizado se genera con:

```powershell
npm run quality
```

Incluye estructura, sintaxis e imports; pruebas backend sobre MariaDB temporal; cobertura nativa de Node; recorridos en navegador; auditoría de dependencias de producción; y comprobación de coherencia de las evidencias. No conecta las pruebas funcionales a la base de trabajo. `npm run quality -- --skip-ui` permite una revisión parcial y el informe la identifica como tal.

Informes generados, excluidos de Git: `.reports/quality/latest.md` y `.reports/quality/latest.json`. Cada ejecución conserva sus registros en una carpeta con fecha. El flujo [quality.yml](../../.github/workflows/quality.yml) prepara estas mismas comprobaciones en GitHub Actions. Su ejecución remota debe revisarse después de subir el cambio; el archivo por sí solo no demuestra un resultado aprobado en GitHub.

**Ejecución local comprobada:** `2026-11-25T17-54-11-052Z`, finalizada el 25/11/2026 a las 12:59:43, hora de Lima. Resultado aprobado: **75/75 casos backend y 14/14 casos de navegador**, sin omisiones ni casos inestables. Cobertura de los 19 módulos backend instrumentados: **97,15% de líneas, 80,54% de ramas y 93,35% de funciones**; `backend/src/index.js` se prueba en un proceso separado y no está incluido en esa medición de cobertura. Auditoría de dependencias de producción: **0 vulnerabilidades reportadas**. Se verificaron **14 de los 19 controles seleccionados (73,68%)**; los cinco controles externos/manuales permanecen pendientes. Esto no constituye un porcentaje de avance global ni aprobación de producción.

## Respuestas a los puntos de revisión

| Punto | Situación real y evidencia | Qué falta |
| --- | --- | --- |
| Calidad del software | Validaciones del servidor, transacciones, pruebas, revisión de dependencias y comando reproducible `quality`. ISO/IEC 25010:2023 se adopta como referencia para objetivos y criterios de evaluación [R1]. | No existe certificación ISO ni garantía de ausencia total de defectos. Definir y validar carga, disponibilidad y recuperación operativa. |
| ¿La base es distribuida? | No. Hay una instancia MySQL/MariaDB y un pool de conexiones; véase `backend/src/db.js`. | Replicación, particionamiento y coordinación entre nodos no están implementados. Separar web y MySQL en Railway sigue siendo una arquitectura cliente-servidor, no convierte la base en distribuida. |
| Seguimiento documental | Git conserva cambios y autores; esta carpeta identifica evidencias y la documentación vigente. Cada ejecución incluye versión y fecha. | Asignar responsables de aprobación y mantener sus revisiones. Un historial Git no reemplaza actas o aprobaciones académicas. |
| Gantt en MS Project | No hay un cronograma vigente validado en MS Project dentro del repositorio. | Acordar integrantes, disponibilidad, fechas y dependencias antes de fijar una línea base; no se inventan fechas o porcentajes. |
| Diseño y colores | Verde como identidad del producto; fotografías de alimentos locales como contexto. La accesibilidad se sustenta en WCAG y en la revisión de literatura de W3C sobre personas mayores [R2–R4]. | Validar comprensión, contraste de todas las pantallas y tareas con público representativo. No hay un estudio propio que demuestre que un color produzca confianza. |
| Pruebas funcionales | Casos API/MySQL y recorridos Playwright de donaciones, solicitudes, custodia y administración. Se incluyen permisos y carreras entre aceptaciones/cargas simultáneas. | Ampliar casos al incorporar requisitos; registrar las cinco pruebas de aceptación del equipo cuando se definan. No se simula que ya se realizaron. |
| Métricas | El ejecutor informa casos aprobados/fallidos, duración, cobertura de líneas/ramas/funciones, vulnerabilidades y controles con evidencia. | Definir objetivos de rendimiento y usabilidad antes de medirlos con usuarios y carga representativa. |
| Porcentaje de avance | Se calcula la proporción de controles verificados respecto de los 19 controles declarados. Cada control automático exige que coincidan sus casos y estén aprobados. | Ese porcentaje no es el avance global del proyecto. Para obtenerlo hace falta una línea base de requisitos, pesos acordados y criterios de aceptación completos. |
| Optimización de código | Pool MySQL, índices, consultas preparadas, lectura de fotos por lote (`attachPhotos`), caché de catálogos/rutas y tratamiento de imágenes a WebP. | Medir consultas y p95 bajo carga antes de proponer índices nuevos, paginación o cambios de arquitectura. No se deduce rendimiento productivo de la duración de una prueba. |
| Modelamiento | Esquema con PK/FK, actores por rol, estados de donaciones/solicitudes/entregas y diagramas vinculados al flujo real. | Mantener diccionario de datos y análisis de dependencias por tabla cuando cambien las reglas. Los documentos de prototipo antiguos no son el modelo vigente. |
| Seguridad de mapas y datos | Proveedores consultados desde backend; API key privada, control de acceso, CSRF, imágenes recodificadas sin EXIF/GPS y archivos con acceso autenticado. | HTTPS, cuenta MySQL de permisos mínimos, respaldo y reglas de retención deben verificarse en destino. Direcciones, coordenadas y carga de teselas se comunican a proveedores cartográficos; no son privadas frente a esos proveedores. |
| Bitácora | `auditoria` registra acciones de negocio; Git registra cambios de código. Se añade registro técnico JSON con identificador de petición y código de error, sin mensajes SQL, cuerpos o credenciales [R5]. | La bitácora no es inmutable ni tiene almacenamiento externo independiente. Definir conservación, acceso y monitoreo operativo en el servidor. |
| Scrum | El desarrollo comprobable es incremental e iterativo; el historial muestra entregas por funcionalidad. | No hay evidencia suficiente para afirmar Scrum completo: faltan roles acordados, Product Backlog, Sprint Backlog y registro de sus eventos [R6]. |
| Sprints | Son periodos de trabajo dentro de Scrum; no son una metodología alternativa. | Si el equipo adopta Scrum, acordar objetivo y duración del Sprint, seleccionar trabajo y revisar el incremento. No se crean retrospectivas o reuniones ficticias. |
| Normalización ideal | Objetivo práctico: 3FN como base y revisar BCNF cuando las dependencias lo aconsejen [R7]. La estructura actual no se declara íntegramente en 3FN solo por tener 17 tablas. | Analizar dependencias y migrar con respaldo y compatibilidad; ver observaciones de datos más abajo. |
| Formas normales | Se estudian habitualmente 1FN, 2FN, 3FN, BCNF, 4FN y 5FN. También hay formas especializadas; no existe una respuesta universal de “solo hay tres”. 4FN atiende dependencias multivaluadas [R8]. | No aplicar formas superiores por cantidad: deben responder a dependencias y anomalías concretas. |
| Planificación | Se propone una secuencia de cierre por dependencias, incluida abajo. | Convertirla en cronograma con personas, esfuerzo y fechas reales. |
| Documentos mantenidos | Índice de documentos vigentes e históricos en esta revisión. Código, contrato API, esquema, pruebas y manual de despliegue son fuentes comprobables. | Consolidar requisitos y aprobación académica. Un archivo existente no implica que esté actualizado o aprobado. |

## Arquitectura y modelo de proceso

```mermaid
flowchart LR
  D[Donante] --> W[Frontend por rol]
  O[Organización] --> W
  A[Administración] --> W
  W -->|Sesión y API del mismo origen| E[Express]
  E --> M[(MySQL / MariaDB: una instancia)]
  E --> F[Archivos privados]
  E -->|Dirección o coordenadas| P[Nominatim / OSRM u ORS]
```

```mermaid
flowchart TD
  V[Cuenta verificada] --> B[Borrador y fotos]
  B --> R[Revisión y confirmación]
  R --> D[Donación publicada]
  D --> S[Solicitudes de organizaciones verificadas]
  S --> U[Aceptación única en transacción]
  U --> L[Listo para recoger]
  L --> C[Recogido]
  C --> E[Recibido o recibido con problemas]
  E --> I[Incidencia si corresponde e historial]
```

La evaluación de ruta ayuda a planificar el traslado con fechas declaradas y una demora manual. No hay GPS, tráfico en vivo ni certificación de inocuidad. La predicción logística no sustituye la revisión del alimento.

## Datos y normalización: observaciones concretas

El esquema actual separa usuarios, perfiles de donantes/organizaciones, donaciones, fotos, solicitudes, asignaciones, seguimientos, entregas y expedientes. Hay claves únicas para correo, perfil por usuario, solicitud por donación/organización y asignación por donación. Las fotos se guardan como filas relacionadas, no como cinco columnas repetidas.

Hay adaptaciones de compatibilidad que conviene mejorar mediante una migración futura:

- `backend/src/mappers.js` conserva la referencia de una dirección dentro de un texto con el separador ` · Ref.: `. Dirección y referencia merecen campos separados si se consultan y validan por separado.
- La disponibilidad de cadena de frío de una solicitud se interpreta desde un prefijo de `solicitudes.mensaje`. Debe pasar a un campo booleano explícito con una migración que preserve registros anteriores.
- Departamento, provincia y distrito se almacenan como texto. Un catálogo geográfico identificado por código evitaría divergencias al ampliar el ámbito; se necesita acordar la fuente de esos códigos.
- `solicitudes.cantidad_solicitada` y otros valores históricos pueden reflejar información al momento de la solicitud. Antes de eliminarlos por aparente redundancia, determinar si son una instantánea de negocio necesaria.

Estas observaciones no constituyen una demostración completa de incumplimiento de 3FN: esta requiere analizar claves candidatas y dependencias funcionales. Separar conceptos estructurados reduce acoplamiento, pero no se debe cambiar la base existente sin una migración y pruebas. Esta revisión no aplica cambios de estructura a la base de trabajo.

## Interfaz: fundamento y límites

Público previsto: responsables de establecimientos donantes, organizaciones comunitarias y administradores; pueden usar móviles y tener distintos niveles de experiencia digital. La presencia de personas mayores es una necesidad planteada por el usuario del proyecto, todavía no el resultado de un estudio de campo.

WCAG 2.2 aporta criterios verificables para teclado, foco, movimiento y contraste. Para texto normal el objetivo AA es 4,5:1; el color no debe ser la única vía de comunicar estados [R2]. W3C documenta necesidades de accesibilidad de personas mayores y publica una revisión de literatura [R3–R4]. Estas fuentes respaldan decisiones de accesibilidad; no prueban la usabilidad de REAlimenta por sí solas.

En esta revisión se incrementan ayudas a 14 px y campos principales a 16 px, se mejora el foco visible, se completa el salto al contenido y se respeta la preferencia de movimiento reducido. Son decisiones de legibilidad del proyecto: WCAG no establece esos tamaños como mínimos universales. Verde, amarillo y rojo deben acompañarse de texto explicativo. Las comprobaciones nuevas cubren aspectos básicos; no acreditan conformidad WCAG completa.

## Métricas y criterios de cierre

| Métrica | Cálculo o evidencia | Interpretación |
| --- | --- | --- |
| Casos aprobados | Casos aprobados / casos ejecutados | Resultado de esa ejecución; no porcentaje de funcionalidad total. |
| Cobertura backend | Líneas, ramas y funciones instrumentadas por Node | Se listan los archivos incluidos. Los procesos separados y archivos no cargados no se acreditan por inferencia. |
| Controles verificados | Controles con todos sus casos aprobados / 19 controles declarados | Indicador acotado y reproducible de esta revisión. Los controles externos o manuales siguen pendientes. |
| Vulnerabilidades conocidas | Resultado de `npm audit --omit=dev` | Detecta lo que conoce el registro de npm en esa fecha; no reemplaza una evaluación de seguridad. |
| Duración de pruebas | Tiempo de cada paso y caso | Sirve para vigilar la suite; no es latencia de producción. |
| Rendimiento, usabilidad, recuperación | Pendientes de medición | Fijar carga/p95, tasa de tareas completadas, errores de usuario y RPO/RTO antes de afirmar cumplimiento. |

Un cambio está terminado cuando cumple su criterio de aceptación, no introduce fallos en la suite aplicable, conserva permisos/integridad y actualiza sus documentos cuando corresponde. Las comprobaciones automáticas fallidas o la ausencia de sus resultados producen un código de salida de error. Se establecen umbrales de mantenimiento de cobertura backend: 90% de líneas, 75% de ramas y 90% de funciones; están en `controles.json`. Son límites internos para detectar regresiones, no valores impuestos por ISO. El informe identifica los módulos no instrumentados. Saltar el navegador produce un resultado parcial.

## Plan de cierre priorizado

| Orden | Trabajo | Dependencia | Evidencia de término |
| --- | --- | --- | --- |
| 1 | Consolidar esta revisión y ejecutar `quality` | Código y MariaDB de pruebas disponibles | Informe de la revisión y casos aprobados. |
| 2 | Acordar requisitos de aceptación, responsables y fechas | Revisión del equipo/docente | Línea base del alcance y cronograma; después, Gantt en MS Project. |
| 3 | Preparar entorno de destino y respaldo | Credenciales, MySQL y volumen de archivos | Restauración ensayada en una instancia aislada. |
| 4 | Construir y desplegar en Railway | Paso 3, secretos/origen HTTPS correctos | Salud, acceso por roles, medios privados y persistencia tras reinicio comprobados. |
| 5 | Verificar SMTP y recorridos reales de aceptación | Aplicación desplegada | Entrega al destinatario previsto y evidencia del circuito donante–organización–administración. |
| 6 | Evaluar carga, accesibilidad y usabilidad representativa | Objetivos acordados y entorno comparable | Mediciones, problemas registrados y correcciones verificadas. |
| 7 | Revisar mejoras del modelo de datos | Respaldo, dependencias y contrato API documentados | Migración compatible ensayada y pruebas sin pérdida de registros. |

No hay fechas comprometidas ni roles Scrum asignados por esta revisión. Es una propuesta de orden de trabajo, no un cronograma aprobado.

## Control documental y bitácora

| Documento o fuente | Uso y vigencia |
| --- | --- |
| `README.md` | Instalación, comandos y límites operativos vigentes. |
| `docs/Modulos_Definitivos_REAlimenta.md` | Descripción vigente de los módulos. Revisar cuando cambie el flujo. |
| `docs/Despliegue_Railway.md` | Procedimiento previsto de despliegue, no acta de puesta en producción. |
| `backend/db/schema.sql` y `backend/src/schema.js` | Estructura base y comprobación de compatibilidad. |
| `tests/` y `.reports/quality/` | Casos ejecutables y resultados fechados. Los resultados generados no se suben a Git por defecto. |
| `docs/calidad/controles.json` | Matriz de trazabilidad acotada de esta revisión. |
| Documentos de prototipo, API y PostgreSQL anteriores | Históricos; cotejar con las rutas y tablas actuales antes de presentarlos como especificación vigente. |
| Código, incidencias de trabajo y commits Git | Historial técnico. Debe complementarse con decisiones y aprobación del equipo. |

Bitácora comprobable por Git:

| Fecha | Registro | Evidencia |
| --- | --- | --- |
| 18/11/2026 | Cinco fotos, vista previa y borradores | Commit `09f2d26`. |
| 18/11/2026 | Rutas y evaluación temporal | Commit `5b42ec2`. |
| 18/11/2026 | Recuperación por correo y migraciones | Commit `51e3edf`. |
| 25/11/2026 | Separación frontend/backend y preparación Railway | Commit `1b8d13e`. |
| 25/11/2026 | Revisión de calidad, privacidad de errores y legibilidad | Cambios locales de esta revisión; resultados en `.reports/quality/`. |

No son actas de Sprint. La bitácora operativa `auditoria` está en MySQL y tiene una finalidad distinta del historial de desarrollo.

## Referencias comprobables

- **R1.** ISO. [ISO/IEC 25010:2023, Product quality model](https://www.iso.org/standard/78176.html). Referencia para objetivos y evaluación; no se afirma certificación.
- **R2.** W3C. [Web Content Accessibility Guidelines 2.2](https://www.w3.org/TR/WCAG22/).
- **R3.** W3C WAI. [Developing Websites for Older People](https://www.w3.org/WAI/older-users/developing/).
- **R4.** W3C WAI. [Overview of Web Accessibility for Older Users: A Literature Review](https://www.w3.org/WAI/older-users/literature/). Síntesis verificable de literatura; no es un estudio realizado sobre REAlimenta.
- **R5.** OWASP. [Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html). Registro correlacionable y exclusión de datos sensibles.
- **R6.** Schwaber, K. y Sutherland, J. [The Scrum Guide, 2020](https://scrumguides.org/scrum-guide.html).
- **R7.** Microsoft. [Description of database normalization basics](https://learn.microsoft.com/en-us/previous-versions/troubleshoot/microsoft-365/microsoft-365-apps/access/database-normalization-description). Referencia técnica introductoria.
- **R8.** Fagin, R. (1977). [Multivalued Dependencies and a New Normal Form for Relational Databases](https://research.ibm.com/publications/multivalued-dependencies-and-a-new-normal-form-for-relational-databases). Publicación científica original sobre 4FN.

Fuentes consultadas el 25/11/2026. Las inferencias sobre REAlimenta se basan en sus archivos y pruebas; las referencias externas no acreditan automáticamente el cumplimiento del sistema.
