import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { requestContext, logFailure } from '../backend/src/logging.js';
import { errorHandler } from '../backend/src/errors.js';

test('Bitácora técnica: errores SQL y datos personales nunca se escriben en el registro', t => {
  const output = [];
  t.mock.method(console, 'error', line => output.push(line));
  const secret = 'persona@privado.example clave-secreta token-privado';
  const error = Object.assign(new Error(secret), { code: 'ER_DUP_ENTRY', sqlMessage: secret, sql: secret, details: { secreto: secret } });
  logFailure('database_conflict', error, {
    request: { method: 'POST', requestId: 'f66241a8-d079-4f06-9e22-e22222222222', path: `/api/cuentas/${secret}`, body: { secreto: secret } }, status: 409
  });
  assert.equal(output.length, 1);
  const record = JSON.parse(output[0]);
  assert.deepEqual(Object.keys(record).sort(), ['timestamp', 'level', 'event', 'code', 'request_id', 'method', 'status'].sort());
  assert.equal(record.code, 'ER_DUP_ENTRY');
  assert.ok(!output[0].includes(secret));
  logFailure('evento\nforjado', { code: 'ERROR\nforjado' }, { request: { method: 'GET\nforjado', requestId: secret } });
  const sanitized = JSON.parse(output[1]);
  assert.equal(sanitized.event, 'application_error');
  assert.equal(sanitized.code, 'UNEXPECTED_ERROR');
  assert.equal(sanitized.request_id, undefined);
  assert.equal(sanitized.method, undefined);
});

test('Errores HTTP: identificador propio por petición, respuesta genérica y detalles internos privados', async t => {
  const output = [];
  t.mock.method(console, 'error', line => output.push(line));
  const app = express();
  app.use(requestContext);
  app.get('/fallo', () => { throw Object.assign(new Error('SQL con token-privado'), { details: { token: 'token-privado' } }); });
  app.get('/conflicto', () => { throw Object.assign(new Error('correo-privado.example'), { code: 'ER_DUP_ENTRY' }); });
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const first = await fetch(`${url}/fallo`, { headers: { 'X-Request-ID': 'identificador-no-confiable' } });
  const second = await fetch(`${url}/conflicto`);
  assert.equal(first.status, 500);
  assert.equal(second.status, 409);
  const requestId = first.headers.get('x-request-id');
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  assert.notEqual(requestId, second.headers.get('x-request-id'));
  assert.equal(JSON.parse(output[0]).request_id, requestId);
  const body = await first.json();
  assert.equal(body.error.code, 'INTERNAL_ERROR');
  assert.equal(body.error.details, undefined);
  assert.ok(!JSON.stringify(body).includes('token-privado'));
  assert.ok(!output.join('').includes('token-privado'));
  assert.ok(!output.join('').includes('correo-privado'));
});
