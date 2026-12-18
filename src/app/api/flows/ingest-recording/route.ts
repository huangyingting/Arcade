import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { HttpError, readBytes, text, throttle, workspaceAccess } from '@/lib/api';
import { hashOpaqueToken } from '@/lib/account-admission/tokens';
import { brandAccent, brandKitForWorkspace } from '@/lib/assets';
import { defaultDesign } from '@/lib/content';
import { withWorkspaceStorage, writeAsset } from '@/lib/production-engine/storage';
import { indexMediaAsset, resolveTeamId } from '@/lib/workspace-context';
import { createInboxNotification, recordAuditLog } from '@/lib/audit';
import type { FlowStep } from '@/types/domain';

const MAX_INGEST_BYTES = 45 * 1024 * 1024; // Up to 30 captured frames

function decodeImageDataUrl(dataUrl: string): { buffer: Buffer; ext: 'png' | 'jpg' | 'webp'; mime: string } {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(dataUrl);
  if (!match) throw new HttpError(400, 'Each recorded step must include a valid PNG, JPEG, or WebP screenshot.');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) {
    throw new HttpError(413, 'Captured screenshot exceeds 8 MB limit.');
  }
  const isPng = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp = buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!isPng && !isJpg && !isWebp) throw new HttpError(415, 'Screenshot bytes did not match PNG, JPEG, or WebP.');
  return {
    buffer,
    ext: isPng ? 'png' : isJpg ? 'jpg' : 'webp',
    mime: isPng ? 'image/png' : isJpg ? 'image/jpeg' : 'image/webp',
  };
}

// Handles Bearer-authenticated Chrome MV3 extension uploads (without cookies, so CORS is explicit and safe)
// as well as same-origin session uploads.
export async function OPTIONS(request: Request) {
  const origin = request.headers.get('origin') || '';
  const allow = origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://');
  return new NextResponse(null, {
    status: 204,
    headers: allow ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '600',
    } : {},
  });
}

