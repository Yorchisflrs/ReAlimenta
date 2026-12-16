import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { arrangePhotos } from './helpers/donation-photos.mjs';
import { startSandbox } from './helpers/mysql-sandbox.mjs';
let sandbox, pool, db, server, base;
const users = {};
const call = async (method, url, body, who) => {
  const response = await fetch(base + url, { method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(who ? { Cookie: users[who].cookie, 'x-csrf-token': users[who].csrf } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
};
before(async () => {
  sandbox = await startSandbox();
  await promisify(execFile)(process.execPath, ['backend/scripts/seed.mjs'], { env: { ...process.env } });
  ({ db, pool } = await import('../backend/src/db.js'));
  const { createApp } = await import('../backend/src/app.js');
  server = createApp().listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const who of ['donante', 'organizacion', 'admin']) {
    const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correo: `${who}@realimenta.test`, contrasena: 'Realimenta2026!' }) });
    const body = await response.json(); assert.equal(response.status, 200);
    users[who] = { cookie: response.headers.getSetCookie()[0].split(';')[0], csrf: body.csrfToken };
  }
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await pool?.end(); await sandbox?.stop(); });

test('Servicios retirados: geocodificación y evaluación de rutas devuelven 404 con y sin sesión', async () => {
  for (const path of ['/api/geocode?q=Puno', '/api/rutas', '/api/destinos', '/api/donaciones/1/evaluacion-ruta', '/api/seguimiento/1/evaluacion-ruta'])
    for (const method of ['GET', 'POST']) for (const who of [undefined, 'donante', 'organizacion', 'admin'])
      assert.equal((await call(method, path, method === 'POST' ? {} : undefined, who)).status, 404);
});

test('Términos: se exige aceptación y versión vigente; la aceptación queda en auditoría', async () => {
  const terms = (await call('GET', '/api/public/terminos')).body.data;
  assert.equal(terms.version, '2026-12-05'); assert.ok(terms.sections.length >= 5);
  const foto = { tipo: 'image/png', datos: (await sharp({ create: { width: 20, height: 20, channels: 3, background: '#0b7156' } }).png().toBuffer()).toString('base64') };
  const payload = { nombre: 'Persona Registro Prueba', correo: 'terminos.nuevo@gmail.com', telefono: '951234567', rol: 'donante', contrasena: 'Registro2026!', acepta_datos: true, foto, perfil: { nombre_establecimiento: 'Panaderia de prueba', ruc: '20123456789', dni_representante: '71234567', direccion: 'Jiron Lima numero cien', departamento: 'Puno', provincia: 'Puno', distrito: 'Puno', latitud: -15.84, longitud: -70.02, ubicacion_confirmada: true } };
  for (const extra of [{}, { acepta_terminos: false, version_terminos: terms.version }, { acepta_terminos: true, version_terminos: 'anterior' }, { acepta_terminos: 'true', version_terminos: terms.version }]) {
    const response = await call('POST', '/api/auth/register', { ...payload, ...extra });
    assert.equal(response.status, 422); assert.equal(response.body.error.code, 'TERMS_REQUIRED');
  }
  assert.equal((await db.query('SELECT 1 FROM usuarios WHERE correo = ?', [payload.correo])).rowCount, 0);
  const result = await call('POST', '/api/auth/register', { ...payload, acepta_terminos: true, version_terminos: terms.version });
  assert.equal(result.status, 201);
  const audit = (await db.query("SELECT descripcion, fecha FROM auditoria WHERE id_usuario = ? AND accion = 'registrar'", [result.body.data.id_usuario])).rows[0];
  assert.equal(JSON.parse(audit.descripcion).version_terminos, terms.version); assert.ok(audit.fecha);
});

test('Contacto: requiere sesión y envía la consulta a notificaciones de administración', async () => {
  const body = { asunto: 'Consulta de prueba', mensaje: 'Necesito ayuda para actualizar mi local.' };
  assert.equal((await call('POST', '/api/contacto', body)).status, 401);
  assert.equal((await call('POST', '/api/contacto', { ...body, mensaje: '' }, 'donante')).status, 422);
  assert.equal((await call('POST', '/api/contacto', body, 'donante')).status, 201);
  const notifications = (await call('GET', '/api/notificaciones', undefined, 'admin')).body.data;
  assert.ok(notifications.some(item => item.tipo === 'consulta_contacto' && item.mensaje.includes(body.mensaje)));
});

test('Observaciones opcionales: permite nota vacía o corta, guarda incidencias y completa la recepción', async () => {
  const now = Date.now(), date = hours => new Date(now + hours * 3600000).toISOString();
  const donation = await call('POST', '/api/donaciones', { alimento: 'Pan de prueba', categoria: 'Panadería y complementos', cantidad: 12, unidad: 'unidades', fecha_disponibilidad: date(-1), fecha_limite_recojo: date(4), fecha_limite_aprovechamiento_declarada: date(6), direccion_recojo: 'Punto de prueba en Puno', distrito: 'Puno', latitud_recojo: -15.84, longitud_recojo: -70.02, conservacion_declarada: 'Temperatura ambiente', requiere_cadena_frio: false, envase: 'Caja cerrada', declaracion_buen_estado: true }, 'donante');
  assert.equal(donation.status, 201);
  await arrangePhotos(donation.body.data.id_donacion);
  assert.equal((await call('POST', '/api/donaciones/' + donation.body.data.id_donacion + '/publicar', {}, 'donante')).status, 200);
  const request = await call('POST', `/api/donaciones/${donation.body.data.id_donacion}/solicitudes`, { responsable_recojo: 'Persona de prueba', telefono: '951000000', tiempo_llegada_min: 20, transporte_declarado: 'Auto', recipiente_declarado: 'Caja', dispone_cadena_frio: false, fecha_propuesta: date(1) }, 'organizacion');
  assert.equal(request.status, 201);
  const accepted = await call('POST', `/api/solicitudes/${request.body.data.id_solicitud}/aceptar`, {}, 'donante');
  const path = `/api/seguimiento/${accepted.body.data.id_seguimiento}`;
  for (const note of ['', 'ok', 'Se revisó el envase antes del recojo.']) {
    const version = (await call('GET', path, undefined, 'donante')).body.data.version;
    assert.equal((await call('POST', `${path}/hitos`, { tipo: 'observacion', observacion: note, condicion_declarada: 'sin_novedad', version }, 'donante')).status, 201);
  }
  const stale = await call('POST', `${path}/hitos`, { tipo: 'observacion', observacion: 'Texto válido', version: 1 }, 'donante');
  assert.equal(stale.status, 409); assert.equal(stale.body.error.code, 'CUSTODY_CONFLICT');
  assert.equal((await call('POST', `${path}/incidencias`, { tipo: 'demora', severidad: 'baja', titulo: 'Aviso de demora', descripcion: 'Se coordina una pequeña demora para el recojo.' }, 'donante')).status, 201);
  for (const [tipo, who] of [['listo', 'donante'], ['recogido', 'organizacion'], ['confirmado', 'organizacion']]) {
    const version = (await call('GET', path, undefined, who)).body.data.version;
    assert.equal((await call('POST', `${path}/hitos`, { tipo, observacion: '', version }, who)).status, 201);
  }
  assert.equal((await call('GET', path, undefined, 'admin')).body.data.estado, 'confirmado');
});
