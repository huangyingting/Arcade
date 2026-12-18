# Showreel Production Operations

## Current architecture

- Next.js 16 App Router serves the application and authenticated APIs; NextAuth uses Prisma-backed database sessions. Password login issues the same session cookies consumed by NextAuth. Passwords use scrypt; invitation/reset tokens are hashed and claimed transactionally.
- Invitation-only admission is the strict default. Self-hosted operators may optionally configure `SHOWREEL_ALLOWED_SIGNUP_DOMAINS` to allow matching verified organization domains to register directly. First-run administrator provisioning is available either via CLI (`npm run bootstrap:admin`) or the zero-user `/setup` wizard, which requires a constant-time verified `SHOWREEL_SETUP_TOKEN` (or one-time server log token) on non-loopback hosts and permanently returns HTTP 410 once the first user exists.
- Platform administrators manage invitations (optionally bound to a target workspace and role so invitees join automatically upon registration) and accounts (`/admin/users`: promote backup platform admins or suspend accounts, immediately revoking all sessions and capture tokens).
- Workspace membership is checked for every private resource. `OWNER` can transfer ownership to an active `ADMIN` or delete the workspace; `OWNER`/`ADMIN` manage settings, members, and `TEAM_ONLY` private team visibility; `EDITOR` can create/edit content; `VIEWER` is read-only. Platform administrator status does not grant implicit access to someone else's workspace.
- SQLite and PostgreSQL have separate generated migration baselines under `prisma/migrations/`. JSON content is stored as bounded serialized JSON, not native JSONB columns.
- Capture uses actual Chromium with public-network validation and DNS pinning. AI, Vision, TTS speech, and Whisper STT require configured OpenAI-compatible or Azure services. Rendering uses bundled fonts (`Mona Sans`, `JetBrains Mono`) plus host Noto CJK fonts, real captured/uploaded media, and FFmpeg.
- Generation and rendering support both synchronous endpoints and a durable `BackgroundJob` queue with bounded concurrency (`SHOWREEL_MAX_CONCURRENT_JOBS`, default `2`, polled via `/api/jobs`) with automatic recovery of interrupted `RUNNING` jobs.
- Media is stored outside `public/` on local disk (`SHOWREEL_STORAGE_DIR`) by default, or in an S3-compatible bucket (`SHOWREEL_STORAGE_BACKEND=s3`) using AWS Signature V4. `/api/media` authorizes workspace members or files referenced by genuinely published snapshots that pass share-gate checks, supports byte ranges, and revokes anonymous access after unpublication.
- Published Flows project from an immutable `publishedSnapshotJson` so authors can save drafts safely without altering live viewers or exposing unpublished draft media. Share access controls support passwords, approved email domains, expirations, `allowEmbed`, and `noindex`.
- Outbound Webhooks (`Settings → Integrations`) validate destination URLs against the SSRF/DNS-pinning policy, sign payloads with AES-256-GCM-protected HMAC-SHA256 secrets (`X-Showreel-Signature`), format JSON/Slack/Feishu/HubSpot payloads, and persist delivery logs.
- Authenticated browser recording uses revocable workspace-scoped `CaptureToken`s (`shr_cap_...` under `Settings → Security`) paired with the Manifest V3 extension in `extensions/chrome-recorder/` (`npm run extension:build`).
- Public players read explicit publication projections and never fall back to another asset. Viewer analytics respects DNT and workspace collection preferences; VIEW/COMPLETED counters deduplicate each visitor per UTC day. Leads require an actual published form step and explicit consent.
- Health checks are served at `GET /api/health` (verifying live database connectivity and storage configuration).

## Fresh SQLite deployment

Use a persistent local disk for both SQLite and private media. Run one application instance with SQLite; do not put its database on an unreliable network filesystem.

1. Copy `.env.example`, generate a unique session secret, and configure the application's canonical URL.
2. Install dependencies, FFmpeg/FFprobe, and Chromium with its OS dependencies.
3. `npm run db:setup` generates the client and deploys the empty-database baseline. It does not seed data.
4. Create an administrator through the deployment CLI, then build/start the application.
5. Terminate public TLS at a trusted reverse proxy. Set `NEXTAUTH_URL` to the public HTTPS URL; secure-cookie behavior is based on that origin.

Production startup rejects missing/known-placeholder secrets, missing database configuration, and non-HTTPS public origins. HTTP loopback remains available for local verification. Persist the database and media volume across releases; back them up together.

## Fresh PostgreSQL deployment

Set the values from `.env.production.example` in the deployment environment:

```sh
export PRISMA_SCHEMA_PATH=prisma/schema.postgres.prisma
# DATABASE_URL, NEXTAUTH_URL, NEXTAUTH_SECRET and SHOWREEL_STORAGE_DIR must also be set.
npm ci
npm run db:migrate:postgres
npm run build
npm run bootstrap:admin -- --email you@your-domain.example --password-stdin
npm start
```

`PRISMA_SCHEMA_PATH` must remain set during **build** so `prisma generate` does not overwrite the PostgreSQL client with a SQLite client. The application chooses its adapter from `DATABASE_URL`; the generated client must match it. PostgreSQL schema/migration SQL is provided, but PostgreSQL infrastructure must be provisioned and validated in your deployment environment.

## Upgrading a pre-migration installation

The earlier prototype had no migration history and used seeded data and public uploads. **Do not blindly deploy the empty-database baseline into a populated database, reset a database, or approve data-loss flags without reviewing the target and SQL.**

