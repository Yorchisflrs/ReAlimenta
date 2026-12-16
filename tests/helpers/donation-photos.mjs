import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import sharp from 'sharp';
import { SANDBOX_DATABASE } from './mysql-sandbox.mjs';

// Los casos que empiezan con una donación ya fotografiada preparan los archivos en su base aislada.
// photos.test.mjs y los recorridos de publicar comprueban la carga HTTP.
export async function arrangePhotos(donationId) {
  if (process.env.DB_NAME !== SANDBOX_DATABASE || process.env.DB_HOST !== '127.0.0.1' || !process.env.UPLOADS_DIR)
    throw new Error('Las fotos de prueba requieren una instancia MariaDB temporal.');
  const dir = process.env.UPLOADS_DIR;
  await mkdir(dir, { recursive: true });
  const photo = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#0b7156' } }).webp().toBuffer();
  const db = await mysql.createConnection({ host: '127.0.0.1', user: 'root', port: Number(process.env.DB_PORT), database: SANDBOX_DATABASE });
  try {
    for (const angle of ['frente', 'costado', 'cerca']) {
      const name = 'donacion_' + donationId + '_' + randomBytes(8).toString('hex') + '.webp';
      const file = path.join(dir, name);
      await writeFile(file, photo, { flag: 'wx' });
      await db.execute(`INSERT INTO donacion_fotos (id_donacion, nombre_original, nombre_archivo, ruta_archivo, tipo_mime, tamano_bytes, es_principal)
        VALUES (?, ?, ?, ?, 'image/webp', ?, ?)`, [donationId, angle + '.webp', name, path.relative(process.cwd(), file).split(path.sep).join('/'), photo.length, angle === 'frente']);
    }
  } finally {
    await db.end();
  }
}
