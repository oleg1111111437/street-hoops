import { RESET_LIFETIME_MS } from './accounts/security-policy.mjs';

/**
 * No provider is contacted until the configured adapter is called. No recipient,
 * reset token, credential or provider response is written to application logs.
 * @param {ReturnType<import('./config.mjs').readServerConfig>} config
 * @param {{fetchImpl?: typeof fetch}} [options]
 * @returns {null | ((request: {email: string, token: string}) => Promise<void>)}
 */
export function createRecoveryMailer(config, { fetchImpl = fetch } = {}) {
  const { apiKey, from } = config.recovery;
  if (!apiKey && !from) return null;
  if (!apiKey || !from || !config.publicOrigin || /[\r\n]/.test(from) || from.length > 320) {
    throw Error('Password recovery requires RESEND_API_KEY, MAIL_FROM and PUBLIC_ORIGIN.');
  }
  let origin;
  try {
    origin = new URL(config.publicOrigin);
  } catch {
    throw Error('Invalid PUBLIC_ORIGIN for password recovery.');
  }
  const loopback =
    !config.production && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (
    (origin.protocol !== 'https:' && !(loopback && origin.protocol === 'http:')) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  ) {
    throw Error('Password recovery requires a trusted HTTPS origin.');
  }
  const canonicalOrigin = origin.origin;
  return async ({ email, token }) => {
    if (
      !/^[A-Za-z0-9_-]{32,128}$/.test(token) ||
      !email ||
      email.length > 254 ||
      /[\r\n]/.test(email)
    ) {
      throw Error('Invalid password recovery request.');
    }
    const link = `${canonicalOrigin}/#reset=${encodeURIComponent(token)}`;
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Restablece tu contraseña de Street Hoops',
        text: `Has solicitado restablecer tu contraseña de Street Hoops.\n\nAbre este enlace para elegir una contraseña nueva:\n${link}\n\nEl enlace es de un solo uso y caduca en ${RESET_LIFETIME_MS / 60000} minutos. Si no lo has solicitado, ignora este mensaje.`,
      }),
    });
    if (!response.ok) throw Error('Password recovery delivery is temporarily unavailable.');
    const receipt = await response.json();
    if (!receipt || typeof receipt.id !== 'string' || !receipt.id) {
      throw Error('Password recovery delivery was not accepted.');
    }
  };
}
