import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import net from 'node:net';
import { arrangePhotos } from './helpers/donation-photos.mjs';
import path from 'node:path';
import { promisify } from 'node:util';
import { startSandbox, SANDBOX_DATABASE } from './helpers/mysql-sandbox.mjs';

const execute = promisify(execFile);
let sandbox, db, pool, server, baseUrl, createApp;
const accounts = {};
const password = 'Realimenta2026!';
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const all = async (sql, params = []) => (await db.query(sql, params)).rows;

async function listen() {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}
async function call(method, path, body, account, extraHeaders = {}) {
  const headers = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(account ? { Cookie: account.cookie, 'x-csrf-token': account.csrfToken } : {}), ...extraHeaders };
  const response = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, data, response };
}
async function login(name) {
  const result = await call('POST', '/api/auth/login', { correo: `${name}@realimenta.test`, contrasena: password });
  assert.equal(result.status, 200);
  return { cookie: result.response.headers.get('set-cookie').split(';')[0], csrfToken: result.data.csrfToken, user: result.data.user };
}
function donation(overrides = {}) {
  return { alimento: 'Pan integral de prueba', categoria: 'Panadería y complementos', cantidad: 30, unidad: 'unidades', descripcion: 'Registro de prueba automatizada en base aislada.', fecha_disponibilidad: new Date(Date.now() - 60000).toISOString(), fecha_limite_recojo: new Date(Date.now() + 4 * 3600000).toISOString(), fecha_limite_aprovechamiento_declarada: new Date(Date.now() + 7 * 3600000).toISOString(), direccion_recojo: 'Punto público de prueba en Puno', distrito: 'Puno', latitud_recojo: -15.8402, longitud_recojo: -70.0278, conservacion_declarada: 'Temperatura ambiente', requiere_cadena_frio: false, envase: 'Caja de prueba', declaracion_buen_estado: true, ...overrides };
}
async function createDonation(overrides = {}, donor = accounts.donante) {
  const result = await call('POST', '/api/donaciones', donation(overrides), donor);
  assert.equal(result.status, 201, JSON.stringify(result.data));
  const created = result.data.data;
  if (created.estado_alimento_declarado !== 'sin_novedad') return created;
  await arrangePhotos(created.id_donacion);
  const published = await call('POST', '/api/donaciones/' + created.id_donacion + '/publicar', {}, donor);
  assert.equal(published.status, 200, JSON.stringify(published.data));
  return published.data.data;
}
function request(overrides = {}) {
  return { responsable_recojo: 'Responsable de prueba', tiempo_llegada_min: 25, telefono: '951000000', transporte_declarado: 'Vehículo de prueba', recipiente_declarado: 'Caja de prueba', dispone_cadena_frio: false, fecha_propuesta: new Date(Date.now() + 3600000).toISOString(), observaciones: 'Prueba automatizada.', ...overrides };
}
async function createRequest(donationId, account = accounts.organizacion, overrides = {}) {
  const result = await call('POST', `/api/donaciones/${donationId}/solicitudes`, request(overrides), account);
  assert.equal(result.status, 201, JSON.stringify(result.data));
  return result.data.data;
}
async function accepted() {
  const d = await createDonation(), s = await createRequest(d.id_donacion);
  assert.equal((await call('POST', `/api/solicitudes/${s.id_solicitud}/aceptar`, { id_donacion: d.id_donacion }, accounts.donante)).status, 200);
  return { d, s, delivery: await one('SELECT * FROM entregas WHERE id_solicitud = ?', [s.id_solicitud]) };
}

before(async () => {
  sandbox = await startSandbox();
  await execute(process.execPath, ['backend/scripts/seed.mjs'], { env: { ...process.env } });
  ({ createApp } = await import('../backend/src/app.js'));
  ({ db, pool } = await import('../backend/src/db.js'));
  await listen();
  for (const name of ['donante', 'organizacion', 'organizacion2', 'admin']) accounts[name] = await login(name);
});

after(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (pool) await pool.end();
  if (sandbox) await sandbox.stop();
});

test('API y MySQL responden con fecha del servidor; prueba de conexión de desarrollo', async () => {
  const result = await call('GET', '/api/health');
  assert.equal(result.status, 200); assert.equal(result.data.data.mysql, true);
  assert.equal(result.data.data.database, SANDBOX_DATABASE);
  assert.ok(Math.abs(Date.parse(result.data.data.server_time) - Date.now()) < 10000);
  assert.match(result.response.headers.get('content-security-policy'), /script-src 'self';/);
  assert.doesNotMatch(result.response.headers.get('content-security-policy'), /script-src[^;]*unsafe-inline/);
  const check = await call('GET', '/api/dev/conexion');
  assert.equal(check.status, 200);
  assert.equal(check.data.data.message, 'Conexión a MySQL establecida correctamente');
  assert.equal(check.data.data.tablas_encontradas, 18);
  assert.doesNotMatch(JSON.stringify(check.data), /password|contrase|root|MariaDB|10\.4/i);
});

test('Donación: conserva distrito y estado declarados y valida fechas de consumo y vencimiento', async () => {
  const now=Date.now();
  const value={distrito:'Juliaca',estado_alimento_declarado:'sin_novedad',fecha_vencimiento:new Date(now+8*3600000).toISOString()};
  const created=await createDonation(value);
  assert.equal(created.distrito,'Juliaca');
  assert.equal(created.estado_alimento_declarado,'sin_novedad');
  assert.ok(created.fecha_vencimiento);
  const filtered=await call('GET','/api/donaciones?distrito=Juliaca',undefined,accounts.organizacion);
  assert.ok(filtered.data.data.some(item=>item.id_donacion===created.id_donacion));
  const early=await call('POST','/api/donaciones',donation({...value,fecha_vencimiento:new Date(now+3600000).toISOString()}),accounts.donante);
  assert.equal(early.status,422);
  const later=await call('POST','/api/donaciones',donation({...value,fecha_vencimiento:new Date(now+6*3600000).toISOString()}),accounts.donante);
  assert.equal(later.status,201);
  assert.equal(later.data.data.fecha_limite_aprovechamiento_declarada, new Date(Math.trunc((now + 6 * 3600000) / 1000) * 1000).toISOString());
});

test('Custodia: aceptación crea asignación, entrega y seguimiento con permisos y secuencia sin saltos', async () => {
  const { d, s, delivery } = await accepted();
  assert.equal((await call('POST', '/solicitudes/never', {}, accounts.donante)).status, 404);
  assert.ok(delivery); assert.equal(delivery.estado, 'pendiente'); assert.equal(delivery.id_donacion, d.id_donacion);
  assert.equal((await one('SELECT COUNT(*) AS total FROM asignaciones WHERE id_donacion = ? AND id_solicitud = ?', [d.id_donacion, s.id_solicitud])).total, 1);
  const path = `/api/seguimiento/${delivery.id_entrega}`;
  const initial = (await call('GET', path, undefined, accounts.admin)).data.data;
  assert.equal(initial.estado, 'preparacion'); assert.equal(initial.origen.direccion, d.direccion_recojo); assert.equal(initial.version, 1);
  assert.equal((await call('GET', path, undefined, accounts.organizacion2)).status, 403);
  assert.equal((await call('GET', path)).status, 401);
  const body = { tipo: 'recogido', version: 1, responsable_entrega: 'Donante prueba', responsable_recibe: 'Conductor prueba', lugar: 'Punto de recojo de prueba', condicion_declarada: 'sin_novedad', observacion: 'Envase cerrado observado para prueba.' };
  assert.equal((await call('POST', `${path}/hitos`, body, accounts.organizacion)).status, 409);
  assert.equal((await call('POST', `${path}/hitos`, { ...body, tipo: 'listo' }, accounts.organizacion)).status, 403);
  assert.equal((await call('POST', `${path}/hitos`, { ...body, tipo: 'listo' }, accounts.donante)).status, 201);
  const duplicate = await call('POST', `${path}/hitos`, { ...body, tipo: 'observacion' }, accounts.donante);
  assert.equal(duplicate.status, 409); assert.equal(duplicate.data.error.code, 'CUSTODY_CONFLICT');
  const loaded = (await call('GET', path, undefined, accounts.admin)).data.data;
  assert.equal(loaded.hitos.length, 2); assert.equal(loaded.estado, 'listo'); assert.ok(loaded.hitos[1].actor_nombre);
  assert.equal(loaded.hitos[1].lugar, 'Punto de recojo de prueba'); assert.equal(loaded.hitos[1].condicion_declarada, 'sin_verificar');
  const stages = await all("SELECT etapa FROM seguimientos WHERE id_donacion = ? AND etapa NOT IN ('publicada','solicitud_recibida') ORDER BY id_seguimiento", [d.id_donacion]);
  assert.deepEqual(stages.map(row => row.etapa), ['solicitud_aceptada', 'lista_recojo']);
});

test('Custodia: transferencias requieren responsables, concurrencia protegida y recepción completa', async () => {
  const { d, delivery } = await accepted();
  const path = `/api/seguimiento/${delivery.id_entrega}/hitos`;
  const body = { version: 1, lugar: 'Ubicación declarada de prueba', condicion_declarada: 'sin_novedad', observacion: 'Revisión declarada por responsable de prueba.', responsable_entrega: 'Donante prueba', responsable_recibe: 'Receptor prueba' };
  const simultaneous = await Promise.all([call('POST', path, { ...body, tipo: 'listo' }, accounts.donante), call('POST', path, { ...body, tipo: 'listo' }, accounts.donante)]);
  assert.deepEqual(simultaneous.map(r => r.status).sort(), [201, 409]);
  assert.equal((await call('POST', path, { ...body, version: 2, tipo: 'recogido' }, accounts.organizacion)).status, 201);
  assert.equal((await call('POST', `/api/donaciones/${d.id_donacion}/cancelar`, { motivo: 'No debe desaparecer la custodia activa.' }, accounts.donante)).status, 409);
  assert.equal((await one('SELECT responsable_recepcion FROM entregas WHERE id_entrega = ?', [delivery.id_entrega])).responsable_recepcion, 'Receptor prueba');
  assert.equal((await call('POST', path, { ...body, version: 3, tipo: 'confirmado' }, accounts.donante)).status, 403);
  assert.equal((await call('POST', path, { ...body, version: 3, tipo: 'confirmado' }, accounts.organizacion)).status, 201);
  const row = (await call('GET', `/api/seguimiento/${delivery.id_entrega}`, undefined, accounts.organizacion)).data.data;
  assert.equal(row.estado, 'confirmado'); assert.equal(row.hitos.length, 4); assert.equal(row.custodio_actual, 'Receptor prueba');
  assert.equal((await call('POST', path, { ...body, version: 4, tipo: 'observacion' }, accounts.organizacion)).status, 409);
  const stored = await one('SELECT * FROM entregas WHERE id_entrega = ?', [delivery.id_entrega]);
  assert.equal(stored.estado, 'confirmada'); assert.equal(stored.responsable_recepcion, 'Receptor prueba');
  assert.ok(stored.fecha_recojo && stored.fecha_entrega && stored.fecha_confirmacion);
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [d.id_donacion])).estado, 'finalizada');
});

