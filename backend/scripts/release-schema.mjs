import { readFile } from 'node:fs/promises';

export async function prepareReleaseSchema(query) {
  async function addColumn(table, column, definition) {
    const rows = await query(`SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    if (rows.length) return;
    await query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    console.log(`Agregada ${table}.${column}`);
  }

  await addColumn('usuarios', 'correo_verificado_en', 'datetime DEFAULT NULL');
  await addColumn('verificaciones', 'tipo_otro', 'varchar(150) DEFAULT NULL');
  await addColumn('verificaciones', 'documentos_tipos', 'text DEFAULT NULL');
  await addColumn('verificaciones', 'documentos_reutilizados', 'text DEFAULT NULL');
  await query(await readFile(new URL('../db/actualizar_confirmacion_correo.sql', import.meta.url), 'utf8'));
}
