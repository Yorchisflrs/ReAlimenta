import nodemailer from 'nodemailer';
import { config } from './config.js';

export function mailTransport(env = process.env) {
  const apiKey = env.RESEND_API_KEY?.trim();
  const apiFrom = env.RESEND_FROM?.trim();
  if (apiKey && apiFrom && !/[\r\n]/.test(apiFrom)) {
    return async message => {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: apiFrom, ...message }),
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error('El proveedor de correo rechazó el envío.');
      await response.arrayBuffer();
    };
  }

  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();
  const port = Number(env.SMTP_PORT || 587);
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535 || /[\r\n]/.test(from)) return null;
  const user = env.SMTP_USER || '';
  const pass = env.SMTP_PASSWORD || '';
  if (Boolean(user) !== Boolean(pass)) return null;
  const secure = env.SMTP_SECURE === 'true' || (env.SMTP_SECURE !== 'false' && port === 465);
  const requireTLS = !secure && (config.production || env.SMTP_REQUIRE_TLS !== 'false');
  if (!secure && !requireTLS && !['127.0.0.1', 'localhost', '::1'].includes(host)) return null;
  const smtp = nodemailer.createTransport({
    host, port, secure, requireTLS, ...(user ? { auth: { user, pass } } : {}),
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000
  });
  return message => smtp.sendMail({ from, ...message });
}