1. Stop application writes and take verified backups of the database and old uploads.
2. For the known legacy SQLite schema, run `npm run db:upgrade:legacy` to preview the exact changes. Then `npm run db:upgrade:legacy -- --apply` creates a consistent private backup and applies only the two nullable columns and three reviewed indexes. Every existing table's row count is checked inside the transaction, followed by integrity/foreign-key checks. Any other schema differences or unexpected migration history are refused; no data-loss flags, table replacements or destructive statements are used.
3. The upgrade verifies schema equality before recording the baseline with `prisma migrate resolve --applied 20260720000000_initial`. Run `npm run db:migrate` to confirm no pending migrations. Other existing schemas, including PostgreSQL, require a separately reviewed migration; `migrate resolve` records history and must never be used to skip missing schema changes.
4. Run `npm run db:remove-demo`. This targets the known prototype workspace/invitations only, not arbitrary customer workspaces, and clears the obsolete simulated email queue (current delivery does not use that table). A seed account with a changed password is preserved. To identify a still-default credential safely, pass `--retired-password-stdin` and supply the retired password through standard input, never a command-line password argument. A matching seed account is removed only if it has no remaining real workspace memberships; otherwise its retired password/sessions are disabled while its real workspace data and membership are preserved. Legacy public upload subdirectories are moved to a private quarantine, not destroyed.
5. Review preserved accounts/quarantined files, restore needed user content through authenticated upload, and verify private/public access before reopening the service.

`npm run db:remove-demo -- --files-only` can quarantine old public uploads without modifying database records. Removal is explicit and never runs implicitly at application startup. Database backups live under private storage's `database-backups/`; they contain sensitive account data and must remain access-controlled.

## Optional services

| Configuration | Behavior |
|---|---|
| `OPENAI_API_KEY`, `OPENAI_MODEL`, optional `OPENAI_BASE_URL` (OpenAI, OpenRouter, DeepSeek, Bailian, Ollama, vLLM), optional `OPENAI_VISION_MODEL` | OpenAI-compatible storyboards, copy refinement, translation, multimodal Vision screenshot authoring, and automatic PII blur detection. Loopback `http://localhost` / `http://127.0.0.1` is permitted for private local inference servers. |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_DEPLOYMENT`, optional `AZURE_OPENAI_API_VERSION` | Azure OpenAI chat/JSON/vision backend (takes precedence over `OPENAI_*` when configured). Missing/unreachable/malformed responses are errors. |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, optional `AZURE_SPEECH_VOICE` **or** `OPENAI_TTS_API_KEY` / `OPENAI_API_KEY` + `OPENAI_TTS_MODEL` | Real neural speech; workspace `{word,replacement}` pronunciation rules are supplied. Azure Neural Speech takes precedence when configured; otherwise Showreel uses OpenAI-compatible `/audio/speech`. |
| `OPENAI_STT_API_KEY` / `OPENAI_API_KEY` + `OPENAI_STT_MODEL` (`whisper-1`) **or** `AZURE_OPENAI_WHISPER_DEPLOYMENT` | Whisper speech-to-text transcription and FFmpeg keyframe video-to-steps splitting (`POST /api/flows/:pid/transcribe`). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Verified Google email sign-in, still invitation-gated for new accounts. Configure the NextAuth callback URL with Google. |
| `EMAIL_DELIVERY_URL`, `EMAIL_DELIVERY_TOKEN` | Password-reset delivery through a trusted HTTPS webhook accepting `{to,subject,text}` with Bearer authentication. Failure returns unavailable; reset links are never returned by the public API. |

Invitations use manual private link delivery. The UI never says an email was queued when no delivery occurred. Provider credentials stay server-side. Use secrets management rather than checked-in environment files.

## Maintenance and recovery

- Run `npm run db:maintain` on a deployment scheduler daily. It expires sessions/rate-limit keys/registration remnants/invitations/reset tokens, prunes completed jobs and webhook deliveries older than 30 days, and deletes analytics/leads older than each workspace's configured 1–730-day retention.
- Run `npm run db:gc:orphans` (supports `--dry-run` and `--grace-hours=24`) after backups to reclaim unreferenced local media files while preserving all files referenced by drafts, published snapshots, versions, exports, brand kits, and the media library.
- Back up the database and storage together, rehearse restoration, monitor free disk/CPU/memory, and collect application logs. Unexpected API failures are logged server-side while clients receive a generic error.
- Do not run multiple long exports per CPU core without deployment-level resource limits. Horizontal rendering queues, payment processing, SSO/SCIM, CRM sync, custom voice training and an authenticated recording extension remain separate work, not hidden mock implementations.

## Verification contract

`npm run lint` performs Next route type generation, TypeScript checks and `git diff --check`; it is not an ESLint rule set. `npm run build` validates a production bundle. `npm test` exercises isolated migration/cleanup safeguards plus engine and product tests with actual Chromium/FFmpeg outputs, authentication/session revocation, invitations, workspace isolation, viewer roles, private media/publication revocation, real collections, analytics/lead consent, export invalidation and desktop/mobile browser flows.

`npm run test:providers -- <authorized-public-url>` additionally calls configured live Azure AI/Speech, captures the supplied public website and renders a real narrated video. It consumes provider quota, uses temporary private storage, and leaves no sample projects in the application database.
