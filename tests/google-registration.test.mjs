import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import sharp from 'sharp';
import { startSandbox } from './helpers/mysql-sandbox.mjs';

test('Registro Google exige los datos del rol y foto, y conserva pendiente la verificación', async () => {
  const sandbox = await startSandbox();
  process.env.GOOGLE_CLIENT_ID = 'prueba.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'secreto-de-prueba';
  const { createGoogleRouter } = await import('../backend/src/google-auth.js');
  const { loadSession, csrf, issueSession } = await import('../backend/src/auth.js');
  const { businessRouter } = await import('../backend/src/business.js');
  const { errorHandler } = await import('../backend/src/errors.js');
  const { ensureCatalogs, activeValues } = await import('../backend/src/catalogs.js');
  const { db, pool } = await import('../backend/src/db.js');
  await ensureCatalogs();
  let claims;
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use('/api', loadSession, csrf);
  app.use('/api/auth/google', createGoogleRouter({ exchange: async code => code, verify: async () => claims }));
  app.use('/api', businessRouter);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const photo = { tipo: 'image/png', datos: (await sharp({ create: { width: 12, height: 12, channels: 3, background: '#227744' } }).png().toBuffer()).toString('base64') };
  try {
    for (const role of ['donante', 'organizacion']) {
      const start = await fetch(`${base}/api/auth/google/start?rol=${role}&consent=1`, { redirect: 'manual' });
      const url = new URL(start.headers.get('location'));
      claims = { sub: `google-${role}`, email: `${role}@gmail.com`, email_verified: true, name: 'Persona Prueba', nonce: url.searchParams.get('nonce') };
      const callback = await fetch(`${base}/api/auth/google/callback?state=${url.searchParams.get('state')}&code=prueba`, { redirect: 'manual', headers: { Cookie: start.headers.getSetCookie()[0].split(';')[0] } });
      assert.equal(callback.headers.get('location'), `/${role}.html#perfil`);
      const row = (await db.query('SELECT * FROM usuarios WHERE google_sub = ?', [claims.sub])).rows[0];
      const session = issueSession(row);
      const headers = { Cookie: `realimenta_session=${session.token}`, 'x-csrf-token': session.csrfToken, 'Content-Type': 'application/json' };
      const profile = { departamento: 'Puno', provincia: 'Puno', distrito: 'Puno', direccion: 'Jiron Lima numero cien', latitud: -15.840908, longitud: -70.0289581, ubicacion_confirmada: true, responsable: 'Persona Prueba', dni_representante: '71234567', ...(role === 'donante' ? { nombre_establecimiento: 'Panaderia de prueba', tipo_establecimiento: 'negocio', ruc: '20123456789' } : { nombre: 'Comedor de prueba', tipo_organizacion: activeValues('tipo_organizacion')[0], numero_beneficiarios: 30 }) };
      const body = { nombre: 'Persona Prueba', telefono: '951234567', perfil: profile, foto: photo, acepta_datos: true, acepta_terminos: true, version_terminos: '2026-12-05' };
      const patch = async value => fetch(`${base}/api/perfil`, { method: 'PATCH', headers, body: JSON.stringify(value) });
      assert.equal((await patch({ ...body, acepta_datos: false })).status, 422);
      assert.equal((await patch({ ...body, perfil: { ...profile, dni_representante: '' } })).status, 422);
      const roleKey = role === 'donante' ? 'ruc' : 'tipo_organizacion';
      assert.equal((await patch({ ...body, perfil: { ...profile, [roleKey]: '' } })).status, 422);
      if (role === 'donante') {
        const particular = await patch({ ...body, perfil: { ...profile, tipo_establecimiento: 'particular' } });
        assert.equal(particular.status, 422);
        assert.equal((await particular.json()).error.code, 'INVALID_DONOR_TYPE');
      }
      assert.equal((await patch({ ...body, foto: undefined })).status, 422);
      assert.equal((await patch({ ...body, acepta_terminos: false })).status, 422);
      assert.equal((await patch({ ...body, version_terminos: 'anterior' })).status, 422);
      const complete = await patch(body);
      const result = await complete.json();
      assert.equal(complete.status, 200, JSON.stringify(result));
      assert.ok(result.data.perfil.foto_url);
      assert.equal(result.data.perfil.estado_verificacion, 'pendiente');
      assert.equal(result.data.usuario.rol, role);
      assert.equal((await fetch(`${base}/api/donaciones`, { method: 'POST', headers, body: '{}' })).status, 403);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end(); await sandbox.stop();
  }
});
