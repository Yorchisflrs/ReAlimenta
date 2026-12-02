import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import net from 'node:net';
import { startSandbox } from './helpers/mysql-sandbox.mjs';

async function freePort() {
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

test('Google OAuth crea cuenta pendiente, usa sub, rechaza colisiones y permite vinculación explícita', async () => {
  const sandbox = await startSandbox();
  const port = await freePort();
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: 'cliente-prueba.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'secreto-de-prueba',
    APP_ORIGIN: `http://127.0.0.1:${port}`
  });
  const { createGoogleRouter } = await import('../backend/src/google-auth.js');
  const { loadSession, csrf, issueSession } = await import('../backend/src/auth.js');
  const { db, pool } = await import('../backend/src/db.js');
  let claims;
  const app = express();
  app.use('/api', loadSession, csrf);
  app.use('/api/auth/google', createGoogleRouter({ exchange: async code => code, verify: async () => claims }));
  const server = app.listen(port, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  async function begin(role = 'donante') {
    const response = await fetch(`${base}/api/auth/google/start?rol=${role}&consent=1`, { redirect: 'manual' });
    assert.equal(response.status, 302);
    const url = new URL(response.headers.get('location'));
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('redirect_uri'), `${base}/api/auth/google/callback`);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    return { state: url.searchParams.get('state'), nonce: url.searchParams.get('nonce'), cookie: response.headers.getSetCookie()[0].split(';')[0] };
  }
  async function callback(flow, cookie = flow.cookie, code = 'fake-token') {
    return fetch(`${base}/api/auth/google/callback?state=${flow.state}&code=${code}`, { headers: { Cookie: cookie }, redirect: 'manual' });
  }
  try {
    assert.equal((await (await fetch(`${base}/api/auth/google/status`)).json()).data.enabled, true);
    const first = await begin();
    claims = { sub: 'google-123', email: 'nuevo@gmail.com', email_verified: true, name: 'Jorge Flores', nonce: first.nonce };
    const created = await callback(first);
    assert.equal(created.status, 302);
    assert.equal(created.headers.get('location'), '/donante.html#perfil');
    assert.ok(created.headers.getSetCookie().some(value => value.startsWith('realimenta_session=')));
    let row = (await db.query('SELECT * FROM usuarios WHERE google_sub = ?', ['google-123'])).rows[0];
    assert.equal(row.estado, 'pendiente');
    assert.equal(row.rol, 'donante');
    assert.equal((await db.query('SELECT nombre_establecimiento FROM donantes WHERE id_usuario = ?', [row.id_usuario])).rowCount, 1);

    const second = await begin('organizacion');
    claims = { ...claims, email: 'correo-cambiado@gmail.com', nonce: second.nonce };
    const again = await callback(second);
    assert.equal(again.headers.get('location'), '/donante.html#perfil');
    assert.equal((await db.query('SELECT COUNT(*) AS total FROM usuarios WHERE google_sub = ?', ['google-123'])).rows[0].total, 1);

    const collision = await begin();
    claims = { sub: 'otra-cuenta-google', email: 'nuevo@gmail.com', email_verified: true, nonce: collision.nonce };
    assert.equal((await callback(collision)).headers.get('location'), '/login.html?google=existing');

    const invalid = await begin();
    claims = { sub: 'nuevo-sub', email: 'otro@gmail.com', email_verified: false, nonce: invalid.nonce };
    assert.equal((await callback(invalid)).headers.get('location'), '/login.html?google=error');
    assert.equal((await db.query('SELECT COUNT(*) AS total FROM usuarios WHERE google_sub = ?', ['nuevo-sub'])).rows[0].total, 0);

    const localUser = await db.query("INSERT INTO usuarios (nombres, correo, password_hash, rol) VALUES ('María Pérez', 'local@gmail.com', 'hash-local-de-prueba', 'donante')");
    await db.query('INSERT INTO donantes (id_usuario, nombre_establecimiento) VALUES (?, ?)', [localUser.insertId, 'Panadería local']);
    row = (await db.query('SELECT * FROM usuarios WHERE id_usuario = ?', [localUser.insertId])).rows[0];
    const issued = issueSession(row);
    const sessionCookie = `realimenta_session=${issued.token}`;
    const link = await fetch(`${base}/api/auth/google/link`, {
      method: 'POST', headers: { Cookie: sessionCookie, 'x-csrf-token': issued.csrfToken, 'Content-Type': 'application/json' }, body: '{}'
    });
    assert.equal(link.status, 200);
    const linkUrl = new URL((await link.json()).data.url);
    assert.equal(linkUrl.searchParams.get('scope'), 'openid email profile');
    claims = { sub: 'google-local', email: 'local@gmail.com', email_verified: true, nonce: linkUrl.searchParams.get('nonce') };
    const linked = await callback({ state: linkUrl.searchParams.get('state') }, `${link.headers.getSetCookie()[0].split(';')[0]}; ${sessionCookie}`);
    assert.equal(linked.headers.get('location'), '/donante.html#perfil');
    assert.equal((await db.query('SELECT google_sub FROM usuarios WHERE id_usuario = ?', [localUser.insertId])).rows[0].google_sub, 'google-local');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
    await sandbox.stop();
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
  }
});
