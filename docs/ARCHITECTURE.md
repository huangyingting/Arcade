# Showreel Architecture

Showreel is a self-hosted, privacy-first **Product Storytelling Studio** built on Next.js 16 (App Router), React 19, Prisma 7, Playwright Chromium, and FFmpeg. It unifies four connected creative formats—**Interactive Demos (Flows)**, **Launch Videos**, **Campaign Visuals**, and **Collections**—backed by strict workspace RBAC, private media authorization, and genuine rendering/capture pipelines.

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
  subgraph Client["Clients & Viewers"]
    Web["Web Studio & Dashboard\n(Next.js App Router · React 19)"]
    Player["Public Players & Embeds\n(/share/* · ?embed=1 · Guide)"]
    Ext["Chrome MV3 Recorder\n(extensions/chrome-recorder)"]
  end

  subgraph App["Showreel Application Server (Node.js 22)"]
    API["Authenticated & Public API Routes\n(src/app/api/**)"]
    Auth["Account Admission & RBAC\n(Setup · Invites · Domain Allowlist · Sessions)"]
    Engine["Production Engine\n(Crawler · Azure AI/Speech · Chromium + FFmpeg)"]
    Worker["Bounded Background Job Worker\n(BackgroundJob Queue · Stuck-Job Recovery)"]
    Hooks["Signed Outbound Webhooks\n(SSRF-pinned HTTPS · HMAC-SHA256)"]
  end

  subgraph Persistence["Data & Private Storage"]
    DB[("SQLite (single-node)\nor PostgreSQL 16")]
    Storage[("Private Storage\nLocal Disk or S3/R2/OSS (SigV4)")]
  end

  subgraph External["Optional External Providers"]
    LLM["OpenAI-Compatible LLM / Vision\nor Azure OpenAI"]
    Speech["Azure Neural Speech / OpenAI TTS\n& Whisper STT"]
    Google["Google OAuth 2.0"]
    Email["Email Webhook / Resend"]
    Targets["Slack / Feishu / HubSpot / CRM"]
  end

  Web --> API
  Player --> API
  Ext -- "Bearer shr_cap_..." --> API

  API --> Auth
  API --> Engine
  API --> Worker
  API --> Hooks

  Auth --> DB
  API --> DB
  Worker --> DB
  Worker --> Engine
  Engine --> Storage
  API -- "/api/media (authorized)" --> Storage

  Engine -.-> LLM
  Engine -.-> Speech
  Auth -.-> Google
  Auth -.-> Email
  Hooks -.-> Targets
