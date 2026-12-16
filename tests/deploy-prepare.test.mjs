import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { startSandbox } from './helpers/mysql-sandbox.mjs';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const script = fileURLToPath(new URL('../backend/scripts/db-prepare.mjs', import.meta.url));
const app = fileURLToPath(new URL('../backend/src/index.js', import.meta.url));

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function smokeProduction(environment) {
  const port = await freePort();
  const child = spawn(process.execPath, [app], {
    cwd: root, env: { ...environment, HOST: '127.0.0.1', PORT: String(port) },
    stdio: 'ignore', windowsHide: true
  });
  try {
    let healthy = false;
    for (let attempt = 0; attempt < 60 && !healthy; attempt++) {
      if (child.exitCode !== null) throw new Error(`El servidor terminó antes del healthcheck (${child.exitCode}).`);
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`);
        healthy = response.ok && (await response.json()).data.mysql === true;
      } catch { /* El proceso puede estar arrancando. */ }
      if (!healthy) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(healthy, true, 'La aplicación debe responder /api/health en producción.');
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/login.html`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/vendor/jspdf/jspdf.umd.min.js`)).status, 200);
  } finally {
    child.kill();
    await new Promise(resolve => { if (child.exitCode !== null) resolve(); else { child.once('exit', resolve); setTimeout(resolve, 5000); } });
  }
}

test('el arranque crea una base vacía, conserva una existente y rechaza una incompleta', async () => {
  const sandbox = await startSandbox({ empty: true });
  const environment = { ...process.env, NODE_ENV: 'production', APP_ORIGIN: 'https://realimenta.example' };
  const prepare = () => execute(process.execPath, [script], { cwd: root, env: environment, windowsHide: true, timeout: 120000 });
  try {
    const first = await prepare();
    assert.match(first.stdout, /Base MySQL vacía/);
    const connection = await sandbox.connect();
    try {
      const [[{ total }]] = await connection.query('SELECT COUNT(*) AS total FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()');
      assert.equal(Number(total), 18);
      const [[{ catalogs }]] = await connection.query('SELECT COUNT(*) AS catalogs FROM catalogos');
      await connection.query('DROP TABLE confirmaciones_correo');
      await connection.query('ALTER TABLE usuarios DROP COLUMN correo_verificado_en');
      const second = await prepare();
      await connection.query('SELECT correo_verificado_en FROM usuarios');
      await connection.query('SELECT token_hash FROM confirmaciones_correo');
      assert.match(second.stdout, /Base MySQL existente/);
      const [[{ after }]] = await connection.query('SELECT COUNT(*) AS after FROM catalogos');
      assert.equal(Number(after), Number(catalogs));
      await smokeProduction(environment);
      await connection.query('DROP TABLE recuperacion_contrasenas');
      await assert.rejects(prepare(), error => {
        assert.match(error.stdout, /Base MySQL existente/);
        assert.match(error.stderr, /No se pudo preparar la base MySQL/);
        return true;
      });
    } finally {
      await connection.end();
    }
  } finally {
    await sandbox.stop();
  }
});
