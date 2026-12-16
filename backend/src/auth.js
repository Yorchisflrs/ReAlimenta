import { randomBytes, createHmac, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { db, transaction, audit } from './db.js';
import { config } from './config.js';
import { notifyAdmins } from './notifications.js';
import { sendEmailConfirmation } from './email-confirmation.js';
import { requireTerms, TERMS } from './terms.js';
import { isGoogleAdminEmail } from './google-admins.js';
import { fail } from './errors.js';
import { unlink } from 'node:fs/promises';
import { text, registrationProfile, phone, personName, loginEmail, registrationEmail, password as passwordRule } from './validation.js';
import { donorProfile, organizationProfile } from './mappers.js';
import { saveLocalPhoto } from './photos.js';

const scrypt = promisify(scryptCallback);
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt}$${hash.toString('hex')}`;
}
export async function verifyPassword(password, encoded) {
  try {
    const [type, n, r, p, salt, digest] = encoded.split('$');
    if (type !== 'scrypt') return false;
    const actual = await scrypt(password, salt, 64, { N: Number(n), r: Number(r), p: Number(p) });
    const expected = Buffer.from(digest, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}

// "pendiente" es el estado inicial de usuarios en MySQL: permite consultar el perfil mientras se verifica.
// "suspendido" bloquea el acceso.
export const canSignIn = estado => estado === 'activo' || estado === 'pendiente';
export const isDemoEmail = correo => String(correo || '').toLowerCase().endsWith(`@${config.demoEmailDomain}`);
export const fullName = row => [row?.nombres, row?.apellidos].map(value => String(value || '').trim()).filter(Boolean).join(' ');

// Sesiones firmadas con HMAC. El esquema MySQL no incluye tabla de sesiones, así que la cookie
// lleva usuario, vencimiento y una huella de password_hash: cambiar la contraseña invalida todas las sesiones.
function sessionSecret() {
  if (config.sessionSecret.length >= 32) return config.sessionSecret;
  if (config.production) throw new Error('Configure SESSION_SECRET (al menos 32 caracteres) en .env antes de iniciar en producción.');
  console.warn('SESSION_SECRET no está configurado en .env: se usa una clave temporal y las sesiones se cerrarán al reiniciar.');
  return randomBytes(32).toString('hex');
}
const secret = sessionSecret();
const mac = value => createHmac('sha256', secret).update(value).digest();
export const passwordFingerprint = hash => mac(`password:${hash}`).toString('hex').slice(0, 32);
const csrfFor = nonce => mac(`csrf:${nonce}`).toString('hex');
const sameText = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Sesiones cerradas antes de vencer. Se conserva en memoria hasta su vencimiento natural.
const revoked = new Map();
export function revoke(session) {
  if (!session) return;
  revoked.set(session.n, session.e);
  if (revoked.size > 5000) { const now = Date.now(); for (const [nonce, until] of revoked) if (until <= now) revoked.delete(nonce); }
}
export function issueSession(row) {
  const payload = { u: row.id_usuario, n: randomBytes(16).toString('hex'), e: Date.now() + config.sessionHours * 3600000, p: passwordFingerprint(row.password_hash) };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { token: `${body}.${mac(body).toString('base64url')}`, payload, csrfToken: csrfFor(payload.n) };
}
function readSession(token) {
  if (!/^[A-Za-z0-9_-]{20,400}\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [body, signature] = token.split('.');
  if (!sameText(signature, mac(body).toString('base64url'))) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!payload || !Number.isSafeInteger(payload.u) || payload.u <= 0 || !/^[a-f0-9]{32}$/.test(String(payload.n)) ||
      !Number.isFinite(payload.e) || payload.e <= Date.now() || typeof payload.p !== 'string' || revoked.has(payload.n)) return null;
  return payload;
}
function sessionCookie(req) {
  const value = String(req.headers.cookie || '').split(';').map(item => item.trim()).find(item => item.startsWith('realimenta_session='));
  return value ? value.slice('realimenta_session='.length) : '';
}
export const cookieOptions = { httpOnly: true, secure: config.production, sameSite: 'lax', path: '/' };

export async function userFromRow(row, client = db) {
  if (!row) return null;
  const user = {
    id_usuario: row.id_usuario, nombre: fullName(row), nombres: row.nombres, apellidos: row.apellidos || '',
    correo: row.correo, telefono: row.telefono || '', rol: row.rol, estado: row.estado,
    correo_verificado: Boolean(row.correo_verificado_en), es_demostracion: isDemoEmail(row.correo), google_connected: Boolean(row.google_sub), fecha_registro: row.fecha_registro, perfil: null
  };
  if (row.rol === 'donante') user.perfil = donorProfile((await client.query('SELECT * FROM donantes WHERE id_usuario = ?', [row.id_usuario])).rows[0]);
  else if (row.rol === 'organizacion') user.perfil = organizationProfile((await client.query('SELECT * FROM organizaciones WHERE id_usuario = ?', [row.id_usuario])).rows[0]);
  return user;
}
export const publicUser = user => ({ id_usuario: user.id_usuario, nombre: user.nombre, correo: user.correo, telefono: user.telefono, rol: user.rol, estado: user.estado, correo_verificado: user.correo_verificado, google_connected: user.google_connected });

export async function loadSession(req, res, next) {
  const session = readSession(sessionCookie(req));
  if (session) {
    const row = (await db.query('SELECT * FROM usuarios WHERE id_usuario = ?', [session.u])).rows[0];
    if (row && canSignIn(row.estado) && !(row.rol === 'administrador' && row.google_sub && !isGoogleAdminEmail(row.correo)) && sameText(passwordFingerprint(row.password_hash), session.p)) {
      req.user = await userFromRow(row);
      req.csrfToken = csrfFor(session.n);
      req.session = session;
    }
  }
  next();
}
export function requireAuth(req, res, next) {
  if (!req.user) fail(401, 'AUTH_REQUIRED', 'Inicie sesión para continuar.');
  next();
}
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) fail(401, 'AUTH_REQUIRED', 'Inicie sesión para continuar.');
    if (!roles.includes(req.user.rol)) fail(403, 'FORBIDDEN', 'Su rol no permite realizar esta operación.');
    next();
  };
}
export function requireVerified(req) {
  if (!req.user.perfil || req.user.perfil.estado_verificacion !== 'verificado')
    fail(403, 'PROFILE_PENDING', 'Administración debe verificar tu cuenta antes de que puedas publicar o solicitar donaciones.');
}
export function checkOrigin(req, res, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    const allowed = new Set([config.origin, `http://127.0.0.1:${config.port}`, `http://localhost:${config.port}`]);
    if (origin && !allowed.has(origin)) fail(403, 'INVALID_ORIGIN', 'El origen de la petición no está autorizado.');
    if (req.get('sec-fetch-site') === 'cross-site') fail(403, 'INVALID_ORIGIN', 'No se admiten peticiones de otro sitio.');
  }
  next();
}
export function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || ['/auth/login', '/auth/register', '/auth/recuperacion/solicitar', '/auth/recuperacion/restablecer', '/auth/correo/confirmar'].includes(req.path)) return next();
  requireAuth(req, res, () => {});
  const value = req.get('x-csrf-token') || '';
  if (!/^[a-f0-9]{64}$/.test(value) || !sameText(value, req.csrfToken))
    fail(403, 'CSRF_REQUIRED', 'La sesión de seguridad cambió. Actualice la página e intente nuevamente.');
  next();
}

