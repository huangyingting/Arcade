import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  registerWithAllowedDomain,
  registerWithInvitation,
  setDatabaseSessionCookie,
} from '@/lib/account-admission';
import { api, body, passwordInput, text, throttle } from '@/lib/api';

export const POST = api(async (request) => {
  const input = await body(request);
  const rawToken = typeof input.token === 'string' ? input.token.trim() : '';
  const email = text(input.email, 'Email', 254);

  if (rawToken) {
    const token = text(rawToken, 'Invitation token', 256);
    await throttle(`register:${createHash('sha256').update(token).digest('hex')}`, 8);
    const result = await registerWithInvitation({
      token,
      email,
      password: passwordInput(input.password),
      name: text(input.name, 'Name', 120),
    });
    const redirectUrl = result.joinedWorkspace
      ? `/workspaces/${result.joinedWorkspace.slug}`
      : '/workspaces/create';
    const response = NextResponse.json(
      { ok: true, redirectUrl, joinedWorkspace: result.joinedWorkspace },
      { status: 201 },
    );
    setDatabaseSessionCookie(response, result.session);
    return response;
  }

  await throttle(`register-domain:${createHash('sha256').update(email.toLowerCase()).digest('hex')}`, 8);
  const result = await registerWithAllowedDomain({
    email,
    password: passwordInput(input.password),
    name: text(input.name, 'Name', 120),
  });
  const response = NextResponse.json({ ok: true, redirectUrl: '/workspaces/create' }, { status: 201 });
  setDatabaseSessionCookie(response, result.session);
  return response;
});