export async function POST(request: Request) {
  const origin = request.headers.get('origin') || '';
  const corsHeaders: Record<string, string> =
    origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://')
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
      : {};

  try {
    const authHeader = request.headers.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    let workspaceId = '';
    let workspaceSlug = '';
    let userId = '';
    let userEmail = '';

    const raw = await readBytes(request, MAX_INGEST_BYTES);
    let input: Record<string, unknown>;
    try {
      input = JSON.parse(raw.toString('utf8'));
    } catch {
      throw new HttpError(400, 'Invalid JSON recording payload.');
    }

    if (bearer) {
      const tokenHash = hashOpaqueToken(bearer);
      const token = await prisma.captureToken.findUnique({
        where: { tokenHash },
        include: { workspace: true, user: { select: { id: true, email: true, disabledAt: true } } },
      });
      if (!token || token.revokedAt || token.user.disabledAt || (token.expiresAt && token.expiresAt <= new Date())) {
        throw new HttpError(401, 'Capture token is invalid, expired, or revoked.');
      }
      const member = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: token.workspaceId, userId: token.userId } },
      });
      if (!member || !['OWNER', 'ADMIN', 'EDITOR'].includes(member.role)) {
        throw new HttpError(403, 'Capture token owner no longer has edit access to this workspace.');
      }
      workspaceId = token.workspaceId;
      workspaceSlug = token.workspace.slug;
      userId = token.user.id;
      userEmail = token.user.email;
      await prisma.captureToken.update({ where: { id: token.id }, data: { lastUsedAt: new Date() } });
    } else {
      const expected = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
      if ((origin && origin !== new URL(expected).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        throw new HttpError(403, 'Cross-origin requests require a valid capture Bearer token.');
      }
      const access = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true);
      workspaceId = access.workspace.id;
      workspaceSlug = access.workspace.slug;
      userId = access.user.id;
      userEmail = access.user.email;
    }

    await throttle(`ingest:${userId}`, 30, 3600);
    const frames = input.steps;
    if (!Array.isArray(frames) || !frames.length || frames.length > 30) {
      throw new HttpError(400, 'Supply between 1 and 30 recorded steps.');
    }

    const name = typeof input.name === 'string' && input.name.trim()
      ? text(input.name, 'Recording name', 200)
      : 'Recorded walkthrough';
    const description = typeof input.description === 'string' ? input.description.trim().slice(0, 4000) : '';
    const brandKit = await brandKitForWorkspace(input.brandKitId, workspaceId);
    const accent = brandAccent(brandKit) || defaultDesign.primaryColor;
    const teamId = await resolveTeamId(workspaceId, input.teamId);

    const builtSteps: FlowStep[] = [];
    for (const [index, entry] of frames.entries()) {
      if (!entry || typeof entry !== 'object') throw new HttpError(400, 'Invalid recorded step.');
      const stepObj = entry as Record<string, unknown>;
      const decoded = decodeImageDataUrl(text(stepObj.screenshotDataUrl, 'Screenshot', 12_000_000));
      const mediaUrl = await withWorkspaceStorage(workspaceId, () => writeAsset('captures', decoded.buffer, decoded.ext));
      await indexMediaAsset({
        workspaceId,
        createdById: userId,
        kind: 'captures',
        url: mediaUrl,
        filename: `recording-step-${index + 1}.${decoded.ext}`,
        mimeType: decoded.mime,
        sizeBytes: decoded.buffer.byteLength,
      });

      const rawClick = stepObj.click && typeof stepObj.click === 'object' ? (stepObj.click as Record<string, unknown>) : null;
      const clickX = rawClick && typeof rawClick.x === 'number' && Number.isFinite(rawClick.x) ? Math.max(0.02, Math.min(0.98, rawClick.x)) : null;
      const clickY = rawClick && typeof rawClick.y === 'number' && Number.isFinite(rawClick.y) ? Math.max(0.02, Math.min(0.98, rawClick.y)) : null;
      const labelText = typeof stepObj.label === 'string' && stepObj.label.trim() ? stepObj.label.trim().slice(0, 140) : '';
      const stepTitle = typeof stepObj.title === 'string' && stepObj.title.trim()
        ? stepObj.title.trim().slice(0, 200)
        : labelText ? `Click "${labelText}"` : `Step ${index + 1}`;

      builtSteps.push({
        id: crypto.randomUUID(),
        order: index,
        type: 'IMAGE',
        title: stepTitle,
        mediaUrl,
        mediaWidth: typeof stepObj.width === 'number' && stepObj.width > 0 ? Math.min(8000, Math.round(stepObj.width)) : 1440,
        mediaHeight: typeof stepObj.height === 'number' && stepObj.height > 0 ? Math.min(8000, Math.round(stepObj.height)) : 900,
        hotspots: clickX !== null && clickY !== null ? [{
          id: crypto.randomUUID(),
          x: clickX,
          y: clickY,
          style: 'beacon',
          color: accent,
          tooltipText: labelText ? `Click ${labelText}` : 'Continue',
          tooltipPosition: 'bottom',
          trigger: 'click',
          targetType: 'next_step',
        }] : [],
        callouts: [],
        areas: [],
        panAndZoom: { enabled: false, x: 0.5, y: 0.5, width: 1, height: 1, scale: 1 },
        voiceover: { enabled: false, script: '', voiceId: 'ava-natural', speed: 1 },
      });
    }

    const flow = await prisma.flow.create({
      data: {
        workspaceId,
        teamId,
        createdById: userId,
        brandKitId: brandKit?.id,
        name,
        description,
        thumbnailUrl: builtSteps[0]?.mediaUrl || null,
        stepsJson: JSON.stringify(builtSteps),
        designJson: JSON.stringify({ ...defaultDesign, primaryColor: accent }),
      },
    });
    await recordAuditLog({ workspaceId, actorId: userId, actorEmail: userEmail, action: 'flow.ingested_recording', targetType: 'FLOW', targetId: flow.id, metadata: { steps: builtSteps.length } });
    await createInboxNotification({ workspaceId, userId, type: 'RECORDING_IMPORTED', title: `Recording imported: "${flow.name}"`, body: `${builtSteps.length} captured steps are ready in your studio.`, actionUrl: `/flows/${flow.id}/edit` });

    const editUrl = `/flows/${flow.id}/edit`;
    return NextResponse.json({ ok: true, flowId: flow.id, workspaceSlug, editUrl, stepsCount: builtSteps.length }, { status: 201, headers: corsHeaders });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : 'Unable to import recording.';
    return NextResponse.json({ error: message }, { status, headers: corsHeaders });
  }
}
