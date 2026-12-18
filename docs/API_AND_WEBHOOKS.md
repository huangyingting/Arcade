# Showreel API & Webhooks Reference

All authenticated routes enforce origin checks, JSON size bounds, database session verification, and workspace RBAC. Unexpected errors log server-side while returning concise structured JSON `{ "error": "...", "code": "..." }`.

---

## 1. Authentication Methods

| Mechanism | Header / Cookie | Scope |
|---|---|---|
| **Web Session** | `next-auth.session-token` (or `__Secure-next-auth.session-token`) | All authenticated studio, workspace, and admin APIs |
| **Capture Token** | `Authorization: Bearer shr_cap_...` | `POST /api/flows/ingest-recording` (Chrome MV3 extension & automation) |
| **Share Access Cookie** | `showreel-share-access` (HttpOnly, HMAC-signed) | Unlocks password- or domain-gated `/api/public/*`, `/api/media/*`, `/api/analytics`, `/api/leads` |

---

## 2. Core API Endpoints

### Health & First-Run Setup
- `GET /api/health` — Liveness/readiness check (`200 { ok: true, database: "ok", storage }`, `503` on failure).
- `GET /api/setup` — Returns `{ setupRequired, tokenRequired, domainSignupEnabled, readiness }`.
- `POST /api/setup` — Atomically creates the root platform `Admin`, optional default `Workspace` (`OWNER`), and session cookie when `user.count === 0`. Permanently returns `410` afterwards.

### Authentication & Platform Administration
- `POST /api/auth/password/login`, `POST /api/auth/logout`
- `POST /api/auth/invitation` — Inspects a one-time invitation token (`{ token }`).
- `POST /api/auth/register` — Registers via invitation `{ token, email, name, password }` (auto-joining bound workspace) or via operator-configured `SHOWREEL_ALLOWED_SIGNUP_DOMAINS`.
- `POST /api/auth/password/forgot`, `POST /api/auth/password/reset`
- `GET / POST /api/admin/invitations`, `POST /api/admin/invitations/:id/rotate`, `DELETE /api/admin/invitations/:id` — Platform Admin only; supports optional `targetWorkspaceId` / `targetWorkspaceSlug` + `targetWorkspaceRole`.
- `GET / PATCH /api/admin/users` — Platform Admin only; list accounts, promote/demote `Admin`, suspend/reactivate (`disabled: true` revokes all sessions & capture tokens).

### Workspaces, Teams, Members & Governance
- `GET / POST /api/workspaces`
- `GET / PATCH / DELETE /api/workspaces/:slug` — `DELETE` requires `OWNER` + `{ confirmSlug }`. `PATCH` manages settings, privacy, quotas, folders, memories, teams (`createTeamVisibility`, `updateTeamVisibility`), templates, and archive/trash transitions.
- `POST / PATCH /api/workspaces/:slug/members` — Add registered member, update role, remove member.
- `POST /api/workspaces/:slug/transfer-ownership` — `OWNER` transfers ownership to an active `ADMIN`.
- `POST / DELETE /api/workspaces/:slug/teams/:teamSlug/members` — Manage custom team membership.
- `GET /api/workspaces/:slug/audit-logs` — Workspace Admin audit log.
- `GET / POST / DELETE /api/capture-tokens` — Manage revocable workspace Capture Tokens (`shr_cap_...`).

### Creative Assets, AI & Media
- `GET / POST /api/flows`, `GET / PATCH / DELETE /api/flows/:pid`
  - `PATCH` supports `expectedVersion` (optimistic locking → `409`), `draftOnly: true` (keeps `publishedSnapshotJson` unchanged), `publishSnapshot: true` (promotes draft to live), `restoreVersionId`, and `shareSettings`.