test('Incidencias: acceso por participante, no conformidad automática y resolución solo administrativa', async () => {
  const { d, delivery } = await accepted();
  const path = `/api/seguimiento/${delivery.id_entrega}`;
  assert.equal((await call('POST', path + '/hitos', { tipo: 'listo', version: 1 }, accounts.donante)).status, 201);
  const body = { tipo: 'recogido', version: 2, lugar: 'Lugar declarado de prueba', condicion_declarada: 'no_conforme', observacion: 'Se observa daño en el envase durante esta prueba.' };
  assert.equal((await call('POST', path + '/hitos', { ...body, observacion: '' }, accounts.organizacion)).status, 422);
  assert.equal((await call('POST', `${path}/hitos`, body, accounts.organizacion)).status, 201);
  const detail = (await call('GET', path, undefined, accounts.donante)).data.data;
  assert.equal(detail.incidencias_criticas, 1); assert.equal(detail.incidencias[0].tipo, 'calidad'); assert.equal(detail.incidencias[0].severidad, 'alta');
  const incident = detail.incidencias[0];
  assert.equal((await call('POST', `${path}/incidencias`, { tipo: 'demora', severidad: 'alta', titulo: 'Demora de prueba', descripcion: 'Detalle suficientemente largo de demora.' }, accounts.organizacion2)).status, 403);
  assert.equal((await call('POST', `/api/incidencias/${incident.id_incidencia}/resolver`, { resolucion: 'Resolución de prueba documentada.' }, accounts.donante)).status, 403);
  assert.equal((await call('POST', `/api/incidencias/${incident.id_incidencia}/resolver`, { resolucion: 'Resolución de prueba documentada, envase retirado.' }, accounts.admin)).status, 200);
  assert.equal((await call('POST', `/api/incidencias/${incident.id_incidencia}/resolver`, { resolucion: 'No duplicar la resolución ya registrada.' }, accounts.admin)).status, 409);
  const final = (await call('GET', path, undefined, accounts.organizacion)).data.data;
  assert.equal(final.incidencias_criticas, 0); assert.equal(final.incidencias[0].estado, 'resuelta'); assert.ok(final.incidencias[0].resuelto_por);
  // Resolver no borra el hito no conforme ni lo transforma en una certificación.
  assert.equal(final.ultimo_hito.condicion_declarada, 'no_conforme');
  const stored = await one('SELECT * FROM incidencias WHERE id_incidencia = ?', [incident.id_incidencia]);
  assert.equal(stored.estado, 'resuelta'); assert.ok(stored.fecha_resolucion); assert.equal(stored.id_donacion, d.id_donacion);
  const list = (await call('GET', '/api/incidencias', undefined, accounts.admin)).data.data;
  assert.ok(list.some(row => row.id_incidencia === incident.id_incidencia && row.id_seguimiento === delivery.id_entrega));
});

test('Catálogo: no muestra donaciones canceladas, finalizadas ni expiradas; el donante sí las consulta', async () => {
  const canceled = await createDonation({ alimento: 'Catálogo cancelada' });
  const finished = await createDonation({ alimento: 'Catálogo finalizada' });
  const expired = await createDonation({ alimento: 'Catálogo expirada' });
  const visible = await createDonation({ alimento: 'Catálogo disponible' });
  assert.equal((await call('POST', `/api/donaciones/${canceled.id_donacion}/cancelar`, { motivo: 'Condiciones modificadas en prueba.' }, accounts.donante)).status, 200);
  await db.query("UPDATE donaciones SET estado = 'finalizada' WHERE id_donacion = ?", [finished.id_donacion]);
  await db.query('UPDATE donaciones SET fecha_disponibilidad = NOW() - INTERVAL 3 HOUR, fecha_limite_recojo = NOW() - INTERVAL 1 HOUR WHERE id_donacion = ?', [expired.id_donacion]);
  const catalog = (await call('GET', '/api/donaciones', undefined, accounts.organizacion)).data.data.map(row => row.id_donacion);
  assert.ok(catalog.includes(visible.id_donacion));
  for (const hidden of [canceled, finished, expired]) assert.ok(!catalog.includes(hidden.id_donacion));
  const mine = new Map((await call('GET', '/api/donaciones', undefined, accounts.donante)).data.data.map(row => [row.id_donacion, row.estado]));
  assert.equal(mine.get(canceled.id_donacion), 'cancelada'); assert.equal(mine.get(finished.id_donacion), 'finalizada'); assert.equal(mine.get(expired.id_donacion), 'expirada');
  assert.equal((await call('GET', `/api/donaciones/${finished.id_donacion}`, undefined, accounts.organizacion)).status, 403);
});

test('Custodia: la recepción se confirma aun con incidencia abierta y conserva el historial', async () => {
  const { d, delivery } = await accepted();
  const created = await call('POST', `/api/seguimiento/${delivery.id_entrega}/incidencias`, { tipo: 'envase', severidad: 'alta', titulo: 'Envase pendiente de revisión', descripcion: 'Se requiere revisar el envase antes de confirmar la recepción.' }, accounts.organizacion);
  assert.equal(created.status, 201); assert.equal(created.data.data.titulo, 'Envase pendiente de revisión');
  const body = { lugar: 'Lugar declarado de prueba', condicion_declarada: 'sin_novedad', observacion: 'Registro manual durante prueba aislada.', responsable_entrega: 'Responsable que entrega', responsable_recibe: 'Responsable que recibe' };
  let version = 2;
  for (const stage of ['listo', 'recogido']) {
    const response = await call('POST', `/api/seguimiento/${delivery.id_entrega}/hitos`, { ...body, tipo: stage, version }, stage === 'listo' ? accounts.donante : accounts.organizacion);
    assert.equal(response.status, 201, JSON.stringify(response.data)); version++;
  }
  const received = await call('POST', `/api/seguimiento/${delivery.id_entrega}/hitos`, { ...body, tipo: 'confirmado', version }, accounts.organizacion);
  assert.equal(received.status, 201);
  const tracking = (await call('GET', '/api/seguimiento/' + delivery.id_entrega, undefined, accounts.organizacion)).data.data;
  assert.equal(tracking.estado, 'confirmado'); assert.equal(tracking.incidencias_criticas, 1);
  const resolved = await call('POST', `/api/incidencias/${created.data.data.id_incidencia}/resolver`, { resolucion: 'Revisión de prueba registrada y envase sustituido por responsable.' }, accounts.admin);
  assert.equal(resolved.status, 200);
  const stages = await all("SELECT etapa FROM seguimientos WHERE id_donacion = ? AND etapa NOT IN ('publicada','solicitud_recibida') ORDER BY id_seguimiento", [d.id_donacion]);
  assert.deepEqual(stages.map(row => row.etapa), ['solicitud_aceptada', 'lista_recojo', 'en_recojo', 'recepcion_confirmada']);
});

test('Autenticación: tabla usuarios, hash scrypt, cookie protegida, rol, error y cierre de sesión', async () => {
  const hashes = await all("SELECT password_hash FROM usuarios WHERE correo IN ('donante@realimenta.test','organizacion@realimenta.test','organizacion2@realimenta.test','admin@realimenta.test')");
  assert.equal(hashes.length, 4);
  assert.ok(hashes.every(row => row.password_hash.startsWith('scrypt$') && !row.password_hash.includes(password)));
  const result = await call('POST', '/api/auth/login', { correo: 'DONANTE@realimenta.test', contrasena: password });
  assert.match(result.response.headers.get('set-cookie'), /HttpOnly/);
  assert.match(result.response.headers.get('set-cookie'), /SameSite=Lax/);
  assert.doesNotMatch(JSON.stringify(result.data), /password_hash|scrypt\$/);
  const session = { cookie: result.response.headers.get('set-cookie').split(';')[0], csrfToken: result.data.csrfToken };
  assert.equal((await call('GET', '/api/auth/me', undefined, session)).data.user.rol, 'donante');
  assert.equal((await call('GET', '/api/auth/me', undefined, { ...session, cookie: `${session.cookie.slice(0, -2)}xx` })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { correo: 'donante@realimenta.test', contrasena: 'incorrecta' })).status, 401);
  assert.equal((await call('POST', '/api/auth/logout', {}, session)).status, 200);
  assert.equal((await call('GET', '/api/auth/me', undefined, session)).status, 401);
});

test('Seguridad: autenticación, roles, CSRF, Origin, páginas y archivos privados', async () => {
  assert.equal((await call('POST', '/api/donaciones', donation())).status, 401);
  assert.equal((await call('POST', '/api/donaciones', donation(), accounts.organizacion)).status, 403);
  assert.equal((await call('POST', '/api/donaciones', donation(), accounts.admin)).status, 403);
  assert.equal((await call('POST', '/api/donaciones', donation(), { ...accounts.donante, csrfToken: '' })).status, 403);
  assert.equal((await call('POST', '/api/donaciones', donation(), accounts.donante, { Origin: 'https://otro-sitio.example' })).status, 403);
  assert.equal((await call('GET', '/donante.html')).status, 302);
  assert.equal((await call('GET', '/donante.html', undefined, accounts.organizacion)).status, 403);
  for (const path of ['/.env', '/db/migrations/001_initial.sql', '/server/config.js', '/package.json', '/uploads/donaciones/.htaccess', '/tests/fixtures/estructura_realimenta.sql']) assert.equal((await call('GET', path)).status, 404);
});

