# Preparación de REAlimenta para Railway

El proyecto queda organizado en frontend y backend, con un solo servicio web Express y un servicio MySQL. Se mantienen las direcciones actuales y las cookies del mismo origen: separar carpetas no exige separar dominios ni cambiar los flujos de donante, organización y administrador.

## Estructura

```text
proyecto/
├── index.html                 Portada, conservada en la raíz
├── frontend/
│   ├── pages/                 administrador, donante, organización, login, registro y recuperación
│   ├── css/
│   ├── js/
│   └── assets/
├── backend/
│   ├── src/                   API, permisos, negocio, base de datos y archivos privados
│   ├── scripts/               Conexión, inicialización, migraciones y utilidades
│   └── db/                    SQL actual e historial de migraciones
├── tests/                     Pruebas existentes, con sus rutas actualizadas
├── docs/
├── uploads/                   Archivos locales privados; no se versionan
├── package.json               Comandos del proyecto completo
├── package-lock.json
├── Dockerfile
├── .dockerignore
├── railway.json
└── railway.env.example        Referencia de variables, sin secretos
```

Los HTML de `frontend/pages/` se sirven desde Express en `/login.html`, `/donante.html`, `/organizacion.html`, etc. Los recursos conservan `/css/`, `/js/` y `/assets/`. No se publica toda la carpeta `frontend` mediante un servidor estático: hacerlo permitiría abrir los paneles sin pasar por el control de rol. La API sigue en `/api/` y los archivos privados en las rutas autenticadas `/media/`.

## Trabajo local

Desde la raíz del proyecto:

```powershell
npm install
npm run check:structure
npm run db:check
npm start
```

`check:structure` revisa sintaxis, imports, archivos, enlaces locales y configuración. No conecta a la base. Las cinco pruebas funcionales que definirá el responsable del proyecto quedan para la siguiente etapa; este cambio no las sustituye.

La configuración local sigue en `.env`, en la raíz, y las fotos existentes permanecen en `uploads/`.

## Servicio web de Railway

