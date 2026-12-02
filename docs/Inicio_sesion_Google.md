# Inicio de sesión con Google en REAlimenta

El acceso requiere un cliente OAuth de Google Cloud y sus credenciales privadas en `.env` (local) o en Variables del servicio web (Railway). Sin ellas, el botón permanece deshabilitado. No se necesita HTTPS para la prueba local en `127.0.0.1`; para Railway sí se usará un dominio HTTPS.

## Configuración local del cliente

1. En Google Auth Platform, configurar la pantalla de consentimiento. Elegir público **Externo** si participarán cuentas Gmail y cuentas de distintas organizaciones; **Interno** limita el acceso a la organización de Google Workspace. Durante el modo de prueba, agregar las cuentas que harán la demostración como usuarios de prueba.
2. Crear un **ID de cliente de OAuth** de tipo **Aplicación web** y ponerle el nombre `REAlimenta`.
3. En **Orígenes autorizados de JavaScript**, agregar `http://127.0.0.1:3000` si la consola solicita un origen. La autorización de este proyecto se inicia en el servidor; el origen no reemplaza la URI de redirección.
4. En **URI de redireccionamiento autorizados**, agregar exactamente `http://127.0.0.1:3000/api/auth/google/callback`.
5. Copiar el ID y el secreto a `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` dentro de `.env` local. No pegar el secreto en Git, un documento ni un mensaje público. Reiniciar `npm start`.
6. Abrir `http://127.0.0.1:3000/login.html`. Elegir Donante o Beneficiaria, aceptar el uso del nombre y correo, y continuar con Google.

Si el puerto cambia, también deben cambiar `PORT`, `APP_ORIGIN`, el origen autorizado y la URI de redirección. No mezclar `localhost` con `127.0.0.1`: Google compara la URI exactamente.

## Cómo funciona

- Google confirma la identidad; REAlimenta guarda el identificador estable `sub`, no usa el correo como clave de identidad.
- Si la cuenta ya está vinculada, entra directamente. Si es nueva, se crea con el rol elegido, sin contraseña conocida por nadie, y se abre **Mi perfil**. Debe completar teléfono, DNI del representante, datos del negocio o entidad y ubicación; administración verifica la cuenta antes de publicar o solicitar.
- Si el correo ya corresponde a una cuenta local, no se vincula automáticamente. La persona entra con su contraseña y usa **Mi perfil → Vincular Google**. El correo de Google debe coincidir con el de ese perfil.
- El flujo usa `state`, `nonce`, PKCE, cookie temporal HttpOnly y validación del token de identidad. No solicita permisos de Gmail/Drive ni guarda tokens de acceso o actualización.
- Las cuentas suspendidas siguen bloqueadas. El botón de Google no convierte una cuenta nueva en administrador ni elimina la verificación administrativa.

## Railway

El dominio actual es `https://realimenta-production.up.railway.app`. Registrar ese origen y la URI exacta `https://realimenta-production.up.railway.app/api/auth/google/callback` en el cliente web. Configurar `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` como Variables privadas del servicio web, además de `APP_ORIGIN=https://DOMINIO`. Reiniciar o desplegar el servicio y probar el acceso desde la URL pública.

## Comprobaciones y errores comunes

`GET /api/auth/google/status` indica si las dos credenciales están configuradas y muestra la URI que usará el servidor. `redirect_uri_mismatch` significa que esa URI no coincide exactamente con la registrada en Google. Si la cuenta de la universidad bloquea aplicaciones externas, revisar la política de su administrador o probar una cuenta permitida en la pantalla de consentimiento.

Fuentes: [Google OAuth para servidor web](https://developers.google.com/identity/protocols/oauth2/web-server) y [OpenID Connect: ID token y `sub`](https://developers.google.com/identity/openid-connect/openid-connect).

## Registro según el rol

En el registro se elige Donante o Beneficiaria una sola vez y se pulsa Continuar con Google. Google confirma nombre y correo; en el primer acceso se abre automáticamente Completa tu registro. Se exige teléfono, DNI, dirección y mapa, foto del local y consentimiento; para donantes también RUC y nombre del negocio, y para beneficiarias tipo de entidad y número de personas atendidas. Hasta la verificación administrativa no se puede publicar ni solicitar. El rol de una cuenta existente se conserva aunque se elija otro botón al entrar.

La prueba real de la cuenta Google requiere que la persona elija su cuenta y autorice el acceso. El flujo solo solicita openid, email y profile. Google permite el acceso sin lista de usuarios de prueba para estos permisos básicos, incluso En pruebas; la audiencia debe permitir cuentas externas. Referencia: [Estados de una aplicación OAuth](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview).

## Administradores con Google

Configurar GOOGLE_ADMIN_EMAILS en Variables privadas de Railway y en .env local. Solo un token verificado de Google para un correo de esa lista permite asignar automáticamente el rol administrador. Esos usuarios entran desde el botón único Continuar con Google de login.html, sin elegir Donante o Beneficiaria ni registrar un local. No se crean contraseñas compartidas. Si existía una cuenta local con ese correo, al validar Google se vincula y se invalidan sus contraseñas y sesiones anteriores antes de elevar permisos. Las cuentas suspendidas permanecen bloqueadas y la operación queda en auditoría. El registro y el acceso con contraseña no permiten usar los correos reservados para administración. Los correos autorizados se mantienen fuera de Git.
