import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { chromium } from 'playwright';
import { blankStep, defaultDesign } from '../src/lib/content';
import { hashOpaqueToken } from '../src/lib/account-admission/tokens';

const root = process.cwd();
const pw = `Hardening-${randomBytes(12).toString('hex')}!`;
const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let temp = '';
let base = '';
let dbUrl = '';
let storageDir = '';
let env: NodeJS.ProcessEnv;
let server: ChildProcess | undefined;
let db: PrismaClient;
let logs = '';

let adminCookie = '';
let editorCookie = '';
let wsSlug = '';
let wsId = '';
let editorUserId = '';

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

function getCookie(response: Response, prefix: string) {
  const found = response.headers.getSetCookie().find((c) => c.startsWith(prefix));
  return found ? found.split(';')[0] : '';
}

describe('Issues #16-#20 security hardening, recovery, concurrency & browser E2E', { concurrency: false, timeout: 300000 }, () => {
  before(async () => {
    temp = await mkdtemp(path.join(tmpdir(), 'showreel-sec-'));
    const listener = createServer();
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const port = (listener.address() as { port: number }).port;
    await new Promise<void>((resolve) => listener.close(() => resolve()));

    base = `http://127.0.0.1:${port}`;
    dbUrl = `file:${path.join(temp, 'sec.db')}`;
    storageDir = path.join(temp, 'storage');
    env = {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: dbUrl,
      NEXTAUTH_URL: base,
      NEXTAUTH_SECRET: randomBytes(48).toString('base64url'),
      SHOWREEL_STORAGE_DIR: storageDir,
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
    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout?.on('data', (b) => { logs = (logs + b).slice(-30000); });
    server.stderr?.on('data', (b) => { logs = (logs + b).slice(-30000); });

    let ready = false;
    for (let i = 0; i < 150; i++) {
      if (server.exitCode !== null) throw new Error(`Server exited: ${logs}`);
      try { if ((await fetch(`${base}/api/health`)).ok) { ready = true; break; } } catch {}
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

  it('Issue #18: /api/health reports database and storage readiness cleanly', async () => {
    const res = await call<{ ok: boolean; database: string; storage: string }>('/api/health');
    assert.equal(res.response.status, 200);
    assert.equal(res.data.ok, true);
    assert.equal(res.data.database, 'ok');
    assert.equal(res.data.storage, 'local');
  });

  it('Issue #20: Playwright E2E completes 3-step /setup wizard, switches UI to Chinese, and locks /setup afterwards', async () => {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      // /auth surfaces setup banner when DB is empty
      await page.goto(`${base}/auth`);
      await page.getByText('Fresh self-hosted installation detected').waitFor();
      await page.getByRole('link', { name: /start initial setup/i }).click();
      await page.waitForURL('**/setup');

      // Step 1: Root Admin
      await page.getByLabel('Full name').fill('E2E Founder');
      await page.getByLabel('Administrator email').fill('founder@e2e.test');
      await page.getByLabel(/Password · at least/i).fill(pw);
      await page.getByLabel('Confirm password').fill(pw);
      await page.getByRole('button', { name: /continue/i }).click();

      // Step 2: Workspace & Language
      await page.getByLabel('First workspace name').fill('Founders Studio');
      await page.getByRole('button', { name: /review readiness/i }).click();

      // Step 3: Readiness & Finish
      await page.getByText('Database connection').waitFor();
      await page.getByRole('button', { name: /complete setup/i }).click();
      await page.waitForURL('**/workspaces/**');
      await page.getByRole('heading', { name: /make your product/i }).waitFor();

      // Test reactive UI language switch EN -> 简体中文
      await page.getByLabel('Navigation language').selectOption('zh-CN');
      await page.getByText('让你的产品').waitFor();
      await page.getByRole('link', { name: '作品库' }).waitFor();

      // Visiting /setup again immediately redirects to /auth
      await page.goto(`${base}/setup`);
      await page.waitForURL('**/auth');
    } finally {
      await context.close();
      await browser.close();
    }

    // Grab API session cookie & workspace metadata
    const login = await call('/api/auth/password/login', 'POST', { email: 'founder@e2e.test', password: pw });
    assert.equal(login.response.status, 200);
    adminCookie = getCookie(login.response, 'next-auth.session-token=');
    const me = await call<{ workspaces: Array<{ id: string; slug: string }> }>('/api/me', 'GET', undefined, adminCookie);
    wsId = me.data.workspaces[0].id;
    wsSlug = me.data.workspaces[0].slug;
  });

  it('Issue #16 & #20: enforces Share Gate on /api/media, /api/analytics, /api/leads, allowEmbed & Playwright ShareGate unlock E2E', async () => {
    const up = await call<{ url: string }>('/api/uploads', 'POST', {
      workspaceSlug: wsSlug, filename: 'protected.png', dataUrl: `data:image/png;base64,${png1x1.toString('base64')}`,
    }, adminCookie);
    assert.equal(up.response.status, 201);
    const protectedMedia = up.data.url;

    const created = await call<{ flow: { id: string; shareId: string } }>('/api/flows', 'POST', { workspaceSlug: wsSlug, name: 'Vaulted Demo' }, adminCookie);
    const flowId = created.data.flow.id;
    const shareId = created.data.flow.shareId;

    const step1 = { ...blankStep(0), title: 'Confidential screen', mediaUrl: protectedMedia };
    const step2 = {
      ...blankStep(1, true),
      title: 'Contact',
      chapter: {
        ...blankStep(1, true).chapter!,
        interactionMode: 'form',
        formFields: [{ id: 'e1', key: 'email', label: 'Email', placeholder: 'a@b.com', required: true }],
      },
    };
    const pub = await call(`/api/flows/${flowId}`, 'PATCH', {
      steps: [step1, step2],
      design: defaultDesign,
      status: 'PUBLISHED',
      shareSettings: { password: 'vault-password-42', allowEmbed: false },
    }, adminCookie);
    assert.equal(pub.response.status, 200);

    // 1. Anonymous media bypass MUST be blocked (404) when password-gated!
    assert.equal((await fetch(`${base}${protectedMedia}`)).status, 404);
    // 2. Anonymous analytics & lead submissions MUST be rejected (403) when locked!
    assert.equal((await call('/api/analytics', 'POST', { assetType: 'FLOW', assetId: shareId, eventType: 'VIEW', stepIndex: 0, durationMs: 0 })).response.status, 403);
    assert.equal((await call('/api/leads', 'POST', { flowId: shareId, stepIndex: 1, email: 'spam@bot.test', consent: true })).response.status, 403);

    // 3. Real Playwright browser ShareGate unlock + media 200 + allowEmbed refusal
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      await page.goto(`${base}/share/${shareId}`);
      await page.getByText('Protected shared story').waitFor();
      await page.getByLabel('Access password').fill('wrong-pw');
      await page.getByRole('button', { name: /unlock/i }).click();
      await page.getByText('Incorrect access password.').waitFor();

      await page.getByLabel('Access password').fill('vault-password-42');
      await page.getByRole('button', { name: /unlock/i }).click();
      await page.getByText('Interactive walkthrough').waitFor();
      await page.locator(`img[src="${protectedMedia}"]`).waitFor();
      // Unlocked browser session can now fetch the protected media cleanly
      const mediaStatus = await page.evaluate(async (u) => (await fetch(u)).status, protectedMedia);
      assert.equal(mediaStatus, 200);

      // allowEmbed: false blocks ?embed=1 cleanly
      await page.goto(`${base}/share/${shareId}?embed=1`);
      await page.getByText('Embedding disabled').waitFor();
    } finally {
      await context.close();
      await browser.close();
    }

    // 4. Expired share link blocks media (404), analytics (410), and leads (410)
    await call(`/api/flows/${flowId}`, 'PATCH', {
      shareSettings: { clearPassword: true, expiresAt: new Date(Date.now() - 60_000).toISOString() },
    }, adminCookie);
    assert.equal((await fetch(`${base}${protectedMedia}`)).status, 404);
    assert.equal((await call('/api/analytics', 'POST', { assetType: 'FLOW', assetId: shareId, eventType: 'VIEW', stepIndex: 0, durationMs: 0 })).response.status, 410);
    assert.equal((await call('/api/leads', 'POST', { flowId: shareId, stepIndex: 1, email: 'late@user.test', consent: true })).response.status, 410);
  });

  it('Issue #16 & #17: enforces TEAM_ONLY on workspace PATCH/jobs, blocks suspended password reset, recovers stuck jobs & cleans disk on workspace delete', async () => {
    // Invite an EDITOR into wsSlug
    const inv = await call<{ acceptUrl: string }>('/api/admin/invitations', 'POST', {
      email: 'editor@sec.test', targetWorkspaceSlug: wsSlug, targetWorkspaceRole: 'EDITOR',
    }, adminCookie);
    const token = inv.data.acceptUrl.split('/invite/')[1];
    const reg = await call('/api/auth/register', 'POST', { token, email: 'editor@sec.test', name: 'Sec Editor', password: pw });
    assert.equal(reg.response.status, 201);
    editorCookie = getCookie(reg.response, 'next-auth.session-token=');
    editorUserId = (await call<{ user: { id: string } }>('/api/me', 'GET', undefined, editorCookie)).data.user.id;

    // Create TEAM_ONLY team + flow
    const tm = await call<{ workspace: { teams: Array<{ id: string; slug: string }> } }>(`/api/workspaces/${wsSlug}`, 'PATCH', {
      createTeamName: 'Board Only', createTeamVisibility: 'TEAM_ONLY',
    }, adminCookie);
    const privateTeamId = tm.data.workspace.teams.find((t) => t.slug === 'board-only')!.id;
    const secretFlow = await call<{ flow: { id: string } }>('/api/flows', 'POST', {
      workspaceSlug: wsSlug, name: 'Board Deck', teamId: privateTeamId,
    }, adminCookie);
    const secretFlowId = secretFlow.data.flow.id;

    // Non-member EDITOR CANNOT mutate TEAM_ONLY flow via workspace PATCH or queue jobs on it
    assert.equal((await call(`/api/workspaces/${wsSlug}`, 'PATCH', { assetStatusChange: { assetType: 'FLOW', assetId: secretFlowId, status: 'ARCHIVED' } }, editorCookie)).response.status, 404);
    assert.equal((await call(`/api/workspaces/${wsSlug}`, 'PATCH', { assetTemplateToggle: { assetType: 'FLOW', assetId: secretFlowId, isTemplate: true } }, editorCookie)).response.status, 404);
    assert.equal((await call('/api/jobs', 'POST', { workspaceSlug: wsSlug, type: 'FLOW_EXPORT', assetId: secretFlowId, payload: { format: 'gif' } }, editorCookie)).response.status, 404);

    // Suspended user CANNOT complete a pre-issued password reset token
    const resetToken = randomBytes(24).toString('base64url');
    await db.passwordCredential.update({
      where: { userId: editorUserId },
      data: { resetTokenHash: hashOpaqueToken(resetToken), resetExpiresAt: new Date(Date.now() + 3600_000) },
    });
    await call('/api/admin/users', 'PATCH', { userId: editorUserId, disabled: true }, adminCookie);
    const resetAttempt = await call('/api/auth/password/reset', 'POST', { token: resetToken, password: `${pw}New!` });
    assert.equal(resetAttempt.response.status, 410);

    // Stuck RUNNING BackgroundJob is recovered automatically to FAILED on poll
    const staleJob = await db.backgroundJob.create({
      data: {
        workspaceId: wsId,
        userId: (await call<{ user: { id: string } }>('/api/me', 'GET', undefined, adminCookie)).data.user.id,
        type: 'FLOW_EXPORT',
        assetType: 'FLOW',
        assetId: secretFlowId,
        status: 'RUNNING',
        phase: 'Stuck before restart',
        startedAt: new Date(Date.now() - 30 * 60 * 1000),
      },
    });
    const polled = await call<{ job: { status: string; error: string } }>(`/api/jobs/${staleJob.id}`, 'GET', undefined, adminCookie);
    assert.equal(polled.response.status, 200);
    assert.equal(polled.data.job.status, 'FAILED');
    assert.match(polled.data.job.error, /restarted|exceeded/i);

    // Workspace deletion cleans up local workspace media directory from disk
    const wsStoragePath = path.join(storageDir, wsId);
    assert.ok((await stat(wsStoragePath)).isDirectory());
    const delWs = await call(`/api/workspaces/${wsSlug}`, 'DELETE', { confirmSlug: wsSlug }, adminCookie);
    assert.equal(delWs.response.status, 200);
    await assert.rejects(stat(wsStoragePath), /ENOENT/);
  });

  it('Issue #20: concurrent POST /api/setup race creates at most one root Admin', async () => {
    const raceDir = await mkdtemp(path.join(tmpdir(), 'showreel-race-'));
    const listener = createServer();
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const port = (listener.address() as { port: number }).port;
    await new Promise<void>((resolve) => listener.close(() => resolve()));
    const raceBase = `http://127.0.0.1:${port}`;
    const raceDbUrl = `file:${path.join(raceDir, 'race.db')}`;
    const raceEnv = { ...env, DATABASE_URL: raceDbUrl, NEXTAUTH_URL: raceBase, SHOWREEL_STORAGE_DIR: path.join(raceDir, 'storage') };
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: root, env: raceEnv, stdio: 'pipe' });
    const raceServer = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], { cwd: root, env: raceEnv, stdio: 'ignore' });
    const raceDb = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: raceDbUrl }) });
    try {
      for (let i = 0; i < 100; i++) {
        try { if ((await fetch(`${raceBase}/api/health`)).ok) break; } catch {}
        await new Promise((r) => setTimeout(r, 150));
      }
      const attempts = await Promise.all([1, 2, 3].map((n) =>
        fetch(`${raceBase}/api/setup`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: `Race ${n}`, email: `race${n}@test.example`, password: pw, workspaceName: `WS ${n}` }),
        }),
      ));
      const statuses = attempts.map((r) => r.status).sort();
      assert.equal(statuses.filter((s) => s === 201).length, 1, `Expected exactly one 201, got ${statuses.join(',')}`);
      assert.equal(await raceDb.user.count(), 1);
    } finally {
      if (raceServer.exitCode === null) {
        raceServer.kill('SIGTERM');
        await new Promise<void>((resolve) => { const t = setTimeout(() => { raceServer.kill('SIGKILL'); resolve(); }, 4000); raceServer.once('exit', () => { clearTimeout(t); resolve(); }); });
      }
      await raceDb.$disconnect();
      await rm(raceDir, { recursive: true, force: true });
    }
  });
});
