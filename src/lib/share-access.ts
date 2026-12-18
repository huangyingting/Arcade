import { cookies } from 'next/headers';
import { hashPassword, verifyPassword } from '@/lib/account-admission/passwords';
import { signCookieToken, verifyCookieToken } from '@/lib/crypto';
import { HttpError } from '@/lib/api';

export interface ShareSettings {
  passwordHash?: string;
  allowedDomains?: string[];
  expiresAt?: string;
  noindex?: boolean;
  allowEmbed?: boolean;
}

export interface DynamicVariable {
  key: string;
  defaultValue: string;
  label?: string;
}

export const SHARE_ACCESS_COOKIE = 'showreel-share-access';

export function parseShareSettings(raw: string | null | undefined): ShareSettings {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return {
      passwordHash: typeof parsed.passwordHash === 'string' ? parsed.passwordHash : undefined,
      allowedDomains: Array.isArray(parsed.allowedDomains)
        ? parsed.allowedDomains.filter((d: unknown): d is string => typeof d === 'string' && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d.trim())).map((d: string) => d.trim().toLowerCase()).slice(0, 20)
        : undefined,
      expiresAt: typeof parsed.expiresAt === 'string' && !Number.isNaN(Date.parse(parsed.expiresAt)) ? parsed.expiresAt : undefined,
      noindex: Boolean(parsed.noindex),
      allowEmbed: parsed.allowEmbed !== false,
    };
  } catch {
    return {};
  }
}

export async function sanitizeShareSettingsPatch(
  input: unknown,
  existingRaw: string | null | undefined,
): Promise<string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'Invalid share settings.');
  }
  const existing = parseShareSettings(existingRaw);
  const patch = input as Record<string, unknown>;
  const next: ShareSettings = { ...existing };

  if ('clearPassword' in patch && patch.clearPassword === true) {
    delete next.passwordHash;
  } else if (typeof patch.password === 'string' && patch.password.trim()) {
    if (patch.password.length < 4 || patch.password.length > 128) {
      throw new HttpError(400, 'Share password must be between 4 and 128 characters.');
    }
    next.passwordHash = await hashPassword(patch.password);
  }
  if ('allowedDomains' in patch) {
    if (Array.isArray(patch.allowedDomains)) {
      const cleaned = patch.allowedDomains
        .map((d) => String(d).trim().toLowerCase().replace(/^@/, ''))
        .filter(Boolean);
      for (const domain of cleaned) {
        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
          throw new HttpError(400, `Invalid domain: ${domain}`);
        }
      }
      next.allowedDomains = cleaned.slice(0, 20);
    } else if (patch.allowedDomains === null) {
      delete next.allowedDomains;
    }
  }
  if ('expiresAt' in patch) {
    if (!patch.expiresAt) {
      delete next.expiresAt;
    } else {
      const ts = Date.parse(String(patch.expiresAt));
      if (Number.isNaN(ts)) throw new HttpError(400, 'Invalid share expiration timestamp.');
      next.expiresAt = new Date(ts).toISOString();
    }
  }
  if ('noindex' in patch) next.noindex = Boolean(patch.noindex);
  if ('allowEmbed' in patch) next.allowEmbed = Boolean(patch.allowEmbed);
  return JSON.stringify(next);
}

export function publicShareSettingsSummary(raw: string | null | undefined) {
  const s = parseShareSettings(raw);
  return {
    passwordProtected: Boolean(s.passwordHash),
    allowedDomains: s.allowedDomains || [],
    expiresAt: s.expiresAt || null,
    noindex: Boolean(s.noindex),
    allowEmbed: s.allowEmbed !== false,
  };
}

export async function checkShareGate(
  assetType: 'FLOW' | 'VIDEO' | 'COLLECTION',
  shareId: string,
  settingsRaw: string | null | undefined,
): Promise<{
  allowed: boolean;
  reason?: 'expired' | 'password_required' | 'email_domain_required';
  settings: ReturnType<typeof publicShareSettingsSummary>;
}> {
  const s = parseShareSettings(settingsRaw);
  const summary = publicShareSettingsSummary(settingsRaw);
  if (s.expiresAt && new Date(s.expiresAt) <= new Date()) {
    return { allowed: false, reason: 'expired', settings: summary };
  }
  const needsPassword = Boolean(s.passwordHash);
  const needsDomain = Boolean(s.allowedDomains?.length);
  if (!needsPassword && !needsDomain) {
    return { allowed: true, settings: summary };
  }
  const jar = await cookies();
  const payload = verifyCookieToken<{ grants?: Record<string, { exp: number; email?: string }> }>(
    jar.get(SHARE_ACCESS_COOKIE)?.value,
  );
  const grant = payload?.grants?.[`${assetType}:${shareId}`];
  if (grant && grant.exp > Date.now()) {
    if (!needsDomain || (grant.email && s.allowedDomains!.includes(grant.email.split('@')[1]?.toLowerCase() || ''))) {
      return { allowed: true, settings: summary };
    }
  }
  return {
    allowed: false,
    reason: needsPassword ? 'password_required' : 'email_domain_required',
    settings: summary,
  };
}

export async function verifyShareUnlock(input: {
  assetType: 'FLOW' | 'VIDEO' | 'COLLECTION';
  shareId: string;
  settingsRaw: string | null | undefined;
  password?: string;
  email?: string;
}): Promise<{ cookieValue: string }> {
  const s = parseShareSettings(input.settingsRaw);
  if (s.expiresAt && new Date(s.expiresAt) <= new Date()) {
    throw new HttpError(410, 'This shared link has expired.');
  }
  if (s.passwordHash) {
    if (!input.password || !(await verifyPassword(input.password, s.passwordHash))) {
      throw new HttpError(403, 'Incorrect access password.');
    }
  }
  let normalizedEmail: string | undefined;
  if (s.allowedDomains?.length) {
    const email = (input.email || '').trim().toLowerCase();
    const parts = email.split('@');
    if (parts.length !== 2 || !parts[0] || !s.allowedDomains.includes(parts[1])) {
      throw new HttpError(403, `Access is limited to approved email domains (${s.allowedDomains.join(', ')}).`);
    }
    normalizedEmail = email;
  }
  const jar = await cookies();
  const existing = verifyCookieToken<{ grants?: Record<string, { exp: number; email?: string }> }>(
    jar.get(SHARE_ACCESS_COOKIE)?.value,
  );
  const grants = { ...(existing?.grants || {}) };
  // Keep cookie compact: drop expired entries and cap at 20 grants.
  const now = Date.now();
  for (const [k, v] of Object.entries(grants)) {
    if (!v || v.exp <= now) delete grants[k];
  }
  const keys = Object.keys(grants);
  if (keys.length >= 20) delete grants[keys[0]];
  grants[`${input.assetType}:${input.shareId}`] = {
    exp: now + 24 * 60 * 60 * 1000,
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
  };
  return { cookieValue: signCookieToken({ grants }) };
}

export function interpolateVariables(
  template: string,
  variables: DynamicVariable[],
  overrides: Record<string, string>,
): string {
  if (!template || !template.includes('{{')) return template;
  const defaults = new Map(variables.map((v) => [v.key.toLowerCase(), v.defaultValue]));
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]{1,40})\s*\}\}/g, (_match, rawKey: string) => {
    const lower = rawKey.toLowerCase();
    const supplied = overrides[rawKey] ?? overrides[lower];
    if (typeof supplied === 'string' && supplied.trim()) return supplied.trim().slice(0, 120);
    return defaults.get(lower) ?? '';
  });
}