```

---

## 2. Authentication, Admission & Dual-Layer RBAC

Showreel enforces a strict **two-layer permission model** so platform governance never weakens tenant/workspace confidentiality:

### Layer 1: Platform Identity & Admission (`User`)
- **First-run initialization (`/setup` & `/api/setup`)**:
  - Active **only** when `User` count is `0` (verified inside a serializable transaction to prevent concurrent hijack).
  - Loopback hosts (`localhost` / `127.0.0.1`) allow frictionless local setup; public/non-loopback hosts require a constant-time verified `SHOWREEL_SETUP_TOKEN` (or a one-time cryptographically random token logged once at server startup).
  - Permanently returns `HTTP 410 Gone` once the first `Admin` exists. CLI fallback: `npm run bootstrap:admin`.
- **Admission modes**:
  - **Invitation-only (default)**: Platform `Admin`s issue hashed, single-use, expiring `AccountInvitation` links, optionally pre-bound to a `targetWorkspaceId` and `targetWorkspaceRole` (`ADMIN` / `EDITOR` / `VIEWER`) so invitees join automatically on password registration or verified Google OAuth.
  - **Domain-allowlist (optional self-host mode)**: Setting `SHOWREEL_ALLOWED_SIGNUP_DOMAINS` allows verified company email domains to self-register without per-user invite links.
- **Account lifecycle (`/admin/users`)**:
  - Platform `Admin`s can promote/demote backup `Admin`s and suspend accounts (`User.disabledAt`).
  - Suspension immediately deletes all database `Session`s, revokes all `CaptureToken`s, and blocks password login, password reset, and NextAuth session hydration.
  - Safeguards prevent self-demotion, self-suspension, or removing the last active platform `Admin`.

### Layer 2: Workspace & Team RBAC (`WorkspaceMember` + `Team`)

| Role | View Projects & Insights | Create / Edit / Export / Publish | Settings / Webhooks / Leads / Audit / Members | Manage `ADMIN`s / `TEAM_ONLY` | Transfer `OWNER` / Delete Workspace |
|---|:---:|:---:|:---:|:---:|:---:|
| **`OWNER`** | Yes | Yes | Yes | Yes | Yes |
| **`ADMIN`** | Yes | Yes | Yes | Partial (cannot alter `OWNER` or other `ADMIN`s) | No |
| **`EDITOR`** | Yes* | Yes* | No | No | No |
| **`VIEWER`** | Yes* | No | No | No | No |

*\*Restricted by `Team.visibility`: assets assigned to a `TEAM_ONLY` private team are visible and mutable only to explicit `TeamMember`s and workspace `OWNER`/`ADMIN`s across workspace listings, flow/video APIs, workspace mutations, search, and background jobs.*

---

## 3. Private Media & Publication Isolation

```mermaid
sequenceDiagram
  participant Author as Studio Editor
  participant API as Showreel API
  participant DB as Database
  participant Media as /api/media Gateway
  participant Viewer as Public Viewer

  Author->>API: Upload screenshot (POST /api/uploads)
  API->>Media: Store under SHOWREEL_STORAGE_DIR/<workspaceId>/...
  Note over Media: Private by default (404 to anonymous)

  Author->>API: Publish Flow (status: PUBLISHED)
  API->>DB: Write immutable publishedSnapshotJson
  Viewer->>API: GET /api/public/flows/:shareId
  API->>API: checkShareGate(password, domains, expiry)
  alt Gate Locked
    API-->>Viewer: { locked: true, reason }
    Viewer->>API: POST /api/public/access (password/email)
    API-->>Viewer: Set signed HttpOnly showreel-share-access cookie
  end
  Viewer->>Media: GET /api/media/:workspaceId/...
  Media->>DB: Match publishedSnapshotJson + checkShareGate
  Media-->>Viewer: 200 Stream / Byte-Range (or 404 if locked/unpublished)

  Author->>API: Save draft edits (draftOnly: true)
  Note over DB,Viewer: Live viewers still see old publishedSnapshotJson;<br/>new draft media remains 404 anonymously until "Update live"