test('Registro público: administrador prohibido, usuario pendiente, perfil pendiente y datos geográficos persistentes', async () => {
  const { default: sharp } = await import('sharp');
  const foto = { tipo: 'image/png', datos: (await sharp({ create: { width: 40, height: 30, channels: 3, background: '#0b7156' } }).png().toBuffer()).toString('base64') };
  const payload = { nombre: 'Donante registrado de prueba', correo: 'nuevo.donante@gmail.com', telefono: '951000000', rol: 'donante', contrasena: password, acepta_datos: true, acepta_terminos: true, version_terminos: '2026-12-05', foto, perfil: { nombre_establecimiento: 'Donante nuevo', tipo_establecimiento: 'negocio', ruc: '20123456789', dni_representante: '71234567', direccion: 'Punto de prueba Puno', departamento: 'Puno', provincia: 'Puno', distrito: 'Puno', referencia: 'Frente al parque', latitud: -15.84, longitud: -70.02, ubicacion_confirmada: true } };
  assert.equal((await call('POST', '/api/auth/register', { ...payload, rol: 'administrador' })).status, 422);
  assert.equal((await call('POST', '/api/auth/register', { ...payload, perfil: { ...payload.perfil, ubicacion_confirmada: false } })).status, 422);
  assert.equal((await call('POST', '/api/auth/register', { ...payload, telefono: '1'.repeat(21) })).status, 422);
  // Reglas del registro: correo usuario@dominio.extension, teléfono de 9 dígitos, DNI de 8, RUC de 11, contraseña de 8 con letras y números, foto y ubicación en Puno.
  for (const override of [{ correo: 'peña@gmail.com' }, { correo: 'ana maria@gmail.com' }, { correo: 'alguien@dominio' }, { telefono: '95123456a' }, { telefono: '851234567' }, { nombre: 'Juan123 Pérez' }, { nombre: 'Juan' },
    { contrasena: 'solamenteletras' }, { contrasena: 'abc1234' }, { foto: undefined }, { acepta_datos: false }, { acepta_datos: undefined }, { foto: { tipo: 'image/png', datos: Buffer.from('no es imagen').toString('base64') } },
    { perfil: { ...payload.perfil, dni_representante: '1234567' } }, { perfil: { ...payload.perfil, dni_representante: '1234567a' } }, { perfil: { ...payload.perfil, ruc: '2012345678' } }, { perfil: { ...payload.perfil, ruc: undefined } },
    { perfil: { ...payload.perfil, distrito: 'Miraflores' } }, { perfil: { ...payload.perfil, provincia: 'Lima' } }, { perfil: { ...payload.perfil, latitud: -12.04, longitud: -77.03 } }, { perfil: { ...payload.perfil, direccion: '12345' } }])
    assert.equal((await call('POST', '/api/auth/register', { ...payload, ...override })).status, 422, JSON.stringify(override).slice(0, 200));
  assert.equal((await call('POST', '/api/auth/register', { ...payload, correo: 'mesa.partes@unap.edu.pe', nombre: 'Ana Quispe Mamani', telefono: '051 365 000', perfil: { ...payload.perfil, provincia: 'San Román', distrito: 'Juliaca', latitud: -15.5, longitud: -70.13 } })).status, 201);
  // Beneficiaria: tipo de organización de la lista y número de personas beneficiadas.
  const organization = { ...payload, correo: 'olla.comun@hotmail.com', rol: 'organizacion', perfil: { ...payload.perfil, ruc: undefined, nombre_establecimiento: undefined, nombre: 'Olla Común Los Andes', tipo_organizacion: 'Olla Común', numero_beneficiarios: 60 } };
  for (const override of [{ tipo_organizacion: 'Albergue' }, { numero_beneficiarios: 0 }, { numero_beneficiarios: 2.5 }])
    assert.equal((await call('POST', '/api/auth/register', { ...organization, perfil: { ...organization.perfil, ...override } })).status, 422, JSON.stringify(override));
  const created = await call('POST', '/api/auth/register', organization);
  assert.equal(created.status, 201);
  const beneficiary = await one('SELECT * FROM organizaciones WHERE id_usuario = ?', [created.data.data.id_usuario]);
  assert.equal(beneficiary.tipo_organizacion, 'Olla Común'); assert.equal(beneficiary.numero_beneficiarios, 60); assert.equal(beneficiary.dni_representante, '71234567');
  const result = await call('POST', '/api/auth/register', payload);
  assert.equal(result.status, 201); assert.equal(result.data.data.estado_verificacion, 'pendiente');
  const user = await one('SELECT * FROM usuarios WHERE id_usuario = ?', [result.data.data.id_usuario]);
  assert.equal(user.nombres, payload.nombre); assert.equal(user.estado, 'pendiente'); assert.equal(user.rol, 'donante'); assert.match(user.password_hash, /^scrypt\$/);
  const row = await one('SELECT * FROM donantes WHERE id_usuario = ?', [result.data.data.id_usuario]);
  assert.equal(row.latitud, -15.84); assert.equal(row.estado_verificacion, 'pendiente'); assert.equal(row.responsable, payload.nombre);
  assert.equal(row.ruc, '20123456789'); assert.equal(row.dni_representante, '71234567'); assert.match(row.foto_local, /locales\/local_[a-f0-9]{16}\.webp$/);
  const { readdir } = await import('node:fs/promises');
  // Solo quedan en la carpeta las fotos de los registros guardados: los rechazados no dejan archivos huérfanos.
  assert.equal((await readdir(path.join(path.dirname(sandbox.uploads), 'locales'))).length, 3);
  const particular = await call('POST', '/api/auth/register', { ...payload, correo: 'donante.particular@example.org', foto: undefined, perfil: { ...payload.perfil, tipo_establecimiento: 'particular', ruc: undefined } });
  assert.equal(particular.status, 201);
  const individual = await one('SELECT tipo_establecimiento, ruc, foto_local FROM donantes WHERE id_usuario = ?', [particular.data.data.id_usuario]);
  assert.deepEqual(individual, { tipo_establecimiento: 'particular', ruc: null, foto_local: null });
  const loginResult = await call('POST', '/api/auth/login', { correo: payload.correo, contrasena: password });
  assert.equal(loginResult.status, 200);
  assert.equal(loginResult.data.user.perfil.referencia, 'Frente al parque'); assert.equal(loginResult.data.user.perfil.ubicacion_confirmada, true);
  const pending = { cookie: loginResult.response.headers.get('set-cookie').split(';')[0], csrfToken: loginResult.data.csrfToken };
  assert.equal((await call('POST', '/api/donaciones', donation(), pending)).status, 403);
  assert.equal((await call('POST', '/api/auth/register', payload)).status, 409);
  await db.query("UPDATE usuarios SET estado = 'suspendido' WHERE id_usuario = ?", [user.id_usuario]);
  assert.equal((await call('GET', '/api/auth/me', undefined, pending)).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { correo: payload.correo, contrasena: password })).status, 401);
});

test('Donaciones: creación, consulta, filtro, detalle, edición y cancelación persistentes en MySQL', async () => {
  const created = await createDonation({ referencia: 'Puerta lateral', requiere_cadena_frio: true, temperatura_declarada: '4 °C', perfil_alimento: 'panaderia' });
  let row = await one('SELECT * FROM donaciones WHERE id_donacion = ?', [created.id_donacion]);
  assert.equal(row.cantidad, 30); assert.equal(row.estado, 'disponible'); assert.equal(row.nombre_alimento, created.alimento);
  assert.equal(row.indicaciones_recojo, 'Puerta lateral'); assert.equal(row.tipo_conservacion, 'Temperatura ambiente'); assert.equal(row.tipo_envase, 'Caja de prueba');
  assert.equal(row.estado_producto, 'panaderia'); assert.equal(row.requiere_cadena_frio, true); assert.equal(row.temperatura_declarada, '4 °C');
  assert.equal(Math.abs(row.fecha_limite_recojo - new Date(created.fecha_limite_recojo)) < 1000, true);
  const detail = (await call('GET', `/api/donaciones/${created.id_donacion}`, undefined, accounts.donante)).data.data;
  assert.equal(detail.alimento, created.alimento); assert.equal(detail.referencia, 'Puerta lateral'); assert.equal(detail.distrito, 'Puno');
  let catalog = await call('GET', '/api/donaciones?q=Pan%20integral&categoria=Panader%C3%ADa%20y%20complementos&distrito=Puno', undefined, accounts.organizacion);
  assert.ok(catalog.data.data.some(d => d.id_donacion === created.id_donacion));
  assert.ok(!(await call('GET', '/api/donaciones?q=%25%25no-coincide', undefined, accounts.organizacion)).data.data.some(d => d.id_donacion === created.id_donacion));
  const edited = await call('PATCH', `/api/donaciones/${created.id_donacion}`, { cantidad: 35.257, alimento: 'Pan actualizado' }, accounts.donante);
  assert.equal(edited.status, 200, JSON.stringify(edited.data)); assert.equal(edited.data.data.cantidad, 35.26); assert.equal(edited.data.data.alimento, 'Pan actualizado');
  assert.equal(edited.data.data.referencia, 'Puerta lateral');
  assert.equal((await call('POST', `/api/donaciones/${created.id_donacion}/cancelar`, { motivo: 'Cambio de condiciones declarado.' }, accounts.donante)).status, 200);
  row = await one('SELECT * FROM donaciones WHERE id_donacion = ?', [created.id_donacion]);
  assert.equal(row.estado, 'cancelada');
  assert.equal((await call('GET', `/api/donaciones/${created.id_donacion}`, undefined, accounts.donante)).data.data.motivo_cancelacion, 'Cambio de condiciones declarado.');
  catalog = await call('GET', '/api/donaciones', undefined, accounts.organizacion);
  assert.ok(!catalog.data.data.some(d => d.id_donacion === created.id_donacion));
  assert.equal((await call('PATCH', `/api/donaciones/${created.id_donacion}`, { cantidad: 40 }, accounts.donante)).status, 409);
});

test('Donaciones: cantidad, cronología, coordenadas, tamaños y obligatorios inválidos producen 422 comprensible', async () => {
  for (const override of [{ cantidad: 0 }, { cantidad: -1 }, { cantidad: 0.001 }, { alimento: '' }, { latitud_recojo: 95 }, { envase: 'x'.repeat(101) }, { conservacion_declarada: 'x'.repeat(101) }, { temperatura_declarada: 'x'.repeat(51) }, { fecha_limite_recojo: new Date(Date.now() - 1000).toISOString() }, { fecha_limite_aprovechamiento_declarada: new Date(Date.now() + 60000).toISOString() }, { fecha_disponibilidad: '2026-01-01T10:00' }, { cantidad: 'diez' }, { cantidad: 250000 }, { alimento: '12345' }, { distrito: 'Miraflores' }, { latitud_recojo: -12.04, longitud_recojo: -77.03 }, { envase: '<b>caja</b>' }]) {
    const result = await call('POST', '/api/donaciones', donation(override), accounts.donante);
    assert.equal(result.status, 422, JSON.stringify(result.data));
    assert.ok(result.data.error.message.length > 10);
  }
  assert.equal((await call('GET', '/api/donaciones/no-numero', undefined, accounts.donante)).status, 400);
});

test('Propiedad: otro donante no puede leer, editar, cancelar ni aceptar donaciones ajenas', async () => {
  const hash = (await one("SELECT password_hash FROM usuarios WHERE correo = 'donante@realimenta.test'")).password_hash;
  const second = await db.query("INSERT INTO usuarios (nombres, correo, password_hash, telefono, rol, estado) VALUES ('Segundo donante', 'otro@realimenta.test', ?, '951000000', 'donante', 'activo')", [hash]);
  await db.query("INSERT INTO donantes (id_usuario, nombre_establecimiento, direccion, distrito, latitud, longitud, estado_verificacion) VALUES (?, 'Otro donante', 'Punto público de prueba', 'Puno', -15.84, -70.02, 'verificado')", [second.insertId]);
  const other = await login('otro');
  const created = await createDonation();
  const req = await createRequest(created.id_donacion);
  assert.equal((await call('GET', `/api/donaciones/${created.id_donacion}`, undefined, other)).status, 403);
  assert.equal((await call('PATCH', `/api/donaciones/${created.id_donacion}`, { cantidad: 50 }, other)).status, 403);
  assert.equal((await call('POST', `/api/donaciones/${created.id_donacion}/cancelar`, { motivo: 'Motivo de prueba' }, other)).status, 403);
  assert.equal((await call('POST', `/api/solicitudes/${req.id_solicitud}/aceptar`, {}, other)).status, 403);
  assert.ok(!(await call('GET', '/api/donaciones', undefined, other)).data.data.some(row => row.id_donacion === created.id_donacion));
  const hidden = await call('POST', '/api/donaciones', donation({ alimento: 'Publicación que pierde elegibilidad' }), other);
  assert.equal(hidden.status, 201);
  await db.query("UPDATE donantes SET estado_verificacion = 'pendiente' WHERE id_usuario = ?", [second.insertId]);
  assert.equal((await call('GET', `/api/donaciones/${hidden.data.data.id_donacion}`, undefined, accounts.organizacion)).status, 403);
  const eligibleCatalog = (await call('GET', '/api/donaciones', undefined, accounts.organizacion)).data.data;
  assert.ok(!eligibleCatalog.some(row => row.id_donacion === hidden.data.data.id_donacion));
  // El cálculo de rutas se retiró: esas direcciones de la API ya no existen.
  assert.equal((await call('POST', `/api/donaciones/${created.id_donacion}/evaluacion`, {}, accounts.organizacion)).status, 404);
});

test('Solicitudes: creación pendiente, datos anidados, recibidas por el donante, duplicado y bloqueo de edición', async () => {
  const created = await createDonation({ requiere_cadena_frio: true });
  const req = await createRequest(created.id_donacion, accounts.organizacion, { dispone_cadena_frio: true });
  const stored = await one('SELECT * FROM solicitudes WHERE id_solicitud = ?', [req.id_solicitud]);
  assert.equal(stored.estado, 'pendiente'); assert.equal(stored.telefono_recojo, '951000000'); assert.equal(stored.tipo_transporte, 'Vehículo de prueba');
  assert.equal(stored.recipiente, 'Caja de prueba'); assert.equal(stored.cantidad_solicitada, 30); assert.ok(stored.fecha_recojo_propuesta);
  const orgList = (await call('GET', '/api/solicitudes', undefined, accounts.organizacion)).data.data;
  const found = orgList.find(s => s.id_solicitud === req.id_solicitud);
  assert.equal(found.donacion.id_donacion, created.id_donacion); assert.ok(found.organizacion.nombre); assert.ok(found.donante.nombre_establecimiento);
  assert.equal(found.dispone_cadena_frio, true); assert.equal(found.transporte_declarado, 'Vehículo de prueba');
  const donorList = (await call('GET', '/api/solicitudes', undefined, accounts.donante)).data.data;
  assert.ok(donorList.some(s => s.id_solicitud === req.id_solicitud));
  assert.ok(!(await call('GET', '/api/solicitudes', undefined, accounts.organizacion2)).data.data.some(s => s.id_solicitud === req.id_solicitud));
  assert.equal((await call('POST', `/api/donaciones/${created.id_donacion}/solicitudes`, request(), accounts.organizacion)).status, 409);
  assert.equal((await call('PATCH', `/api/donaciones/${created.id_donacion}`, { cantidad: 55 }, accounts.donante)).status, 409);
  assert.equal((await call('POST', `/api/donaciones/${created.id_donacion}/solicitudes`, request({ fecha_propuesta: new Date(Date.now() + 10 * 3600000).toISOString() }), accounts.organizacion2)).status, 422);
  assert.equal((await call('POST', `/api/donaciones/${created.id_donacion}/solicitudes`, request({ telefono: '1'.repeat(21) }), accounts.organizacion2)).status, 422);
});

