import { mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import mysql from 'mysql2/promise';

// Instancia MariaDB temporal y aislada: XAMPP en Windows o utilidades MariaDB en Linux,
// siempre con carpeta temporal y puerto libre.
// Nunca se conecta al servidor MySQL principal (3306) ni a la base "realimenta" del usuario.
const execute = promisify(execFile);
const windows = process.platform === 'win32';
const binDir = process.env.MYSQL_BIN_DIR || (windows ? 'C:/xampp/mysql/bin' : '');
const commands = { mysql_install_db: 'mariadb-install-db', mysqld: 'mariadbd', mysqladmin: 'mariadb-admin' };
const exe = name => binDir ? path.join(binDir, windows ? `${name}.exe` : name) : commands[name];
const structure = fileURLToPath(new URL('../fixtures/estructura_realimenta.sql', import.meta.url));
export const SANDBOX_DATABASE = 'realimenta_prueba';

async function freePort() {
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function removeTemporary(target, sandboxDirectory) {
  const parent = path.resolve(os.tmpdir());
  const directory = path.resolve(sandboxDirectory);
  const resolved = path.resolve(target);
  if (path.dirname(directory) !== parent || !path.basename(directory).startsWith('realimenta-mysql-') ||
      (resolved !== directory && resolved !== path.join(directory, 'data'))) throw new Error('Se rechazó una limpieza fuera de la instancia temporal.');
  await rm(resolved, { recursive: true, force: true });
}
// mysql_install_db.exe falla si varias suites inicializan instancias a la vez: se serializa entre procesos.
async function exclusive(task) {
  const lock = path.join(os.tmpdir(), 'realimenta-mysql-sandbox.lock');
  let handle;
  for (let attempt = 0; !handle; attempt++) {
    try { handle = await open(lock, 'wx'); }
    catch (error) {
      if (error.code !== 'EEXIST' || attempt > 1200) throw error;
      const info = await stat(lock).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 120000) await rm(lock, { force: true });
      await sleep(100);
    }
  }
  try { return await task(); } finally { await handle.close(); await rm(lock, { force: true }); }
}
async function install(datadir, port) {
  for (let attempt = 1; ; attempt++) {
    const args = windows ? [`--datadir=${datadir}`, `--port=${port}`, '--silent']
      : ['--no-defaults', `--datadir=${datadir}`, '--auth-root-authentication-method=normal', '--skip-test-db'];
    try { return await execute(exe('mysql_install_db'), args, { windowsHide: true, timeout: 120000 }); }
    catch (error) {
      await removeTemporary(datadir, path.dirname(datadir));
      if (attempt >= 3) throw error;
      await sleep(500 * attempt);
    }
  }
}

export async function startSandbox({ empty = false } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'realimenta-mysql-'));
  const datadir = path.join(dir, 'data');
  let child, admin;
  try {
    const port = await exclusive(async () => {
      const free = await freePort();
      await install(datadir, free);
      const args = windows ? [`--defaults-file=${path.join(datadir, 'my.ini')}`]
        : ['--no-defaults', `--datadir=${datadir}`, `--port=${free}`, `--socket=${path.join(dir, 'server.sock')}`, `--pid-file=${path.join(dir, 'server.pid')}`, `--log-error=${path.join(dir, 'server.log')}`];
      child = spawn(exe('mysqld'), [...args, '--bind-address=127.0.0.1', '--skip-name-resolve', '--console'], { stdio: 'ignore', windowsHide: true });
      let startupError;
      child.once('error', error => { startupError = error; });
      for (let attempt = 0; attempt < 80 && !admin; attempt++) {
        if (startupError) throw startupError;
        if (child.exitCode !== null) break;
        try { admin = await mysql.createConnection({ host: '127.0.0.1', port: free, user: 'root', password: '', multipleStatements: true }); }
        catch { await sleep(250); }
      }
      if (!admin) throw new Error('No se pudo iniciar la instancia MariaDB temporal de pruebas.');
      return free;
    });
    return await prepare(dir, datadir, port, child, admin, empty);
  } catch (error) {
    await admin?.end().catch(() => {});
    child?.kill();
    await sleep(500);
    await removeTemporary(dir, dir).catch(() => {});
    throw error;
  }
}

async function prepare(dir, datadir, port, child, admin, empty) {
  // Comprobación defensiva: la conexión debe apuntar a la carpeta temporal recién creada.
  const [[{ datadir: actual }]] = await admin.query('SELECT @@datadir AS datadir');
  if (path.resolve(actual).toLowerCase() !== path.resolve(datadir).toLowerCase()) { await admin.end(); child.kill(); throw new Error('La instancia de prueba no es la carpeta temporal esperada.'); }
  await admin.query(`CREATE DATABASE ${SANDBOX_DATABASE} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.query(`USE ${SANDBOX_DATABASE}`);
  if (!empty) await admin.query(await readFile(structure, 'utf8'));
  await admin.end();
  const uploads = path.join(dir, 'uploads');
  Object.assign(process.env, {
    DB_HOST: '127.0.0.1', DB_PORT: String(port), DB_NAME: SANDBOX_DATABASE, DB_USER: 'root', DB_PASSWORD: '',
    SESSION_SECRET: randomBytes(32).toString('hex'), UPLOADS_DIR: uploads
  });
  return {
    port, dir, uploads,
    connect: () => mysql.createConnection({ host: '127.0.0.1', port, user: 'root', password: '', database: SANDBOX_DATABASE, timezone: '-05:00', decimalNumbers: true }),
    async stop() {
      try { await execute(exe('mysqladmin'), ['--no-defaults', '-h127.0.0.1', `-P${port}`, '-uroot', 'shutdown'], { windowsHide: true }); } catch { child.kill(); }
      await new Promise(resolve => { if (child.exitCode !== null) resolve(); else { child.once('exit', resolve); setTimeout(resolve, 10000); } });
      for (let attempt = 0; attempt < 10; attempt++) {
        try { await removeTemporary(dir, dir); return; }
        catch { await new Promise(resolve => setTimeout(resolve, 300)); }
      }
    }
  };
}
