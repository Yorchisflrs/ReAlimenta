import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { db, pool } from './db.js';
import { config } from './config.js';
import { inspectSchema } from './schema.js';
import { authRouter, loadSession, checkOrigin, csrf, requireAuth, requireRole } from './auth.js';
import { createGoogleRouter } from './google-auth.js';
import { businessRouter, getStats } from './business.js';
import { errorHandler } from './errors.js';
import { publicInfoRouter } from './public-info.js';
import { custodyRouter } from './custody.js';
import { photoRouter,mediaRouter,localMediaRouter } from './photos.js';
import { recoveryRouter } from './recovery.js';
import { emailConfirmationRouter } from './email-confirmation.js';
import { browserScript } from './puno.js';
import { notificationRouter } from './notifications.js';
import { adminRouter } from './admin.js';
import { verificationRouter, documentMediaRouter } from './verification.js';
import { ensureCatalogs, activeValues } from './catalogs.js';
import { requestContext, logFailure } from './logging.js';

const root = config.root;
export { pool };
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext);
  // Railway termina HTTPS y reenvía la petición a Express a través de su proxy.
  if (config.production) app.set('trust proxy', 1);
  app.use(helmet({
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdnjs.cloudflare.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null
      }
    },
    strictTransportSecurity: process.env.NODE_ENV === 'production' ? undefined : false
  }));
  // El registro lleva la foto del local en base64 (hasta 5 MB de imagen); el resto de la API, solo datos.
  const smallJson = express.json({ limit: '64kb' }), photoJson = express.json({ limit: '8mb' });
  app.use((req, res, next) => (['/api/auth/register', '/api/perfil'].includes(req.path) ? photoJson : smallJson)(req, res, next));
  app.use((req, res, next) => { if (!req.body) req.body = {}; next(); });
  // Las listas que configura el administrador (tipos de beneficiaria y de alimento) se leen una vez y quedan en memoria.
  app.use(async (req, res, next) => { await ensureCatalogs(); next(); });
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api', checkOrigin);
  app.get('/api/health', async (req, res) => {
    try {
      const row = (await db.query('SELECT DATABASE() AS base_de_datos, NOW() AS server_time')).rows[0];
      res.json({ data: { status: 'ok', mysql: true, ...(config.production ? {} : { database: row.base_de_datos }), server_time: row.server_time, timezone: 'America/Lima' } });
    } catch (error) {
      logFailure('database_health_failed', error, { request: req, status: 503 });
      res.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'No se pudo conectar con la base de datos MySQL.' } });
    }
  });
  // Prueba de conexión solo para desarrollo: no revela contraseña, usuario ni versión del servidor.
  if (!config.production) app.get('/api/dev/conexion', async (req, res) => {
    try {
      const schema = await inspectSchema(db);
      res.status(schema.ok ? 200 : 500).json({ data: {
        message: schema.ok ? 'Conexión a MySQL establecida correctamente' : 'Conexión a MySQL establecida, pero faltan tablas o columnas esperadas.',
        base_de_datos: config.database.name, tablas_esperadas: schema.tablasEsperadas, tablas_encontradas: schema.tablasEncontradas,
        tablas_faltantes: schema.tablasFaltantes, columnas_faltantes: schema.columnasFaltantes
      } });
    } catch (error) {
      logFailure('database_check_failed', error, { request: req, status: 503 });
      res.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'No se pudo establecer la conexión con MySQL. Revise que MySQL esté iniciado en XAMPP y la configuración de .env.' } });
    }
  });
  app.get('/api/public/stats', async (req, res) => res.json({ data: await getStats() }));
  // Funcionalidades retiradas: no se consulta ningún proveedor ni se acepta cálculo de rutas.
  app.all(['/api/geocode', '/api/rutas{/*rest}', '/api/destinos{/*rest}', '/api/donaciones/:id/evaluacion-ruta', '/api/seguimiento/:id/evaluacion-ruta'], (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Este servicio no está disponible.' } }));
  app.use('/api', loadSession, csrf);
  app.use('/api/auth', authRouter);
  app.use('/api/auth/google', createGoogleRouter());
  app.use('/api/auth', recoveryRouter, emailConfirmationRouter);
  app.use('/api', publicInfoRouter);
  app.use('/api', notificationRouter);
  app.use('/api', adminRouter);
  app.use('/api', verificationRouter);
  app.use('/api', photoRouter);
  app.use('/api', custodyRouter);
  app.use('/api', businessRouter);
  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No existe este recurso de la API.' } }));
  app.use('/media/donaciones',loadSession,mediaRouter);
  app.use('/media/locales',loadSession,localMediaRouter);
  app.use('/media/verificaciones', loadSession, documentMediaRouter);

  const pages = { donante: 'donante.html', organizacion: 'organizacion.html', administrador: 'administrador.html' };
  for (const [role, name] of Object.entries(pages)) {
    app.get(`/${name}`, loadSession, (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!req.user) return res.redirect('/login.html');
      if (req.user.rol !== role) return res.status(403).type('html').send('<!doctype html><html lang="es"><meta charset="utf-8"><title>Acceso restringido</title><h1>Acceso restringido</h1><p>Su rol no puede consultar este panel.</p><a href="/">Volver al inicio</a></html>');
      res.sendFile(path.join(config.pagesDir, name));
    });
  }
  app.get('/', (req, res) => res.sendFile(path.join(root, 'index.html')));
  app.get('/index.html', (req, res) => res.sendFile(path.join(root, 'index.html')));
  for (const name of ['login.html', 'registro.html', 'recuperar.html', 'confirmar-correo.html', 'ayuda.html', 'contacto.html', 'terminos.html']) app.get(`/${name}`, (req, res) => res.sendFile(path.join(config.pagesDir, name)));
  // Catálogo de provincias/distritos y patrones de validación, generado por el backend.
  app.get('/js/puno.js', (req, res) => res.set('Cache-Control', 'no-cache').type('application/javascript').send(browserScript({ TIPOS_ORGANIZACION: activeValues('tipo_organizacion'), TIPOS_ALIMENTO: activeValues('tipo_alimento') })));
  for (const directory of ['assets', 'css', 'js']) app.use(`/${directory}`, express.static(path.join(config.frontendDir, directory), { dotfiles: 'deny', index: false }));
  app.use('/vendor/leaflet', express.static(path.join(root, 'node_modules/leaflet/dist'), { dotfiles: 'deny', index: false }));
  // Generación del comprobante PDF en el navegador (la CSP solo admite scripts propios).
  app.get('/vendor/jspdf/jspdf.umd.min.js', (req, res) => res.sendFile(path.join(root, 'node_modules/jspdf/dist/jspdf.umd.min.js')));
  app.use((req, res) => {
    res.status(404);
    if (['GET', 'HEAD'].includes(req.method) && (req.get('accept') || '').includes('text/html'))
      return res.sendFile(path.join(config.pagesDir, '404.html'));
    return res.type('text').send('No se encontró esta página.');
  });
  app.use(errorHandler);
  return app;
}