test('Solicitudes: rechazo, cancelación con propietario y reenvío sobre la misma fila (UNIQUE donación-organización)', async () => {
  const created = await createDonation();
  const first = await createRequest(created.id_donacion);
  assert.equal((await call('POST', `/api/solicitudes/${first.id_solicitud}/cancelar`, { motivo: 'Ya no podemos recoger.' }, accounts.organizacion2)).status, 403);
  assert.equal((await call('POST', `/api/solicitudes/${first.id_solicitud}/cancelar`, { motivo: 'Ya no podemos recoger.' }, accounts.organizacion)).status, 200);
  const again = await createRequest(created.id_donacion);
  assert.equal(again.id_solicitud, first.id_solicitud); assert.equal(again.estado, 'pendiente');
  assert.equal((await call('POST', `/api/solicitudes/${again.id_solicitud}/rechazar`, { motivo: 'Condiciones de coordinación no compatibles.' }, accounts.donante)).status, 200);
  assert.equal((await one('SELECT estado FROM solicitudes WHERE id_solicitud = ?', [again.id_solicitud])).estado, 'rechazada');
  const list = (await call('GET', `/api/solicitudes?id_donacion=${created.id_donacion}`, undefined, accounts.organizacion)).data.data;
  assert.equal(list[0].motivo_decision, 'Condiciones de coordinación no compatibles.');
  const actions = (await all("SELECT accion FROM auditoria WHERE tabla_afectada = 'solicitudes' AND id_registro = ? ORDER BY id_auditoria", [first.id_solicitud])).map(row => row.accion);
  assert.deepEqual(actions, ['crear', 'cancelar', 'reenviar', 'rechazar']);
  assert.equal((await one('SELECT COUNT(*) AS total FROM solicitudes WHERE id_donacion = ? AND id_organizacion = ?', [created.id_donacion, accounts.organizacion.user.perfil.id_organizacion])).total, 1);
});

test('Aceptación transaccional única: decisiones simultáneas, auto-rechazo, asignación UNIQUE y auditoría', async () => {
  const created = await createDonation();
  const one1 = await createRequest(created.id_donacion, accounts.organizacion);
  const two = await createRequest(created.id_donacion, accounts.organizacion2);
  const decisions = await Promise.all([one1, two].map(s => call('POST', `/api/solicitudes/${s.id_solicitud}/aceptar`, { id_donacion: created.id_donacion }, accounts.donante)));
  assert.deepEqual(decisions.map(d => d.status).sort(), [200, 409]);
  const rows = await all('SELECT * FROM solicitudes WHERE id_donacion = ?', [created.id_donacion]);
  assert.equal(rows.filter(r => r.estado === 'aceptada').length, 1);
  assert.equal(rows.filter(r => r.estado === 'rechazada').length, 1);
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [created.id_donacion])).estado, 'en_proceso');
  const assignments = await all('SELECT * FROM asignaciones WHERE id_donacion = ?', [created.id_donacion]);
  assert.equal(assignments.length, 1); assert.equal(assignments[0].id_solicitud, rows.find(r => r.estado === 'aceptada').id_solicitud);
  const events = (await all(`SELECT accion FROM auditoria WHERE tabla_afectada = 'solicitudes' AND id_registro IN (?, ?)`, [one1.id_solicitud, two.id_solicitud])).map(r => r.accion);
  assert.ok(events.includes('aceptar')); assert.ok(events.includes('rechazar_no_seleccionada'));
  const rejected = rows.find(r => r.estado === 'rechazada');
  // La restricción UNIQUE de asignaciones impide una segunda asignación incluso fuera de la API.
  await assert.rejects(db.query('INSERT INTO asignaciones (id_donacion, id_solicitud) VALUES (?, ?)', [created.id_donacion, rejected.id_solicitud]), error => error.code === 'ER_DUP_ENTRY');
  assert.equal((await call('POST', `/api/solicitudes/${rejected.id_solicitud}/aceptar`, {}, accounts.donante)).status, 409);
  const acceptedRow = rows.find(r => r.estado === 'aceptada');
  const orgAccount = acceptedRow.id_organizacion === accounts.organizacion.user.perfil.id_organizacion ? accounts.organizacion : accounts.organizacion2;
  assert.equal((await call('POST', `/api/solicitudes/${acceptedRow.id_solicitud}/cancelar`, { motivo: 'Intento fuera de estado permitido' }, orgAccount)).status, 409);
});

test('Aceptación: la solicitud debe pertenecer a la donación indicada y fallar sin cambios parciales', async () => {
  const first = await createDonation(), second = await createDonation();
  const req = await createRequest(first.id_donacion);
  const mismatch = await call('POST', `/api/solicitudes/${req.id_solicitud}/aceptar`, { id_donacion: second.id_donacion }, accounts.donante);
  assert.equal(mismatch.status, 409); assert.equal(mismatch.data.error.code, 'REQUEST_DONATION_MISMATCH');
  assert.equal((await one('SELECT estado FROM solicitudes WHERE id_solicitud = ?', [req.id_solicitud])).estado, 'pendiente');
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [first.id_donacion])).estado, 'disponible');
  assert.equal((await one('SELECT COUNT(*) AS total FROM asignaciones WHERE id_donacion = ?', [first.id_donacion])).total, 0);
  // Asignación existente (p. ej. registrada fuera de la API): el rollback deja todo como estaba.
  const other = await createRequest(first.id_donacion, accounts.organizacion2);
  await db.query('INSERT INTO asignaciones (id_donacion, id_solicitud) VALUES (?, ?)', [first.id_donacion, other.id_solicitud]);
  const blocked = await call('POST', `/api/solicitudes/${req.id_solicitud}/aceptar`, { id_donacion: first.id_donacion }, accounts.donante);
  assert.equal(blocked.status, 409); assert.equal(blocked.data.error.code, 'DONATION_ASSIGNED');
  assert.deepEqual((await all('SELECT estado FROM solicitudes WHERE id_donacion = ? ORDER BY id_solicitud', [first.id_donacion])).map(r => r.estado), ['pendiente', 'pendiente']);
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [first.id_donacion])).estado, 'disponible');
  assert.equal((await one('SELECT COUNT(*) AS total FROM entregas WHERE id_donacion = ?', [first.id_donacion])).total, 0);
});

test('Vencimiento real del servidor impide nuevas solicitudes y registra historial', async () => {
  const created = await createDonation();
  const req = await createRequest(created.id_donacion);
  await db.query('UPDATE donaciones SET fecha_disponibilidad = NOW() - INTERVAL 3 HOUR, fecha_limite_recojo = NOW() - INTERVAL 1 HOUR WHERE id_donacion = ?', [created.id_donacion]);
  const catalog = await call('GET', '/api/donaciones', undefined, accounts.organizacion);
  assert.ok(!catalog.data.data.some(d => d.id_donacion === created.id_donacion));
  assert.equal((await call('POST', `/api/donaciones/${created.id_donacion}/solicitudes`, request(), accounts.organizacion2)).status, 409);
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [created.id_donacion])).estado, 'expirada');
  assert.equal((await one('SELECT estado FROM solicitudes WHERE id_solicitud = ?', [req.id_solicitud])).estado, 'rechazada');
  assert.ok(await one("SELECT 1 FROM auditoria WHERE tabla_afectada = 'donaciones' AND id_registro = ? AND accion = 'vencer'", [created.id_donacion]));
});

test('Integridad referencial de MySQL rechaza solicitud huérfana', async () => {
  await assert.rejects(db.query(`INSERT INTO solicitudes (id_donacion, id_organizacion, responsable_recojo, telefono_recojo, tipo_transporte, recipiente, fecha_recojo_propuesta)
    VALUES (2147483000, ?, 'Prueba', '951000000', 'Vehículo', 'Caja', NOW() + INTERVAL 1 HOUR)`, [accounts.organizacion.user.perfil.id_organizacion]), error => error.code === 'ER_NO_REFERENCED_ROW_2');
});

test('Sesiones y donaciones persisten al reiniciar instancia de aplicación; contenido XSS se rechaza', async () => {
  const unsafeText = '<script>window.__xss=true</script>';
  assert.equal((await call('POST', '/api/donaciones', donation({ descripcion: unsafeText }), accounts.donante)).status, 422);
  const created = await createDonation({ descripcion: 'Texto con tildes y ñ: pan de anís.' });
  await new Promise(resolve => server.close(resolve));
  await listen();
  const detail = await call('GET', `/api/donaciones/${created.id_donacion}`, undefined, accounts.donante);
  assert.equal(detail.status, 200); assert.equal(detail.data.data.descripcion, 'Texto con tildes y ñ: pan de anís.');
  assert.match(detail.response.headers.get('content-type'), /application\/json/);
  const profile = await call('GET', '/api/auth/me', undefined, accounts.donante);
  assert.equal(profile.status, 200); assert.equal(profile.data.user.id_usuario, accounts.donante.user.id_usuario);
  assert.ok(await one('SELECT 1 FROM donaciones WHERE id_donacion = ?', [created.id_donacion]));
});

test('Persistencia de donaciones y sesiones después de detener y reiniciar un proceso Node real', async () => {
  const created = await createDonation({ alimento: 'Persistencia entre procesos Node' });
  const portProbe = net.createServer();
  await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const port = portProbe.address().port;
  await new Promise(resolve => portProbe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  async function startProcess() {
    const child = spawn(process.execPath, ['backend/src/index.js'], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), APP_ORIGIN: origin }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = '';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(new Error('El backend de prueba no inició en 15 segundos.')); }, 15000);
      child.stdout.on('data', chunk => { output += chunk; if (output.includes('REAlimenta disponible')) { clearTimeout(timer); resolve(); } });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); if (code) reject(new Error(`El backend de prueba terminó con código ${code}.`)); });
    });
    assert.match(output, /Conexión a MySQL establecida correctamente/);
    return child;
  }
  async function stopProcess(child) {
    if (child.exitCode !== null) return;
    const done = new Promise(resolve => child.once('exit', resolve));
    child.kill('SIGTERM');
    await done;
  }
  for (let restart = 0; restart < 2; restart++) {
    const child = await startProcess();
    try {
      const response = await fetch(`${origin}/api/donaciones/${created.id_donacion}`, { headers: { Cookie: accounts.donante.cookie } });
      assert.equal(response.status, 200);
      const json = await response.json();
      assert.equal(json.data.alimento, 'Persistencia entre procesos Node');
      assert.equal(json.data.id_donacion, created.id_donacion);
    } finally { await stopProcess(child); }
  }
});

test('Auditoría respeta acceso por actor, donante propietario y administrador', async () => {
  const admin = await call('GET', '/api/auditoria', undefined, accounts.admin);
  const org = await call('GET', '/api/auditoria', undefined, accounts.organizacion);
  assert.equal(admin.status, 200); assert.ok(admin.data.data.length > 0);
  assert.ok(admin.data.data.every(row => row.entidad && row.accion && row.fecha_evento));
  assert.equal(org.status, 200);
  assert.ok(!org.data.data.some(row => row.accion === 'iniciar_sesion' && row.id_usuario === accounts.admin.user.id_usuario));
});

