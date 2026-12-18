# Showreel Documentation

## Authoritative Current Documentation

| Document | Purpose |
|---|---|
| **[User Guide](USER_GUIDE.md)** | Complete product manual with freshly captured Showreel screenshots (`docs/images/`) covering setup, all four studios, sharing, analytics, webhooks, and admin tools. |
| **[Architecture](ARCHITECTURE.md)** | Current system architecture, Mermaid diagrams, RBAC & admission flows, private media isolation, rendering engine, background jobs, dual-DB parity, and CI/CD pipeline. |
| **[Design System](DESIGN.md)** | Editorial palette, typography (`Mona Sans`, `Noto Sans SC`, `JetBrains Mono`), studio layouts, accessibility, and 4-language i18n. |
| **[API & Webhooks](API_AND_WEBHOOKS.md)** | Complete API route catalog, HMAC-SHA256 webhook verification snippets, and Chrome MV3 extension recording ingestion schema. |
| **[Production Operations](05_PRODUCTION_OPERATIONS.md)** | Docker, SQLite & PostgreSQL deployment, S3/R2 storage, optional providers, migrations, backups, maintenance, and orphan media GC. |

## Historical Research Archive

The early specification files below preserve original product-research notes from before Showreel's production redesign. Refer to the authoritative guides above for actual shipped behavior.

| Document | Status |
|---|---|
| [01 — Historical ADRs](01_ADR_ARCHITECTURE_DECISION_RECORDS.md) | Archived research notes |
| [02 — Historical Requirements](02_REQUIREMENTS_SPECIFICATION.md) | Archived research backlog |
| [03 — Historical UI Inventory](03_SYSTEM_AND_UI_UX_DESIGN.md) | Superseded by [DESIGN.md](DESIGN.md) |
| [04 — Historical Technical Spec](04_TECHNICAL_IMPLEMENTATION_SPEC.md) | Superseded by [ARCHITECTURE.md](ARCHITECTURE.md) and [API_AND_WEBHOOKS.md](API_AND_WEBHOOKS.md) |
| [Historical Account Admission Research](NEXTAUTH_INVITE_ONLY_SPEC.md) | Superseded by [ARCHITECTURE.md](ARCHITECTURE.md) |
