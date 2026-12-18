import { randomBytes, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { AccountAdmissionError } from './errors';
import { hashPassword } from './passwords';
import { allowedSignupDomains, isLoopbackOrigin, isValidAccountEmail, normalizeAccountEmail } from './policy';
import { createDatabaseSession } from './session';
import { isEmailDeliveryConfigured } from '@/lib/email';
import { storageBackendMode } from '@/lib/production-engine/storage';
import { getActiveAiProvider, getActiveSpeechProvider, getActiveSttProvider } from '@/lib/production-engine/ai-provider';

let generatedAutoToken: string | null = null;
let autoTokenAnnounced = false;

function expectedSetupToken(request: Request): { required: boolean; token: string | null } {
  const configured = process.env.SHOWREEL_SETUP_TOKEN?.trim() || '';
  if (configured) return { required: true, token: configured };
  if (isLoopbackOrigin(request)) return { required: false, token: null };
  if (!generatedAutoToken) {
    generatedAutoToken = randomBytes(24).toString('base64url');
  }
  if (!autoTokenAnnounced) {
    autoTokenAnnounced = true;
    console.warn(`[Showreel Setup] Public self-host first-run setup token: ${generatedAutoToken}`);
  }
  return { required: true, token: generatedAutoToken };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export async function getSetupState(request: Request) {
  const userCount = await prisma.user.count();
  const setupRequired = userCount === 0;
  const tokenPolicy = setupRequired ? expectedSetupToken(request) : { required: false, token: null };

  return {
    setupRequired,
    tokenRequired: tokenPolicy.required,
    domainSignupEnabled: allowedSignupDomains().length > 0,
    readiness: {
      database: true,
      storage: storageBackendMode(),
      ai: Boolean(getActiveAiProvider()),
      aiProvider: getActiveAiProvider()?.provider ?? null,
      speech: Boolean(getActiveSpeechProvider()),
      speechProvider: getActiveSpeechProvider(),
      stt: Boolean(getActiveSttProvider()),
      googleOAuth: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      email: isEmailDeliveryConfigured(),
    },
  };
}

export async function completeFirstRunSetup(
  request: Request,
  input: {
    email: string;
    name: string;
    password: string;
    workspaceName?: string;
    setupToken?: string;
  },
) {
  const email = normalizeAccountEmail(input.email);
  if (!isValidAccountEmail(input.email)) {
    throw new AccountAdmissionError(400, 'invalid_email', 'Enter a valid administrator email address.');
  }
  if (!input.password || input.password.length < 12 || input.password.length > 128) {
    throw new AccountAdmissionError(400, 'invalid_password', 'Administrator password must be between 12 and 128 characters.');
  }
  const displayName = input.name.trim().slice(0, 120) || email.split('@')[0] || 'Studio Owner';
  const workspaceName = (input.workspaceName || '').trim().slice(0, 100);

  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    throw new AccountAdmissionError(410, 'setup_completed', 'Initial setup has already been completed. Sign in with an existing administrator account.');
  }

  const tokenPolicy = expectedSetupToken(request);
  if (tokenPolicy.required) {
    const supplied = (input.setupToken || '').trim();
    if (!supplied || !tokenPolicy.token || !safeEqual(supplied, tokenPolicy.token)) {
      throw new AccountAdmissionError(403, 'invalid_setup_token', 'A valid Setup Token from your server environment or startup log is required.');
    }
  }

  const passwordHash = await hashPassword(input.password);
  const now = new Date();

  const created = await prisma.$transaction(async (tx) => {
    const countInsideTx = await tx.user.count();
    if (countInsideTx > 0) {
      throw new AccountAdmissionError(410, 'setup_completed', 'Initial setup has already been completed.');
    }

    const user = await tx.user.create({
      data: {
        email,
        name: displayName,
        role: 'Admin',
        emailVerified: now,
        passwordCredential: {
          create: { passwordHash, passwordChangedAt: now },
        },
      },
    });

    let workspace: { id: string; slug: string; name: string } | null = null;
    if (workspaceName) {
      const slugBase = workspaceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'studio';
      const slug = `${slugBase}-${randomBytes(3).toString('hex')}`;
      workspace = await tx.workspace.create({
        data: {
          name: workspaceName,
          slug,
          members: { create: { userId: user.id, role: 'OWNER' } },
          teams: { create: { name: 'Personal', slug: 'me', isPersonal: true, members: { create: { userId: user.id } } } },
        },
        select: { id: true, slug: true, name: true },
      });
    }

    return { user, workspace };
  });

  // Clear one-time auto token once setup completes
  generatedAutoToken = null;
  const session = await createDatabaseSession(created.user.id, now);
  return { user: created.user, workspace: created.workspace, session };
}
