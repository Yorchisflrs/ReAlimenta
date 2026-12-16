import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { audit, db, transaction } from './db.js';
import { config } from './config.js';
import { canSignIn, cookieOptions, hashPassword, issueSession, requireAuth, revoke } from './auth.js';
import { loginEmail } from './validation.js';
import { isGoogleAdminEmail } from './google-admins.js';

const CALLBACK = '/api/auth/google/callback';
const FLOW_COOKIE = 'realimenta_google_flow';
const FLOW_MS = 10 * 60 * 1000;
const secret = config.sessionSecret || randomBytes(32).toString('hex');
const verifierClient = new OAuth2Client(config.google.clientId || undefined);
const enabled = () => Boolean(config.google.clientId && config.google.clientSecret);
const mac = value => createHmac('sha256', secret).update(`google:${value}`).digest('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const flowCookieOptions = { ...cookieOptions, path: CALLBACK, maxAge: FLOW_MS };
const clearFlowCookieOptions = { ...cookieOptions, path: CALLBACK };
const callbackUrl = () => `${config.origin}${CALLBACK}`;

function readFlow(req) {
  const cookie = String(req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith(`${FLOW_COOKIE}=`));
  const value = cookie?.slice(FLOW_COOKIE.length + 1) || '';
  const [body, signature] = value.split('.');
  if (!body || !same(signature, mac(body))) return null;
  try {
    const flow = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return flow?.expires > Date.now() && /^[a-f0-9]{64}$/.test(flow.state) ? flow : null;
  } catch { return null; }
}

function begin(req, res, mode, role) {
  if (!enabled()) return null;
  const flow = {
    state: randomBytes(32).toString('hex'),
    nonce: randomBytes(32).toString('hex'),
    verifier: randomBytes(32).toString('base64url'),
    mode, role, userId: mode === 'link' ? req.user.id_usuario : null,
    expires: Date.now() + FLOW_MS
  };
  const body = Buffer.from(JSON.stringify(flow)).toString('base64url');
  res.cookie(FLOW_COOKIE, `${body}.${mac(body)}`, flowCookieOptions);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  for (const [key, value] of Object.entries({
    client_id: config.google.clientId, redirect_uri: callbackUrl(), response_type: 'code',
    scope: 'openid email profile', state: flow.state, nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256', prompt: 'select_account'
  })) url.searchParams.set(key, value);
  return url.toString();
}

async function exchangeCode(code, verifier) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: config.google.clientId, client_secret: config.google.clientSecret,
      redirect_uri: callbackUrl(), code_verifier: verifier, grant_type: 'authorization_code'
    })
  });
  if (!response.ok) throw new Error('Google rechazó el código de autorización.');
  const tokens = await response.json();
  if (typeof tokens.id_token !== 'string') throw new Error('Google no entregó un token de identidad.');
  return tokens.id_token;
}

async function verifyIdentity(idToken) {
  const ticket = await verifierClient.verifyIdToken({ idToken, audience: config.google.clientId });
  return ticket.getPayload();
}

function personName(payload) {
  const raw = [payload.given_name, payload.family_name].filter(Boolean).join(' ') || payload.name || '';
  const pieces = String(raw).match(/\p{L}+/gu) || [];
  if (!pieces.length) return 'Usuario Google';
  if (pieces.length === 1) pieces.push('Google');
  return pieces.join(' ').slice(0, 150);
}

function identity(payload, nonce) {
  if (!payload || payload.email_verified !== true || !same(payload.nonce, nonce) ||
      typeof payload.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(payload.sub))
    throw new Error('La identidad de Google no pasó la verificación.');
  const email = loginEmail(payload.email);
  const domain = email.split('@').at(-1);
  const authoritativeEmail = domain === 'gmail.com' || (typeof payload.hd === 'string' && payload.hd.toLowerCase() === domain);
  return { sub: payload.sub, email, name: personName(payload), authoritativeEmail };
}

