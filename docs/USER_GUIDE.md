# Showreel User Guide

This guide walks through every workflow in **Showreel**—from first-run self-hosted setup to publishing interactive demos, launch videos, campaign visuals, analytics funnels, and team governance.

![Showreel Home](images/01-home-marketing.png)

---

## 1. First-Run Self-Hosted Setup

When you deploy Showreel on a fresh empty database, visit **`/setup`** (or click the setup banner on **`/auth`**) to launch the 3-step initialization wizard:

![Showreel First-Run Setup Wizard](images/02-setup-wizard.png)

1. **Step 1 — Root Administrator**: Enter your name, email, and a strong password (at least 12 characters).
   - On `localhost` / `127.0.0.1`, setup opens immediately.
   - On public HTTPS domains (or whenever `SHOWREEL_SETUP_TOKEN` is set), enter the **Setup Token** from your environment or server startup log to prevent unauthorized hijack.
2. **Step 2 — First Workspace & Language**: Name your first workspace and pick your default studio language (`English`, `简体中文`, `日本語`, or `한국어`).
3. **Step 3 — Deployment Readiness**: Review live status for database, private storage (Local Disk or S3/R2), LLM & Vision AI (OpenAI-compatible or Azure OpenAI), Neural Speech TTS, Whisper Speech-to-Text, Google OAuth, and email delivery, then click **Complete setup & enter studio**.

Once the first administrator is created, `/setup` locks permanently (`HTTP 410`). Operators can still provision or promote administrators via CLI (`npm run bootstrap:admin`).

---

## 2. Workspace Dashboard, Library & Organization

After signing in, your **Workspace Dashboard** gives you a single place to create and manage all four project formats:

![Showreel Workspace Dashboard](images/03-workspace-dashboard.png)

- **Quick Start Guide Checklist**: New workspaces display a live 4-step **Quick start guide** (Brand Kit → First Project → Chrome Recorder / Brand Knowledge → Publish & Share) that tracks progress automatically and can be hidden or reopened anytime.
- **Create Panel**: Switch tabs between **Interactive demo**, **Launch video** (choosing either **AI storyboard** or **Manual 3-scene storyboard** with no LLM required), **Campaign visuals**, and **Collection**. Assign new demos/videos to a **Brand Kit** and **Team Library** right at creation time.
- **Full Filterable Library**: Filter projects by format, status (`Published`, `Draft`, `Templates`), team, or name/tag search, and sort by recently updated, name, or view count with automatic pagination.
- **Card Quick Actions**: Every project card lets editors **Duplicate** (or **Use template**), toggle **Template** status, **Copy share link** (when published), **Archive**, or **Move to trash**.
- **Teams & Private Visibility**: Create teams under the left rail. Workspace `OWNER`/`ADMIN`s can switch any custom team between **Workspace-wide (`WORKSPACE`)** and **Team-only private (`TEAM_ONLY`)**—restricting sensitive drafts strictly to explicit team members and workspace admins.
- **Brand Kits & Brand Knowledge (`/memory`)**: Extract colors, typography, and screenshots from your website into a Brand Kit, and record authoritative product facts, positioning, and voice notes in **Brand knowledge**. All AI generation, refinement, and translation endpoints automatically ground their outputs in your saved Brand Knowledge.
- **Quick Search**: Press `Ctrl+K` / `Cmd+K` anywhere in the workspace to jump directly to any project or Brand Kit.

---

## 3. Interactive Demo (Flow) Studio

Open any interactive demo to enter the **Flow Studio**:

![Showreel Flow Studio](images/04-flow-studio.png)

### Capturing & Importing Screens
- **Batch Upload**: Click **Batch upload images** to select multiple PNG, JPEG, or WebP screenshots at once and append them in order.
- **Media Library**: Click **Media library** to reuse any screenshot or audio file already uploaded across your workspace.
- **Public Website Capture**: Paste a public URL in the left rail to capture multi-scroll screenshots automatically.
- **Authenticated SaaS Recording (Chrome MV3 Extension)**: Install `extensions/chrome-recorder/` (see `/download`), generate a revocable `shr_cap_...` Capture Token in **Settings → Security**, and record real clicks inside logged-in web applications—automatically creating a private Flow with click-positioned hotspots.

