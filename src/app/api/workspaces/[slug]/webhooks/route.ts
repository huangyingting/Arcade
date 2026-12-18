import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, workspaceAccess } from '@/lib/api';
import { encryptSecret } from '@/lib/crypto';
import { validateWebhookUrl, WEBHOOK_EVENTS } from '@/lib/webhooks';
import { recordAuditLog } from '@/lib/audit';

type Context = { params: Promise<{ slug: string }> };

export const GET = api<Context>(async (_request, { params }) => {
  const { workspace } = await workspaceAccess((await params).slug, false, true);
  const webhooks = await prisma.workspaceWebhook.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, name: true, url: true, format: true, eventsJson: true, enabled: true,
      lastStatus: true, lastError: true, lastDeliveredAt: true, createdAt: true,
      deliveries: { orderBy: { createdAt: 'desc' }, take: 10 },
    },
  });
  return NextResponse.json({ webhooks });
});

export const POST = api<Context>(async (request, { params }) => {
  const { workspace, user } = await workspaceAccess((await params).slug, true, true);
  const input = await body(request);
  const name = text(input.name, 'Webhook name', 120);
  const url = validateWebhookUrl(text(input.url, 'Webhook URL', 1000)).toString();
  const format = typeof input.format === 'string' && ['json', 'slack', 'feishu', 'hubspot'].includes(input.format) ? input.format : 'json';
  const events = Array.isArray(input.events)
    ? input.events.filter((e): e is string => typeof e === 'string' && (WEBHOOK_EVENTS as readonly string[]).includes(e))
    : ['lead.created', 'asset.published', 'export.completed'];
  if (!events.length) throw new HttpError(400, 'Select at least one webhook event.');

  const count = await prisma.workspaceWebhook.count({ where: { workspaceId: workspace.id } });
  if (count >= 15) throw new HttpError(400, 'At most 15 webhooks are allowed per workspace.');

  const rawSecret = `whsec_${randomBytes(24).toString('base64url')}`;
  const webhook = await prisma.workspaceWebhook.create({
    data: {
      workspaceId: workspace.id,
      name,
      url,
      encryptedSecret: encryptSecret(rawSecret),
      format,
      eventsJson: JSON.stringify(events),
      enabled: true,
    },
    select: { id: true, name: true, url: true, format: true, eventsJson: true, enabled: true, createdAt: true },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'webhook.created', targetType: 'WEBHOOK', targetId: webhook.id, metadata: { name, format, events } });
  // Return signing secret once on creation
  return NextResponse.json({ webhook, signingSecret: rawSecret }, { status: 201 });
});

export const PATCH = api<Context>(async (request, { params }) => {
  const { workspace, user } = await workspaceAccess((await params).slug, true, true);
  const input = await body(request);
  const id = text(input.id, 'Webhook ID', 100);
  const existing = await prisma.workspaceWebhook.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!existing) throw new HttpError(404, 'Webhook not found.');
  const data: Record<string, unknown> = {};
  if ('name' in input) data.name = text(input.name, 'Webhook name', 120);
  if ('url' in input) data.url = validateWebhookUrl(text(input.url, 'Webhook URL', 1000)).toString();
  if ('enabled' in input) data.enabled = Boolean(input.enabled);
  if ('format' in input && ['json', 'slack', 'feishu', 'hubspot'].includes(String(input.format))) data.format = input.format;
  if ('events' in input && Array.isArray(input.events)) {
    const valid = input.events.filter((e): e is string => typeof e === 'string' && (WEBHOOK_EVENTS as readonly string[]).includes(e));
    if (!valid.length) throw new HttpError(400, 'Select at least one webhook event.');
    data.eventsJson = JSON.stringify(valid);
  }
  const webhook = await prisma.workspaceWebhook.update({
    where: { id: existing.id },
    data,
    select: { id: true, name: true, url: true, format: true, eventsJson: true, enabled: true, lastStatus: true, lastError: true, lastDeliveredAt: true },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'webhook.updated', targetType: 'WEBHOOK', targetId: webhook.id });
  return NextResponse.json({ webhook });
});

export const DELETE = api<Context>(async (request, { params }) => {
  const { workspace, user } = await workspaceAccess((await params).slug, true, true);
  const input = await body(request);
  const id = text(input.id, 'Webhook ID', 100);
  const deleted = await prisma.workspaceWebhook.deleteMany({ where: { id, workspaceId: workspace.id } });
  if (!deleted.count) throw new HttpError(404, 'Webhook not found.');
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'webhook.deleted', targetType: 'WEBHOOK', targetId: id });
  return NextResponse.json({ ok: true });
});