test('Tipos de alimento: solo los 7 tipos actuales y las categorías antiguas se muestran con el tipo nuevo', async () => {
  assert.equal((await call('POST', '/api/donaciones', donation({ categoria: 'Bebidas' }), accounts.donante)).status, 422);
  const created = await createDonation({ categoria: 'Conservas y enlatados' });
  assert.equal(created.categoria, 'Conservas y enlatados');
  await db.query("UPDATE donaciones SET categoria = 'Lácteos' WHERE id_donacion = ?", [created.id_donacion]);
  const detail = (await call('GET', `/api/donaciones/${created.id_donacion}`, undefined, accounts.donante)).data.data;
  assert.equal(detail.categoria, 'Lácteos y derivados');
  const filtered = (await call('GET', `/api/donaciones?categoria=${encodeURIComponent('Lácteos y derivados')}`, undefined, accounts.donante)).data.data;
  assert.ok(filtered.some(d => d.id_donacion === created.id_donacion));
});

test('Eliminar y editar: donación sin solicitudes se borra; solicitud pendiente se edita y se elimina', async () => {
  const lonely = await createDonation();
  assert.equal((await call('DELETE', `/api/donaciones/${lonely.id_donacion}`, undefined, accounts.organizacion)).status, 403);
  assert.equal((await call('DELETE', `/api/donaciones/${lonely.id_donacion}`, undefined, accounts.donante)).status, 200);
  assert.equal(await one('SELECT * FROM donaciones WHERE id_donacion = ?', [lonely.id_donacion]), undefined);
  const d = await createDonation(), s = await createRequest(d.id_donacion);
  assert.equal((await call('DELETE', `/api/donaciones/${d.id_donacion}`, undefined, accounts.donante)).status, 409);
  const edited = await call('PATCH', `/api/solicitudes/${s.id_solicitud}`, request({ transporte_declarado: 'Mototaxi azul' }), accounts.organizacion);
  assert.equal(edited.status, 200, JSON.stringify(edited.data)); assert.equal(edited.data.data.transporte_declarado, 'Mototaxi azul');
  assert.equal((await call('PATCH', `/api/solicitudes/${s.id_solicitud}`, request(), accounts.organizacion2)).status, 403);
  assert.equal((await call('DELETE', `/api/solicitudes/${s.id_solicitud}`, undefined, accounts.organizacion2)).status, 403);
  assert.equal((await call('DELETE', `/api/solicitudes/${s.id_solicitud}`, undefined, accounts.organizacion)).status, 200);
  assert.equal(await one('SELECT * FROM solicitudes WHERE id_solicitud = ?', [s.id_solicitud]), undefined);
  // Una solicitud aceptada ya tiene recojo: no se edita ni se elimina.
  const { s: taken } = await accepted();
  assert.equal((await call('PATCH', `/api/solicitudes/${taken.id_solicitud}`, request(), accounts.organizacion)).status, 409);
  assert.equal((await call('DELETE', `/api/solicitudes/${taken.id_solicitud}`, undefined, accounts.organizacion)).status, 409);
});

test('Perfil: edición completa con foto, DNI privado y fotos visibles solo entre partes relacionadas', async () => {
  const { default: sharp } = await import('sharp');
  const foto = { tipo: 'image/png', datos: (await sharp({ create: { width: 30, height: 30, channels: 3, background: '#c0603a' } }).png().toBuffer()).toString('base64') };
  const me = (await call('GET', '/api/perfil', undefined, accounts.donante)).data.data;
  const body = { nombre: me.usuario.nombre, telefono: '951222333', correo: me.usuario.correo, foto, perfil: { ...me.perfil, ruc: '20999888777', dni_representante: '40111222' } };
  assert.equal((await call('PATCH', '/api/perfil', { ...body, perfil: { ...body.perfil, ruc: '123' } }, accounts.donante)).status, 422);
  const saved = await call('PATCH', '/api/perfil', body, accounts.donante);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.data.perfil.ruc, '20999888777'); assert.equal(saved.data.data.perfil.dni_representante, '40111222');
  const url = saved.data.data.perfil.foto_url;
  assert.match(url, /^\/media\/locales\/local_[a-f0-9]{16}\.webp$/);
  assert.equal((await call('GET', url, undefined, accounts.donante)).response.headers.get('content-type'), 'image/webp');
  assert.equal((await call('GET', url)).status, 401);
  // La beneficiaria ve la foto del donante (tiene donaciones en su catálogo), pero nunca su DNI.
  await createDonation();
  assert.equal((await call('GET', url, undefined, accounts.organizacion)).status, 200);
  const catalog = (await call('GET', '/api/donaciones', undefined, accounts.organizacion)).data.data;
  assert.equal(catalog.find(d => d.donante?.foto_url)?.donante.foto_url, url);
  assert.doesNotMatch(JSON.stringify(catalog), /40111222/);
  // Foto de la beneficiaria: el donante la ve solo si ella le envió una solicitud (organización nueva, sin relación previa).
  const orgEmail = 'vaso.leche.nuevo@gmail.com';
  const registered = await call('POST', '/api/auth/register', { nombre: 'Elena Mamani Choque', correo: orgEmail, telefono: '951666777', rol: 'organizacion', contrasena: 'vaso12345', acepta_datos: true, acepta_terminos: true, version_terminos: '2026-12-05', foto, perfil: { nombre: 'Vaso de Leche Barrio Bellavista', tipo_organizacion: 'Vaso de Leche', numero_beneficiarios: 45, dni_representante: '42424242', direccion: 'Jr. Ayacucho 300', departamento: 'Puno', provincia: 'Puno', distrito: 'Puno', latitud: -15.84, longitud: -70.02, ubicacion_confirmada: true } });
  assert.equal(registered.status, 201, JSON.stringify(registered.data));
  await db.query("UPDATE organizaciones SET estado_verificacion = 'verificado' WHERE id_usuario = ?", [registered.data.data.id_usuario]);
  const orgLogin = await call('POST', '/api/auth/login', { correo: orgEmail, contrasena: 'vaso12345' });
  const newOrg = { cookie: orgLogin.response.headers.get('set-cookie').split(';')[0], csrfToken: orgLogin.data.csrfToken };
  const orgUrl = orgLogin.data.user.perfil.foto_url;
  assert.match(orgUrl, /^\/media\/locales\//);
  assert.equal((await call('GET', orgUrl, undefined, accounts.donante)).status, 404);
  const d = await createDonation(); await createRequest(d.id_donacion, newOrg);
  assert.equal((await call('GET', orgUrl, undefined, accounts.donante)).status, 200);
  const received = (await call('GET', '/api/solicitudes', undefined, accounts.donante)).data.data;
  assert.equal(received.find(r => r.organizacion?.nombre === 'Vaso de Leche Barrio Bellavista')?.organizacion.foto_url, orgUrl);
  assert.doesNotMatch(JSON.stringify(received), /42424242/);
  // La foto anterior se borra al reemplazarla.
  const previous = path.basename(url);
  const replaced = await call('PATCH', '/api/perfil', body, accounts.donante);
  assert.notEqual(replaced.data.data.perfil.foto_url, url);
  const { readdir } = await import('node:fs/promises');
  assert.ok(!(await readdir(path.join(path.dirname(sandbox.uploads), 'locales'))).includes(previous));
});

test('Cambio de contraseña desde el perfil: exige la actual y renueva la sesión', async () => {
  const { default: sharp } = await import('sharp');
  const foto = { tipo: 'image/png', datos: (await sharp({ create: { width: 20, height: 20, channels: 3, background: '#0b7156' } }).png().toBuffer()).toString('base64') };
  const correo = 'cambio.clave@gmail.com';
  assert.equal((await call('POST', '/api/auth/register', { nombre: 'Lucía Condori Ramos', correo, telefono: '951444555', rol: 'organizacion', contrasena: 'clave1234', acepta_datos: true, acepta_terminos: true, version_terminos: '2026-12-05', foto, perfil: { nombre: 'Comedor Popular Central', tipo_organizacion: 'Comedor Popular', numero_beneficiarios: 80, dni_representante: '45454545', direccion: 'Jr. Moquegua 210', departamento: 'Puno', provincia: 'Puno', distrito: 'Puno', latitud: -15.84, longitud: -70.02, ubicacion_confirmada: true } })).status, 201);
  const logged = await call('POST', '/api/auth/login', { correo, contrasena: 'clave1234' });
  const account = { cookie: logged.response.headers.get('set-cookie').split(';')[0], csrfToken: logged.data.csrfToken };
  assert.equal((await call('POST', '/api/auth/contrasena', { actual: 'incorrecta1', nueva: 'nueva12345' }, account)).status, 422);
  const changed = await call('POST', '/api/auth/contrasena', { actual: 'clave1234', nueva: 'nueva12345' }, account);
  assert.equal(changed.status, 200);
  assert.equal((await call('GET', '/api/auth/me', undefined, account)).status, 401);
  const renewed = { cookie: changed.response.headers.get('set-cookie').split(';')[0], csrfToken: changed.data.csrfToken };
  assert.equal((await call('GET', '/api/auth/me', undefined, renewed)).status, 200);
  assert.equal((await call('POST', '/api/auth/login', { correo, contrasena: 'nueva12345' })).status, 200);
});

test('Tiempo de llegada: la beneficiaria lo declara al solicitar y el donante lo ve', async () => {
  const d = await createDonation();
  for (const value of [0, 601, 12.5, 'veinte'])
    assert.equal((await call('POST', `/api/donaciones/${d.id_donacion}/solicitudes`, request({ tiempo_llegada_min: value }), accounts.organizacion)).status, 422, String(value));
  const s = await createRequest(d.id_donacion, accounts.organizacion, { tiempo_llegada_min: 45 });
  assert.equal(s.tiempo_llegada_min, 45);
  const received = (await call('GET', `/api/solicitudes?id_donacion=${d.id_donacion}`, undefined, accounts.donante)).data.data;
  assert.equal(received[0].tiempo_llegada_min, 45);
  assert.equal((await call('PATCH', `/api/solicitudes/${s.id_solicitud}`, request({ tiempo_llegada_min: 30 }), accounts.organizacion)).data.data.tiempo_llegada_min, 30);
  const optional = await createRequest(d.id_donacion, accounts.organizacion2, { tiempo_llegada_min: undefined });
  assert.equal(optional.tiempo_llegada_min, null);
  const notice = (await notices(accounts.donante)).find(item => item.id_solicitud === optional.id_solicitud);
  assert.doesNotMatch(notice.mensaje, /min\.|llegar/);
});

// ---------- Módulos definitivos: declaración, notificaciones, contacto, recojo, administración, listas y reportes ----------
async function photo(color = '#0b7156') {
  const { default: sharp } = await import('sharp');
  return { tipo: 'image/png', datos: (await sharp({ create: { width: 24, height: 24, channels: 3, background: color } }).png().toBuffer()).toString('base64') };
}
// Registra una cuenta nueva; con verify la deja verificada como lo haría administración.
async function registerAccount(rol, correo, { verify = true, perfil = {} } = {}) {
  const base = { direccion: 'Jr. Lima 100', departamento: 'Puno', provincia: 'Puno', distrito: 'Puno', latitud: -15.84, longitud: -70.02, ubicacion_confirmada: true, dni_representante: '41414141' };
  const profile = rol === 'donante' ? { nombre_establecimiento: 'Bodega de prueba', ruc: '20111222333', ...base, ...perfil } : { nombre: 'Comedor de prueba', tipo_organizacion: 'Comedor Popular', numero_beneficiarios: 40, ...base, ...perfil };
  const result = await call('POST', '/api/auth/register', { nombre: 'Rosa Apaza Flores', correo, telefono: '951777888', rol, contrasena: 'clave1234', acepta_datos: true, acepta_terminos: true, version_terminos: '2026-12-05', foto: await photo(), perfil: profile });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  if (verify) assert.equal((await evaluateAccount(result.data.data.id_usuario, { resultado: 'verificado' })).status, 201);
  const logged = await call('POST', '/api/auth/login', { correo, contrasena: 'clave1234' });
  return { id_usuario: result.data.data.id_usuario, cookie: logged.response.headers.get('set-cookie').split(';')[0], csrfToken: logged.data.csrfToken, user: logged.data.user };
}
async function evaluateAccount(userId, values) {
  const route = '/api/admin/cuentas/' + userId;
  const uploaded = await upload(route + '/documentos', accounts.admin, pdf, 'application/pdf');
  assert.equal(uploaded.status, 201);
  return call('POST', route + '/evaluacion', { tipos: ['Revisión de documentos'], documentos_tipos: ['Identidad'], ...values }, accounts.admin);
}
const notices = async account => (await call('GET', '/api/notificaciones', undefined, account)).data.data;

