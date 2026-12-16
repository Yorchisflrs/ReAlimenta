// Inicializa una base vacía o aplica las migraciones aditivas de esta versión.
// Se ejecuta al arrancar el contenedor porque Railway puede omitir railway.json
// en servicios nuevos y el volumen todavía no existe durante el build.
import mysql from 'mysql2/promise';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { prepareReleaseSchema } from './release-schema.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const retryable = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND', 'PROTOCOL_CONNECTION_LOST']);

async function connect() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await mysql.createConnection({
        host: config.database.host,
        port: config.database.port,
        user: config.database.user,
        password: config.database.password,
        database: config.database.name,
        connectTimeout: 5000
      });
    } catch (error) {
      if (!retryable.has(error.code) || attempt >= 12) throw error;
      console.warn(`MySQL aún no responde; nuevo intento ${attempt}/12 en 5 segundos.`);
      await sleep(5000);
    }
  }
}

function run(script, args = []) {
  const file = fileURLToPath(new URL(script, import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { stdio: 'inherit', env: process.env, windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`${script} terminó con ${signal || `código ${code}`}.`)));
  });
}

let connection;
try {
  connection = await connect();
  // Impide que dos instancias inicialicen la misma base a la vez.
  const [[{ acquired }]] = await connection.query("SELECT GET_LOCK('realimenta_schema_bootstrap', 60) AS acquired");
  if (Number(acquired) !== 1) throw new Error('No se obtuvo el bloqueo de inicialización de MySQL.');
  try {
    const [[{ total }]] = await connection.query('SELECT COUNT(*) AS total FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()');
    if (Number(total) === 0) {
      console.log('Base MySQL vacía: se crea únicamente la estructura y los catálogos iniciales.');
      await run('./db-init.mjs', ['--apply']);
    } else {
      console.log(`Base MySQL existente (${total} tablas): se comprueba y se agregan las columnas o tablas nuevas si faltan.`);
    }
    await prepareReleaseSchema(async (sql, params) => (await connection.query(sql, params))[0]);
    await run('./db-check.mjs');
  } finally {
    await connection.query("SELECT RELEASE_LOCK('realimenta_schema_bootstrap')").catch(() => {});
  }
} catch (error) {
  console.error(`No se pudo preparar la base MySQL [${error.code || 'ERROR'}]: ${error.message}`);
  process.exitCode = 1;
} finally {
  await connection?.end().catch(() => {});
}
