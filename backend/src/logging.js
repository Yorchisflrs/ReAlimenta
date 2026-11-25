import { randomUUID } from 'node:crypto';

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const identifier = (value, fallback) => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(value) ? value : fallback;

// El identificador se genera aquí: no se confía en cabeceras enviadas por el cliente.
export function requestContext(req, res, next) {
  req.requestId = randomUUID();
  res.set('X-Request-ID', req.requestId);
  next();
}

// Lista cerrada de campos. No registrar SQL, mensajes del controlador, rutas con IDs,
// direcciones, documentos, cuerpos, cookies, contraseñas ni códigos de recuperación.
export function logFailure(event, error, { request, status } = {}) {
  const record = {
    timestamp: new Date().toISOString(),
    level: 'error',
    event: identifier(event, 'application_error'),
    code: identifier(error?.code, 'UNEXPECTED_ERROR')
  };
  if (UUID.test(request?.requestId || '')) record.request_id = request.requestId;
  if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(request?.method || '')) record.method = request.method;
  if (Number.isInteger(status) && status >= 400 && status <= 599) record.status = status;
  console.error(JSON.stringify(record));
}