- `POST /api/flows/:pid/duplicate`, `POST /api/flows/:pid/derive` (`{ target: "video" | "visuals", enhanceWithAi? }`)
- `POST /api/flows/:pid/capture`, `POST /api/flows/:pid/ai-generate`, `POST /api/flows/:pid/ai-vision` (`mode: 'author' | 'redact-pii'`), `POST /api/flows/:pid/transcribe` (`mode: 'caption' | 'split-steps'`), `POST /api/flows/:pid/translate`, `POST /api/flows/:pid/export-video` (`mp4` | `gif`)
- `POST /api/flows/ingest-recording` — Chrome MV3 extension ingestion endpoint.
- `GET / POST /api/prompt-videos`, `GET / PATCH / DELETE /api/prompt-videos/:pid`, `POST /api/prompt-videos/:pid/duplicate`
- `POST /api/prompt-videos/:pid/chat`, `POST /api/prompt-videos/:pid/narration` (`sceneId` or `"ALL"`), `POST /api/prompt-videos/:pid/translate`, `POST /api/prompt-videos/:pid/export` (`720p` | `1080p`, `captionsEnabled`, returns `srt`)
- `GET / POST /api/visual-projects`, `GET / PATCH / DELETE /api/visual-projects/:pid`, `POST /api/visual-projects/:pid/duplicate`
- `POST /api/visual-projects/:pid/export` (`png` | `mp4`), `POST /api/visual-projects/:pid/export-all` (ZIP bundle)
- `GET / POST /api/collections`, `GET / PATCH /api/collections/:pid`, `POST /api/collections/:pid/duplicate`
- `POST /api/uploads`, `GET / DELETE /api/media-library`, `GET /api/media/:workspaceId/:kind/:filename`
- `POST /api/tts`, `GET /api/search`, `GET / POST / PATCH / DELETE /api/comments`
- `GET / POST /api/jobs`, `GET / POST / DELETE /api/jobs/:id` — Async background job queue (`VIDEO_EXPORT`, `FLOW_EXPORT`, `SITE_CAPTURE`, `VISUAL_EXPORT_ALL`).

### Public Sharing, Analytics & Leads
- `GET /api/public/flows/:shareId`, `GET /api/public/videos/:shareId`, `GET /api/public/collections/:shareId`
- `POST /api/public/access` — Verifies password and/or allowed email domain and issues signed `showreel-share-access` cookie.
- `GET /api/public/og/:type/:shareId` — Dynamic 1200×630 SVG OpenGraph preview card (`flow`, `video`, `collection`).
- `GET / POST /api/analytics` — Server-aggregated metrics, daily trends, and per-step drop-off funnel (`?range=7d|30d|90d|all&assetId=...`).
- `GET / POST / PATCH /api/leads` — Consented lead capture, status/notes follow-up, and UTM tracking.

---

## 3. Signed Outbound Webhooks

Manage workspace webhooks at `GET / POST / PATCH / DELETE /api/workspaces/:slug/webhooks` and trigger a signed test via `POST /api/workspaces/:slug/webhooks/:id/test`.

- **SSRF Protection**: Destination URLs must be public HTTPS endpoints; DNS is validated and pinned before connecting.
- **Supported Events**: `lead.created`, `asset.published`, `asset.unpublished`, `export.completed`, `member.added`, `webhook.test`.
- **Payload Formats**: `json` (Standard JSON), `slack` (Slack Block Kit), `feishu` (Feishu/Lark Interactive Card), `hubspot` (HubSpot Contact properties).
- **Headers Sent**:
  - `X-Showreel-Event`: Event name (e.g., `lead.created`)
  - `X-Showreel-Signature`: `sha256=<hex HMAC-SHA256 of raw request body using your signing secret>`

### Verifying Webhook Signatures (Node.js)

```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyShowreelWebhook(rawBody: string, headerSignature: string, secret: string): boolean {
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(headerSignature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
```

### Verifying Webhook Signatures (Python)

```python
import hashlib, hmac

def verify_showreel_webhook(raw_body: bytes, header_signature: str, secret: str) -> bool:
    expected = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, header_signature)
```

---

## 4. Chrome MV3 Recorder Ingestion Contract

`POST /api/flows/ingest-recording` with `Authorization: Bearer shr_cap_...`:

```json
{
  "name": "Billing Upgrade Walkthrough",
  "description": "Recorded from production admin portal",
  "steps": [
    {
      "screenshotDataUrl": "data:image/png;base64,...",
      "title": "Click \"Upgrade plan\"",
      "label": "Upgrade plan",
      "width": 1440,
      "height": 900,
      "click": { "x": 0.78, "y": 0.16 }
    }
  ]
}
```

Returns `201 { "ok": true, "flowId": "...", "workspaceSlug": "...", "editUrl": "/flows/.../edit", "stepsCount": 1 }`.