test('Donación: permite registrar estado desconocido y exige confirmar el estado antes de publicar', async () => {
  const missing = await call('POST', '/api/donaciones', donation({ declaracion_buen_estado: undefined }), accounts.donante);
  assert.equal(missing.status, 201);
  const draft = missing.data.data;
  assert.equal(draft.estado_alimento_declarado, 'sin_informacion'); assert.equal(draft.borrador, true);
  await arrangePhotos(draft.id_donacion);
  const blocked = await call('POST', '/api/donaciones/' + draft.id_donacion + '/publicar', {}, accounts.donante);
  assert.equal(blocked.status, 409); assert.equal(blocked.data.error.code, 'DONATION_CONDITION_UNCONFIRMED');
  const created = await createDonation();
  const detail = await one("SELECT descripcion FROM auditoria WHERE tabla_afectada = 'donaciones' AND id_registro = ? AND accion = 'publicar'", [created.id_donacion]);
  assert.equal(JSON.parse(detail.descripcion).declaracion_buen_estado, true);
});

test('Notificaciones y contacto: avisos a la otra parte y teléfono del donante solo tras aceptar', async () => {
  const before = (await call('GET', '/api/notificaciones/resumen', undefined, accounts.donante)).data.data;
  const d = await createDonation({ alimento: 'Avena para notificar' });
  const s = await createRequest(d.id_donacion);
  const donorNotices = await notices(accounts.donante);
  assert.ok(donorNotices.some(n => n.tipo === 'solicitud_nueva' && n.id_solicitud === s.id_solicitud && n.mensaje.includes('Avena para notificar')));
  const after = (await call('GET', '/api/notificaciones/resumen', undefined, accounts.donante)).data.data;
  assert.ok(after.no_leidas > before.no_leidas); assert.ok(after.ultima > before.ultima);
  // Antes de aceptar, la beneficiaria no ve el teléfono del donante.
  let mine = (await call('GET', `/api/solicitudes?id_donacion=${d.id_donacion}`, undefined, accounts.organizacion)).data.data[0];
  assert.equal(mine.contacto_donante, null);
  assert.equal((await call('POST', `/api/solicitudes/${s.id_solicitud}/aceptar`, { id_donacion: d.id_donacion }, accounts.donante)).status, 200);
  mine = (await call('GET', `/api/solicitudes?id_donacion=${d.id_donacion}`, undefined, accounts.organizacion)).data.data[0];
  const donorPhone = (await one("SELECT telefono FROM usuarios WHERE correo = 'donante@realimenta.test'")).telefono;
  assert.equal(mine.contacto_donante.telefono, donorPhone);
  assert.ok((await notices(accounts.organizacion)).some(n => n.tipo === 'solicitud_aceptada' && n.id_solicitud === s.id_solicitud));
  const tracking = (await call('GET', `/api/seguimiento/${mine.id_seguimiento}`, undefined, accounts.organizacion)).data.data;
  assert.equal(tracking.origen.telefono, donorPhone); assert.equal(tracking.destino.telefono, '951000000');
  assert.equal(tracking.plan_actual, undefined);
  // Marcar como leída: solo las propias.
  const first = (await notices(accounts.donante))[0];
  assert.equal((await call('POST', `/api/notificaciones/${first.id_notificacion}/leida`, {}, accounts.organizacion2)).status, 404);
  assert.equal((await call('POST', `/api/notificaciones/${first.id_notificacion}/leida`, {}, accounts.donante)).status, 200);
  assert.equal((await call('POST', '/api/notificaciones/leidas', {}, accounts.donante)).status, 200);
  assert.equal((await call('GET', '/api/notificaciones/resumen', undefined, accounts.donante)).data.data.no_leidas, 0);
  assert.equal((await call('GET', '/api/notificaciones')).status, 401);
});

test('Recojo no realizado: la donación vuelve a publicarse, se avisa y el nuevo seguimiento empieza limpio', async () => {
  const d = await createDonation({ alimento: 'Quinua para reasignar' });
  const first = await createRequest(d.id_donacion, accounts.organizacion);
  const second = await createRequest(d.id_donacion, accounts.organizacion2);
  assert.equal((await call('POST', `/api/solicitudes/${first.id_solicitud}/aceptar`, { id_donacion: d.id_donacion }, accounts.donante)).status, 200);
  const delivery = await one('SELECT * FROM entregas WHERE id_donacion = ?', [d.id_donacion]);
  const path = `/api/seguimiento/${delivery.id_entrega}`;
  assert.equal((await call('POST', `${path}/hitos`, { tipo: 'listo', version: 1 }, accounts.donante)).status, 201);
  assert.equal((await call('POST', `${path}/anular`, { motivo: 'x' }, accounts.donante)).status, 422);
  assert.equal((await call('POST', `${path}/anular`, { motivo: 'Nadie vino a la hora acordada.' }, accounts.organizacion2)).status, 403);
  const released = await call('POST', `${path}/anular`, { motivo: 'Nadie vino a la hora acordada.' }, accounts.donante);
  assert.equal(released.status, 200, JSON.stringify(released.data)); assert.equal(released.data.data.reabierta, true);
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [d.id_donacion])).estado, 'disponible');
  assert.equal((await one('SELECT estado FROM solicitudes WHERE id_solicitud = ?', [first.id_solicitud])).estado, 'cancelada');
  assert.equal((await one('SELECT COUNT(*) AS total FROM asignaciones WHERE id_donacion = ?', [d.id_donacion])).total, 0);
  assert.equal((await call('GET', path, undefined, accounts.donante)).status, 404);
  assert.ok((await notices(accounts.organizacion)).some(n => n.tipo === 'recojo_anulado' && n.id_donacion === d.id_donacion));
  assert.ok((await notices(accounts.organizacion2)).some(n => n.tipo === 'donacion_reabierta' && n.id_donacion === d.id_donacion));
  assert.ok(await one("SELECT 1 FROM auditoria WHERE tabla_afectada = 'solicitudes' AND id_registro = ? AND accion = 'no_recogida'", [first.id_solicitud]));
  // La segunda beneficiaria vuelve a pedirla y el donante la acepta: su seguimiento no arrastra los pasos anteriores.
  const again = await createRequest(d.id_donacion, accounts.organizacion2);
  assert.equal(again.id_solicitud, second.id_solicitud);
  assert.equal((await call('POST', `/api/solicitudes/${again.id_solicitud}/aceptar`, { id_donacion: d.id_donacion }, accounts.donante)).status, 200);
  const renewed = await one('SELECT * FROM entregas WHERE id_donacion = ?', [d.id_donacion]);
  const fresh = (await call('GET', `/api/seguimiento/${renewed.id_entrega}`, undefined, accounts.organizacion2)).data.data;
  assert.equal(fresh.estado, 'preparacion'); assert.equal(fresh.hitos.length, 1); assert.equal(fresh.version, 1);
  // Después del recojo ya no se puede anular.
  const next = `/api/seguimiento/${renewed.id_entrega}`;
  assert.equal((await call('POST', `${next}/hitos`, { tipo: 'recogido', version: 1 }, accounts.organizacion2)).status, 409);
  assert.equal((await call('POST', `${next}/hitos`, { tipo: 'listo', version: 1 }, accounts.donante)).status, 201);
  assert.equal((await call('POST', `${next}/hitos`, { tipo: 'recogido', version: 2 }, accounts.organizacion2)).status, 201);
  assert.equal((await call('POST', `${next}/anular`, { motivo: 'Ya no lo necesitamos.' }, accounts.organizacion2)).status, 409);
});

test('Recojo: la beneficiaria puede avisar que no irá; si el plazo ya terminó, la donación vence', async () => {
  const { d, delivery } = await accepted();
  await db.query('UPDATE donaciones SET fecha_disponibilidad = NOW() - INTERVAL 3 HOUR, fecha_limite_recojo = NOW() - INTERVAL 1 MINUTE WHERE id_donacion = ?', [d.id_donacion]);
  const released = await call('POST', `/api/seguimiento/${delivery.id_entrega}/anular`, { motivo: 'Se malogró nuestra movilidad.' }, accounts.organizacion);
  assert.equal(released.status, 200); assert.equal(released.data.data.reabierta, false);
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [d.id_donacion])).estado, 'expirada');
  assert.ok((await notices(accounts.donante)).some(n => n.tipo === 'recojo_anulado' && n.id_donacion === d.id_donacion && n.mensaje.includes('movilidad')));
});

test('Recepción con problemas: cierra la entrega, crea una incidencia y avisa al donante', async () => {
  const { d, delivery } = await accepted();
  const path = `/api/seguimiento/${delivery.id_entrega}/hitos`;
  assert.equal((await call('POST', path, { tipo: 'listo', version: 1 }, accounts.donante)).status, 201);
  assert.equal((await call('POST', path, { tipo: 'con_problemas', version: 2, observacion: 'Faltaban dos bolsas.' }, accounts.organizacion)).status, 409);
  assert.equal((await call('POST', path, { tipo: 'recogido', version: 2 }, accounts.organizacion)).status, 201);
  assert.equal((await call('POST', path, { tipo: 'con_problemas', version: 3 }, accounts.organizacion)).status, 422);
  assert.equal((await call('POST', path, { tipo: 'con_problemas', version: 3, observacion: 'Faltaban dos bolsas.' }, accounts.donante)).status, 403);
  assert.equal((await call('POST', path, { tipo: 'con_problemas', version: 3, observacion: 'Faltaban dos bolsas y una estaba abierta.' }, accounts.organizacion)).status, 201);
  const t = (await call('GET', `/api/seguimiento/${delivery.id_entrega}`, undefined, accounts.donante)).data.data;
  assert.equal(t.estado, 'con_problemas'); assert.equal(t.incidencias[0].tipo, 'recepcion'); assert.equal(t.incidencias[0].estado, 'abierta');
  assert.equal((await one('SELECT estado FROM entregas WHERE id_entrega = ?', [delivery.id_entrega])).estado, 'con_incidencia');
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [d.id_donacion])).estado, 'finalizada');
  assert.equal((await call('POST', path, { tipo: 'confirmado', version: 5 }, accounts.organizacion)).status, 409);
  assert.ok((await notices(accounts.donante)).some(n => n.tipo === 'seguimiento_con_problemas' && n.id_donacion === d.id_donacion));
  const incidents = (await call('GET', '/api/incidencias', undefined, accounts.admin)).data.data;
  assert.ok(incidents.some(i => i.id_donacion === d.id_donacion && i.tipo === 'recepcion'));
});

