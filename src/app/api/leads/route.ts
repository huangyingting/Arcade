import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, integer, text, throttle, workspaceAccess, workspaceQuery } from '@/lib/api';
import { isValidAccountEmail } from '@/lib/account-admission/policy';
import { publishedFlow } from '@/lib/published';
import { checkShareGate } from '@/lib/share-access';
import { createInboxNotification, recordAuditLog } from '@/lib/audit';
import { dispatchWorkspaceEvent } from '@/lib/webhooks';
import { trySendEmail } from '@/lib/email';
import type { FlowStep } from '@/types/domain';

const LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'ARCHIVED'] as const;

export const GET = api(async (request) => {
  const { workspace } = await workspaceAccess(workspaceQuery(request), false, true);
  const leads = await prisma.leadCapture.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: 'desc' }, take: 500 });
  return NextResponse.json({ leads });
});

export const POST = api(async (request) => {
  const input = await body(request);
  const flow = await publishedFlow(text(input.flowId, 'Published demo', 100));
  const gate = await checkShareGate('FLOW', flow.shareId, flow.shareSettingsJson);
  if (!gate.allowed) {
    throw new HttpError(gate.reason === 'expired' ? 410 : 403, gate.reason === 'expired' ? 'This shared demo has expired.' : 'Unlock this shared demo before submitting a form.');
  }
  const steps: FlowStep[] = JSON.parse(flow.stepsJson);
  const stepIndex = integer(input.stepIndex, 'Step index', 0, Math.max(0, steps.length - 1));
  if (steps[stepIndex]?.chapter?.interactionMode !== 'form') throw new HttpError(400, 'This demo does not collect leads at this step.');
  if (input.consent !== true) throw new HttpError(400, 'Consent is required to submit your contact information.');
  const email = text(input.email, 'Email', 254).toLowerCase();
  if (!isValidAccountEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
  await throttle(`lead:${createHash('sha256').update(flow.id + email).digest('hex')}`, 3, 3600);
  const fields = steps[stepIndex].chapter?.formFields || [];
  for (const field of fields.filter((f) => f.required)) text(input[field.key], field.label, 254);

  const fullName = text(input.fullName, 'Name', 200, false) || null;
  const company = text(input.company, 'Company', 200, false) || null;
  const role = text(input.role, 'Role', 200, false) || null;
  const utmSource = text(input.utmSource, 'UTM source', 200, false) || null;
  const referrer = (text(input.referrer, 'Referrer', 500, false) || request.headers.get('referer')?.slice(0, 500)) || null;

  const lead = await prisma.leadCapture.create({
    data: {
      workspaceId: flow.workspaceId,
      flowId: flow.id,
      flowTitle: flow.name,
      email,
      fullName,
      company,
      role,
      utmSource,
      referrer,
      stepsCompleted: stepIndex + 1,
      totalSteps: steps.length,
      syncedToCrm: false,
      consentAt: new Date(),
    },
  });

  const workspace = await prisma.workspace.findUnique({
    where: { id: flow.workspaceId },
    include: { members: { where: { role: { in: ['OWNER', 'ADMIN'] } }, include: { user: { select: { email: true } } }, take: 5 } },
  });
  if (workspace) {
    const label = fullName ? `${fullName} (${email})` : email;
    await createInboxNotification({
      workspaceId: workspace.id,
      type: 'LEAD_CAPTURED',
      title: `New lead from "${flow.name}"`,
      body: `${label}${company ? ` · ${company}` : ''} submitted contact details at step ${stepIndex + 1}/${steps.length}.`,
      actionUrl: `/workspaces/${workspace.slug}/leads`,
    });
    void dispatchWorkspaceEvent(workspace.id, workspace.name, 'lead.created', {
      leadId: lead.id,
      email,
      fullName,
      company,
      role,
      flowId: flow.id,
      flowTitle: flow.name,
      utmSource,
      summary: `New lead ${label}${company ? ` (${company})` : ''} from "${flow.name}"`,
    });
    const ownerEmail = workspace.members[0]?.user?.email;
    if (ownerEmail) {
      void trySendEmail({
        to: ownerEmail,
        subject: `[Arcade Studio] New lead from "${flow.name}"`,
        text: `A viewer submitted their contact details with explicit consent.\n\nEmail: ${email}\nName: ${fullName || 'Not provided'}\nCompany: ${company || 'Not provided'}\nWalkthrough: ${flow.name}\nProgress: Step ${stepIndex + 1} of ${steps.length}`,
      });
    }
  }
  return NextResponse.json({ ok: true, id: lead.id }, { status: 201 });
});

export const PATCH = api(async (request) => {
  const input = await body(request);
  const { workspace, user } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true, true);
  const leadId = text(input.leadId, 'Lead ID', 100);
  const existing = await prisma.leadCapture.findFirst({ where: { id: leadId, workspaceId: workspace.id } });
  if (!existing) throw new HttpError(404, 'Lead not found.');
  const data: Record<string, unknown> = {};
  if ('status' in input) {
    const next = text(input.status, 'Lead status', 20).toUpperCase();
    if (!LEAD_STATUSES.includes(next as (typeof LEAD_STATUSES)[number])) throw new HttpError(400, 'Invalid lead status.');
    data.status = next;
  }
  if ('notes' in input) {
    data.notes = text(input.notes, 'Notes', 4000, false);
  }
  const lead = await prisma.leadCapture.update({ where: { id: existing.id }, data });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'lead.updated', targetType: 'LEAD', targetId: lead.id, metadata: { status: lead.status } });
  return NextResponse.json({ lead });
});
