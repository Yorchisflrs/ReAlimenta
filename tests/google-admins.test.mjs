import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { startSandbox } from './helpers/mysql-sandbox.mjs';

test('Google: seis administradores autorizados, correo institucional comprobado y roles públicos protegidos', async () => {
  const sandbox = await startSandbox();
  const emails = Array.from({ length: 5 }, (_, index) => `approved${index + 1}@gmail.com`);
  emails.push('docente@universidad.example');
  Object.assign(process.env, { GOOGLE_CLIENT_ID: 'prueba.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'secreto-de-prueba', GOOGLE_ADMIN_EMAILS: emails.map((email, index) => index ? email : email.toUpperCase()).join(', ') });
  const { createGoogleRouter } = await import('../backend/src/google-auth.js');
  const { authRouter, loadSession, csrf, issueSession, hashPassword, requireAuth, requireRole } = await import('../backend/src/auth.js');
  const { errorHandler } = await import('../backend/src/errors.js');
  const { businessRouter } = await import('../backend/src/business.js');
  const { db, pool } = await import('../backend/src/db.js');
  let claims;
  const app = express();
  app.use(express.json());
  app.use('/api', loadSession, csrf);
  app.use('/api/auth/google', createGoogleRouter({ exchange: async code => code, verify: async () => claims }));
  app.use('/api/auth', authRouter);
  app.get('/api/admin-only', requireAuth, requireRole('administrador'), (req, res) => res.json({ role: req.user.rol }));
  app.use('/api', businessRouter);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const rowFor = async email => (await db.query('SELECT * FROM usuarios WHERE correo = ?', [email])).rows[0];
  const sessionCookie = response => response.headers.getSetCookie().find(cookie => cookie.startsWith('realimenta_session='))?.split(';')[0];
  async function begin(role) {
    const response = await fetch(`${base}/api/auth/google/start?consent=1${role ? `&rol=${role}` : ''}`, { redirect: 'manual' });
    const url = new URL(response.headers.get('location'));
    assert.equal(url.origin, 'https://accounts.google.com');
    return { cookie: response.headers.getSetCookie()[0].split(';')[0], state: url.searchParams.get('state'), nonce: url.searchParams.get('nonce') };
  }
  const callback = (flow, cookie = flow.cookie) => fetch(`${base}/api/auth/google/callback?state=${flow.state}&code=prueba`, { headers: { Cookie: cookie }, redirect: 'manual' });
  async function google(email, sub, role, domain) {
    const flow = await begin(role);
    claims = { sub, email, email_verified: true, name: 'Persona Autorizada', nonce: flow.nonce, hd: domain };
    return callback(flow);
  }
  try {
    assert.equal((await fetch(`${base}/api/admin-only`)).status, 401);
    const before = {};
    for (const index of [2, 3]) {
      const created = await db.query("INSERT INTO usuarios (nombres, correo, password_hash, rol, estado) VALUES ('Persona Previa', ?, ?, 'donante', 'pendiente')", [emails[index], await hashPassword('PreviaLocal9!')]);
      await db.query("INSERT INTO donantes (id_usuario, nombre_establecimiento) VALUES (?, 'Local de prueba')", [created.insertId]);
      before[index] = await rowFor(emails[index]);
    }
    const old = issueSession(before[2]);
    const passwordLogin = () => fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correo: emails[2], contrasena: 'PreviaLocal9!' }) });
    assert.equal((await passwordLogin()).status, 401);
    const unsupportedInstitution = await google(emails.at(-1), 'unexpected-sub', undefined, 'otra.example');
    assert.equal(unsupportedInstitution.headers.get('location'), '/login.html?google=admin_email');
    assert.equal(await rowFor(emails.at(-1)), undefined);
    for (const [index, email] of emails.entries()) {
      let response;
      if (index === 3) {
        const session = issueSession(before[index]);
        const cookie = `realimenta_session=${session.token}`;
        const link = await fetch(`${base}/api/auth/google/link`, { method: 'POST', headers: { Cookie: cookie, 'x-csrf-token': session.csrfToken } });
        assert.equal(link.status, 200);
        const url = new URL((await link.json()).data.url);
        claims = { sub: `google-admin-${index}`, email, email_verified: true, nonce: url.searchParams.get('nonce') };
        response = await callback({ state: url.searchParams.get('state') }, `${link.headers.getSetCookie()[0].split(';')[0]}; ${cookie}`);
      } else response = await google(index ? email : email.toUpperCase(), `google-admin-${index}`, index === 1 ? 'organizacion' : undefined, index === 5 ? 'universidad.example' : undefined);
      assert.equal(response.headers.get('location'), '/administrador.html');
      const row = await rowFor(email);
      assert.equal(row.rol, 'administrador'); assert.equal(row.estado, 'activo');
      assert.equal(row.google_sub, `google-admin-${index}`);
      const admin = await fetch(`${base}/api/admin-only`, { headers: { Cookie: sessionCookie(response) } });
      assert.equal(admin.status, 200);
      if (before[index]) {
        assert.equal(row.id_usuario, before[index].id_usuario);
        assert.notEqual(row.password_hash, before[index].password_hash);
        assert.equal((await db.query('SELECT 1 FROM donantes WHERE id_usuario = ?', [row.id_usuario])).rowCount, 1);
      } else {
        assert.equal((await db.query('SELECT 1 FROM donantes WHERE id_usuario = ?', [row.id_usuario])).rowCount, 0);
        assert.equal((await db.query('SELECT 1 FROM organizaciones WHERE id_usuario = ?', [row.id_usuario])).rowCount, 0);
      }
      const audit = await db.query("SELECT 1 FROM auditoria WHERE id_usuario = ? AND accion = 'autorizar_administrador_google'", [row.id_usuario]);
      assert.equal(audit.rowCount, 1);
    }
    assert.equal((await fetch(`${base}/api/auth/me`, { headers: { Cookie: `realimenta_session=${old.token}` } })).status, 401);
    assert.equal((await passwordLogin()).status, 401);
    const savedHash = (await rowFor(emails[0])).password_hash;
    assert.equal((await google(emails[0], 'google-admin-0')).headers.get('location'), '/administrador.html');
    assert.equal((await rowFor(emails[0])).password_hash, savedHash);
    assert.equal((await db.query('SELECT COUNT(*) AS total FROM usuarios WHERE rol = ?', ['administrador'])).rows[0].total, 6);

    const invalid = await begin();
    claims = { sub: 'google-impersonator', email: emails[0], email_verified: false, nonce: invalid.nonce };
    assert.equal((await callback(invalid)).headers.get('location'), '/login.html?google=error');
    assert.equal((await rowFor(emails[0])).google_sub, 'google-admin-0');
    const collision = await google(emails[0], 'different-google-identity');
    assert.equal(collision.headers.get('location'), '/login.html?google=different');

    assert.equal((await fetch(`${base}/api/auth/google/start?rol=administrador&consent=1`, { redirect: 'manual' })).headers.get('location'), '/login.html?google=consent');
    const ordinary = await google('ordinary@gmail.com', 'google-ordinary');
    assert.equal(ordinary.headers.get('location'), '/registro.html?google=role');
    assert.equal(await rowFor('ordinary@gmail.com'), undefined);
    for (const role of ['donante', 'organizacion']) {
      const response = await google(`${role}@gmail.com`, `ordinary-${role}`, role);
      assert.equal(response.headers.get('location'), `/${role}.html#perfil`);
      assert.equal((await rowFor(`${role}@gmail.com`)).rol, role);
      assert.equal((await fetch(`${base}/api/admin-only`, { headers: { Cookie: sessionCookie(response) } })).status, 403);
      const cookie = sessionCookie(response);
      const me = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } })).json();
      const reservedChange = await fetch(`${base}/api/perfil`, { method: 'PATCH', headers: { Cookie: cookie, 'x-csrf-token': me.csrfToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ correo: emails[0], telefono: '951234567' }) });
      assert.equal(reservedChange.status, 409);
      assert.equal((await rowFor(`${role}@gmail.com`)).rol, role);
    }
    const reserved = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'Persona Prueba', correo: emails[4], rol: 'donante' }) });
    assert.equal(reserved.status, 409);
    await db.query("UPDATE usuarios SET estado = 'suspendido' WHERE correo = ?", [emails[4]]);
    assert.equal((await google(emails[4], 'google-admin-4')).headers.get('location'), '/login.html?google=suspended');
    assert.equal((await rowFor(emails[4])).estado, 'suspendido');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end(); await sandbox.stop();
  }
});
