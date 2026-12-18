import http from 'node:http';
import https from 'node:https';
import { prisma } from '@/lib/prisma';
import { HttpError } from '@/lib/api';
import { decryptSecret, signPayload } from '@/lib/crypto';
import { resolvePublicUrl } from '@/lib/production-engine/public-network';

export const WEBHOOK_EVENTS = [
  'lead.created',
  'asset.published',
  'asset.unpublished',
  'export.completed',
  'member.added',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];
export type WebhookFormat = 'json' | 'slack' | 'feishu' | 'hubspot';

export function validateWebhookUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'Enter a valid webhook URL.');
  }
  const allowLoopback = process.env.ARCADE_ALLOW_LOOPBACK_WEBHOOKS === '1' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (!allowLoopback) {
    if (url.protocol !== 'https:') throw new HttpError(400, 'Webhooks require an HTTPS URL.');
    if (url.username || url.password) throw new HttpError(400, 'Webhook URLs must not contain credentials.');
  }
  return url;
}

export function formatWebhookPayload(
  format: WebhookFormat,
  eventType: string,
  workspaceName: string,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const timestamp = new Date().toISOString();
  if (format === 'slack') {
    const summary = typeof data.summary === 'string'
      ? data.summary
      : `${eventType} in ${workspaceName}: ${JSON.stringify(data).slice(0, 300)}`;
    return {
      text: `[Arcade Studio] ${summary}`,
      blocks: [
        { type: 'header', text: { type: 'plain_text', text: `Arcade Studio · ${eventType}` } },
        { type: 'section', text: { type: 'mrkdwn', text: `*Workspace:* ${workspaceName}\n${summary}` } },
        { type: 'context', elements: [{ type: 'mrkdwn', text: `Recorded at ${timestamp}` }] },
      ],
    };
  }
  if (format === 'feishu') {
    const summary = typeof data.summary === 'string'
      ? data.summary
      : `${eventType} (${workspaceName})`;
    return {
      msg_type: 'interactive',
      card: {
        header: { title: { tag: 'plain_text', content: `Arcade Studio · ${eventType}` }, template: 'orange' },
        elements: [
          { tag: 'markdown', content: `**Workspace:** ${workspaceName}\n${summary}\n\n\`${timestamp}\`` },
        ],
      },
    };
  }
  if (format === 'hubspot' && eventType === 'lead.created') {
    const fullName = String(data.fullName || '').trim();
    const [firstname, ...rest] = fullName.split(/\s+/);
    return {
      properties: {
        email: String(data.email || ''),
        firstname: firstname || '',
        lastname: rest.join(' '),
        company: String(data.company || ''),
        jobtitle: String(data.role || ''),
        hs_lead_status: 'NEW',
        arcade_source_flow: String(data.flowTitle || ''),
      },
    };
  }
  return { event: eventType, workspace: workspaceName, timestamp, data };
}

async function postPinnedWebhook(rawUrl: string, bodyString: string, signature: string, eventType: string) {
  const parsed = validateWebhookUrl(rawUrl);
  const allowLoopback = process.env.ARCADE_ALLOW_LOOPBACK_WEBHOOKS === '1' && ['127.0.0.1', 'localhost'].includes(parsed.hostname);
  const pinned = allowLoopback
    ? { url: parsed, address: { address: '127.0.0.1', family: 4 } }
    : await resolvePublicUrl(rawUrl);

  return new Promise<{ statusCode: number; ok: boolean; error?: string }>((resolve) => {
    const payloadBuf = Buffer.from(bodyString, 'utf8');
    const transport = pinned.url.protocol === 'https:' ? https : http;
    const req = transport.request(
      pinned.url,
      {
        method: 'POST',
        agent: false,
        lookup: (_host, opts, cb) => {
          if (opts.all) cb(null, [pinned.address]);
          else cb(null, pinned.address.address, pinned.address.family);
        },
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(payloadBuf.byteLength),
          'User-Agent': 'ArcadeStudio-Webhook/1.0',
          'X-Arcade-Event': eventType,
          'X-Arcade-Signature': `sha256=${signature}`,
        },
      },
      (res) => {
        res.resume();
        const code = res.statusCode || 502;
        resolve({
          statusCode: code,
          ok: code >= 200 && code < 300,
          ...(code >= 200 && code < 300 ? {} : { error: `Remote endpoint returned HTTP ${code}` }),
        });
      },
    );
    const timer = setTimeout(() => {
      req.destroy(new Error('Webhook delivery timed out (10s).'));
    }, 10_000);
    req.on('error', (err) => {
      clearTimeout(timer);
      resolve({ statusCode: 0, ok: false, error: err.message.slice(0, 300) });
    });
    req.on('close', () => clearTimeout(timer));
    req.write(payloadBuf);
    req.end();
  });
}

export async function deliverSingleWebhook(
  webhookId: string,
  eventType: string,
  workspaceName: string,
  data: Record<string, unknown>,
) {
  const hook = await prisma.workspaceWebhook.findUnique({ where: { id: webhookId } });
  if (!hook) throw new HttpError(404, 'Webhook not found.');
  const secret = decryptSecret(hook.encryptedSecret);
  const payload = formatWebhookPayload((hook.format as WebhookFormat) || 'json', eventType, workspaceName, data);
  const serialized = JSON.stringify(payload);
  const signature = signPayload(serialized, secret);
  const result = await postPinnedWebhook(hook.url, serialized, signature, eventType);

  await prisma.$transaction([
    prisma.workspaceWebhook.update({
      where: { id: hook.id },
      data: {
        lastStatus: result.statusCode || null,
        lastError: result.error ?? null,
        lastDeliveredAt: new Date(),
      },
    }),
    prisma.workspaceWebhookDelivery.create({
      data: {
        webhookId: hook.id,
        workspaceId: hook.workspaceId,
        eventType,
        statusCode: result.statusCode || null,
        ok: result.ok,
        error: result.error ?? null,
        payloadPreview: serialized.slice(0, 1000),
      },
    }),
  ]);
  return result;
}

export async function dispatchWorkspaceEvent(
  workspaceId: string,
  workspaceName: string,
  eventType: WebhookEventType,
  data: Record<string, unknown>,
) {
  try {
    const hooks = await prisma.workspaceWebhook.findMany({
      where: { workspaceId, enabled: true },
      select: { id: true, eventsJson: true },
    });
    const matching = hooks.filter((h) => {
      try {
        const events = JSON.parse(h.eventsJson);
        return Array.isArray(events) && events.includes(eventType);
      } catch {
        return false;
      }
    });
    await Promise.allSettled(
      matching.map((h) => deliverSingleWebhook(h.id, eventType, workspaceName, data)),
    );
  } catch (error) {
    console.warn('Webhook dispatch skipped:', error instanceof Error ? error.message : error);
  }
}