// Límite defensivo por IP. Solo cuentan los intentos fallidos (contraseña incorrecta) y los registros:
// así un aula o una oficina que comparten la misma red no se bloquean por entrar correctamente.
const attempts = new Map();
function entryFor(key) {
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || entry.until < now) { entry = { count: 0, until: now + 15 * 60000 }; attempts.set(key, entry); }
  if (attempts.size > 10000) for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
  return entry;
}
function loginLimit(req) {
  if (entryFor(`fallos:${req.ip}`).count >= 30) fail(429, 'TOO_MANY_ATTEMPTS', 'Demasiados intentos fallidos. Espere 15 minutos antes de reintentar.');
}
const failedAttempt = req => { entryFor(`fallos:${req.ip}`).count++; };
// Registros: cuentan las cuentas creadas, no los formularios con datos inválidos.
function registerLimit(req) {
  if (entryFor(`registro:${req.ip}`).count >= 40) fail(429, 'TOO_MANY_ATTEMPTS', 'Se crearon muchas cuentas desde esta conexión. Espere 15 minutos antes de reintentar.');
}
const passwordInput = passwordRule;
const DUMMY_HASH = 'scrypt$16384$8$1$fb532b197b88147b5c4ab329a711f814$' + '00'.repeat(64);

export const authRouter = Router();
authRouter.get('/options', (req, res) => res.json({ data: { demo_accounts: !config.production } }));
authRouter.get('/me', requireAuth, (req, res) => res.json({ user: req.user, csrfToken: req.csrfToken }));
authRouter.post('/login', async (req, res) => {
  loginLimit(req);
  const correo = loginEmail(req.body.correo);
  const password = typeof req.body.contrasena === 'string' && req.body.contrasena.length <= 128 ? req.body.contrasena : '';
  const row = (await db.query('SELECT * FROM usuarios WHERE correo = ?', [correo])).rows[0];
  // Ejecutar hash también para usuarios inexistentes reduce diferencias de tiempo observables.
  const verified = await verifyPassword(password, row?.password_hash || DUMMY_HASH);
  if (!row || !verified || !canSignIn(row.estado) || isGoogleAdminEmail(correo)) { failedAttempt(req); fail(401, 'INVALID_CREDENTIALS', 'Correo o contraseña incorrectos.'); }
  const issued = issueSession(row);
  revoke(req.session);
  await audit(db, row.id_usuario, 'usuarios', row.id_usuario, 'iniciar_sesion');
  const user = await userFromRow(row);
  res.cookie('realimenta_session', issued.token, { ...cookieOptions, maxAge: config.sessionHours * 3600000 });
  res.json({ user, csrfToken: issued.csrfToken });
});
// Cambio de contraseña desde "Mi perfil": exige la actual. La sesión se renueva porque la anterior
// queda invalidada al cambiar la contraseña (las sesiones guardan su huella).
authRouter.post('/contrasena', requireAuth, async (req, res) => {
  loginLimit(req);
  const row = (await db.query('SELECT * FROM usuarios WHERE id_usuario = ?', [req.user.id_usuario])).rows[0];
  const current = typeof req.body.actual === 'string' && req.body.actual.length <= 128 ? req.body.actual : '';
  if (!(await verifyPassword(current, row.password_hash))) { failedAttempt(req); fail(422, 'WRONG_PASSWORD', 'La contraseña actual no es correcta.'); }
  const hash = await hashPassword(passwordInput(req.body.nueva));
  await transaction(async client => {
    await client.query('UPDATE usuarios SET password_hash = ? WHERE id_usuario = ?', [hash, row.id_usuario]);
    await audit(client, row.id_usuario, 'usuarios', row.id_usuario, 'cambiar_contrasena');
  });
  revoke(req.session);
  const issued = issueSession({ ...row, password_hash: hash });
  res.cookie('realimenta_session', issued.token, { ...cookieOptions, maxAge: config.sessionHours * 3600000 });
  res.json({ data: { message: 'Contraseña actualizada.' }, csrfToken: issued.csrfToken });
});
authRouter.post('/logout', requireAuth, async (req, res) => {
  revoke(req.session);
  await audit(db, req.user.id_usuario, 'usuarios', req.user.id_usuario, 'cerrar_sesion');
  res.clearCookie('realimenta_session', cookieOptions).json({ data: { message: 'Sesión cerrada.' } });
});
authRouter.post('/register', async (req, res) => {
  registerLimit(req);
  const nombre = personName(req.body.nombre, 'nombre');
  const correo = registrationEmail(req.body.correo);
  if (isGoogleAdminEmail(correo)) fail(409, 'GOOGLE_REQUIRED', 'Para esta cuenta, utiliza Continuar con Google.');
  const rol = req.body.rol;
  if (!['donante', 'organizacion'].includes(rol)) fail(422, 'INVALID_ROLE', 'Solo se permite registro público de donantes o beneficiarias.');
  const telefono = phone(req.body.telefono);
  const perfil = registrationProfile(req.body, rol);
  // Consentimiento para tratar los datos personales (Ley 29733): sin él no se crea la cuenta.
  if (req.body.acepta_datos !== true) fail(422, 'CONSENT_REQUIRED', 'Para registrarte, acepta el uso de tus datos personales.');
  requireTerms(req.body);
  const hash = await hashPassword(passwordInput(req.body.contrasena));
  const foto = perfil.tipo_establecimiento === 'particular' && !req.body.foto ? null : await saveLocalPhoto(req.body.foto);
  if (foto) perfil.foto_local = foto.relativePath;
  let result;
  try {
    result = await transaction(async client => {
      if ((await client.query('SELECT 1 FROM usuarios WHERE correo = ?', [correo])).rowCount)
        fail(409, 'EMAIL_IN_USE', 'Ya existe una cuenta registrada con este correo.');
      // estado queda con el valor por defecto de la tabla ("pendiente") hasta la verificación administrativa.
      const user = await client.query('INSERT INTO usuarios (nombres, apellidos, correo, password_hash, telefono, rol) VALUES (?, NULL, ?, ?, ?, ?)', [nombre, correo, hash, telefono, rol]);
      const entries = Object.entries(perfil);
      await client.query(`INSERT INTO ${rol === 'donante' ? 'donantes' : 'organizaciones'} (id_usuario, ${entries.map(([key]) => key).join(', ')})
        VALUES (?, ${entries.map(() => '?').join(', ')})`, [user.insertId, ...entries.map(([, value]) => value)]);
      await audit(client, user.insertId, 'usuarios', user.insertId, 'registrar', { rol, estado_verificacion: 'pendiente', consentimiento_datos: true, acepta_terminos: true, version_terminos: TERMS.version });
      await notifyAdmins(client, { titulo: 'Cuenta nueva por verificar', mensaje: nombre + ' completó el registro.', tipo: 'cuenta_nueva' });
      return { id_usuario: user.insertId, estado_verificacion: 'pendiente', message: 'Cuenta registrada. El perfil requiere verificación administrativa; puede iniciar sesión para consultar sus datos.' };
    });
  } catch (error) {
    // Si el registro no se guarda, la foto del local no queda huérfana en la carpeta.
    if (foto) await unlink(foto.destination).catch(cleanup => console.error('No se pudo eliminar la foto del local no registrada:', cleanup.message));
    throw error;
  }
  entryFor(`registro:${req.ip}`).count++;
  let correoConfirmacion = 'no_disponible';
  if (!isDemoEmail(correo)) {
    try { correoConfirmacion = await sendEmailConfirmation(result.id_usuario); }
    catch { correoConfirmacion = 'fallo_envio'; }
  }
  res.status(201).json({ data: { ...result, confirmacion_correo: correoConfirmacion } });
});
