import { Router } from 'express';
import { db, transaction, audit } from './db.js';
import { requireAuth } from './auth.js';
import { notify } from './notifications.js';
import { text } from './validation.js';
import { fail } from './errors.js';
import { TERMS } from './terms.js';

export const publicInfoRouter = Router();
publicInfoRouter.get('/public/terminos', (req, res) => res.json({ data: TERMS }));
const contactLimits = new Map();
publicInfoRouter.post('/contacto', requireAuth, async (req, res) => {
  const subject = text(req.body.asunto, 'asunto', 5, 160);
  const message = text(req.body.mensaje, 'mensaje', 10, 2500);
  const now = Date.now();
  let entry = contactLimits.get(req.user.id_usuario);
  if (!entry || entry.until < now) entry = { count: 0, until: now + 3600000 };
  if (entry.count >= 5) fail(429, 'CONTACT_LIMIT', 'Ya enviaste cinco consultas. Espera una hora para enviar otra.');
  const result = await transaction(async client => {
    const admins = (await client.query("SELECT id_usuario FROM usuarios WHERE rol = 'administrador' AND estado = 'activo'")).rows.map(row => row.id_usuario);
    if (!admins.length) fail(503, 'CONTACT_UNAVAILABLE', 'Administración no está disponible. Inténtalo más tarde.');
    await notify(client, admins, { titulo: `Consulta: ${subject}`, mensaje: `${req.user.nombre} (${req.user.correo}):\n${message}`, tipo: 'consulta_contacto' });
    await audit(client, req.user.id_usuario, 'usuarios', req.user.id_usuario, 'enviar_consulta', { asunto: subject, destinatarios: admins.length });
    return { message: 'Tu consulta se envió a administración. Podrán contactarte mediante el correo registrado en tu cuenta.' };
  });
  entry.count++; contactLimits.set(req.user.id_usuario, entry);
  if (contactLimits.size > 10000) for (const [id, item] of contactLimits) if (item.until <= now) contactLimits.delete(id);
  res.status(201).json({ data: result });
});
