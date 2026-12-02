import { config } from './config.js';

// La lista se configura únicamente en el servidor; nunca se recibe desde un formulario.
export const isGoogleAdminEmail = email => config.google.adminEmails.includes(String(email || '').trim().toLowerCase());
