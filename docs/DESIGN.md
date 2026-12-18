# Showreel Design System & UI Architecture

Showreel deliberately departs from generic purple/blue SaaS dashboards in favor of an **editorial studio aesthetic**: calm warm parchment for reading and organization, deep matte olive for distraction-free creative studios, and terracotta for primary intentional actions.

---

## 1. Visual Identity & Brand System

- **Brand Name**: **Showreel**
- **Wordmark**: `s/ showreel` (`<span class="brand-symbol">s/</span>showreel`)
- **Voice**: Direct, honest, unhurried, and free of inflated marketing claims. Empty installations look like clean creative studios rather than fake populated demos.

### Color Palette

| Role | Token / Value | Usage |
|---|---|---|
| **Parchment Canvas** | `#f5f4ec` / `#efeee6` | Primary marketing, dashboard, library, and public player background |
| **Elevated Card Paper** | `#fdfcf7` | Cards, forms, modals, and public collection surfaces |
| **Subtle Architectural Grid** | `#eaecdf` / `#eceee0` | Editorial illustration panels, headers, and section accents |
| **Deep Olive Ink & Studio** | `#171e16` / `#1a2218` / `#24251f` | Left navigation rail, dark studio chrome, primary headings, and video theater |
| **Terracotta Accent** | `#b95030` / `#dc7250` | Primary CTAs, interactive hotspots, progress bars, and funnel indicators |
| **Sage Secondary** | `#798e61` / `#9baa7e` | Private-draft indicators, team markers, and calm status highlights |
| **Muted Slate Copy** | `#525a4d` / `#64748b` | Body descriptions, eyebrows, table metadata |

---

## 2. Typography

Typography follows the font stack published on [genisisiq.com](https://genisisiq.com):

| Role | Font Family | Delivery |
|---|---|---|
| **Display & UI Sans** | **Mona Sans** (variable weight 100–900) | Self-hosted (`public/fonts/mona-sans.woff2`) + base64-embedded in offline Chromium renders |
| **CJK Fallback** | **Noto Sans SC / CJK SC·JP·KR** | Webfont CSS + host-installed `fonts-noto-cjk` for offline PNG/MP4/GIF rendering |
| **Technical & Monospace** | **JetBrains Mono** | Self-hosted (`public/fonts/jetbrains-mono.ttf`) + base64-embedded in offline Chromium renders |

### Typographic Hierarchy
- **Hero Headlines**: Oversized display scale (`clamp(3.7rem, 7.8vw, 7.2rem)`), tight tracking (`-0.065em`), crisp line-height (`0.98`) so key information commands attention immediately.
- **Section Eyebrows**: Numbered editorial index markers (`01 / Creative workspace`, `02 / In the studio`) in `JetBrains Mono`, uppercase, wide letter-spacing.
- **Metrics & Tables**: Tabular figures (`stat-number`), understated borders, zero fake sparklines or invented KPI estimates.

---

## 3. Application Surfaces & Layout Anatomy

### Marketing & Onboarding Surfaces
- **Landing Page (`/`)**: Two-column editorial hero with an interactive-storytelling architectural illustration, followed by a 3-column workflow triptych (Interactive Demos, Launch Videos, Campaign Visuals).
- **Split Auth & Setup Layout (`/setup`, `/auth`, `/register`, `/invite/[token]`)**: Deep olive narrative story column on the left paired with a focused parchment form card on the right.

### Workspace Shell (`WorkspaceShell.tsx`)
- Fixed `w-64` deep-olive left sidebar (collapsible mobile drawer) with workspace switcher, `Ctrl+K` instant command search, localized primary navigation, team libraries, trash/archive, settings, and platform administration shortcuts (`Account invitations`, `Platform accounts`).
- Clean top breadcrumb bar with reactive **4-language switcher** (`EN`, `简体中文`, `日本語`, `한국어`) and quick **Create** jump link.

### Three-Column Creative Studios
All four studios (`Flow`, `Launch Video`, `Campaign Visuals`, `Collection`) share a unified dark-olive frame:
1. **Top Studio Header**: Editable project title, status pill (`DRAFT`/`PUBLISHED`), Undo/Redo, Review Comments drawer toggle, export actions, Save, and Publish / Update Live.
2. **Left Rail**: Ordered step thumbnails, scene storyboard, or 28+ social canvas presets.
3. **Center Stage**: High-contrast composition canvas with direct pointer manipulation (drag-and-drop hotspots, callouts, and PII blur masks) and timeline scrubber.
4. **Right Inspector**: Tabbed properties (`Step` / `Theme` / `Share`, or `Scene & Audio` / `AI & Languages` / `Export & Share`).

### Public Players & Print Guides
- **Interactive Player (`/share/[id]`)**: Responsive centered stage, optional step outline sidebar, dynamic variable interpolation (`{{company}}`), keyboard navigation (`ArrowLeft` / `ArrowRight`), translated audio playback, and clean `?embed=1` chrome-free mode with automatic `postMessage` height resizing (`showreel:resize`).
- **Step-by-Step Guide (`/share/[id]/guide`)**: Linear readable documentation layout with `print:hidden` controls and `break-inside-avoid` sections for crisp PDF printing alongside Markdown and standalone HTML downloads.
- **Share Gate (`ShareGate.tsx`)**: Locks password-protected or email-domain-restricted stories without exposing any underlying step copy or media URLs prior to verification.

---

## 4. Internationalization (`src/lib/i18n.ts`)

- Reactive `useI18n()` React hook backed by `localStorage` (`showreel_ui_lang`) and cross-component custom events (`showreel-lang-change`).
- Supports **English (`en`)**, **Simplified Chinese (`zh-CN`)**, **Japanese (`ja`)**, and **Korean (`ko`)** across workspace navigation, dashboard, library filters, studios, insights, leads, and public players.
- Content translation is explicit and provider-backed, storing saved translations per asset so viewers switch languages instantaneously without triggering anonymous AI calls.

---

## 5. Accessibility & Motion Discipline
- Semantic landmarks (`<header>`, `<nav>`, `<main id="main-content">`, `<aside>`) and visible skip-to-content link.
- `aria-live="polite"` status banners and `role="alert"` error regions across all studios and forms.
- Reduced-motion compliance (`prefers-reduced-motion: reduce`) and keyboard-accessible controls throughout navigation, search, and players.