test('Administración: verificar, poner en revisión, rechazar, suspender, reactivar y eliminar cuentas', async () => {
  const org = await registerAccount('organizacion', 'comedor.revision@gmail.com', { verify: false });
  assert.equal((await call('GET', '/api/admin/cuentas', undefined, accounts.donante)).status, 403);
  const pending = (await call('GET', '/api/admin/cuentas?verificacion=pendiente', undefined, accounts.admin)).data.data;
  const listed = pending.find(a => a.id_usuario === org.id_usuario);
  assert.equal(listed.perfil.dni_representante, '41414141'); assert.match(listed.perfil.foto_url, /^\/media\/locales\//);
  // La foto del local también la ve administración.
  assert.equal((await call('GET', listed.perfil.foto_url, undefined, accounts.admin)).status, 200);
  const route = `/api/admin/cuentas/${org.id_usuario}`;
  assert.equal((await call('POST', `${route}/verificacion`, { estado: 'verificado' }, accounts.admin)).status, 404);
  assert.equal((await call('POST', `${route}/evaluacion`, { resultado: 'verificado' }, accounts.admin)).status, 422);
  assert.equal((await evaluateAccount(org.id_usuario, { resultado: 'en_revision' })).status, 201);
  assert.equal((await one('SELECT estado_verificacion FROM organizaciones WHERE id_usuario = ?', [org.id_usuario])).estado_verificacion, 'en_revision');
  assert.ok((await notices(org)).some(n => n.tipo === 'verificacion' && n.titulo.includes('en revisión')));
  const d = await createDonation({ alimento: 'Papas para la cuenta en revisión' });
  assert.equal((await call('POST', `/api/donaciones/${d.id_donacion}/solicitudes`, request(), org)).status, 403);
  assert.equal((await evaluateAccount(org.id_usuario, { resultado: 'verificado', motivo: 'Documentos revisados.' })).status, 201);
  assert.equal((await one('SELECT estado FROM usuarios WHERE id_usuario = ?', [org.id_usuario])).estado, 'activo');
  const s = await createRequest(d.id_donacion, org);
  // Suspender: su solicitud pendiente se cancela y el donante recibe el aviso; ya no puede entrar.
  assert.equal((await call('POST', `${route}/suspender`, { motivo: 'corto' }, accounts.admin)).status, 422);
  const suspended = await call('POST', `${route}/suspender`, { motivo: 'Datos falsos en el registro de la entidad.' }, accounts.admin);
  assert.equal(suspended.status, 200); assert.equal(suspended.data.data.efectos.solicitudes_canceladas, 1);
  assert.equal((await one('SELECT estado FROM solicitudes WHERE id_solicitud = ?', [s.id_solicitud])).estado, 'cancelada');
  assert.ok((await notices(accounts.donante)).some(n => n.tipo === 'cuenta_suspendida' && n.id_solicitud === s.id_solicitud));
  assert.equal((await call('GET', '/api/auth/me', undefined, org)).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { correo: 'comedor.revision@gmail.com', contrasena: 'clave1234' })).status, 401);
  assert.equal((await call('POST', `${route}/suspender`, { motivo: 'Segunda suspensión de prueba.' }, accounts.admin)).status, 409);
  assert.equal((await call('POST', `${route}/reactivar`, { motivo: 'Se aclararon los datos.' }, accounts.admin)).status, 200);
  assert.equal((await call('POST', '/api/auth/login', { correo: 'comedor.revision@gmail.com', contrasena: 'clave1234' })).status, 200);
  // Con historial no se elimina; una cuenta sin registros sí, junto con su foto.
  assert.equal((await call('DELETE', route, { motivo: 'Solicitud de baja de la entidad.' }, accounts.admin)).status, 409);
  assert.equal((await call('DELETE', `/api/admin/cuentas/${accounts.organizacion.user.id_usuario}`, { motivo: 'No se borran cuentas de prueba.' }, accounts.admin)).status, 409);
  assert.equal((await call('DELETE', `/api/admin/cuentas/${accounts.admin.user.id_usuario}`, { motivo: 'No se gestionan administradores.' }, accounts.admin)).status, 403);
  const lonely = await registerAccount('donante', 'bodega.sin.registros@gmail.com', { verify: false });
  const removed = await call('DELETE', `/api/admin/cuentas/${lonely.id_usuario}`, { motivo: 'Registro duplicado por error.' }, accounts.admin);
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  assert.equal(await one('SELECT * FROM usuarios WHERE id_usuario = ?', [lonely.id_usuario]), undefined);
  assert.ok(await one("SELECT 1 FROM auditoria WHERE tabla_afectada = 'usuarios' AND id_registro = ? AND accion = 'eliminar_cuenta'", [lonely.id_usuario]));
});

test('Administración: suspender a un donante cancela sus donaciones y anula recojos pendientes avisando a las beneficiarias', async () => {
  const donor = await registerAccount('donante', 'panaderia.suspendida@gmail.com');
  const free = await call('POST', '/api/donaciones', donation({ alimento: 'Pan que se cancela' }), donor);
  const taken = await createDonation({ alimento: 'Pan asignado que se cancela' }, donor);
  assert.equal(free.status, 201);
  const s = await createRequest(taken.id_donacion);
  assert.equal((await call('POST', `/api/solicitudes/${s.id_solicitud}/aceptar`, {}, donor)).status, 200);
  const result = await call('POST', `/api/admin/cuentas/${donor.id_usuario}/suspender`, { motivo: 'Publicó alimentos vencidos de forma reiterada.' }, accounts.admin);
  assert.equal(result.status, 200); assert.equal(result.data.data.efectos.donaciones_canceladas, 2);
  for (const id of [free.data.data.id_donacion, taken.id_donacion]) assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [id])).estado, 'cancelada');
  assert.ok((await notices(accounts.organizacion)).some(n => n.tipo === 'donacion_cancelada' && n.id_donacion === taken.id_donacion));
});

test('Listas del sistema: el administrador agrega, desactiva y elimina tipos de beneficiaria y de alimento', async () => {
  assert.equal((await call('GET', '/api/admin/catalogos', undefined, accounts.organizacion)).status, 403);
  const added = await call('POST', '/api/admin/catalogos', { tipo: 'tipo_organizacion', valor: 'Albergue infantil' }, accounts.admin);
  assert.equal(added.status, 201);
  const albergue = added.data.data.tipo_organizacion.valores.find(v => v.valor === 'Albergue infantil');
  assert.ok(albergue.activo);
  assert.equal((await call('POST', '/api/admin/catalogos', { tipo: 'tipo_organizacion', valor: 'Albergue infantil' }, accounts.admin)).status, 409);
  assert.equal((await call('POST', '/api/admin/catalogos', { tipo: 'otra_lista', valor: 'Algo' }, accounts.admin)).status, 422);
  assert.match((await call('GET', '/js/puno.js')).data, /Albergue infantil/);
  const org = await registerAccount('organizacion', 'albergue.nuevo@gmail.com', { perfil: { tipo_organizacion: 'Albergue infantil', nombre: 'Albergue Santa Rosa' } });
  assert.equal(org.user.perfil.tipo_organizacion, 'Albergue infantil');
  // Desactivado ya no se ofrece, pero quien lo tiene conserva su tipo al editar su perfil.
  assert.equal((await call('PATCH', `/api/admin/catalogos/${albergue.id_catalogo}`, { activo: false }, accounts.admin)).status, 200);
  assert.doesNotMatch((await call('GET', '/js/puno.js')).data, /Albergue infantil/);
  const me = (await call('GET', '/api/perfil', undefined, org)).data.data;
  assert.equal((await call('PATCH', '/api/perfil', { nombre: me.usuario.nombre, telefono: me.usuario.telefono, correo: me.usuario.correo, perfil: { ...me.perfil } }, org)).status, 200);
  const blocked = await call('POST', '/api/auth/register', { nombre: 'Juana Ccori Mamani', correo: 'otro.albergue@gmail.com', telefono: '951777999', rol: 'organizacion', contrasena: 'clave1234', acepta_datos: true, acepta_terminos: true, version_terminos: '2026-12-05', foto: await photo(), perfil: { nombre: 'Albergue Dos', tipo_organizacion: 'Albergue infantil', numero_beneficiarios: 10, dni_representante: '42424243', direccion: 'Jr. Lima 101', departamento: 'Puno', provincia: 'Puno', distrito: 'Puno', latitud: -15.84, longitud: -70.02, ubicacion_confirmada: true } });
  assert.equal(blocked.status, 422);
  assert.equal((await call('DELETE', `/api/admin/catalogos/${albergue.id_catalogo}`, undefined, accounts.admin)).status, 409);
  // Tipo de alimento nuevo: se puede publicar con él y, si no se usó, eliminarlo.
  const food = (await call('POST', '/api/admin/catalogos', { tipo: 'tipo_alimento', valor: 'Bebidas y jugos' }, accounts.admin)).data.data.tipo_alimento.valores.find(v => v.valor === 'Bebidas y jugos');
  const unused = (await call('POST', '/api/admin/catalogos', { tipo: 'tipo_alimento', valor: 'Frutos secos' }, accounts.admin)).data.data.tipo_alimento.valores.find(v => v.valor === 'Frutos secos');
  assert.equal((await call('POST', '/api/donaciones', donation({ categoria: 'Bebidas y jugos' }), accounts.donante)).status, 201);
  assert.equal((await call('DELETE', `/api/admin/catalogos/${unused.id_catalogo}`, undefined, accounts.admin)).status, 200);
  assert.equal((await call('PATCH', `/api/admin/catalogos/${food.id_catalogo}`, { activo: false }, accounts.admin)).status, 200);
  assert.equal((await call('POST', '/api/donaciones', donation({ categoria: 'Bebidas y jugos' }), accounts.donante)).status, 422);
  // Una lista nunca queda vacía.
  const types = (await call('GET', '/api/admin/catalogos', undefined, accounts.admin)).data.data.tipo_organizacion.valores.filter(v => v.activo);
  for (const value of types.slice(0, -1)) assert.equal((await call('PATCH', `/api/admin/catalogos/${value.id_catalogo}`, { activo: false }, accounts.admin)).status, 200);
  assert.equal((await call('PATCH', `/api/admin/catalogos/${types.at(-1).id_catalogo}`, { activo: false }, accounts.admin)).status, 409);
  for (const value of types.slice(0, -1)) await call('PATCH', `/api/admin/catalogos/${value.id_catalogo}`, { activo: true }, accounts.admin);
});

test('Reportes de impacto: entregas, cantidades por unidad, personas estimadas y periodo', async () => {
  assert.equal((await call('GET', '/api/admin/reportes', undefined, accounts.donante)).status, 403);
  assert.equal((await call('GET', '/api/admin/reportes?desde=2026-12-31&hasta=2026-01-01', undefined, accounts.admin)).status, 422);
  const report = (await call('GET', '/api/admin/reportes', undefined, accounts.admin)).data.data;
  assert.ok(report.resumen.entregas_completadas >= 1); assert.ok(report.resumen.entregas_con_problemas >= 1); assert.ok(report.resumen.recojos_anulados >= 2);
  assert.ok(report.por_unidad.some(row => row.unidad === 'unidades' && row.cantidad > 0));
  assert.ok(report.resumen.personas_estimadas >= 0); assert.ok(report.entregas.every(row => ['Recibida', 'Recibida con problemas'].includes(row.resultado)));
  const empty = (await call('GET', '/api/admin/reportes?desde=2020-01-01&hasta=2020-01-31', undefined, accounts.admin)).data.data;
  assert.equal(empty.resumen.entregas_completadas, 0); assert.deepEqual(empty.entregas, []);
});

// ---------- Código de verificación, expediente de verificación y edición administrativa ----------
async function upload(path, account, buffer, type, name = 'documento.pdf') {
  const response = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': type, 'x-file-name': encodeURIComponent(name), Cookie: account.cookie, 'x-csrf-token': account.csrfToken }, body: buffer });
  return { status: response.status, data: await response.json().catch(() => ({})) };
}
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

