export const ACCOUNT_ADMISSION_MODES = ['invitation-only', 'domain-allowlist'] as const;
export type AccountAdmissionMode = (typeof ACCOUNT_ADMISSION_MODES)[number];

export function normalizeAccountEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidAccountEmail(email: string): boolean {
  const normalized = normalizeAccountEmail(email);
  const separator = normalized.indexOf('@');
  return (
    normalized.length <= 320 &&
    separator > 0 &&
    separator === normalized.lastIndexOf('@') &&
    separator < normalized.length - 1 &&
    !/\s/.test(normalized)
  );
}

export function allowedSignupDomains(): string[] {
  const raw = process.env.SHOWREEL_ALLOWED_SIGNUP_DOMAINS?.trim() || '';
  if (!raw) return [];
  return [...new Set(
    raw
      .split(',')
      .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
      .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)),
  )];
}

export function isEmailDomainAllowedForSignup(email: string): boolean {
  if (!isValidAccountEmail(email)) return false;
  const domains = allowedSignupDomains();
  if (!domains.length) return false;
  const domain = normalizeAccountEmail(email).split('@')[1] || '';
  return domains.includes(domain);
}

export function accountAdmissionMode(): AccountAdmissionMode {
  return allowedSignupDomains().length > 0 ? 'domain-allowlist' : 'invitation-only';
}

export function isLoopbackOrigin(request: Request): boolean {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase() || '';
  const canonical = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || request.url;
  let host = '';
  try {
    host = new URL(canonical).hostname.toLowerCase();
  } catch {
    return false;
  }
  const isLocal = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  if (forwardedHost) {
    const cleanFwd = forwardedHost.replace(/:\d+$/, '');
    if (!isLocal(cleanFwd)) return false;
  }
  return isLocal(host);
}

export function accountAdmissionPublicOrigin(requestUrl?: string): string {
  const envOrigin =
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXTAUTH_URL;
  if (envOrigin) {
    const url = new URL(envOrigin);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Configure a valid application origin.');
    return url.origin;
  }
  if (requestUrl) {
    return new URL(requestUrl).origin;
  }
  throw new Error('Set NEXTAUTH_URL before creating account links.');
}

export function accountAdmissionSecretLink(
  path: string,
  token: string,
  requestUrl?: string
): string {
  const origin = accountAdmissionPublicOrigin(requestUrl);
  return new URL(`${path}/${encodeURIComponent(token)}`, origin).toString();
}
