import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import http from 'node:http';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { blankStep } from '../src/lib/content';

const root = process.cwd();
const password = `AiSuite-${randomBytes(16).toString('hex')}!`;
const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let temp = '';
let base = '';
let mockAiBase = '';
let mockAiServer: http.Server | undefined;
let server: ChildProcess | undefined;
let db: PrismaClient;
let logs = '';
let cookie = '';
let workspaceSlug = '';
let flowId = '';
let imageStepId = '';
let videoStepId = '';
let mp3Fixture: Buffer;
let mp4Fixture: Buffer;

async function call<T = any>(route: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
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

describe('Issues #34-#36 AI Capabilities E2E (OpenAI-Compatible LLM/Vision/TTS/Whisper)', { concurrency: false, timeout: 240000 }, () => {
  before(async () => {
    temp = await mkdtemp(path.join(tmpdir(), 'showreel-ai-'));
    const mp3Path = path.join(temp, 'tts.mp3');
    const mp4Path = path.join(temp, 'demo.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.6', '-c:a', 'libmp3lame', mp3Path]);
    execFileSync('ffmpeg', [
      '-v', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=#1f281d:s=320x180:d=1.6',
      '-f', 'lavfi', '-i', 'sine=frequency=520:duration=1.6',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', mp4Path,
    ]);
    mp3Fixture = await readFile(mp3Path);
    mp4Fixture = await readFile(mp4Path);

    // Local loopback OpenAI-compatible mock server exercising real HTTP transport
    mockAiServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks);
        if (req.url === '/v1/chat/completions') {
          const payload = JSON.parse(raw.toString('utf8'));
          const systemText = String(payload.messages?.[0]?.content || '');
          const isPii = systemText.includes('privacy auditor');
          const content = isPii
            ? JSON.stringify({ regions: [{ label: 'Customer Email', x: 0.12, y: 0.22, width: 0.35, height: 0.08 }, { label: 'Out of bounds test', x: 0.9, y: 0.95, width: 0.4, height: 0.2 }] })
            : JSON.stringify({
                title: 'Configure team webhook',
                tooltipText: 'Click Add Webhook',
                calloutTitle: 'Real-time CRM alerts',
                calloutBody: 'Stream verified leads directly to Slack or Feishu with HMAC signatures.',
                voiceoverScript: 'Click Add Webhook to stream verified leads straight to your CRM.',
              });
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ choices: [{ message: { content } }] }));
          return;
        }
        if (req.url === '/v1/audio/speech') {
          res.writeHead(200, { 'content-type': 'audio/mpeg' });
          res.end(mp3Fixture);
          return;
        }
        if (req.url === '/v1/audio/transcriptions') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            text: 'Welcome to Showreel settings. Next enable webhook notifications.',
            language: 'en',
            duration: 1.6,
            segments: [
              { start: 0.0, end: 0.8, text: 'Welcome to Showreel settings.' },
              { start: 0.8, end: 1.6, text: 'Next enable webhook notifications.' },
            ],
          }));
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });
    await new Promise<void>((resolve) => mockAiServer!.listen(0, '127.0.0.1', resolve));
    const aiPort = (mockAiServer.address() as { port: number }).port;
    mockAiBase = `http://127.0.0.1:${aiPort}/v1`;

    const listener = createServer();
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const port = (listener.address() as { port: number }).port;
    await new Promise<void>((resolve) => listener.close(() => resolve()));

    base = `http://127.0.0.1:${port}`;
    const dbUrl = `file:${path.join(temp, 'ai.db')}`;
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
      AZURE_SPEECH_KEY: '',
      AZURE_SPEECH_REGION: '',
      OPENAI_API_KEY: 'sk-local-e2e',
      OPENAI_BASE_URL: mockAiBase,
      OPENAI_MODEL: 'gpt-4o-mini',
      OPENAI_VISION_MODEL: 'gpt-4o',
      OPENAI_TTS_BASE_URL: mockAiBase,
      OPENAI_TTS_API_KEY: 'sk-local-e2e',
      OPENAI_TTS_MODEL: 'gpt-4o-mini-tts',
      OPENAI_STT_BASE_URL: mockAiBase,
      OPENAI_STT_API_KEY: 'sk-local-e2e',
      OPENAI_STT_MODEL: 'whisper-1',
    };

    execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: root, env, stdio: 'pipe' });
    db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: dbUrl }) });
    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    server.stdout?.on('data', (d) => { logs += d.toString(); });
    server.stderr?.on('data', (d) => { logs += d.toString(); });
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`${base}/api/health`);
        if (res.ok) break;
      } catch { /* booting */ }
      await new Promise((r) => setTimeout(r, 500));
    }

    // Initialize first admin & workspace via /api/setup
    const setupRes = await fetch(`${base}/api/setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'AI Admin', email: 'ai@showreel.test', password, workspaceName: 'AI Studio' }),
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
    mockAiServer?.closeAllConnections?.();
    await new Promise<void>((resolve) => {
      if (!mockAiServer) return resolve();
      mockAiServer.close(() => resolve());
    });
    await db?.$disconnect();
    if (temp) await rm(temp, { recursive: true, force: true });
  });

  it('1. Capabilities API advertises OpenAI-compatible AI, Vision, TTS, and Whisper STT (#34)', async () => {
    const { response, data } = await call('/api/capabilities');
    assert.equal(response.status, 200);
    assert.equal(data.ai, true);
    assert.equal(data.aiProvider, 'openai-compatible');
    assert.equal(data.vision, true);
    assert.equal(data.speech, true);
    assert.equal(data.speechProvider, 'openai-tts');
    assert.equal(data.stt, true);
    assert.equal(data.sttProvider, 'openai-whisper');
  });

  it('2. Vision AI authors screenshot copy and auto-detects clamped PII blur masks (#35)', async () => {
    const created = await call('/api/flows', 'POST', { workspaceSlug, name: 'Vision Walkthrough' });
    assert.equal(created.response.status, 201);
    flowId = created.data.flow.id;

    // Upload real PNG and attach to step 1
    const form = new FormData();
    form.set('workspaceSlug', workspaceSlug);
    form.set('file', new Blob([png1x1], { type: 'image/png' }), 'screen.png');
    const uploadRes = await fetch(`${base}/api/uploads`, { method: 'POST', headers: { cookie }, body: form });
    assert.equal(uploadRes.status, 201);
    const { url: imgUrl } = await uploadRes.json() as { url: string };

    const step0 = {
      ...blankStep(0),
      title: 'Initial screen',
      type: 'IMAGE' as const,
      mediaUrl: imgUrl,
      hotspots: [{ id: 'h1', x: 0.5, y: 0.5, tooltipText: 'Old', action: 'next' as const, style: 'pulse' as const, color: '#B95030' }],
    };
    imageStepId = step0.id;
    const patched = await call(`/api/flows/${flowId}`, 'PATCH', { steps: [step0] });
    assert.equal(patched.response.status, 200, JSON.stringify(patched.data));

    // Vision mode: author
    const authored = await call(`/api/flows/${flowId}/ai-vision`, 'POST', { stepId: imageStepId, mode: 'author' });
    assert.equal(authored.response.status, 200);
    assert.equal(authored.data.step.title, 'Configure team webhook');
    assert.equal(authored.data.step.hotspots[0].tooltipText, 'Click Add Webhook');
    assert.equal(authored.data.step.callouts[0].title, 'Real-time CRM alerts');
    assert.match(authored.data.step.voiceover.script, /Add Webhook/);

    // Vision mode: redact-pii
    const redacted = await call(`/api/flows/${flowId}/ai-vision`, 'POST', { stepId: imageStepId, mode: 'redact-pii' });
    assert.equal(redacted.response.status, 200);
    assert.equal(redacted.data.detectedCount, 2);
    assert.equal(redacted.data.step.areas.length, 2);
    for (const area of redacted.data.step.areas) {
      assert.equal(area.mode, 'blur');
      assert.ok(area.x >= 0 && area.x + area.width <= 1.0001);
      assert.ok(area.y >= 0 && area.y + area.height <= 1.0001);
    }
  });

  it('3. Whisper STT transcribes MP4 and auto-splits video into FFmpeg screenshot steps (#36)', async () => {
    // Upload real MP4 and add VIDEO step
    const form = new FormData();
    form.set('workspaceSlug', workspaceSlug);
    form.set('file', new Blob([mp4Fixture], { type: 'video/mp4' }), 'clip.mp4');
    const uploadRes = await fetch(`${base}/api/uploads`, { method: 'POST', headers: { cookie }, body: form });
    assert.equal(uploadRes.status, 201);
    const { url: videoUrl } = await uploadRes.json() as { url: string };

    const flowRes = await call(`/api/flows/${flowId}`);
    const steps = JSON.parse(flowRes.data.flow.stepsJson);
    const videoStepObj = {
      ...blankStep(steps.length),
      title: 'Raw recording',
      type: 'VIDEO' as const,
      mediaUrl: videoUrl,
      durationSec: 2,
    };
    videoStepId = videoStepObj.id;
    steps.push(videoStepObj);
    const patched = await call(`/api/flows/${flowId}`, 'PATCH', { steps });
    assert.equal(patched.response.status, 200, JSON.stringify(patched.data));

    // Mode 1: caption
    const captioned = await call(`/api/flows/${flowId}/transcribe`, 'POST', { stepId: videoStepId, mode: 'caption' });
    assert.equal(captioned.response.status, 200);
    const videoStep = captioned.data.steps.find((s: any) => s.id === videoStepId);
    assert.match(videoStep.voiceover.script, /webhook notifications/);

    // Mode 2: split-steps
    const split = await call(`/api/flows/${flowId}/transcribe`, 'POST', { stepId: videoStepId, mode: 'split-steps' });
    assert.equal(split.response.status, 200);
    assert.equal(split.data.createdStepsCount, 2);
    const newImageSteps = split.data.steps.slice(-2);
    for (const s of newImageSteps) {
      assert.equal(s.type, 'IMAGE');
      assert.match(s.mediaUrl, /^\/api\/media\/.*\/captures\/.*\.png$/);
      const mediaCheck = await fetch(`${base}${s.mediaUrl}`, { headers: { cookie } });
      assert.equal(mediaCheck.status, 200);
      assert.equal(mediaCheck.headers.get('content-type'), 'image/png');
    }

    // OpenAI TTS synthesis via /api/tts
    const tts = await call('/api/tts', 'POST', { workspaceSlug, script: 'Narration powered by OpenAI TTS.', voiceId: 'ava-natural' });
    assert.equal(tts.response.status, 200, JSON.stringify(tts.data));
    assert.equal(tts.data.provider, 'openai-tts');
    assert.match(tts.data.audioUrl, /^\/api\/media\/.*\/audio\/.*\.mp3$/);
  });
});
