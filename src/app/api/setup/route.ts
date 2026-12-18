import { NextResponse } from 'next/server';
import { completeFirstRunSetup, getSetupState, setDatabaseSessionCookie } from '@/lib/account-admission';
import { api, body, passwordInput, text, throttle } from '@/lib/api';

export const GET = api(async (request) => {
  const state = await getSetupState(request);
  return NextResponse.json(state);
});

export const POST = api(async (request) => {
  await throttle('setup:first-run', 10, 900);
  const input = await body(request);
  const result = await completeFirstRunSetup(request, {
    email: text(input.email, 'Administrator email', 254),
    name: text(input.name, 'Administrator name', 120),
    password: passwordInput(input.password),
    workspaceName: text(input.workspaceName, 'Workspace name', 100, false),
    setupToken: typeof input.setupToken === 'string' ? input.setupToken : undefined,
  });
  const redirectUrl = result.workspace ? `/workspaces/${result.workspace.slug}` : '/workspaces/create';
  const response = NextResponse.json(
    {
      ok: true,
      user: { id: result.user.id, email: result.user.email, name: result.user.name, role: result.user.role },
      workspace: result.workspace,
      redirectUrl,
    },
    { status: 201 },
  );
  setDatabaseSessionCookie(response, result.session);
  return response;
});