async function administratorForGoogle(client, google, linked) {
  if (!google.authoritativeEmail) throw Object.assign(new Error('El correo administrativo requiere una cuenta oficial de Google Workspace.'), { oauthCode: 'admin_email' });
  const existing = (await client.query('SELECT * FROM usuarios WHERE correo = ? FOR UPDATE', [google.email])).rows[0];
  if ((linked && existing && linked.id_usuario !== existing.id_usuario) || (existing?.google_sub && existing.google_sub !== google.sub))
    throw Object.assign(new Error('La identidad ya pertenece a otra cuenta.'), { oauthCode: 'different' });
  const account = linked || existing;
  if (account && !canSignIn(account.estado)) throw Object.assign(new Error('Cuenta suspendida.'), { oauthCode: 'suspended' });
  const changed = !account || account.rol !== 'administrador' || account.google_sub !== google.sub;
  let userId = account?.id_usuario;
  if (!account) {
    const password = await hashPassword(randomBytes(32).toString('hex'));
    const created = await client.query("INSERT INTO usuarios (nombres, correo, password_hash, google_sub, rol, estado) VALUES (?, ?, ?, ?, 'administrador', 'activo')", [google.name, google.email, password, google.sub]);
    userId = created.insertId;
  } else if (changed) {
    // Invalida contraseñas y sesiones anteriores antes de conceder permisos administrativos.
    const password = await hashPassword(randomBytes(32).toString('hex'));
    await client.query("UPDATE usuarios SET google_sub = ?, correo = ?, rol = 'administrador', estado = 'activo', password_hash = ? WHERE id_usuario = ?", [google.sub, google.email, password, userId]);
  }
  if (changed) await audit(client, userId, 'usuarios', userId, 'autorizar_administrador_google', { rol_anterior: account?.rol || null, identidad_google_verificada: true });
  const row = (await client.query('SELECT * FROM usuarios WHERE id_usuario = ?', [userId])).rows[0];
  return { row, fresh: !account, linked: changed && Boolean(account) };
}

async function accountForGoogle(flow, google, currentUser) {
  return transaction(async client => {
    const linked = (await client.query('SELECT * FROM usuarios WHERE google_sub = ? FOR UPDATE', [google.sub])).rows[0];
    if (flow.mode === 'link') {
      if (!currentUser || currentUser.id_usuario !== flow.userId) throw Object.assign(new Error('Sesión cambiada.'), { oauthCode: 'session' });
      const account = (await client.query('SELECT * FROM usuarios WHERE id_usuario = ? FOR UPDATE', [flow.userId])).rows[0];
      if (!account || !canSignIn(account.estado)) throw Object.assign(new Error('Cuenta no disponible.'), { oauthCode: 'session' });
      if (account.correo.toLowerCase() !== google.email || (linked && linked.id_usuario !== account.id_usuario))
        throw Object.assign(new Error('El correo no coincide con esta cuenta.'), { oauthCode: 'different' });
      if (account.google_sub && account.google_sub !== google.sub)
        throw Object.assign(new Error('Ya existe otra vinculación.'), { oauthCode: 'different' });
      if (isGoogleAdminEmail(google.email)) return administratorForGoogle(client, google, linked);
      if (account.rol === 'administrador') throw Object.assign(new Error('Correo administrativo fuera de la lista.'), { oauthCode: 'admin_email' });
      if (!account.google_sub) {
        await client.query('UPDATE usuarios SET google_sub = ? WHERE id_usuario = ?', [google.sub, account.id_usuario]);
        await audit(client, account.id_usuario, 'usuarios', account.id_usuario, 'vincular_google');
      }
      return { row: { ...account, google_sub: google.sub }, fresh: false, linked: true };
    }
    if (isGoogleAdminEmail(google.email)) return administratorForGoogle(client, google, linked);
    if (linked?.rol === 'administrador') throw Object.assign(new Error('Correo administrativo fuera de la lista.'), { oauthCode: 'admin_email' });
    if (linked) return { row: linked, fresh: false, linked: false };
    // No se enlaza por coincidencia de correo: Google identifica la cuenta de forma estable con sub.
    if ((await client.query('SELECT 1 FROM usuarios WHERE correo = ? FOR UPDATE', [google.email])).rowCount)
      throw Object.assign(new Error('El correo ya tiene cuenta local.'), { oauthCode: 'existing' });
    if (!['donante', 'organizacion'].includes(flow.role)) throw Object.assign(new Error('Elige el tipo de cuenta.'), { oauthCode: 'role' });
    const randomPassword = await hashPassword(randomBytes(32).toString('hex'));
    const user = await client.query('INSERT INTO usuarios (nombres, correo, password_hash, google_sub, rol) VALUES (?, ?, ?, ?, ?)',
      [google.name, google.email, randomPassword, google.sub, flow.role]);
    if (flow.role === 'donante')
      await client.query('INSERT INTO donantes (id_usuario, nombre_establecimiento, responsable) VALUES (?, ?, ?)',
        [user.insertId, 'Negocio por completar', google.name]);
    else
      await client.query('INSERT INTO organizaciones (id_usuario, nombre, responsable) VALUES (?, ?, ?)',
        [user.insertId, 'Organización por completar', google.name]);
    await audit(client, user.insertId, 'usuarios', user.insertId, 'registrar_google',
      { rol: flow.role, estado_verificacion: 'pendiente', consentimiento_datos: true });
    const row = (await client.query('SELECT * FROM usuarios WHERE id_usuario = ?', [user.insertId])).rows[0];
    return { row, fresh: true, linked: false };
  });
}

