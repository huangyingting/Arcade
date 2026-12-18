# Showreel

A self-hosted, privacy-first **product storytelling studio**: interactive walkthroughs, AI-assisted launch films, campaign graphics, and curated collections—in one connected workspace.

![Showreel](docs/images/01-home-marketing.png)

Showreel starts empty. There are no sample accounts, stock projects, complimentary-credit simulations, or mock exports. Drafts and uploaded media are private by default; explicit publication creates public share access with optional passwords, approved email domains, and expirations.

## Documentation

| Guide | What it covers |
|---|---|
| **[User Guide](docs/USER_GUIDE.md)** | End-to-end walkthrough with screenshots: first-run setup, studios, PII redaction, video BGM/subtitles, embeds, funnels, webhooks & admin controls. |
| **[Architecture](docs/ARCHITECTURE.md)** | System diagrams, dual-layer RBAC, Draft/Published snapshot isolation, rendering engine, background jobs, storage drivers & CI/CD. |
| **[Design System](docs/DESIGN.md)** | Editorial parchment/olive/terracotta palette, typography (`Mona Sans`, `Noto Sans SC`, `JetBrains Mono`), studio layouts & 4-language i18n. |
| **[API & Webhooks](docs/API_AND_WEBHOOKS.md)** | Full API catalog, `X-Showreel-Signature` HMAC verification snippets, and Chrome MV3 extension ingestion protocol. |
| **[Production Operations](docs/05_PRODUCTION_OPERATIONS.md)** | SQLite & PostgreSQL deployment, S3/R2 storage, backups, upgrades, maintenance & orphan media GC. |

## Run with Docker Compose

```sh
cp .env.example .env
# Set NEXTAUTH_SECRET (openssl rand -base64 48) and NEXTAUTH_URL in .env
docker compose up -d --build
# Optional PostgreSQL profile:
# docker compose --profile postgres up -d --build
```

Then open **`/setup`** in your browser to create your root administrator and first workspace. On public HTTPS hosts, enter `SHOWREEL_SETUP_TOKEN` (or the one-time setup token logged on first startup). Health checks live at `GET /api/health`.

## Run Locally

Requires Node.js 22+, FFmpeg/FFprobe, Noto CJK fonts, and Playwright Chromium.

```sh
npm ci
cp .env.example .env
openssl rand -base64 48
# Put the generated value in NEXTAUTH_SECRET and set NEXTAUTH_URL.
npx playwright install --with-deps chromium
npm run db:setup
npm run build
npm start
```

Open **`/setup`** (or use `npm run bootstrap:admin -- --email you@your-domain.example --name "Studio owner" --password-stdin`).

## Capabilities & Boundaries

| Capability | Implementation |
|---|---|
| Interactive demos | Blank drafts, public-site captures, batch uploads, or the MV3 Chrome Recorder Extension (`extensions/chrome-recorder/`). Draggable hotspots/callouts/PII blur masks, Vision AI screenshot copywriting & auto-PII blur detection, Whisper MP4 transcription & auto-splitting into screenshot steps, Pan & Zoom, branching, dynamic `{{variables}}`, custom multi-field lead forms, Draft/Published dual-track snapshots, Undo/Redo, version history, MP4/GIF exports, and Markdown/HTML/PDF guides. |
| Launch films | Configured OpenAI-compatible LLM (OpenAI, OpenRouter, DeepSeek, Bailian, Ollama, vLLM) or Azure OpenAI (grounded in Workspace Brand Knowledge), or direct derivation from Interactive Demos. Full scene editing, narrate-all neural speech (Azure Speech or OpenAI-compatible TTS), BGM upload with auto-ducking, burned subtitles + SRT download, non-destructive language variants, and sync or queued background MP4 renders (720p/1080p). |
| Campaign visuals | User-authored, captured, or derived from Interactive Demos; 5 layout templates, 28+ size presets, PNG/MP4 export, and one-click ZIP batch export of all canvases. |
| Brand kits & knowledge | Actual extracted colors, typography, and imagery; Workspace Brand Knowledge entries are injected into AI generation, copy refinement, and translation prompts. |
| Collections & distribution | Ordered collections of published demos/videos, dynamic OG/SEO preview cards, `?embed=1` clean embed mode, password/email-domain/expiry/`noindex`/`allowEmbed` share controls, and multilingual audio playback. |
| Teams, analytics & operations | Workspace RBAC (`OWNER`/`ADMIN`/`EDITOR`/`VIEWER`), `TEAM_ONLY` private teams, one-step workspace-bound invitations, platform account admin (`/admin/users`), review comments, step-by-step drop-off funnels, lead follow-up, Inbox notifications, HMAC-signed Outbound Webhooks (JSON/Slack/Feishu/HubSpot), Audit Log, Media Library, Orphan Media GC, S3/R2 storage driver, and optional monthly usage quotas. |

OpenAI-compatible providers (OpenAI, OpenRouter, DeepSeek, Bailian, local Ollama/vLLM), Azure OpenAI, OpenAI-compatible TTS/Whisper, Azure Speech, Google sign-in, S3/R2 object storage, and email delivery (HTTPS webhook or Resend) are optional, explicitly configured services. Missing providers return actionable errors, never stock output. The UI supports English, Simplified Chinese, Japanese, and Korean via a reactive `useI18n()` switcher.

Online payment checkout (Stripe) and enterprise SAML/SCIM IdP provisioning are **not implemented integrations**. The Chrome MV3 recorder extension lives in `extensions/chrome-recorder/` (`npm run extension:build`) for unpacked or internal enterprise loading.

## Branching, Dependabot & Automated Releases

- Active development and Dependabot dependency PRs (`.github/dependabot.yml` for npm, GitHub Actions, and Docker) target **`dev`**.
- **`main`** is protected: direct pushes and force pushes are disabled; all changes enter `main` via Pull Requests from `dev` after both required CI checks pass (`Lint, Build, Extension & Full Regression Suite` and `PostgreSQL 16 Migration Parity`).
- Merging `dev` → `main` runs CI on `main`; once green, `.github/workflows/release.yml` automatically creates the next `0.x.y` SemVer tag, builds & pushes the Docker image to `ghcr.io/huangyingting/showreel`, attaches `showreel-chrome-recorder.zip`, and publishes the GitHub Release.

## Verification

```sh
npm run lint          # Prisma generate, Next route/TypeScript validation & whitespace checks
npm run build
npm run extension:build
npm test              # 53 automated tests across 8 suites (upgrade, engine, e2e, platform, selfhost, security, ai, ux)
# Optional: exercises configured paid providers against a public website you may capture.
npm run test:providers -- https://your-public-website.example
```

## Design

Typography follows the font families published by [genisisiq.com](https://genisisiq.com): self-hosted **Mona Sans** and **JetBrains Mono**, with **Noto Sans SC / CJK** fallback. Font licenses are in `public/fonts/`. See [Design System](docs/DESIGN.md).
