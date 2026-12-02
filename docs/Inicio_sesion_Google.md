# Inicio de sesión con Google en REAlimenta

El código local está preparado. **Todavía falta crear el cliente OAuth en Google Cloud** y colocar sus credenciales privadas en `.env`; sin ellas, la interfaz muestra Google como pendiente de configuración. No se necesita HTTPS para la prueba local en `127.0.0.1`; para Railway sí se usará un dominio HTTPS.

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

## Railway más adelante

Cuando exista el dominio HTTPS, agregar su origen `https://DOMINIO` y la URI exacta `https://DOMINIO/api/auth/google/callback` al mismo cliente o a un cliente web separado. Configurar `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` como Variables privadas del servicio web, además de `APP_ORIGIN=https://DOMINIO`. Reiniciar o desplegar el servicio y probar el acceso desde la URL pública.

## Comprobaciones y errores comunes

`GET /api/auth/google/status` indica si las dos credenciales están configuradas y muestra la URI que usará el servidor. `redirect_uri_mismatch` significa que esa URI no coincide exactamente con la registrada en Google. Si la cuenta de la universidad bloquea aplicaciones externas, revisar la política de su administrador o probar una cuenta permitida en la pantalla de consentimiento.

Fuentes: [Google OAuth para servidor web](https://developers.google.com/identity/protocols/oauth2/web-server) y [OpenID Connect: ID token y `sub`](https://developers.google.com/identity/openid-connect/openid-connect).
