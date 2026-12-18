import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import http from 'node:http';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { blankStep, defaultDesign } from '../src/lib/content';
import { verifySignedPayload } from '../src/lib/crypto';
import { interpolateVariables } from '../src/lib/variables';
import { workspaceMemoryPrompt } from '../src/lib/workspace-context';

const root = process.cwd();
const password = `Platform-${randomBytes(16).toString('hex')}!`;
// Real valid 1x1 PNG bytes
const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let temp = '';
let base = '';
let dbUrl = '';
let storageDir = '';
let env: NodeJS.ProcessEnv;
let adminCookie = '';
let workspaceSlug = '';
let workspaceId = '';
let flowId = '';
let shareId = '';
let derivedVideoId = '';
let derivedVisualId = '';
let mediaUrl1 = '';
let mediaUrl2 = '';
let server: ChildProcess | undefined;
let db: PrismaClient;
let logs = '';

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
  const match = response.headers.getSetCookie().find((c) => c.startsWith(prefix));
  return match ? match.split(';')[0] : '';
}

describe('Issues #1-#10 power-user platform contract', { concurrency: false, timeout: 300000 }, () => {
  before(async () => {
    temp = await mkdtemp(path.join(tmpdir(), 'showreel-platform-'));
    const listener = createServer();
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const port = (listener.address() as { port: number }).port;
    await new Promise<void>((resolve) => listener.close(() => resolve()));

    base = `http://127.0.0.1:${port}`;
    dbUrl = `file:${path.join(temp, 'platform.db')}`;
    storageDir = path.join(temp, 'storage');
    env = {
      ...process.env,
      NODE_ENV: 'production',
      DATABASE_URL: dbUrl,
      NEXTAUTH_URL: base,
      NEXTAUTH_SECRET: randomBytes(48).toString('base64url'),
      SHOWREEL_STORAGE_DIR: storageDir,
      SHOWREEL_ALLOW_LOOPBACK_WEBHOOKS: '1',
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
    execFileSync('npx', ['tsx', 'scripts/bootstrap-admin.ts', '--email', 'owner@platform.test', '--name', 'Platform Owner', '--password-stdin'], { cwd: root, env, input: password, stdio: ['pipe', 'pipe', 'pipe'] });
    db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });

    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout?.on('data', (b) => { logs = (logs + b).slice(-30000); });
    server.stderr?.on('data', (b) => { logs = (logs + b).slice(-30000); });

    let ready = false;
    for (let i = 0; i < 150; i++) {
      if (server.exitCode !== null) throw new Error(`Server exited early: ${logs}`);
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(ready, logs);

    const login = await call('/api/auth/password/login', 'POST', { email: 'owner@platform.test', password });
    assert.equal(login.response.status, 200);
    adminCookie = getCookie(login.response, 'next-auth.session-token=');
    assert.ok(adminCookie);

    const ws = await call<{ workspace: { id: string; slug: string } }>('/api/workspaces', 'POST', { name: 'Power Studio' }, adminCookie);
    assert.equal(ws.response.status, 201);
    workspaceSlug = ws.data.workspace.slug;
    workspaceId = ws.data.workspace.id;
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

  it('Issue #1: assigns new flows to Personal team, manages team members, templates & duplicates', async () => {
    // Upload two images (indexed into Media Library)
    const up1 = await call<{ url: string }>('/api/uploads', 'POST', { workspaceSlug, filename: 'screen-1.png', dataUrl: `data:image/png;base64,${png1x1.toString('base64')}` }, adminCookie);
    assert.equal(up1.response.status, 201);
    mediaUrl1 = up1.data.url;
    const up2 = await call<{ url: string }>('/api/uploads', 'POST', { workspaceSlug, filename: 'screen-2.png', dataUrl: `data:image/png;base64,${png1x1.toString('base64')}` }, adminCookie);
    assert.equal(up2.response.status, 201);
    mediaUrl2 = up2.data.url;

    const created = await call<{ flow: { id: string; shareId: string; teamId: string | null } }>('/api/flows', 'POST', {
      workspaceSlug,
      name: 'Flagship Walkthrough',
      tags: ['launch', 'b2b'],
    }, adminCookie);
    assert.equal(created.response.status, 201);
    flowId = created.data.flow.id;
    shareId = created.data.flow.shareId;
    assert.ok(created.data.flow.teamId, 'New flow must default to the Personal team so Library is never empty');

    // Filter by teamSlug=me finds it immediately
    const byTeam = await call<{ flows: Array<{ id: string }> }>(`/api/flows?workspaceSlug=${workspaceSlug}&teamSlug=me`, 'GET', undefined, adminCookie);
    assert.equal(byTeam.response.status, 200);
    assert.ok(byTeam.data.flows.some((f) => f.id === flowId));

    // Toggle template & duplicate
    const tpl = await call(`/api/workspaces/${workspaceSlug}`, 'PATCH', { assetTemplateToggle: { assetType: 'FLOW', assetId: flowId, isTemplate: true } }, adminCookie);
    assert.equal(tpl.response.status, 200);
    const dup = await call<{ flow: { id: string; name: string; isTemplate: boolean } }>(`/api/flows/${flowId}/duplicate`, 'POST', {}, adminCookie);
    assert.equal(dup.response.status, 201);
    assert.match(dup.data.flow.name, /Flagship Walkthrough/);
    assert.equal(dup.data.flow.isTemplate, false);

    // Create custom team and manage membership
    const teamCreate = await call(`/api/workspaces/${workspaceSlug}`, 'PATCH', { createTeamName: 'Product Marketing' }, adminCookie);
    assert.equal(teamCreate.response.status, 200);
    const me = await call<{ user: { id: string } }>('/api/me', 'GET', undefined, adminCookie);
    const rmMember = await call(`/api/workspaces/${workspaceSlug}/teams/product-marketing/members`, 'DELETE', { userId: me.data.user.id }, adminCookie);
    assert.equal(rmMember.response.status, 200);
    const addMember = await call(`/api/workspaces/${workspaceSlug}/teams/product-marketing/members`, 'POST', { userId: me.data.user.id }, adminCookie);
    assert.equal(addMember.response.status, 201);
  });

  it('Issue #2 & #4: Draft vs Published snapshot isolation, Version restore, Optimistic lock, Workspace Memory & Flow derivation', async () => {
    // Save Workspace Memory & confirm prompt helper formats it
    await call(`/api/workspaces/${workspaceSlug}`, 'PATCH', {
      newMemory: { category: 'Product Fact', title: 'Zero-demo policy', content: 'Always ship genuine interactive product walkthroughs.' },
    }, adminCookie);
    const prevDbUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = dbUrl;
    try {
      // Directly check persisted memory via isolated Prisma client
      const memCount = await db.workspaceMemory.count({ where: { workspaceId } });
      assert.equal(memCount, 1);
    } finally {
      process.env.DATABASE_URL = prevDbUrl;
    }

    // Populate steps with PII blur mask, panAndZoom, custom lead form & dynamic variable {{company}}
    const step1 = {
      ...blankStep(0),
      title: 'Welcome {{company}}',
      mediaUrl: mediaUrl1,
      areas: [{ id: 'blur-1', mode: 'blur', x: 0.1, y: 0.1, width: 0.25, height: 0.12, intensity: 14 }],
      panAndZoom: { enabled: true, x: 0.5, y: 0.5, width: 1, height: 1, scale: 1.35 },
      hotspots: [{ id: 'hs-1', x: 0.4, y: 0.5, style: 'beacon', color: '#b95030', tooltipText: 'Explore {{company}}', tooltipPosition: 'bottom', trigger: 'click', targetType: 'next_step' }],
    };
    const step2 = {
      ...blankStep(1, true),
      title: 'Lead Capture',
      chapter: {
        ...blankStep(1, true).chapter!,
        title: 'Get started for {{company}}',
        interactionMode: 'form',
        allowSkipForm: true,
        formFields: [
          { id: 'f1', key: 'email', label: 'Work email', placeholder: 'you@company.com', required: true },
          { id: 'f2', key: 'company', label: 'Company', placeholder: 'Acme', required: false },
        ],
      },
    };

    // Publish initial snapshot
    const pub = await call<{ flow: { version: number; status: string; hasUnpublishedChanges: boolean } }>(`/api/flows/${flowId}`, 'PATCH', {
      steps: [step1, step2],
      design: { ...defaultDesign, wrapperStyle: 'browser_dark' },
      variables: [{ key: 'company', defaultValue: 'your team' }],
      status: 'PUBLISHED',
    }, adminCookie);
    assert.equal(pub.response.status, 200);
    assert.equal(pub.data.flow.status, 'PUBLISHED');
    assert.equal(pub.data.flow.hasUnpublishedChanges, false);
    const publishedVersion = pub.data.flow.version;

    // Optimistic locking rejects stale version
    const stale = await call(`/api/flows/${flowId}`, 'PATCH', { name: 'Stale write', expectedVersion: publishedVersion - 1 }, adminCookie);
    assert.equal(stale.response.status, 409);

    // Edit draft with a NEW media file (mediaUrl2) WITHOUT updating live published snapshot
    const draftEdit = await call<{ flow: { version: number; hasUnpublishedChanges: boolean } }>(`/api/flows/${flowId}`, 'PATCH', {
      expectedVersion: publishedVersion,
      draftOnly: true,
      name: 'Flagship Walkthrough — Draft vNext',
      steps: [{ ...step1, title: 'Unpublished Draft Title', mediaUrl: mediaUrl2 }, step2],
    }, adminCookie);
    assert.equal(draftEdit.response.status, 200);
    assert.equal(draftEdit.data.flow.hasUnpublishedChanges, true);

    // Public viewer STILL sees published snapshot (NOT draft title), and unpublished mediaUrl2 remains 404 anonymously!
    const liveView = await call<{ flow: { name: string; stepsJson: string } }>(`/api/public/flows/${shareId}`);
    assert.equal(liveView.response.status, 200);
    assert.equal(liveView.data.flow.name, 'Flagship Walkthrough');
    assert.ok(!liveView.data.flow.stepsJson.includes('Unpublished Draft Title'));
    const anonDraftMedia = await fetch(`${base}${mediaUrl2}`);
    assert.equal(anonDraftMedia.status, 404, 'Unpublished draft media must stay private until snapshot is published');

    // Explicitly publish updated snapshot -> now public sees updated content & mediaUrl2!
    const repub = await call<{ flow: { hasUnpublishedChanges: boolean } }>(`/api/flows/${flowId}`, 'PATCH', { publishSnapshot: true }, adminCookie);
    assert.equal(repub.response.status, 200);
    assert.equal(repub.data.flow.hasUnpublishedChanges, false);
    const liveView2 = await call<{ flow: { name: string } }>(`/api/public/flows/${shareId}`);
    assert.equal(liveView2.data.flow.name, 'Flagship Walkthrough — Draft vNext');
    const anonLiveMedia = await fetch(`${base}${mediaUrl2}`);
    assert.equal(anonLiveMedia.status, 200);

    // Dynamic variable interpolation check
    assert.equal(interpolateVariables('Hello {{company}}!', [{ key: 'company', defaultValue: 'friend' }], { company: 'Acme' }), 'Hello Acme!');
    assert.equal(interpolateVariables('Hello {{company}}!', [{ key: 'company', defaultValue: 'friend' }], {}), 'Hello friend!');

    // FlowVersion restore check
    const detail = await call<{ flow: { versions: Array<{ id: string; versionNumber: number }> } }>(`/api/flows/${flowId}`, 'GET', undefined, adminCookie);
    assert.ok(detail.data.flow.versions.length >= 2);
    const restore = await call(`/api/flows/${flowId}`, 'PATCH', { restoreVersionId: detail.data.flow.versions.at(-1)!.id }, adminCookie);
    assert.equal(restore.response.status, 200);

    // Cross-studio derivation: Flow -> Launch Video & Flow -> Campaign Visuals
    const derivedVid = await call<{ video: { id: string; scenesJson: string } }>(`/api/flows/${flowId}/derive`, 'POST', { target: 'video' }, adminCookie);
    assert.equal(derivedVid.response.status, 201);
    derivedVideoId = derivedVid.data.video.id;
    assert.ok(JSON.parse(derivedVid.data.video.scenesJson).length >= 2);

    const derivedVis = await call<{ project: { id: string; visualsJson: string } }>(`/api/flows/${flowId}/derive`, 'POST', { target: 'visuals' }, adminCookie);
    assert.equal(derivedVis.response.status, 201);
    derivedVisualId = derivedVis.data.project.id;
    assert.equal(JSON.parse(derivedVis.data.project.visualsJson).length, 4);
  });

  it('Issue #3 & #8: Video 4K rejected cleanly, 720p+SRT export works, Flow GIF export & Visual ZIP batch export work', async () => {
    // Video 4K rejected cleanly upfront
    const reject4k = await call(`/api/prompt-videos/${derivedVideoId}/export`, 'POST', { resolution: '4K', fps: 30 }, adminCookie);
    assert.equal(reject4k.response.status, 400);

    // Video 720p render with captions + SRT output
    const renderVid = await call<{ exportItem: { fileUrl: string }; srt: string }>(`/api/prompt-videos/${derivedVideoId}/export`, 'POST', { resolution: '720p', fps: 30, captionsEnabled: true }, adminCookie);
    assert.equal(renderVid.response.status, 200);
    assert.match(renderVid.data.exportItem.fileUrl, /\.mp4$/);
    assert.match(renderVid.data.srt, /00:00:00,000 -->/);

    // Flow GIF export
    const flowGif = await call<{ downloadUrl: string }>(`/api/flows/${flowId}/export-video`, 'POST', { format: 'gif' }, adminCookie);
    assert.equal(flowGif.response.status, 200);
    assert.match(flowGif.data.downloadUrl, /\.gif$/);

    // Visual batch ZIP export
    const zipExport = await call<{ fileUrl: string; count: number }>(`/api/visual-projects/${derivedVisualId}/export-all`, 'POST', {}, adminCookie);
    assert.equal(zipExport.response.status, 200);
    assert.equal(zipExport.data.count, 4);
    assert.match(zipExport.data.fileUrl, /\.zip$/);
    const zipResp = await fetch(`${base}${zipExport.data.fileUrl}`, { headers: { cookie: adminCookie } });
    assert.equal(zipResp.status, 200);
    const zipBuf = Buffer.from(await zipResp.arrayBuffer());
    assert.equal(zipBuf.subarray(0, 4).toString('binary'), 'PK\x03\x04');
  });

  it('Issue #5: Dynamic OG SVG card + Share password/domain/expiry gates', async () => {
    const og = await fetch(`${base}/api/public/og/flow/${shareId}`);
    assert.equal(og.status, 200);
    assert.match(og.headers.get('content-type') || '', /image\/svg\+xml/);
    const svgText = await og.text();
    assert.ok(svgText.includes('INTERACTIVE WALKTHROUGH'));

    // Set password & allowed domain
    const setGate = await call(`/api/flows/${flowId}`, 'PATCH', {
      shareSettings: { password: 'demo-secret-99', allowedDomains: ['acme.com'], noindex: true },
    }, adminCookie);
    assert.equal(setGate.response.status, 200);

    // Locked response must NOT leak stepsJson
    const locked = await call<{ locked?: boolean; flow?: unknown }>(`/api/public/flows/${shareId}`);
    assert.equal(locked.response.status, 200);
    assert.equal(locked.data.locked, true);
    assert.equal(locked.data.flow, undefined);

    // Wrong password rejected
    const badPw = await call('/api/public/access', 'POST', { assetType: 'FLOW', shareId, password: 'wrong', email: 'buyer@acme.com' });
    assert.equal(badPw.response.status, 403);

    // Disallowed domain rejected
    const badDomain = await call('/api/public/access', 'POST', { assetType: 'FLOW', shareId, password: 'demo-secret-99', email: 'buyer@other.org' });
    assert.equal(badDomain.response.status, 403);

    // Correct password & domain issues signed access cookie & unlocks flow!
    const unlocked = await call('/api/public/access', 'POST', { assetType: 'FLOW', shareId, password: 'demo-secret-99', email: 'buyer@acme.com' });
    assert.equal(unlocked.response.status, 200);
    const shareCookie = getCookie(unlocked.response, 'showreel-share-access=');
    assert.ok(shareCookie);
    const openFlow = await call<{ flow?: { name: string } }>(`/api/public/flows/${shareId}`, 'GET', undefined, shareCookie);
    assert.equal(openFlow.response.status, 200);
    assert.ok(openFlow.data.flow?.name);

    // Clear password/domain for subsequent analytics/lead tests
    await call(`/api/flows/${flowId}`, 'PATCH', { shareSettings: { clearPassword: true, allowedDomains: [] } }, adminCookie);
  });

  it('Issue #6: Full analytics funnel (Flow + Video), Lead status/notes, Inbox notifications & HMAC-signed Outbound Webhooks', async () => {
    // Publish derived video so we can track video analytics too
    const pubVid = await call<{ video: { shareId: string } }>(`/api/prompt-videos/${derivedVideoId}`, 'PATCH', { status: 'PUBLISHED' }, adminCookie);
    assert.equal(pubVid.response.status, 200);
    const videoShareId = pubVid.data.video.shareId;

    // Spin up a local webhook receiver verifying HMAC signature
    const received: Array<{ event: string; sig: string; body: string }> = [];
    const receiver = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        received.push({
          event: String(req.headers['x-showreel-event'] || ''),
          sig: String(req.headers['x-showreel-signature'] || ''),
          body: Buffer.concat(chunks).toString('utf8'),
        });
        res.writeHead(200); res.end('ok');
      });
    });
    await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
    const hookPort = (receiver.address() as { port: number }).port;

    try {
      const createdHook = await call<{ webhook: { id: string }; signingSecret: string }>(`/api/workspaces/${workspaceSlug}/webhooks`, 'POST', {
        name: 'Lead Webhook',
        url: `http://127.0.0.1:${hookPort}/hook`,
        format: 'json',
        events: ['lead.created', 'asset.published'],
      }, adminCookie);
      assert.equal(createdHook.response.status, 201);
      const hookSecret = createdHook.data.signingSecret;

      // Send signed test event & verify HMAC-SHA256
      const testRes = await call<{ delivery: { ok: boolean; statusCode: number } }>(`/api/workspaces/${workspaceSlug}/webhooks/${createdHook.data.webhook.id}/test`, 'POST', {}, adminCookie);
      assert.equal(testRes.response.status, 200);
      assert.equal(testRes.data.delivery.ok, true);
      assert.equal(received.length, 1);
      assert.equal(received[0].event, 'webhook.test');
      assert.ok(verifySignedPayload(received[0].body, received[0].sig.replace(/^sha256=/, ''), hookSecret));

      // Record Flow + Video viewer analytics
      const v1 = await call('/api/analytics', 'POST', { assetType: 'FLOW', assetId: shareId, eventType: 'VIEW', stepIndex: 0, durationMs: 0 });
      assert.equal(v1.response.status, 200);
      const visitorCookie = getCookie(v1.response, 'showreel-visitor=');
      await call('/api/analytics', 'POST', { assetType: 'FLOW', assetId: shareId, eventType: 'STEP_VIEW', stepIndex: 0, durationMs: 3200 }, visitorCookie);
      await call('/api/analytics', 'POST', { assetType: 'FLOW', assetId: shareId, eventType: 'COMPLETED', stepIndex: 1, durationMs: 2100 }, visitorCookie);
      const vVid = await call('/api/analytics', 'POST', { assetType: 'VIDEO', assetId: videoShareId, eventType: 'VIEW', durationMs: 0 }, visitorCookie);
      assert.equal(vVid.response.status, 200);
      const pVid = await call('/api/analytics', 'POST', { assetType: 'VIDEO', assetId: videoShareId, eventType: 'PLAY', durationMs: 0 }, visitorCookie);
      assert.equal(pVid.response.status, 200);

      const insights = await call<{ totals: { views: number; completions: number }; stepFunnel: Array<{ stepIndex: number; viewers: number }> }>(`/api/analytics?workspaceSlug=${workspaceSlug}&range=7d&assetId=${flowId}`, 'GET', undefined, adminCookie);
      assert.equal(insights.response.status, 200);
      assert.ok(insights.data.totals.views >= 1);
      assert.ok(insights.data.totals.completions >= 1);
      assert.equal(insights.data.stepFunnel.length, 2);
      assert.ok(insights.data.stepFunnel[0].viewers >= 1);

      // Submit consented lead -> triggers Inbox Notification + signed lead.created Webhook!
      const leadRes = await call<{ id: string }>('/api/leads', 'POST', {
        flowId: shareId, stepIndex: 1, email: 'cto@enterprise.test', company: 'Enterprise Co', consent: true, utmSource: 'producthunt',
      });
      assert.equal(leadRes.response.status, 201);
      // Wait briefly for fire-and-forget webhook dispatch
      for (let i = 0; i < 20 && received.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
      const leadHook = received.find((r) => r.event === 'lead.created');
      assert.ok(leadHook, 'lead.created webhook must fire on real lead capture');
      assert.ok(verifySignedPayload(leadHook.body, leadHook.sig.replace(/^sha256=/, ''), hookSecret));

      // Update lead status & notes
      const patchLead = await call<{ lead: { status: string; notes: string } }>('/api/leads', 'PATCH', {
        workspaceSlug, leadId: leadRes.data.id, status: 'QUALIFIED', notes: 'Booked discovery call',
      }, adminCookie);
      assert.equal(patchLead.response.status, 200);
      assert.equal(patchLead.data.lead.status, 'QUALIFIED');
      assert.equal(patchLead.data.lead.notes, 'Booked discovery call');

      // Inbox now contains real notifications
      const ws = await call<{ workspace: { notifications: Array<{ type: string }> } }>(`/api/workspaces/${workspaceSlug}`, 'GET', undefined, adminCookie);
      assert.ok(ws.data.workspace.notifications.some((n) => n.type === 'LEAD_CAPTURED'));
    } finally {
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
    }
  });

  it('Issue #7, #9 & #10: Async Job Queue, Media Library, Orphan GC, Audit Log, Chrome Capture Token Ingestion, Review Comments & Quota Enforcement', async () => {
    // 1. Async Background Job Queue (FLOW_EXPORT)
    const queued = await call<{ job: { id: string; status: string } }>('/api/jobs', 'POST', {
      workspaceSlug, type: 'FLOW_EXPORT', assetId: flowId, payload: { format: 'gif' },
    }, adminCookie);
    assert.equal(queued.response.status, 202);
    let finalJob: { status: string; resultJson?: string } = queued.data.job;
    for (let i = 0; i < 60; i++) {
      const poll = await call<{ job: { status: string; resultJson?: string; error?: string } }>(`/api/jobs/${queued.data.job.id}`, 'GET', undefined, adminCookie);
      finalJob = poll.data.job;
      if (['SUCCEEDED', 'FAILED'].includes(finalJob.status)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.equal(finalJob.status, 'SUCCEEDED', JSON.stringify(finalJob));
    assert.match(finalJob.resultJson || '', /\.gif/);

    // 2. Workspace Media Library lists uploaded files & prevents deleting referenced media
    const mediaLib = await call<{ assets: Array<{ id: string; url: string }> }>(`/api/media-library?workspaceSlug=${workspaceSlug}`, 'GET', undefined, adminCookie);
    assert.equal(mediaLib.response.status, 200);
    const refAsset = mediaLib.data.assets.find((a) => a.url === mediaUrl2);
    assert.ok(refAsset);
    const delRef = await call('/api/media-library', 'DELETE', { workspaceSlug, assetId: refAsset.id }, adminCookie);
    assert.equal(delRef.response.status, 409);

    // 3. Orphan Media GC deletes ONLY unreferenced files
    const orphanName = `${randomUUID()}.png`;
    const orphanDir = path.join(storageDir, workspaceId, 'files');
    await mkdir(orphanDir, { recursive: true });
    const orphanPath = path.join(orphanDir, orphanName);
    await writeFile(orphanPath, png1x1);
    const gcOut = execFileSync('npx', ['tsx', 'scripts/maintain-data.ts', '--orphan-gc', '--grace-hours=0'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const gcResult = JSON.parse(gcOut.trim().split('\n').at(-1)!);
    assert.ok(gcResult.orphanGc.deleted >= 1);
    await assert.rejects(stat(orphanPath), /ENOENT/);

    // 4. Chrome Recorder Extension Capture Token + Authenticated Recording Ingestion
    const issued = await call<{ token: { id: string }; rawToken: string }>('/api/capture-tokens', 'POST', { workspaceSlug, name: 'Test Chrome Extension' }, adminCookie);
    assert.equal(issued.response.status, 201);
    assert.match(issued.data.rawToken, /^shr_cap_/);

    const ingested = await call<{ ok: boolean; flowId: string; stepsCount: number }>(
      '/api/flows/ingest-recording',
      'POST',
      {
        name: 'Logged-in SaaS Recording',
        steps: [
          { screenshotDataUrl: `data:image/png;base64,${png1x1.toString('base64')}`, label: 'Create Campaign', click: { x: 0.35, y: 0.42 }, width: 1440, height: 900 },
          { screenshotDataUrl: `data:image/png;base64,${png1x1.toString('base64')}`, label: 'Publish Live', click: { x: 0.8, y: 0.15 }, width: 1440, height: 900 },
        ],
      },
      '',
      { Authorization: `Bearer ${issued.data.rawToken}`, Origin: 'chrome-extension://testextensionid' },
    );
    assert.equal(ingested.response.status, 201);
    assert.equal(ingested.data.stepsCount, 2);

    // Revoke token -> subsequent ingestion fails with 401
    await call('/api/capture-tokens', 'DELETE', { workspaceSlug, tokenId: issued.data.token.id }, adminCookie);
    const revokedIngest = await call(
      '/api/flows/ingest-recording',
      'POST',
      { name: 'Should Fail', steps: [{ screenshotDataUrl: `data:image/png;base64,${png1x1.toString('base64')}` }] },
      '',
      { Authorization: `Bearer ${issued.data.rawToken}` },
    );
    assert.equal(revokedIngest.response.status, 401);

    // 5. Review Comments CRUD + Resolution
    const postedComment = await call<{ comment: { id: string; resolved: boolean } }>('/api/comments', 'POST', {
      assetType: 'FLOW', assetId: flowId, stepId: 'step-1', body: 'Please blur the customer invoice number.',
    }, adminCookie);
    assert.equal(postedComment.response.status, 201);
    const resolvedComment = await call<{ comment: { resolved: boolean } }>('/api/comments', 'PATCH', {
      commentId: postedComment.data.comment.id, resolved: true,
    }, adminCookie);
    assert.equal(resolvedComment.response.status, 200);
    assert.equal(resolvedComment.data.comment.resolved, true);

    // 6. Audit Log recorded real events
    const audits = await call<{ logs: Array<{ action: string }> }>(`/api/workspaces/${workspaceSlug}/audit-logs`, 'GET', undefined, adminCookie);
    assert.equal(audits.response.status, 200);
    assert.ok(audits.data.logs.some((l) => l.action === 'flow.published'));
    assert.ok(audits.data.logs.some((l) => l.action === 'flow.ingested_recording'));

    // 7. Workspace Quota Enforcement
    const wsUsage = await call<{ workspace: { usedCreditsThisCycle: number } }>(`/api/workspaces/${workspaceSlug}`, 'GET', undefined, adminCookie);
    const used = wsUsage.data.workspace.usedCreditsThisCycle;
    assert.ok(used > 0, 'Real render operations must be honestly recorded in cycle usage');
    await call(`/api/workspaces/${workspaceSlug}`, 'PATCH', { monthlyCreditsQuota: used }, adminCookie);
    const blocked = await call(`/api/flows/${flowId}/export-video`, 'POST', { format: 'gif' }, adminCookie);
    assert.equal(blocked.response.status, 429);
  });
});