```

- **Draft vs. Live Snapshot**: Saving draft edits on an already-published Flow updates draft columns and records a `FlowVersion` without modifying `publishedSnapshotJson` until the author explicitly clicks **Update live**.
- **Consistent Share Gate Enforcement**: Password protection, email-domain allowlists, and expirations are enforced identically across `/api/public/*`, `/api/media/*`, `/api/analytics`, and `/api/leads`.

---

## 4. Production Engine & Asynchronous Worker Architecture

- **Website Capture (`live-crawler.ts` + `public-network.ts`)**:
  - Validates public HTTP/HTTPS URLs, resolves DNS, pins the validated IP on every socket, rejects private/link-local/reserved CIDRs, blocks unsafe redirects, runs Chromium with `javaScriptEnabled: false`, and caps byte/request/time budgets.
- **AI, Vision, Speech & Transcription (`ai-provider.ts`)**:
  - Supports **any OpenAI-compatible provider** (`OPENAI_API_KEY` + `OPENAI_MODEL` + optional `OPENAI_BASE_URL` for OpenAI, OpenRouter, DeepSeek, Bailian, or local Ollama/vLLM) as well as **Azure OpenAI** (`AZURE_OPENAI_*`, taking precedence when configured).
  - Grounds generation prompts with workspace **Brand Knowledge** (`WorkspaceMemory`) and Brand Kit voice/product direction, and supports multimodal **Vision** (`callVisionJson`) for screenshot-grounded step authoring and automatic PII blur coordinate detection.
  - Synthesizes real MP3 audio via **Azure Neural Speech** or **OpenAI-compatible TTS** (`/audio/speech`) with workspace `{word -> replacement}` pronunciation rules, multilingual locale voices, and exact `ffprobe` duration measurement.
  - Extracts 16kHz mono MP3 audio from workspace MP4/audio files via FFmpeg and transcribes speech via **OpenAI-compatible or Azure Whisper** (`/audio/transcriptions`), optionally extracting FFmpeg keyframes (`extractVideoKeyframes`) to auto-split screen recordings into screenshot steps.
  - Missing provider credentials return explicit actionable errors—never fabricated sample output.
- **Offline Chromium + FFmpeg Renderer (`media-renderer.ts`)**:
  - Bundles self-hosted **Mona Sans** and **JetBrains Mono** as data URIs and relies on system **Noto Sans CJK** with all network requests aborted (`route.abort`) inside Chromium.
  - Renders Flow MP4/GIF (with hotspots, callouts, PII blur masks, and Pan & Zoom), Launch Video MP4 (720p/1080p, 30/60fps, scene motion, optional burned subtitles + SRT, and BGM mixing with automatic volume ducking), and Visual PNG/MP4 + ZIP bundles (`src/lib/zip.ts`).
- **Background Job Queue (`src/lib/jobs.ts`)**:
  - Persists long-running renders/captures in `BackgroundJob` with bounded concurrency (`SHOWREEL_MAX_CONCURRENT_JOBS`, default `2`), progress/phase reporting, cancellation, retry, and automatic recovery of stale `RUNNING` jobs after restarts.
- **Pluggable Storage (`storage.ts` + `s3-driver.ts`)**:
  - Defaults to private local disk outside `public/`; switches to zero-dependency AWS Signature V4 S3/R2/OSS object storage via `SHOWREEL_STORAGE_BACKEND=s3`.
  - Orphan Media GC (`npm run db:gc:orphans`) scans all drafts, published snapshots, versions, exports, brand kits, and `MediaAsset` rows before reclaiming unreferenced local files.

---

## 5. Dual-Database Strategy

Showreel maintains identical Prisma schemas and separate migration histories for:
- **SQLite (`prisma/schema.prisma` → `prisma/migrations/sqlite/`)**: Single-node self-hosted deployments with `better-sqlite3` adapter.
- **PostgreSQL (`prisma/schema.postgres.prisma` → `prisma/migrations/postgresql/`)**: Multi-instance/managed database deployments with `@prisma/adapter-pg`, verified on every push/PR against a real PostgreSQL 16 container in CI.

---

## 6. Branching, CI/CD & Automated Release Pipeline

```mermaid
flowchart LR
  Dependabot["Dependabot PRs\n(npm · Actions · Docker)"] --> Dev["dev branch\n(Active Development)"]
  Feature["Feature / Fix Commits"] --> Dev
  Dev -- "Pull Request + Required CI" --> Main["main branch\n(Protected · No Direct Push)"]
  Main -- "CI Success (workflow_run)" --> Release["Auto Release Workflow"]
  Release --> Tag["SemVer Tag (v0.x.y)"]
  Release --> GHCR["GHCR Docker Image"]
  Release --> ExtZip["showreel-chrome-recorder.zip"]
  Release --> GHRel["GitHub Release"]
```

- **CI (`.github/workflows/ci.yml`)**: Runs on pushes to `dev`/`main` and all PRs; validates both Prisma schemas, runs PostgreSQL 16 migration parity checks, `npm run lint`, `npm run build`, `npm run extension:build`, and all 8 automated test suites (53 tests).
- **Release CD (`.github/workflows/release.yml`)**: Triggered automatically when CI succeeds on `main`; auto-increments `0.x.y` SemVer tags directly on the tested `main` commit, publishes the multi-stage Docker image to `ghcr.io/huangyingting/showreel`, attaches `showreel-chrome-recorder.zip`, and creates the GitHub Release.