export function createGoogleRouter({ exchange = exchangeCode, verify = verifyIdentity } = {}) {
  const router = Router();
  router.get('/status', (req, res) => res.json({ data: { enabled: enabled(), redirect_uri: enabled() ? callbackUrl() : null } }));
  router.get('/start', (req, res) => {
    if ((req.query.rol !== undefined && !['donante', 'organizacion'].includes(req.query.rol)) || req.query.consent !== '1')
      return res.redirect('/login.html?google=consent');
    const url = begin(req, res, 'login', req.query.rol);
    return res.redirect(url || '/login.html?google=unavailable');
  });
  router.post('/link', requireAuth, (req, res) => {
    const url = begin(req, res, 'link', req.user.rol);
    if (!url) return res.status(503).json({ error: { code: 'GOOGLE_UNAVAILABLE', message: 'El acceso con Google aún no está configurado.' } });
    res.json({ data: { url } });
  });
  router.get('/callback', async (req, res) => {
    const flow = readFlow(req);
    res.clearCookie(FLOW_COOKIE, clearFlowCookieOptions);
    if (!flow || !same(req.query.state, flow.state)) return res.redirect('/login.html?google=state');
    if (req.query.error) return res.redirect('/login.html?google=cancelled');
    if (typeof req.query.code !== 'string' || req.query.code.length > 2048) return res.redirect('/login.html?google=error');
    try {
      const payload = await verify(await exchange(req.query.code, flow.verifier));
      const google = identity(payload, flow.nonce);
      const account = await accountForGoogle(flow, google, req.user);
      if (!canSignIn(account.row.estado)) return res.redirect('/login.html?google=suspended');
      if (!account.fresh && !account.linked) await audit(db, account.row.id_usuario, 'usuarios', account.row.id_usuario, 'iniciar_sesion_google');
      if (google.authoritativeEmail && !account.row.correo_verificado_en && account.row.correo === google.email)
        await db.query('UPDATE usuarios SET correo_verificado_en = NOW() WHERE id_usuario = ? AND correo = ? AND google_sub = ?', [account.row.id_usuario, google.email, google.sub]);
      const issued = issueSession(account.row);
      revoke(req.session);
      res.cookie('realimenta_session', issued.token, { ...cookieOptions, maxAge: config.sessionHours * 3600000 });
      const page = account.row.rol === 'donante' ? 'donante.html' : account.row.rol === 'organizacion' ? 'organizacion.html' : 'administrador.html';
      return res.redirect(`/${page}${account.row.rol !== 'administrador' && (account.fresh || account.linked || !account.row.telefono) ? '#perfil' : ''}`);
    } catch (error) {
      const code = ['existing', 'different', 'session', 'suspended', 'role', 'admin_email'].includes(error.oauthCode) ? error.oauthCode : 'error';
      if (code === 'error') console.error('Falló el inicio de sesión con Google. Revise la configuración OAuth y la conexión.');
      return res.redirect(code === 'role' ? '/registro.html?google=role' : `/login.html?google=${code}`);
    }
  });
  return router;
}