1. Conectar el repositorio GitHub correcto a un servicio web. Dejar **Root Directory** en la raíz del repositorio, no en `backend` ni en `frontend`: la imagen necesita ambos y `index.html`.
2. Railway detecta el `Dockerfile` en la raíz. Dejar vacío cualquier **Start Command** manual que reemplace su `CMD`, para conservar la preparación de MySQL. La imagen instala dependencias de producción con `npm ci --omit=dev`. Al arrancar comprueba MySQL; si la base está totalmente vacía, crea las 17 tablas y los catálogos iniciales. Si ya tiene tablas, solo verifica su compatibilidad y nunca la migra ni borra datos.
3. Añadir MySQL al mismo proyecto y configurar las referencias de variables indicadas en `railway.env.example`. Si el servicio tiene otro nombre, reemplazar `MySQL` en esas referencias.
4. Crear un dominio del servicio web y usar su URL HTTPS como `APP_ORIGIN`. También se admite `RAILWAY_PUBLIC_DOMAIN` cuando Railway lo proporciona.
5. Configurar una `SESSION_SECRET` privada, aleatoria y de al menos 32 caracteres. Puede generarse localmente con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` y pegarse únicamente en Variables de Railway.
   Si se usará el inicio de sesión con Google, configurar también `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` y registrar la URI HTTPS exacta descrita en [Inicio de sesión con Google](Inicio_sesion_Google.md). El sistema puede iniciar sin esas variables, pero el botón de Google permanecerá deshabilitado.
6. Railway asigna `PORT`; la aplicación lo lee y en producción escucha en `0.0.0.0`. El proxy termina HTTPS; las sesiones mantienen cookies Secure y HttpOnly.
7. Configurar en el servicio web el **Healthcheck Path** `/api/health` y un tiempo de espera de 300 segundos. El chequeo depende de MySQL. `railway.json` conserva esa configuración para servicios heredados, pero Railway ya no permite activar Config as Code en servicios nuevos; en ese caso se configura desde el panel. El `Dockerfile` se detecta de forma independiente.

Las variables `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` y `DB_PASSWORD` siguen siendo válidas. Como alternativa se admiten `MYSQLHOST`, `MYSQLPORT`, `MYSQLDATABASE`, `MYSQLUSER` y `MYSQLPASSWORD`, referenciadas desde el servicio MySQL. No se usa `root` sin contraseña de XAMPP para la base remota.

Referencias: [Dockerfile en Railway](https://docs.railway.com/builds/dockerfiles), [MySQL y sus variables](https://docs.railway.com/databases/mysql), [estado de Config as Code](https://docs.railway.com/config-as-code), [healthchecks](https://docs.railway.com/deployments/healthchecks).

## Fotos y documentos persistentes

Adjuntar un volumen al **servicio web** en `/app/uploads`. Configurar `UPLOADS_DIR=/app/uploads/donaciones`. Las fotos de establecimientos y los documentos de verificación se almacenan junto a esa carpeta, en `/app/uploads/locales` y `/app/uploads/verificaciones`.

Para conservar los archivos actuales, transferir el contenido de `uploads/` al volumen manteniendo esas tres subcarpetas. Las filas de MySQL por sí solas no incluyen los archivos binarios. El Dockerfile no incorpora fotos privadas, documentos, `.env` ni la base local.

El volumen debe montarse en esa ruta antes de subir archivos. Los volúmenes se montan al arrancar el contenedor, no durante el build. Esta preparación está pensada para una sola instancia del servicio web.

Referencia: [volúmenes persistentes de Railway](https://docs.railway.com/volumes).

## Preparar MySQL sin perder los datos actuales

La reorganización de carpetas no requiere migrar ni modificar la base local.

Para conservar la información actual en Railway, respaldar MySQL y transferir sus datos a la base remota vacía, ajustando el destino al nombre asignado por Railway. No ejecutar un respaldo con `DROP TABLE` sobre una base que ya contenga información que se deba conservar. El archivo histórico `backend/db/realimenta_completa.sql` contiene `DROP TABLE` y no se incluye en la imagen de despliegue.

Para una instalación nueva sin datos, se incluye `backend/db/schema.sql`, con la estructura actual sin cuentas ni donaciones. El arranque del contenedor ejecuta `backend/scripts/db-prepare.mjs` (también disponible como `npm run db:prepare`): espera a MySQL, inicializa solo una base completamente vacía y verifica las 17 tablas. No crea cuentas ni datos de demostración. Para revisión o ejecución manual desde un entorno conectado a la base correspondiente:

```text
npm run db:init              # Solo revisa si la base está vacía
npm run db:init -- --apply   # Crea las tablas únicamente si no existe ninguna
npm run db:check             # Comprueba las 17 tablas
npm run db:prepare           # Inicializa solo si está vacía; en otro caso solo comprueba
```

Para una base existente que requiera actualización: realizar un respaldo, revisar `npm run db:migrate` y aplicar `npm run db:migrate -- --apply` cuando corresponda. El arranque nunca modifica una base que ya tenga tablas: si está incompleta, falla y muestra el error antes de servir tráfico. No ejecuta semillas ni migraciones de una base existente.

Las conexiones privadas de Railway se usan desde su red. Para importar desde el equipo local hace falta un acceso MySQL alcanzable por ese equipo, configurado al realizar el despliegue. Los accesos y archivos actuales se conservan migrando los datos existentes; `db:init` solo crea tablas vacías. No ejecutar `db:seed` automáticamente en producción: las cuentas de demostración tienen contraseñas públicas.

## Si Railway marca error

| Fase | Revisar primero |
| --- | --- |
| Build (`npm ci`) | Que la rama sea `main`, Root Directory sea `/`, se detecte `Dockerfile` y estén `package.json` y `package-lock.json` en la raíz. Revisar la línea exacta del registro de compilación. |
| Arranque sin dominio | Crear el dominio HTTPS y configurar `APP_ORIGIN` con su URL exacta, o verificar que Railway entregue `RAILWAY_PUBLIC_DOMAIN`. |
| Arranque sin MySQL | Crear el servicio MySQL y configurar las cinco variables `DB_*` con referencias al nombre real del servicio. No usar `127.0.0.1` ni `root` local. |
| Base incompleta | El arranque no ejecuta migraciones sobre datos existentes. Respaldar y aplicar la migración correspondiente; volver a comprobar 17/17 tablas. |
| Fotos perdidas tras reinicio | Adjuntar un volumen al servicio web en `/app/uploads` antes de publicar y usar `UPLOADS_DIR=/app/uploads/donaciones`. |
| Healthcheck fallido | Probar `/api/health`; depende de la base. Confirmar que el servicio escucha el `PORT` entregado por Railway y `HOST=0.0.0.0`. |

Los registros de Railway son necesarios para atribuir un error concreto del build o despliegue. Estas comprobaciones preparan el proyecto; no sustituyen una ejecución en la cuenta de destino.

## Estado de esta entrega

Se prepara la estructura y la configuración local para desplegar después. Aún corresponde configurar los servicios, variables, dominio y volumen de la cuenta Railway y transferir la base y sus archivos si se desean conservar. La compilación del contenedor debe verificarse en Railway o en un equipo con Docker; este equipo no dispone de Docker. Las pruebas de aceptación sobre la URL pública quedan pendientes para la siguiente etapa.
