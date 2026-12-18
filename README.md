# Arcade Studio

An invite-only product storytelling workspace: interactive walkthroughs, AI-assisted launch films, campaign graphics and published collections.

The application starts empty. There are no sample accounts, stock projects, complimentary-credit simulations or mock exports. Drafts and uploaded media are private; explicit publication creates public share access.

## Run a new installation

Requires Node.js 22+, FFmpeg/FFprobe and Playwright Chromium. SQLite is supported for a single application instance. Use PostgreSQL for a managed database deployment.

```sh
npm ci
cp .env.example .env
openssl rand -base64 48
# Put the generated value in NEXTAUTH_SECRET. Configure NEXTAUTH_URL.
npx playwright install --with-deps chromium
npm run db:setup
npm run bootstrap:admin -- --email you@your-domain.example --name "Studio owner" --password-stdin
npm run build
npm start
```

On a fresh empty installation, either open **`/setup`** in your browser for the guided first-run wizard (protected by `ARCADE_SETUP_TOKEN` or a one-time server startup log token on public hosts, and permanently locked once the first administrator is created) or run `npm run bootstrap:admin` from the CLI.

Platform administrators manage invitations (`/admin/invitations`, optionally pre-bound to a workspace & role) and accounts (`/admin/users`, promote backup admins or suspend departed accounts). By default admission is strictly invitation-only; self-hosted teams can optionally set `ARCADE_ALLOWED_SIGNUP_DOMAINS` to allow verified company email domains to register directly. Workspaces support `OWNER`/`ADMIN`/`EDITOR`/`VIEWER` RBAC, ownership transfer, protected deletion, and optional `TEAM_ONLY` private teams.

**Existing installations:** do not run initial migrations against an existing nonempty database without an upgrade/baseline procedure. `npm run db:upgrade:legacy` previews the five supported additive SQLite changes; adding `-- --apply` backs up the database, preserves/verifies all rows and records the baseline. Other schema differences are refused. See [operations](docs/05_PRODUCTION_OPERATIONS.md).

## Real capabilities and boundaries

| Capability | Implementation |
|---|---|
| Interactive demos | Blank drafts, public-site captures, batch uploads, or the MV3 Chrome Recorder Extension (`extensions/chrome-recorder/`). Draggable hotspots/callouts/PII blur masks, Pan & Zoom, branching, dynamic `{{variables}}`, custom multi-field lead forms, Draft/Published dual-track snapshots, Undo/Redo, version history, MP4/GIF exports, and Markdown/HTML/PDF guides. |
| Launch films | Configured Azure OpenAI (grounded in Workspace Brand Knowledge) or direct derivation from Interactive Demos. Full scene editing, narrate-all neural speech, BGM upload with auto-ducking, burned subtitles + SRT download, non-destructive language variants, and sync or queued background MP4 renders (720p/1080p). |
| Campaign visuals | User-authored, captured, or derived from Interactive Demos; 5 layout templates, multi-size canvases, PNG/MP4 export, and one-click ZIP batch export of all canvases. |
| Brand kits & knowledge | Actual extracted colors, typography and imagery; Workspace Brand Knowledge entries are injected into AI generation, copy refinement and translation prompts. |
| Collections & distribution | Ordered collections of published demos/videos, dynamic OG/SEO preview cards, `?embed=1` clean embed mode, password/email-domain/expiry/`noindex` share access controls, and multilingual audio playback. |
| Teams, analytics & operations | Team libraries & member management, paginated filterable library, templates/duplication, review comments, step-by-step drop-off funnels across Flows/Videos/Collections, lead status/notes, Inbox notifications, HMAC-signed Outbound Webhooks (JSON/Slack/Feishu/HubSpot), Audit Log, Media Library, Orphan Media GC, S3/R2 storage driver, and optional monthly usage quotas. |

Azure OpenAI, Azure Speech, Google sign-in, S3/R2 object storage and email delivery (HTTPS webhook or Resend) are optional, explicitly configured services. Missing providers return actionable errors, never stock output. The UI supports English, Simplified Chinese, Japanese and Korean via a reactive `useI18n()` switcher, and offline Chromium renders verify CJK typography.

Online payment checkout (Stripe) and SAML/SCIM directory provisioning are **not implemented integrations**; workspace plans/quotas are operator-managed, and CRM/IM workflows connect via signed Outbound Webhooks. The Chrome MV3 recorder extension lives in `extensions/chrome-recorder/` (`npm run extension:build`) for unpacked or internal enterprise loading.

## Run with Docker Compose

```sh
cp .env.example .env
# Set NEXTAUTH_SECRET (openssl rand -base64 48) and NEXTAUTH_URL in .env
docker compose up -d --build
# Optional PostgreSQL profile:
# docker compose --profile postgres up -d --build
```

Health checks are exposed at `GET /api/health` (verifying live database connectivity and private storage configuration).

## Branching, Dependabot & Automated Releases

- Day-to-day development and Dependabot dependency PRs (`.github/dependabot.yml` for npm, GitHub Actions, and Docker) target **`dev`**.
- **`main`** is protected: direct pushes and force pushes are disabled; all changes enter `main` via Pull Requests from `dev` after both required CI checks pass (`Lint, Build, Extension & Full Regression Suite` and `PostgreSQL 16 Migration Parity`).
- Merging `dev` → `main` automatically runs CI on `main`; once green, `.github/workflows/release.yml` computes the next SemVer tag (`vX.Y.Z`), tags `main`, builds & pushes the Docker image to GHCR, attaches `arcade-chrome-recorder.zip`, and publishes the GitHub Release.

## Verification

```sh
npm run lint          # Route/type validation and whitespace checks
npm run build
npm test             # Actual engine exports plus isolated API/browser regression tests
# Optional: exercises configured paid providers and a website you may capture.
npm run test:providers -- https://your-public-website.example
```

Product tests create a temporary migrated database and private storage, start their own server, then clean up. They do not seed or modify your application database.

## Design

An editorial parchment canvas, deep olive studio/navigation, terracotta accent and strong typographic hierarchy replace the generic demo dashboard. Typography follows the font families published by [genisisiq.com](https://genisisiq.com): self-hosted **Mona Sans** and **JetBrains Mono**, with **Noto Sans SC** as a CJK fallback. Font licenses are in `public/fonts/`; CJK webfont CSS is loaded from Google Fonts, with system fallbacks if unavailable.

Historical feature research remains in `docs/` and `screenshots/`. It is a design/reference backlog, **not a claim that every researched feature has shipped**.
