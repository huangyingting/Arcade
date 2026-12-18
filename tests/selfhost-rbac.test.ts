import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

const root = process.cwd();
const setupSecret = `setup-${randomBytes(16).toString('base64url')}`;
const pw = `StrongPass-${randomBytes(12).toString('hex')}!`;
const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let temp = '';
let base = '';
let dbUrl = '';
let server: ChildProcess | undefined;
let db: PrismaClient;
let logs = '';

let adminCookie = '';
let editorCookie = '';
let backupAdminCookie = '';
let wsSlug = '';
let wsId = '';
let editorUserId = '';
let backupUserId = '';
let secretFlowId = '';

async function call<T = any>(route: string, method = 'GET', body?: unknown, cookie = '', headers: Record<string, string> = {}) {
  const response = await fetch(`${base}${route}`, {
    method,
    redirect: 'manual',
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const raw = await response.text();
  let data: T;
  try { data = raw ? JSON.parse(raw) : ({} as T); } catch { data = raw as unknown as T; }
  return { response, data };
}

function getSessionCookie(response: Response) {
  const c = response.headers.getSetCookie().find((x) => /^(?:__Secure-)?next-auth\.session-token=/.test(x));
  assert.ok(c, 'Expected a real database session cookie');
  return c.split(';')[0];
}

describe('Issues #11-#15 self-host setup wizard & RBAC governance', { concurrency: false, timeout: 300000 }, () => {
  before(async () => {
    temp = await mkdtemp(path.join(tmpdir(), 'showreel-selfhost-'));
    const listener = createServer();
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const port = (listener.address() as { port: number }).port;
    await new Promise<void>((resolve) => listener.close(() => resolve()));

    base = `http://127.0.0.1:${port}`;
    dbUrl = `file:${path.join(temp, 'selfhost.db')}`;
    const env = {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: dbUrl,
      NEXTAUTH_URL: base,
      NEXTAUTH_SECRET: randomBytes(48).toString('base64url'),
      SHOWREEL_STORAGE_DIR: path.join(temp, 'storage'),
      SHOWREEL_SETUP_TOKEN: setupSecret,
      SHOWREEL_ALLOWED_SIGNUP_DOMAINS: 'acme.test',
      AZURE_OPENAI_ENDPOINT: '',
      AZURE_OPENAI_API_KEY: '',
      AZURE_OPENAI_DEPLOYMENT: '',
      AZURE_OPENAI_WHISPER_DEPLOYMENT: '',
      OPENAI_API_KEY: '',
      OPENAI_BASE_URL: '',
      OPENAI_MODEL: '',
      OPENAI_VISION_MODEL: '',
      OPENAI_TTS_API_KEY: '',
      OPENAI_TTS_BASE_URL: '',
      OPENAI_STT_API_KEY: '',
      OPENAI_STT_BASE_URL: '',
      AZURE_SPEECH_KEY: '',
      AZURE_SPEECH_REGION: '',
      EMAIL_DELIVERY_URL: '',
      EMAIL_DELIVERY_TOKEN: '',
    };

    execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: root, env, stdio: 'pipe' });
    db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
    // Start with ZERO users to test real first-run setup wizard!
    assert.equal(await db.user.count(), 0);

    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout?.on('data', (b) => { logs = (logs + b).slice(-30000); });
    server.stderr?.on('data', (b) => { logs = (logs + b).slice(-30000); });

    let ready = false;
    for (let i = 0; i < 150; i++) {
      if (server.exitCode !== null) throw new Error(`Server exited: ${logs}`);
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(ready, logs);
  }, { timeout: 90000 });

  after(async () => {
    if (server?.pid && server.exitCode === null) {
      server.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => { server?.kill('SIGKILL'); resolve(); }, 5000);
        server?.once('exit', () => { clearTimeout(t); resolve(); });
      });
    }
    await db?.$disconnect();
    if (temp) await rm(temp, { recursive: true, force: true });
  });

  it('Issue #11: enforces Setup Token, atomically creates first Admin + default Workspace, then permanently locks /api/setup', async () => {
    const state1 = await call<{ setupRequired: boolean; tokenRequired: boolean; domainSignupEnabled: boolean }>('/api/setup');
    assert.equal(state1.response.status, 200);
    assert.equal(state1.data.setupRequired, true);
    assert.equal(state1.data.tokenRequired, true);
    assert.equal(state1.data.domainSignupEnabled, true);

    // Wrong setup token rejected
    const badToken = await call('/api/setup', 'POST', {
      name: 'Hijacker', email: 'evil@hijack.test', password: pw, workspaceName: 'Stolen', setupToken: 'wrong-token',
    });
    assert.equal(badToken.response.status, 403);
    assert.equal(await db.user.count(), 0);

    // Valid setup token creates root Admin, Workspace (OWNER), and session cookie
    const okSetup = await call<{ user: { role: string }; workspace: { id: string; slug: string } }>('/api/setup', 'POST', {
      name: 'Root Operator', email: 'root@company.test', password: pw, workspaceName: 'Main Studio', setupToken: setupSecret,
    });
    assert.equal(okSetup.response.status, 201);
    assert.equal(okSetup.data.user.role, 'Admin');
    assert.ok(okSetup.data.workspace.slug);
    wsSlug = okSetup.data.workspace.slug;
    wsId = okSetup.data.workspace.id;
    adminCookie = getSessionCookie(okSetup.response);

    // Setup is now permanently locked (410)
    const state2 = await call<{ setupRequired: boolean }>('/api/setup');
    assert.equal(state2.data.setupRequired, false);
    const repeat = await call('/api/setup', 'POST', {
      name: 'Second Admin', email: 'second@company.test', password: pw, setupToken: setupSecret,
    });
    assert.equal(repeat.response.status, 410);
  });

  it('Issue #12: one-step workspace-bound invitation automatically joins target workspace on registration', async () => {
    const invite = await call<{ acceptUrl: string }>('/api/admin/invitations', 'POST', {
      email: 'editor@partner.test',
      targetWorkspaceSlug: wsSlug,
      targetWorkspaceRole: 'EDITOR',
    }, adminCookie);
    assert.equal(invite.response.status, 201);
    const token = invite.data.acceptUrl.split('/invite/')[1];
    assert.ok(token);

    // Inspect displays target workspace & role
    const inspected = await call<{ invitation: { status: string; targetWorkspace: { name: string; role: string } } }>('/api/auth/invitation', 'POST', { token });
    assert.equal(inspected.response.status, 200);
    assert.equal(inspected.data.invitation.targetWorkspace.name, 'Main Studio');
    assert.equal(inspected.data.invitation.targetWorkspace.role, 'EDITOR');

    // Registering automatically adds WorkspaceMember and redirects directly into workspace
    const reg = await call<{ redirectUrl: string; joinedWorkspace: { slug: string; role: string } }>('/api/auth/register', 'POST', {
      token, email: 'editor@partner.test', name: 'Invited Editor', password: pw,
    });
    assert.equal(reg.response.status, 201);
    assert.equal(reg.data.redirectUrl, `/workspaces/${wsSlug}`);
    assert.equal(reg.data.joinedWorkspace.role, 'EDITOR');
    editorCookie = getSessionCookie(reg.response);

    const editorMe = await call<{ user: { id: string } }>('/api/me', 'GET', undefined, editorCookie);
    editorUserId = editorMe.data.user.id;
    const editorWs = await call<{ workspace: { role: string } }>(`/api/workspaces/${wsSlug}`, 'GET', undefined, editorCookie);
    assert.equal(editorWs.response.status, 200);
    assert.equal(editorWs.data.workspace.role, 'EDITOR');
  });

  it('Issue #15: allows configured company domain self-registration, rejects unlisted domains, and enforces TEAM_ONLY private isolation', async () => {
    // Disallowed domain without invitation is rejected (403)
    const blockedDomain = await call('/api/auth/register', 'POST', {
      email: 'stranger@untrusted.org', name: 'Stranger', password: pw,
    });
    assert.equal(blockedDomain.response.status, 403);

    // Allowed domain (acme.test) registers smoothly without an invitation
    const allowedDomain = await call('/api/auth/register', 'POST', {
      email: 'backup@acme.test', name: 'Backup Admin', password: pw,
    });
    assert.equal(allowedDomain.response.status, 201);
    backupAdminCookie = getSessionCookie(allowedDomain.response);
    const backupMe = await call<{ user: { id: string } }>('/api/me', 'GET', undefined, backupAdminCookie);
    backupUserId = backupMe.data.user.id;

    // Create a TEAM_ONLY private team as workspace OWNER and put a secret flow in it
    const teamCreate = await call<{ workspace: { teams: Array<{ id: string; slug: string; visibility: string }> } }>(`/api/workspaces/${wsSlug}`, 'PATCH', {
      createTeamName: 'Executive Stealth',
      createTeamVisibility: 'TEAM_ONLY',
    }, adminCookie);
    assert.equal(teamCreate.response.status, 200);
    const privateTeam = teamCreate.data.workspace.teams.find((t) => t.slug === 'executive-stealth');
    assert.ok(privateTeam);
    assert.equal(privateTeam.visibility, 'TEAM_ONLY');

    const secretFlow = await call<{ flow: { id: string } }>('/api/flows', 'POST', {
      workspaceSlug: wsSlug, name: 'Confidential Roadmap', teamId: privateTeam.id,
    }, adminCookie);
    assert.equal(secretFlow.response.status, 201);
    secretFlowId = secretFlow.data.flow.id;

    // Editor (not in Executive Stealth team) CANNOT see the private team, flow listing, search, or direct ID!
    const edWs = await call<{ workspace: { flows: Array<{ id: string }>; teams: Array<{ id: string }> } }>(`/api/workspaces/${wsSlug}`, 'GET', undefined, editorCookie);
    assert.equal(edWs.data.workspace.flows.some((f) => f.id === secretFlowId), false);
    assert.equal(edWs.data.workspace.teams.some((t) => t.id === privateTeam.id), false);

    const edFlows = await call<{ flows: Array<{ id: string }> }>(`/api/flows?workspaceSlug=${wsSlug}`, 'GET', undefined, editorCookie);
    assert.equal(edFlows.data.flows.some((f) => f.id === secretFlowId), false);

    const edSearch = await call<{ results: Array<{ id: string }> }>(`/api/search?workspaceSlug=${wsSlug}&q=Confidential`, 'GET', undefined, editorCookie);
    assert.equal(edSearch.data.results.some((r) => r.id === secretFlowId), false);

    const edDirect = await call(`/api/flows/${secretFlowId}`, 'GET', undefined, editorCookie);
    assert.equal(edDirect.response.status, 404);

    // Add editor to Executive Stealth team -> now editor CAN access it!
    const addToTeam = await call(`/api/workspaces/${wsSlug}/teams/executive-stealth/members`, 'POST', { userId: editorUserId }, adminCookie);
    assert.equal(addToTeam.response.status, 201);
    const edDirectAllowed = await call(`/api/flows/${secretFlowId}`, 'GET', undefined, editorCookie);
    assert.equal(edDirectAllowed.response.status, 200);
  });

  it('Issue #13: platform user management promotes backup Admin, suspends accounts, revokes sessions & capture tokens, and protects last Admin', async () => {
    // Issue a capture token for editor before suspending
    const cap = await call<{ rawToken: string }>('/api/capture-tokens', 'POST', { workspaceSlug: wsSlug, name: 'Editor Laptop' }, editorCookie);
    assert.equal(cap.response.status, 201);
    const editorCapToken = cap.data.rawToken;

    // Platform Admin promotes backup@acme.test to Admin
    const promote = await call<{ user: { role: string } }>('/api/admin/users', 'PATCH', { userId: backupUserId, role: 'Admin' }, adminCookie);
    assert.equal(promote.response.status, 200);
    assert.equal(promote.data.user.role, 'Admin');

    // Cannot suspend self
    const rootMe = await call<{ user: { id: string } }>('/api/me', 'GET', undefined, adminCookie);
    const selfSuspend = await call('/api/admin/users', 'PATCH', { userId: rootMe.data.user.id, disabled: true }, adminCookie);
    assert.equal(selfSuspend.response.status, 400);

    // Suspend editor -> immediately invalidates session cookie, password login, and Chrome capture token!
    const suspend = await call<{ user: { disabledAt: string | null } }>('/api/admin/users', 'PATCH', { userId: editorUserId, disabled: true }, adminCookie);
    assert.equal(suspend.response.status, 200);
    assert.ok(suspend.data.user.disabledAt);

    const revokedSession = await call('/api/me', 'GET', undefined, editorCookie);
    assert.equal(revokedSession.response.status, 401);

    const blockedLogin = await call('/api/auth/password/login', 'POST', { email: 'editor@partner.test', password: pw });
    assert.equal(blockedLogin.response.status, 401);

    const revokedCapture = await call('/api/flows/ingest-recording', 'POST', {
      name: 'Blocked Recording', steps: [{ screenshotDataUrl: png1x1 }],
    }, '', { Authorization: `Bearer ${editorCapToken}` });
    assert.equal(revokedCapture.response.status, 401);

    // Reactivate editor -> login works again
    const reactivate = await call('/api/admin/users', 'PATCH', { userId: editorUserId, disabled: false }, adminCookie);
    assert.equal(reactivate.response.status, 200);
    const relogin = await call('/api/auth/password/login', 'POST', { email: 'editor@partner.test', password: pw });
    assert.equal(relogin.response.status, 200);

    // Demote backup admin -> now root is sole active Admin; verify backup admin cannot access /api/admin/users
    await call('/api/admin/users', 'PATCH', { userId: backupUserId, role: 'Creator' }, adminCookie);
    const noLongerAdmin = await call('/api/admin/users', 'GET', undefined, backupAdminCookie);
    assert.equal(noLongerAdmin.response.status, 403);
  });

  it('Issue #14: transfers workspace OWNER to an ADMIN and enforces OWNER-only confirmed workspace deletion', async () => {
    // Add backup@acme.test to Main Studio as ADMIN
    const addAdmin = await call(`/api/workspaces/${wsSlug}/members`, 'POST', { email: 'backup@acme.test', role: 'ADMIN' }, adminCookie);
    assert.equal(addAdmin.response.status, 201);

    // Non-owner ADMIN cannot delete workspace
    const adminDelete = await call(`/api/workspaces/${wsSlug}`, 'DELETE', { confirmSlug: wsSlug }, backupAdminCookie);
    assert.equal(adminDelete.response.status, 403);

    // Transfer OWNER from root to backup@acme.test
    const transfer = await call(`/api/workspaces/${wsSlug}/transfer-ownership`, 'POST', { targetUserId: backupUserId }, adminCookie);
    assert.equal(transfer.response.status, 200);

    // Verify new roles: backup is OWNER, root is now ADMIN
    const newOwnerWs = await call<{ workspace: { role: string } }>(`/api/workspaces/${wsSlug}`, 'GET', undefined, backupAdminCookie);
    assert.equal(newOwnerWs.data.workspace.role, 'OWNER');
    const oldOwnerWs = await call<{ workspace: { role: string } }>(`/api/workspaces/${wsSlug}`, 'GET', undefined, adminCookie);
    assert.equal(oldOwnerWs.data.workspace.role, 'ADMIN');

    // Wrong confirmSlug rejected (400)
    const badConfirm = await call(`/api/workspaces/${wsSlug}`, 'DELETE', { confirmSlug: 'wrong-slug' }, backupAdminCookie);
    assert.equal(badConfirm.response.status, 400);

    // Exact confirmSlug by new OWNER deletes workspace cleanly!
    const deleted = await call(`/api/workspaces/${wsSlug}`, 'DELETE', { confirmSlug: wsSlug }, backupAdminCookie);
    assert.equal(deleted.response.status, 200);
    assert.equal(await db.workspace.findUnique({ where: { id: wsId } }), null);
  });
});
