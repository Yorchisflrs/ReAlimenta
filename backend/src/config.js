import { config as loadEnvironment } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
loadEnvironment({ path: path.join(root, '.env'), quiet: true });
const port = Number(process.env.PORT || 3000);
const production = process.env.NODE_ENV === 'production';
const origin = process.env.APP_ORIGIN || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null);
if (production && !origin) throw new Error('Configure APP_ORIGIN con el dominio HTTPS de la aplicación.');

// Las credenciales viven solo en .env (excluido de Git y bloqueado para Apache mediante .htaccess).
export const config = {
  root,
  frontendDir: path.join(root, 'frontend'),
  pagesDir: path.join(root, 'frontend', 'pages'),
  port,
  host: process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
  origin: origin ? new URL(origin).origin : `http://127.0.0.1:${port}`,
  production,
  sessionHours: Math.min(24 * 7, Math.max(1, Number(process.env.SESSION_HOURS) || 8)),
  sessionSecret: process.env.SESSION_SECRET || '',
  google: {
    clientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    adminEmails: [...new Set((process.env.GOOGLE_ADMIN_EMAILS || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))]
  },
  database: {
    host: process.env.DB_HOST || process.env.MYSQLHOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
    name: process.env.DB_NAME || process.env.MYSQLDATABASE || 'realimenta',
    user: process.env.DB_USER || process.env.MYSQLUSER || 'root',
    password: process.env.DB_PASSWORD ?? process.env.MYSQLPASSWORD ?? '',
    connectionLimit: Math.min(50, Math.max(2, Number(process.env.DB_POOL_SIZE) || 10))
  },
  uploadsDir: path.resolve(root, process.env.UPLOADS_DIR || 'uploads/donaciones'),
  // Dominio reservado (RFC 2606) de las cuentas de demostración; reemplaza la marca es_demostracion.
  demoEmailDomain: String(process.env.DEMO_EMAIL_DOMAIN || 'realimenta.test').toLowerCase()
};
