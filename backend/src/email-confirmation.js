import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { audit, db, transaction } from './db.js';
import { config } from './config.js';
import { requireAuth } from './auth.js';
import { fail } from './errors.js';
import { mailTransport } from './mail.js';

const tokenHash = token => createHash('sha256').update(token).digest('hex');
const INVALID = 'El enlace venció o ya se usó. Inicia sesión para pedir uno nuevo.';

export async function sendEmailConfirmation(userId) {
  const send = mailTransport();
  if (!send) return 'no_configurado';
  const token = randomBytes(32).toString('hex');
  const hash = tokenHash(token);
  const recipient = await transaction(async client => {
    const user = (await client.query('SELECT id_usuario, correo, correo_verificado_en, estado FROM usuarios WHERE id_usuario = ? FOR UPDATE', [userId])).rows[0];
    if (!user || user.estado === 'suspendido') return { status: 'no_disponible' };
    if (user.correo_verificado_en) return { status: 'confirmado' };
    const existing = (await client.query('SELECT creado > DATE_SUB(NOW(), INTERVAL 1 MINUTE) AS reciente FROM confirmaciones_correo WHERE id_usuario = ?', [userId])).rows[0];
    if (existing?.reciente) return { status: 'espera' };
    await client.query(`INSERT INTO confirmaciones_correo (id_usuario, correo, token_hash, vence)
      VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 24 HOUR))
      ON DUPLICATE KEY UPDATE correo = VALUES(correo), token_hash = VALUES(token_hash), vence = VALUES(vence), creado = CURRENT_TIMESTAMP`, [userId, user.correo, hash]);
    return { email: user.correo };
  });
  if (!recipient.email) return recipient.status;

  const link = new URL('/confirmar-correo.html', config.origin);
  link.hash = token;
  try {
    await send({
      to: recipient.email,
      subject: 'Confirma tu correo de REAlimenta',
      text: `Abre este enlace de REAlimenta y pulsa Confirmar correo:\n\n${link.href}\n\nEl enlace vence en 24 horas y se puede usar una sola vez. Si no creaste esta cuenta, ignora el mensaje.`
    });
    return 'enviado';
  } catch {
    await db.query('DELETE FROM confirmaciones_correo WHERE id_usuario = ? AND token_hash = ?', [userId, hash]);
    console.error('El proveedor no aceptó un correo de confirmación.');
    return 'fallo_envio';
  }
}

export const emailConfirmationRouter = Router();
emailConfirmationRouter.post('/correo/reenviar', requireAuth, async (req, res) => {
  if (req.user.es_demostracion || req.user.rol === 'administrador') fail(403, 'EMAIL_UNAVAILABLE', 'Esta cuenta no necesita confirmar su correo desde aquí.');
  const status = await sendEmailConfirmation(req.user.id_usuario);
  res.json({ data: { estado: status } });
});
emailConfirmationRouter.post('/correo/confirmar', async (req, res) => {
  const token = req.body.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) fail(400, 'EMAIL_TOKEN_INVALID', INVALID);
  const hash = tokenHash(token);
  await transaction(async client => {
    const candidate = (await client.query('SELECT id_usuario FROM confirmaciones_correo WHERE token_hash = ?', [hash])).rows[0];
    if (!candidate) fail(400, 'EMAIL_TOKEN_INVALID', INVALID);
    // Mismo orden de bloqueos que el reenvío y el cambio de correo.
    const user = (await client.query('SELECT correo, estado FROM usuarios WHERE id_usuario = ? FOR UPDATE', [candidate.id_usuario])).rows[0];
    const tokenRow = (await client.query('SELECT correo FROM confirmaciones_correo WHERE id_usuario = ? AND token_hash = ? AND vence > NOW() FOR UPDATE', [candidate.id_usuario, hash])).rows[0];
    if (!user || user.estado === 'suspendido' || !tokenRow || tokenRow.correo !== user.correo) fail(400, 'EMAIL_TOKEN_INVALID', INVALID);
    await client.query('UPDATE usuarios SET correo_verificado_en = NOW() WHERE id_usuario = ?', [candidate.id_usuario]);
    await client.query('DELETE FROM confirmaciones_correo WHERE id_usuario = ?', [candidate.id_usuario]);
    await audit(client, candidate.id_usuario, 'usuarios', candidate.id_usuario, 'confirmar_correo');
  });
  res.json({ data: { message: 'Tu correo quedó confirmado. Administración aún debe verificar tu cuenta para habilitar las donaciones.' } });
});
