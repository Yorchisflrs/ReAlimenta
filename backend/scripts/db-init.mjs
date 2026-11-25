// Inicialización explícita de una base VACÍA. Nunca importa datos demo ni borra tablas.
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import { config } from '../src/config.js';
import { inspectSchema } from '../src/schema.js';
import { TIPOS_ORGANIZACION, TIPOS_ALIMENTO } from '../src/puno.js';

const apply = process.argv.includes('--apply');
const connection = await mysql.createConnection({
  host: config.database.host, port: config.database.port, user: config.database.user,
  password: config.database.password, database: config.database.name,
  charset: 'utf8mb4_unicode_ci', timezone: '-05:00'
});
try {
  const [[{ total }]] = await connection.query('SELECT COUNT(*) AS total FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()');
  if (!apply) console.log(`Base configurada: ${config.database.name}. Tablas existentes: ${total}. Para una base vacía: npm run db:init -- --apply`);
  else {
    if (Number(total) !== 0) throw new Error('La base contiene tablas. No se cambió su estructura. Usa db:check y db:migrate para una base existente.');
    const sql = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
    const tables = sql.match(/CREATE TABLE `[a-z_]+` \([\s\S]*?\) ENGINE=InnoDB[^;]*;/g);
    if (!tables?.length) throw new Error('No se encontró la estructura inicial.');
    // Las claves se verifican al operar; se desactivan solo en esta conexión para crear las tablas enlazadas.
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const statement of tables) await connection.query(statement); }
    finally { await connection.query('SET FOREIGN_KEY_CHECKS = 1'); }
    for (const [type, values] of [['tipo_organizacion', TIPOS_ORGANIZACION], ['tipo_alimento', TIPOS_ALIMENTO]])
      for (const [order, value] of values.entries()) await connection.execute('INSERT INTO catalogos (tipo, valor, orden) VALUES (?, ?, ?)', [type, value, order + 1]);
    const schema = await inspectSchema({ query: async (text, params = []) => ({ rows: (await connection.execute(text, params))[0] }) });
    if (!schema.ok) throw new Error('La inicialización quedó incompleta; revisa db:check antes de continuar.');
    console.log(`Estructura creada: ${schema.tablasEncontradas} tablas. No se crearon cuentas ni datos de demostración.`);
  }
} finally { await connection.end(); }