### Canvas Editing & Power Features
- **Drag-and-Drop Overlays, Direct Resize & Quick Authoring**:
  - Pick **Hotspot**, **Callout**, or **PII Blur Mask** from the canvas toolbar, click to place, click any overlay to select, drag to reposition, drag the bottom-right corner handle on blur/highlight masks to resize, nudge with Arrow keys, or press `Delete` to remove.
  - Press **`Ctrl+V` / `Cmd+V`** to paste a screenshot straight from your clipboard, or drag-and-drop image/MP4 files directly onto the canvas. Drag step thumbnails in the left Story rail to reorder or click **Duplicate step**.
  - Click **Preview** in the studio header to test hotspots, branching, `{{variables}}`, and lead forms live before publishing, **Guide** to launch the interactive Coachmark tour, **`?`** for keyboard shortcuts, or **Share / QR** for direct links, `?autoplay=1` URLs, `<iframe>` embed snippets, and a locally generated SVG QR code.

![Showreel Interactive Guided Coachmark Mode](images/11-guided-coachmark-tour.png)
- **Hotspot & Chapter Branching**: Configure hotspots to advance to the next step, jump to a specific branch step, or open an external URL. Add multi-button CTA chapters for role-based branching.
- **AI Copywriting, Vision Redaction & Video Transcription**:
  - Click **Vision copy** on any screenshot step to inspect the actual pixels with a multimodal Vision model and draft grounded step titles, tooltips, callouts, and voiceover scripts (respecting Workspace Brand Knowledge).
  - Click **Auto-blur PII** on any screenshot step to detect visible emails, API keys, phone numbers, or customer financials and place editable PII blur masks automatically.
  - On uploaded **MP4** steps, click **Transcribe MP4** (Whisper STT) to generate the spoken script, or **Auto-split steps** to extract FFmpeg keyframes per transcript beat and convert a screen recording into interactive screenshot steps automatically.
- **PII Redaction & Pan/Zoom**: Use **PII Blur Masks** to redact sensitive customer names, prices, or keys (applied consistently across the editor, public player, guide, and MP4/GIF exports). Enable **Pan & Zoom** per step to spotlight specific UI regions.
- **Custom Lead Forms**: Convert any Chapter step into a consented lead capture form with selectable fields (`Work email`, `Full name`, `Company`, `Role`), custom submit label, and optional skip button.
- **Dynamic Variables (`{{key}}`)**: Define variables under **Theme → Dynamic variables** (e.g., `company = your team`) and use `{{company}}` in titles, callouts, or tooltips. Override them per recipient via share URL query parameters such as `?company=Acme`.
- **Browser Frames & Outline**: Wrap screens in light/dark browser chrome and toggle the viewer step outline menu under **Theme**.
- **Draft vs. Live Snapshots, Undo & Versions**:
  - Use `Ctrl+Z` / `Ctrl+Shift+Z` (or toolbar buttons) to Undo/Redo and toggle **Autosave** for worry-free editing.
  - When a Flow is already **Published**, clicking **Save** updates only your private draft (live viewers continue seeing the approved published snapshot and cannot access unpublished draft media). Click **Update live** when you are ready to promote the new draft.
  - Restore earlier snapshots anytime under **Theme → Version history**.
- **Exports & Cross-Studio Derivation**:
  - Export **MP4** or **GIF** directly from the studio header.
  - Under **Share → Cross-studio derivation**, click **Derive video** or **Derive visuals** to turn your walkthrough’s real screenshots and narrative into a Launch Video storyboard or multi-format Campaign Visuals project in one click.

---

## 4. Launch Video Studio

Build a storyboard from a brief (with Azure OpenAI) or derive one directly from an Interactive Demo:

![Showreel Launch Video Studio](images/05-video-studio.png)

- **Scene Management & Manual Storyboards**: Create a Launch Video either from an AI brief or with **Manual 3-scene storyboard** (no LLM required). Add, reorder, delete, and adjust per-scene **duration** and **layout archetype** (`Hero split`, `Browser spotlight`, `End card CTA`), then click **Play all scenes** to preview pacing and synced voiceover clips before exporting MP4.
- **Voiceover & Narration**: Select from multilingual voices (English, Chinese, Japanese, Korean), script each scene, and click **This scene** or **Narrate all** to synthesize real Azure Neural Speech (honoring workspace pronunciation rules).
- **Background Music (BGM) with Auto-Ducking**: Upload an MP3/WAV track or pick one from the Media Library and adjust its volume. When narration is present, Showreel automatically ducks BGM volume underneath the voiceover and applies a smooth fade-out.
- **Subtitles & Non-Destructive Languages**: Enable **Burn subtitles into video** for hard-coded captions, click **Download SRT subtitles** for external players, and save translated language variants under **AI & Languages** without overwriting your master script.
- **Sync & Background Rendering**: Render **720p** or **1080p** (30/60 fps) MP4 exports immediately or click **Queue background render** to process asynchronously with progress updates and an Inbox notification on completion.

---

## 5. Campaign Visuals Studio

Compose multi-channel launch graphics from one consistent direction:

![Showreel Campaign Visuals Studio](images/06-visual-studio.png)

