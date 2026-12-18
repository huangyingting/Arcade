import { HttpError } from '@/lib/api';

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    (process.env.EMAIL_DELIVERY_URL && process.env.EMAIL_DELIVERY_TOKEN) ||
    (process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
  );
}

export function requireEmailDelivery() {
  if (process.env.EMAIL_DELIVERY_URL && process.env.EMAIL_DELIVERY_TOKEN) {
    const url = new URL(process.env.EMAIL_DELIVERY_URL);
    if (url.protocol !== 'https:') throw new HttpError(503, 'Email delivery requires an HTTPS endpoint.');
    return { provider: 'webhook' as const, url, token: process.env.EMAIL_DELIVERY_TOKEN };
  }
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    return {
      provider: 'resend' as const,
      url: new URL('https://api.resend.com/emails'),
      token: process.env.RESEND_API_KEY,
      from: process.env.EMAIL_FROM,
    };
  }
  throw new HttpError(503, 'Email delivery is not configured. Contact your administrator for account recovery.');
}

export async function sendEmail(message: { to: string; subject: string; text: string; html?: string }) {
  const cfg = requireEmailDelivery();
  const payload = cfg.provider === 'resend'
    ? { from: cfg.from, to: [message.to], subject: message.subject, text: message.text, ...(message.html ? { html: message.html } : {}) }
    : message;
  const response = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}` },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  if (!response.ok) throw new HttpError(503, 'Email could not be delivered. Please try again later.');
}

export async function trySendEmail(message: { to: string; subject: string; text: string; html?: string }): Promise<boolean> {
  if (!isEmailDeliveryConfigured()) return false;
  try {
    await sendEmail(message);
    return true;
  } catch {
    return false;
  }
}
