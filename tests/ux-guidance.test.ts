import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { chromium } from 'playwright';
import { generateQrMatrix, generateQrSvg } from '../src/lib/qrcode';
import { blankStep } from '../src/lib/content';

const root = process.cwd();
const password = `UxSuite-${randomBytes(16).toString('hex')}!`;
const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let temp = '';
let base = '';
let server: ChildProcess | undefined;
let logs = '';
let cookie = '';
let workspaceSlug = '';
let flowId = '';
let shareId = '';
let videoId = '';

async function call<T = any>(route: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${base}${route}`, {
    method,
    redirect: 'manual',
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const raw = await response.text();
  let data: T;
  try { data = raw ? JSON.parse(raw) : ({} as T); } catch { data = raw as unknown as T; }
  return { response, data };
}

describe('Issues #38-#41 UX, Guided Mode, Manual Video & QR Share E2E', { concurrency: false, timeout: 240000 }, () => {
  before(async () => {
    temp = await mkdtemp(path.join(tmpdir(), 'showreel-ux-'));
    const listener = createServer();
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const port = (listener.address() as { port: number }).port;
    await new Promise<void>((resolve) => listener.close(() => resolve()));

    base = `http://127.0.0.1:${port}`;
    const dbUrl = `file:${path.join(temp, 'ux.db')}`;
    const storageDir = path.join(temp, 'storage');
    const env: NodeJS.ProcessEnv = {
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
    };

    execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: root, env, stdio: 'pipe' });
    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout?.on('data', (d) => { logs += d.toString(); });
    server.stderr?.on('data', (d) => { logs += d.toString(); });

    let ready = false;
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`${base}/api/health`)).ok) { ready = true; break; } } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(ready, `Server failed to start: ${logs}`);

    const setupRes = await fetch(`${base}/api/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'UX Admin', email: 'ux@showreel.test', password, workspaceName: 'UX Studio' }),
    });
    assert.equal(setupRes.status, 201, `Setup failed: ${logs}`);
    const setupData = await setupRes.json() as any;
    workspaceSlug = setupData.workspace.slug;
    const setCookie = setupRes.headers.getSetCookie().find((c) => c.startsWith('next-auth.session-token='));
    cookie = setCookie ? setCookie.split(';')[0] : '';
    assert.ok(cookie);
  });

  after(async () => {
    if (server?.pid && server.exitCode === null) {
      server.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => { server?.kill('SIGKILL'); resolve(); }, 5000);
        server?.once('exit', () => { clearTimeout(t); resolve(); });
      });
    }
    if (temp) await rm(temp, { recursive: true, force: true });
  });

  it('1. Local zero-dependency QR Code generator produces valid ISO finder patterns and SVG (#41)', () => {
    const short = generateQrMatrix('https://showreel.app/share/abc123');
    assert.ok(short.version >= 2 && short.size === short.version * 4 + 17);
    // Verify 7x7 top-left, top-right, and bottom-left finder centers are dark
    assert.equal(short.matrix[3][3], true);
    assert.equal(short.matrix[3][short.size - 4], true);
    assert.equal(short.matrix[short.size - 4][3], true);
    // Verify dark module at (size - 8, 8)
    assert.equal(short.matrix[short.size - 8][8], true);

    const svg = generateQrSvg('https://showreel.app/share/abc123?autoplay=1&company=Acme');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(svg, /<path d="M/);

    assert.throws(() => generateQrMatrix('x'.repeat(300)), /exceeds supported length/);
  });

  it('2. Manual Launch Video creation succeeds without AI while AI mode still enforces 503 (#39)', async () => {
    const aiFail = await call('/api/prompt-videos', 'POST', { workspaceSlug, prompt: 'Needs AI' });
    assert.equal(aiFail.response.status, 503);

    const manualOk = await call('/api/prompt-videos', 'POST', {
      workspaceSlug,
      mode: 'manual',
      name: 'Manual Product Film',
      prompt: 'Three-scene manual launch story',
      durationSec: 15,
      aspectRatio: '16:9',
    });
    assert.equal(manualOk.response.status, 201, JSON.stringify(manualOk.data));
    videoId = manualOk.data.video.id;
    const scenes = JSON.parse(manualOk.data.video.scenesJson);
    assert.equal(scenes.length, 3);
    assert.equal(scenes[0].archetype, 'HERO_SPLIT');
    assert.equal(scenes[2].archetype, 'END_CARD_CTA');
  });

  it('3. Playwright E2E verifies Checklist, Coachmark Guide, Shortcuts, Preview, Share QR, Autoplay & Click-Hint Nudge (#38-#41)', async () => {
    // Prepare a real 2-step flow with an uploaded screenshot + hotspot
    const created = await call('/api/flows', 'POST', { workspaceSlug, name: 'Guided UX Demo' });
    assert.equal(created.response.status, 201);
    flowId = created.data.flow.id;
    shareId = created.data.flow.shareId;

    const up = await call<{ url: string }>('/api/uploads', 'POST', {
      workspaceSlug,
      filename: 'stage.png',
      dataUrl: `data:image/png;base64,${png1x1.toString('base64')}`,
    });
    assert.equal(up.response.status, 201);

    const step1 = {
      ...blankStep(0),
      title: 'Click Start Button',
      type: 'IMAGE' as const,
      mediaUrl: up.data.url,
      durationSec: 2,
      hotspots: [{ id: 'hs-1', x: 0.7, y: 0.5, style: 'beacon' as const, color: '#b95030', tooltipText: 'Tap here', tooltipPosition: 'bottom' as const, trigger: 'click' as const, targetType: 'next_step' as const }],
      areas: [{ id: 'mask-1', mode: 'blur' as const, x: 0.1, y: 0.1, width: 0.2, height: 0.1, intensity: 14 }],
    };
    const step2 = {
      ...blankStep(1),
      title: 'Done Step',
      type: 'IMAGE' as const,
      mediaUrl: up.data.url,
      durationSec: 2,
    };
    const patched = await call(`/api/flows/${flowId}`, 'PATCH', {
      steps: [step1, step2],
      status: 'PUBLISHED',
      publishSnapshot: true,
    });
    assert.equal(patched.response.status, 200);

    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const [cookieName, cookieValue] = cookie.split('=');
      await context.addCookies([{ name: cookieName, value: cookieValue, url: base }]);
      const page = await context.newPage();

      // A. Workspace Home shows Getting Started Checklist (#40) & enables Manual Video creation (#39)
      await page.goto(`${base}/workspaces/${workspaceSlug}`, { waitUntil: 'networkidle' });
      await page.getByText('Quick start guide').waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Hide setup guide' }).click();
      await page.getByRole('button', { name: /Show setup guide/ }).waitFor({ timeout: 5000 });

      // B. Flow Studio: Coachmark Guide, Keyboard Shortcuts, Duplicate Step, Live Preview, Share/QR Modal (#38, #40, #41)
      await page.goto(`${base}/flows/${flowId}/edit`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Guide/ }).click();
      await page.getByText(/Guided mode · 1 \//).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'Close guide' }).click();

      // Keyboard shortcuts modal via '?'
      await page.keyboard.press('?');
      await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor({ timeout: 5000 });
      await page.keyboard.press('Escape');

      // Duplicate active step button
      await page.getByRole('button', { name: 'Duplicate step' }).click();
      await page.getByText('Story / 3 steps').waitFor({ timeout: 5000 });

      // Live Preview mode inside Flow Studio
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      await page.getByText(/Interactive preview — Step/).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'Back to editor' }).click();

      // Share / QR modal renders local SVG QR code & autoplay iframe URL
      await page.getByRole('button', { name: /Share \/ QR/ }).click();
      const shareDialog = page.getByRole('dialog', { name: 'Share and embed' });
      await shareDialog.waitFor({ timeout: 5000 });
      assert.equal(await shareDialog.locator('svg[aria-label="QR code"]').count(), 1);
      await shareDialog.getByText(/Start in Guided Autoplay/).click();
      const urlVal = await shareDialog.getByLabel('Direct share URL').inputValue();
      assert.match(urlVal, /autoplay=1/);
      await shareDialog.getByRole('button', { name: 'Close share dialog' }).click();

      // C. Launch Video Studio: Play all scenes live storyboard preview (#39)
      await page.goto(`${base}/prompt-videos/custom/${videoId}/edit`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Play all scenes/ }).click();
      await page.getByText(/Live storyboard playback/).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: /Stop preview/ }).click();

      // D. Published Flow Viewer: Click-Hint Hotspot Pulse Nudge, Autoplay & Fullscreen (#41)
      await page.goto(`${base}/share/${shareId}`, { waitUntil: 'networkidle' });
      // Click on image stage away from hotspot -> shows click-hint pulse nudge
      const stageImg = page.locator('img[alt="Click Start Button"]');
      const box = await stageImg.boundingBox();
      assert.ok(box);
      await page.mouse.click(box.x + 15, box.y + 15);
      await page.getByText('Click the highlighted target to continue').waitFor({ timeout: 5000 });

      // Fullscreen button exists and Autoplay button advances to step 2
      assert.equal(await page.getByRole('button', { name: /fullscreen/i }).count(), 1);
      await page.getByRole('button', { name: /Autoplay/ }).click();
      await page.getByText('2 / 2').waitFor({ timeout: 8000 });
    } finally {
      await browser.close();
    }
  });
});