- **28+ Platform Presets**: Click any size preset (LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Google Ads) on the left to copy your current visual into exact pixel dimensions.
- **Layout Templates & Palette**: Switch between 5 layout templates (`Editorial stack`, `50/50 Split`, `Framed spotlight`, `Centered minimal`, `Structured card`) and fine-tune brand colors under **Layout & Export**.
- **Single & Batch ZIP Export**: Export individual canvases as **PNG** or **MP4 motion cards**, or click **Export all (ZIP)** to render and download every canvas in one archive.

---

## 6. Publishing, Sharing, Guides & Access Controls

### Published Interactive Player & Clean Embeds

![Showreel Published Walkthrough Player](images/07-published-player.png)

- Share `/share/<shareId>` directly; every shared Flow, Video, and Collection generates dynamic **OpenGraph / Twitter preview cards** (`/api/public/og/...`) for Slack, WeChat, Feishu, and LinkedIn.
- Viewers can navigate via hotspots, Next/Previous buttons, keyboard arrows (`←` / `→`), the collapsible **Outline** menu, **Autoplay** (`?autoplay=1`, advancing smoothly on step duration or voiceover completion), or **Fullscreen**. Clicking outside an active hotspot pulses the target hotspot with a subtle hint so viewers never get lost.
- Embed cleanly into documentation or marketing sites with **`?embed=1`** (hides page chrome and emits `showreel:resize` `postMessage` height updates), optional step anchors (`?step=2`), and **`?autoplay=1`**. Open the **Share / QR** dialog from Flow Studio or Launch Video Studio to personalize `{{variable}}` links, copy responsive `<iframe>` snippets, and scan or download a zero-dependency local SVG QR code:

![Showreel Share, Embed and Local QR Code Modal](images/12-share-embed-qr-modal.png)
- Configure **Access controls** under the **Share** tab of Flows, Videos, and Collections:
  - **Password protection** (sets a signed HttpOnly viewer cookie; protects media, analytics, and lead forms until unlocked),
  - **Approved email domains** (e.g., `acme.com, partner.org`),
  - **Link expiration**, **`noindex`** search-engine opt-out, and **Allow iframe embedding** toggle.

### Step-by-Step Guide & Document Export

![Showreel Step-by-Step Guide](images/08-published-guide.png)

Every published Flow automatically renders a linear **Guide** view (`/share/<shareId>/guide`) with one-click exports to **Markdown (`.md`)**, standalone **HTML**, and print-ready **PDF**.

---

## 7. Audience Insights, Leads & Signed Webhooks

![Showreel Audience Insights & Funnel](images/09-insights-funnel.png)

- **Insights (`/insights`)**: Filter by date range (`7d`, `30d`, `90d`, `All`) and individual Flow, Video, or Collection. Review unique visitors, completion rate, daily trends, and the **Step drop-off funnel** (per-step viewers, retention %, and average dwell time).
- **Leads (`/leads`)**: Review consented lead submissions with step progress and UTM tags, update lead statuses (`NEW`, `CONTACTED`, `QUALIFIED`, `ARCHIVED`), record follow-up notes, and export filtered CSVs.
- **Signed Outbound Webhooks (`Settings → Integrations`)**: Push real-time HTTPS events (`lead.created`, `asset.published`, `asset.unpublished`, `export.completed`, `member.added`) formatted for **Standard JSON**, **Slack**, **Feishu/Lark**, or **HubSpot Contact**, signed with `X-Showreel-Signature: sha256=...`, complete with test delivery and delivery logs.

---

## 8. Team Collaboration, Security & Platform Administration

![Showreel Workspace Security, Capture Tokens & Audit Log](images/10-settings-security.png)

- **Review Comments**: Click **Comments** in any Studio header to post, filter by active step, and resolve internal feedback before publishing.
- **Inbox Notifications (`/inbox`)**: Receive real notifications for new leads, comments, published projects, new workspace members, imported recordings, and completed background renders.
- **Capture Tokens & Audit Log (`Settings → Security`)**: Issue and revoke scoped `shr_cap_...` Bearer tokens for the Chrome MV3 Recorder Extension, and inspect the workspace **Audit Log**.
- **Workspace Membership & Ownership (`Settings → Members` & `General`)**:
  - Platform Admins can send **one-step workspace-bound invitations** straight from `Settings → Members` or `/admin/invitations`.
  - Workspace `OWNER`s can **Transfer ownership** to an active `ADMIN` or permanently delete the workspace by typing its exact slug in the Danger Zone.
- **Platform Accounts (`/admin/users`)**: Platform Admins can search all accounts, appoint backup platform Admins, and **Suspend / Reactivate** departed accounts (suspension immediately clears all active sessions and revokes capture tokens).