test('Código de verificación: corto, calculado en el servidor y consultable solo por las partes', async () => {
  const d = await createDonation({ alimento: 'Lentejas con código' });
  assert.match(d.codigo_verificacion, /^D\d+-[2-9A-Z]{4}$/);
  const lookup = async (code, account) => call('GET', `/api/verificacion/codigo/${encodeURIComponent(code)}`, undefined, account);
  // Se acepta en minúsculas y sin guion.
  const own = await lookup(d.codigo_verificacion.toLowerCase().replace('-', ''), accounts.donante);
  assert.equal(own.status, 200); assert.equal(own.data.data.tipo, 'donacion'); assert.match(own.data.data.titulo, /Lentejas con código/);
  assert.equal((await lookup(d.codigo_verificacion, accounts.organizacion2)).status, 404);
  assert.equal((await lookup(`${d.codigo_verificacion.slice(0, -1)}${d.codigo_verificacion.endsWith('Z') ? 'Y' : 'Z'}`, accounts.donante)).status, 404);
  assert.equal((await lookup('no-es-un-codigo', accounts.donante)).status, 404);
  assert.equal((await lookup(d.codigo_verificacion)).status, 401);
  const s = await createRequest(d.id_donacion);
  assert.match(s.codigo_verificacion, /^S\d+-[2-9A-Z]{4}$/);
  assert.equal((await lookup(d.codigo_verificacion, accounts.organizacion)).status, 200);
  for (const account of [accounts.organizacion, accounts.donante, accounts.admin]) assert.equal((await lookup(s.codigo_verificacion, account)).status, 200);
  assert.equal((await lookup(s.codigo_verificacion, accounts.organizacion2)).status, 404);
  const listed = (await call('GET', `/api/solicitudes?id_donacion=${d.id_donacion}`, undefined, accounts.donante)).data.data[0];
  assert.equal(listed.codigo_verificacion, s.codigo_verificacion);
});

test('Expediente: el administrador adjunta documentos, registra código, rechaza con motivo y conserva el historial', async () => {
  const org = await registerAccount('organizacion', 'olla.expediente@gmail.com', { verify: false, perfil: { tipo_organizacion: 'Olla Común', nombre: 'Olla Común Los Pinos' } });
  const route = `/api/admin/cuentas/${org.id_usuario}`;
  assert.equal((await upload(`${route}/documentos`, org, pdf, 'application/pdf')).status, 403);
  assert.equal((await upload(`${route}/documentos`, accounts.admin, Buffer.from('texto simple'), 'application/pdf')).status, 422);
  assert.equal((await upload(`${route}/documentos`, accounts.admin, pdf, 'text/plain')).status, 415);
  const doc = await upload(`${route}/documentos`, accounts.admin, pdf, 'application/pdf', 'acta de constitución.pdf');
  assert.equal(doc.status, 201); assert.equal(doc.data.data.nombre, 'acta de constitución.pdf');
  const { default: sharp } = await import('sharp');
  const image = await upload(`${route}/documentos`, accounts.admin, await sharp({ create: { width: 20, height: 20, channels: 3, background: '#ffffff' } }).png().toBuffer(), 'image/png', 'padron.png');
  assert.equal(image.status, 201);
  // Un documento suelto se puede quitar; ya registrado en una evaluación, se conserva.
  const extra = await upload(`${route}/documentos`, accounts.admin, pdf, 'application/pdf', 'duplicado.pdf');
  assert.equal((await call('DELETE', `/api/admin/documentos/${extra.data.data.id_documento}`, undefined, accounts.admin)).status, 200);
  // La propia cuenta ve su documento; otra beneficiaria no.
  assert.equal((await call('GET', doc.data.data.url, undefined, accounts.admin)).status, 200);
  assert.equal((await call('GET', doc.data.data.url, undefined, org)).status, 200);
  assert.equal((await call('GET', doc.data.data.url, undefined, accounts.organizacion)).status, 404);
  const evaluation = { documentos_tipos: ['Acta, licencia o constancia', 'Padrón u otro listado'], tipos: ['Revisión de documentos', 'Consulta en registro oficial (RUNOC, RUOS o SUNAT)'], codigo_registro: 'runoc-2026-0451', observaciones: 'El acta no tiene firmas de la junta.', resultado: 'rechazado' };
  assert.equal((await call('POST', `${route}/evaluacion`, evaluation, accounts.admin)).status, 422);
  assert.equal((await call('POST', `${route}/evaluacion`, { ...evaluation, codigo_registro: '<script>' , motivo: 'No se acreditó la existencia de la olla.' }, accounts.admin)).status, 422);
  const rejected = await call('POST', `${route}/evaluacion`, { ...evaluation, motivo: 'No se acreditó la existencia de la olla común.' }, accounts.admin);
  assert.equal(rejected.status, 201, JSON.stringify(rejected.data));
  assert.equal(rejected.data.data.cuenta.estado_verificacion, 'rechazado'); assert.equal(rejected.data.data.cuenta.perfil.codigo_registro, 'RUNOC-2026-0451');
  const [entry] = rejected.data.data.historial;
  assert.equal(entry.resultado, 'rechazado'); assert.equal(entry.documentos.length, 2); assert.equal(entry.administrador, 'Administrador de demostración');
  assert.deepEqual(entry.tipos, evaluation.tipos); assert.equal(entry.observaciones, evaluation.observaciones);
  assert.equal((await call('DELETE', `/api/admin/documentos/${doc.data.data.id_documento}`, undefined, accounts.admin)).status, 409);
  // Rechazada: conserva la cuenta y sus datos, puede entrar pero no solicitar.
  assert.ok(await one('SELECT 1 FROM usuarios WHERE id_usuario = ?', [org.id_usuario]));
  const d = await createDonation({ alimento: 'Papa para la olla rechazada' });
  assert.equal((await call('POST', `/api/donaciones/${d.id_donacion}/solicitudes`, request(), org)).status, 403);
  assert.ok((await notices(org)).some(n => n.tipo === 'verificacion' && n.mensaje.includes('No se acreditó')));
  // Sin habilitar la subsanación no se vuelve a evaluar; la cuenta no puede subir documentos.
  assert.equal((await call('POST', `${route}/evaluacion`, { ...evaluation, resultado: 'verificado' }, accounts.admin)).status, 409);
  assert.equal((await upload('/api/verificacion/documentos', org, pdf, 'application/pdf')).status, 403);
  assert.equal((await call('POST', `${route}/subsanacion`, { instrucciones: 'Presenta el acta firmada por la junta directiva.' }, accounts.admin)).status, 200);
  const mine = (await call('GET', '/api/verificacion/mi-expediente', undefined, org)).data.data;
  assert.equal(mine.subsanacion_habilitada, true); assert.match(mine.instrucciones, /acta firmada/); assert.equal(mine.ultima_evaluacion.resultado, 'rechazado');
  const presented = await upload('/api/verificacion/documentos', org, pdf, 'application/pdf', 'acta firmada.pdf');
  assert.equal(presented.status, 201); assert.equal(presented.data.data.origen, 'cuenta');
  assert.ok((await notices(accounts.admin)).some(n => n.tipo === 'verificacion_documento' && n.mensaje.includes('acta firmada.pdf')));
  const approved = await call('POST', `${route}/evaluacion`, { tipos: ['Llamada o entrevista con la representante'], documentos_tipos: ['Acta, licencia o constancia'], documentos_reutilizados: [doc.data.data.id_documento], resultado: 'verificado', observaciones: 'Acta firmada conforme.' }, accounts.admin);
  assert.equal(approved.status, 201);
  assert.equal(approved.data.data.cuenta.estado, 'activo'); assert.equal(approved.data.data.cuenta.perfil.subsanacion_habilitada, false);
  assert.equal(approved.data.data.historial.length, 3); assert.ok(approved.data.data.historial[0].documentos.some(attachment => attachment.origen === 'cuenta'));
  assert.deepEqual(approved.data.data.historial[0].documentos_reutilizados, [doc.data.data.id_documento]);
  assert.equal((await call('POST', `/api/donaciones/${d.id_donacion}/solicitudes`, request(), org)).status, 201);
  const file = await one('SELECT * FROM verificaciones WHERE id_usuario = ? ORDER BY id_verificacion LIMIT 1', [org.id_usuario]);
  assert.equal(file.codigo_registro, 'RUNOC-2026-0451'); assert.equal(file.resultado, 'rechazado'); assert.ok(file.id_administrador && file.fecha);
});

test('Donante: el administrador corrige el RUC en la evaluación y uno sin verificar no publica ni acepta', async () => {
  const donor = await registerAccount('donante', 'minimarket.ruc@gmail.com');
  const free = await createDonation({ alimento: 'Fideos del minimarket' }, donor);
  const s = await createRequest(free.id_donacion);
  const route = `/api/admin/cuentas/${donor.id_usuario}`;
  const listed = (await call('GET', `${route}/expediente`, undefined, accounts.admin)).data.data;
  assert.equal(listed.cuenta.perfil.ruc, '20111222333');
  assert.equal((await call('POST', `${route}/evaluacion`, { resultado: 'en_revision', ruc: '2011' }, accounts.admin)).status, 422);
  const reviewed = await evaluateAccount(donor.id_usuario, { resultado: 'en_revision', ruc: '10456789012', tipos: ['Consulta en registro oficial (RUNOC, RUOS o SUNAT)'], observaciones: 'Se revisa la ficha RUC.' });
  assert.equal(reviewed.status, 201); assert.equal(reviewed.data.data.cuenta.perfil.ruc, '10456789012');
  assert.equal((await call('POST', '/api/donaciones', donation(), donor)).status, 403);
  assert.equal((await call('POST', `/api/solicitudes/${s.id_solicitud}/aceptar`, {}, donor)).status, 403);
});

test('Administración: edita cuentas, donaciones y solicitudes, avisando a las personas afectadas', async () => {
  const donor = await registerAccount('donante', 'bodega.editable@gmail.com');
  const edited = await call('PATCH', `/api/admin/cuentas/${donor.id_usuario}/datos`, { telefono: '951999111', perfil: { nombre_establecimiento: 'Bodega Editada', ruc: '20999111222' } }, accounts.admin);
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.equal(edited.data.data.telefono, '951999111'); assert.equal(edited.data.data.perfil.nombre_establecimiento, 'Bodega Editada'); assert.equal(edited.data.data.perfil.ruc, '20999111222');
  assert.equal((await call('PATCH', `/api/admin/cuentas/${donor.id_usuario}/datos`, { perfil: { ruc: '1' } }, accounts.admin)).status, 422);
  assert.equal((await call('PATCH', `/api/admin/cuentas/${donor.id_usuario}/datos`, { telefono: '951999111' }, accounts.donante)).status, 403);
  assert.ok((await notices(donor)).some(n => n.tipo === 'cuenta_editada'));
  const d = await createDonation({ alimento: 'Arroz por corregir' }, donor);
  const s = await createRequest(d.id_donacion);
  const fixed = await call('PATCH', `/api/admin/donaciones/${d.id_donacion}`, { alimento: 'Arroz corregido', cantidad: 12 }, accounts.admin);
  assert.equal(fixed.status, 200, JSON.stringify(fixed.data));
  assert.equal((await one('SELECT nombre_alimento, cantidad FROM donaciones WHERE id_donacion = ?', [d.id_donacion])).nombre_alimento, 'Arroz corregido');
  assert.ok((await notices(accounts.organizacion)).some(n => n.tipo === 'donacion_editada' && n.id_donacion === d.id_donacion));
  assert.equal((await call('POST', `/api/admin/solicitudes/${s.id_solicitud}/cancelar`, { motivo: 'corto' }, accounts.admin)).status, 422);
  assert.equal((await call('POST', `/api/admin/solicitudes/${s.id_solicitud}/cancelar`, { motivo: 'Solicitud duplicada por error de la beneficiaria.' }, accounts.admin)).status, 200);
  assert.equal((await one('SELECT estado FROM solicitudes WHERE id_solicitud = ?', [s.id_solicitud])).estado, 'cancelada');
  assert.equal((await call('POST', `/api/admin/donaciones/${d.id_donacion}/cancelar`, { motivo: 'El alimento no cumple las condiciones declaradas.' }, accounts.admin)).status, 200);
  assert.equal((await one('SELECT estado FROM donaciones WHERE id_donacion = ?', [d.id_donacion])).estado, 'cancelada');
  assert.ok((await notices(donor)).some(n => n.tipo === 'donacion_cancelada' && n.mensaje.includes('no cumple')));
});
