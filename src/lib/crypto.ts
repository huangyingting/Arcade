import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

function masterKey(): Buffer {
  const secret = process.env.NEXTAUTH_SECRET || process.env.SHOWREEL_ENCRYPTION_KEY || '';
  if (!secret || secret.length < 16) {
    throw new Error('NEXTAUTH_SECRET is required to protect workspace secrets.');
  }
  return createHash('sha256').update(`showreel-master:${secret}`).digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted secret format.');
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
}

export function signPayload(payload: string, secret?: string): string {
  const key = secret ? Buffer.from(secret, 'utf8') : masterKey();
  return createHmac('sha256', key).update(payload).digest('hex');
}

export function verifySignedPayload(payload: string, signature: string, secret?: string): boolean {
  const expected = signPayload(payload, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signCookieToken(data: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  return `${encoded}.${signPayload(encoded)}`;
}

export function verifyCookieToken<T = Record<string, unknown>>(token: string | undefined): T | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!verifySignedPayload(encoded, sig)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}
