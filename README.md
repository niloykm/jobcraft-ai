# JobCraft ATS (White-Label Ready)

White-label job-post intake, grounded resume/GitHub verification, ATS match/gap breakdown, and application-ready packet studio built with **Next.js App Router**, **NestJS**, and `@jobcraft/shared`.

Designed for clean deployment as a standalone web app or split Next.js + NestJS stack, with centralized branding configuration and modular paywall/authentication extension points for buyers adding their own subscription gate.

## Monorepo Architecture

```text
jobcraft-ai/
├── packages/
│   └── shared/                     # @jobcraft/shared
│       └── src/
│           ├── config.ts           # White-label BrandConfig + resolveBrandConfig() + SSRF URL guard
│           ├── entitlements.ts     # EntitlementProvider contract + default open/header_gate provider
│           ├── ats.ts              # Deterministic skill extraction, ATS scoring, Markdown/Text/LaTeX builders
│           └── types.ts            # Shared domain DTOs & HealthResponse
├── apps/
│   ├── web/                        # Next.js 15 App Router frontend + standalone API routes (port 3000)
│   │   └── src/
│   │       ├── app/
│   │       │   ├── page.tsx        # / — Step 1: Job Post Intake & live ATS preview
│   │       │   ├── radar/          # /radar — Automated Job Radar, Eligibility Matcher, Auto-Draft & 3-Tab Tracker
│   │       │   ├── candidate/      # /candidate — Step 2: Candidate & GitHub Grounding (PDF/MD/LaTeX/TXT + GitHub)
│   │       │   ├── profile/        # /profile — Legacy redirect to /candidate
│   │       │   ├── packets/        # /packets — Step 3: ATS Alignment, Application Packet Studio & Tracker
│   │       │   ├── error.tsx       # App Router error boundary
│   │       │   ├── global-error.tsx # Root App Router error boundary
│   │       │   ├── not-found.tsx   # App Router 404 fallback
│   │       │   └── api/            # Standalone route handlers (mirrors NestJS API)
│   │       ├── components/         # AppShell, EntitlementNotice, Framer Motion primitives
│   │       └── lib/
│   │           ├── brand.ts        # Client-safe NEXT_PUBLIC_* brand resolution + link/date helpers
│   │           ├── entitlements.ts # Client EntitlementError helper
│   │           ├── api.ts          # API client + namespaced browser persistence
│   │           ├── pdf.ts          # Single-column ATS PDF generator (pdf-lib)
│   │           └── server/         # Server logic + buyer entitlement hook (entitlements.ts)
│   └── api/                        # Optional standalone NestJS 11 backend API (port 4000)
│       └── src/
│           ├── common/entitlements.ts
│           ├── health/
│           ├── profile/
│           ├── jobs/
│           ├── applications/
│           └── storage/
├── .env.example
├── DESIGN.md
└── pnpm-workspace.yaml
```

## Quick Start

```bash
pnpm install
cp .env.example .env

# Run ESLint + strict TypeScript checks across shared, api, and web
pnpm lint

# Production build (shared -> api -> web)
pnpm build
```

### Deployment Mode 1: Standalone Next.js (Simplest / Vercel-Ready)
Leave `NEXT_PUBLIC_API_URL` unset (or empty) in `.env`. The Next.js frontend uses its built-in `/api/*` route handlers in `apps/web/src/app/api/*`:

```bash
pnpm --filter @jobcraft/web start
# or for development:
pnpm dev:web
```

### Deployment Mode 2: Split Next.js Frontend + NestJS Backend
Set `NEXT_PUBLIC_API_URL=http://localhost:4000` (or your deployed API origin) and `CORS_ORIGIN=http://localhost:3000`:

```bash
pnpm dev:api   # NestJS API on http://localhost:4000/api
pnpm dev:web   # Next.js Web on http://localhost:3000
```

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_BRAND_NAME` | `JobCraft ATS` | Header, footer, page titles, and UI copy brand name |
| `NEXT_PUBLIC_BRAND_TAGLINE` | `Intake & Packet Workbench` | Header subtitle under brand name |
| `NEXT_PUBLIC_BRAND_DESCRIPTION` | *(see `.env.example`)* | Default `<meta name="description">` |
| `NEXT_PUBLIC_BRAND_COMPANY` | `JobCraft` | Company identifier in brand config |
| `NEXT_PUBLIC_BRAND_LOGO_TEXT` | `JC` | Monogram inside header badge (up to 4 chars) |
| `NEXT_PUBLIC_STORAGE_PREFIX` | `jobcraft_ats` | Browser `localStorage`/`sessionStorage` key prefix |
| `NEXT_PUBLIC_BRAND_ACCENT` | `#1D4ED8` | Optional hex override for `--accent-primary` (auto-derives hover/soft tints) |
| `NEXT_PUBLIC_BRAND_ACCENT_HOVER` | *(derived)* | Optional hex override for `--accent-hover` |
| `NEXT_PUBLIC_BRAND_FOOTER_NOTE` | *(default)* | Optional right-hand footer note when legal/support links are unset |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | *(unset)* | Optional `mailto:` link shown in footer |
| `NEXT_PUBLIC_SUPPORT_URL` | *(unset)* | Optional Support link shown in footer |
| `NEXT_PUBLIC_PRIVACY_URL` | *(unset)* | Optional Privacy link shown in footer |
| `NEXT_PUBLIC_TERMS_URL` | *(unset)* | Optional Terms link shown in footer |
| `ENTITLEMENT_MODE` | `open` | Set to `auth_required` (require sign-in) or `header_gate` (enforce upstream auth/plan headers) |
| `NEXT_PUBLIC_BILLING_UPGRADE_URL` | *(unset)* | Optional upgrade/sign-in link shown when API returns `401`/`402` |
| `BILLING_UPGRADE_URL` | *(unset)* | Server-side upgrade URL returned in `401`/`402` JSON errors |
| `GEMINI_API_KEY` | *(unset)* | Optional Gemini API key; deterministic engine runs when unset |
| `GEMINI_EXTRACTION_MODEL` | `gemini-2.5-flash` | Model used for job intake extraction |
| `GEMINI_RADAR_MODEL` | `gemini-4-hydrogen` | Fast scoring tier used by `POST /api/radar/scan` |
| `GEMINI_GENERATION_MODEL` | `gemini-2.5-pro` | Model used for tailored application packet generation |
| `GITHUB_TOKEN` | *(unset)* | Optional GitHub PAT for higher GitHub REST API rate limits |
| `GOOGLE_CLIENT_ID` / `SECRET` / `REDIRECT_URI` | *(unset)* / `http://localhost:3000/api/auth/google/callback` | Unified Google Sign-In (`openid email profile`) + Gmail Drafts (`gmail.compose`) with PDF resume attachment |
| `SMTP_HOST` / `PORT` / `USER` / `PASS` / `MAIL_FROM` | *(unset)* / `587` | SMTP provider credentials for Email OTP verification codes (`POST /api/auth/otp/send` & `/verify`); localhost shows a local code fallback when unset |
| `SMTP_SECURE` | *(derived from port)* | Optional `true`/`false` TLS override (`true` on port `465`, `false` for STARTTLS) |
| `AUTH_SESSION_SECRET` / `APP_URL` | *(local dev key)* / `http://localhost:3000` | HMAC/AES secret for signed HttpOnly session cookies, OTP challenge tokens & encrypted OAuth token cookies |
| `GMAIL_CLIENT_ID` / `SECRET` / `REFRESH_TOKEN` | *(unset)* | Optional legacy static OAuth2 credentials for server-side Gmail drafts |
| `NEXT_PUBLIC_API_URL` | *(unset)* | Empty for Next.js `/api/*` routes, or `http://localhost:4000` for NestJS |
| `API_PORT` / `CORS_ORIGIN` | `4000` / `http://localhost:3000` | NestJS port and allowed CORS origin(s) |
| `STORE_FILE_PATH` | `/tmp/jobcraft-ats-store.json` | Optional file store path override for Next.js standalone mode |

## Buyer Handover Guide

### 1. White-Label Rebranding
1. Set `NEXT_PUBLIC_BRAND_*`, `NEXT_PUBLIC_STORAGE_PREFIX`, `NEXT_PUBLIC_SUPPORT_*`, `NEXT_PUBLIC_PRIVACY_URL`, and `NEXT_PUBLIC_TERMS_URL` in your deployment environment (`.env`).
2. Review [packages/shared/src/config.ts](packages/shared/src/config.ts) and [apps/web/src/lib/brand.ts](apps/web/src/lib/brand.ts) for any additional domain fields you want to expose.
3. Optional custom brand color: set `NEXT_PUBLIC_BRAND_ACCENT=#0F766E` (any valid 3/6-digit hex color) or adjust tokens in [apps/web/src/app/globals.css](apps/web/src/app/globals.css) and [DESIGN.md](DESIGN.md).

### 2. Google Sign-In, Email OTP & Adding Your Own Paywall
Users can authenticate via **Sign in with Google** (`/api/auth/google/start` -> `/api/auth/google/callback`) or **Email OTP** (`POST /api/auth/otp/send` -> `POST /api/auth/otp/verify`) to tie their profile, Job Radar tracker, saved packets, and `gmail.compose` draft creation to a signed HttpOnly session (`jc_session`). Email OTP issues 6-digit single-use codes with 10-minute expiration, 30-second resend cooldown, rate limiting, and 5-attempt lockout, delivered via `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` (with a developer-only localhost fallback preview when SMTP env vars are unset). Email OTP users can also connect Gmail (`gmail.compose`) afterwards while keeping their `email:<address>` workspace intact.

Core intake, grounding, and packet generation run without a consumer billing wall out of the box (`ENTITLEMENT_MODE=open`). Every gated mutation routes through a centralized paywall/entitlement hook:
- **Shared Central Gate (`canGeneratePacket` / `paywallHook`):** [packages/shared/src/entitlements.ts](packages/shared/src/entitlements.ts) (`canGeneratePacket`, `paywallHook`, `registerPaywallHook`, `EntitlementProvider`)
- **Next.js API:** [apps/web/src/lib/server/entitlements.ts](apps/web/src/lib/server/entitlements.ts) (`enforcePacketGenerationGate(req, ...)` and `enforceEntitlement(req, feature)`)
- **NestJS API:** [apps/api/src/common/entitlements.ts](apps/api/src/common/entitlements.ts) (`assertCanGeneratePacket(headers, ...)` and `assertApiEntitlement(headers, feature)`)

**Option A — Auth & Proxy Header Gate (zero code change):**
Set `ENTITLEMENT_MODE=auth_required` to require an authenticated Google or Email OTP session on mutations, or `ENTITLEMENT_MODE=header_gate` to enforce trusted headers from your auth/billing middleware (`x-tenant-user-id`, optional `x-entitlement-plan`, and comma-separated `x-entitlement-features` such as `job_intake,profile_ingest,packet_generate` or `*`).

**Option B — Centralized `paywallHook` / SDK Integration (Stripe, Paddle, Clerk, Auth0, Supabase):**
Call `registerPaywallHook(async (ctx) => ...)` in startup/server config (or replace `createDefaultEntitlementProvider(...)` in `entitlements.ts`). Because packet creation calls `canGeneratePacket()` -> `paywallHook()`, a buyer can enforce free-tier limits (`ctx.currentPacketCount`), plan checks, or customer portal redirects from a single hook over authenticated Google/Email OTP users. When `allowed` is `false` (`code: 'AUTH_REQUIRED' | 'ENTITLEMENT_REQUIRED'`), the API returns HTTP `401` or `402` and the frontend renders `<EntitlementNotice>` (`apps/web/src/components/EntitlementNotice.tsx`) with sign-in modal trigger or your `upgradeUrl`.

### 3. Replacing Ephemeral JSON Storage for Multi-Tenant SaaS
Currently, standalone Next.js routes persist state per workspace (`default`, `google:<sub>`, or `email:<address>`) in `STORE_FILE_PATH` (`/tmp/jobcraft-ats-store.json`) plus browser `localStorage`, and NestJS persists to `apps/api/data/store.json`. Before multi-tenant production launch:
- Replace [apps/web/src/lib/server/store.ts](apps/web/src/lib/server/store.ts) and [apps/api/src/storage/storage.service.ts](apps/api/src/storage/storage.service.ts) with a tenant-scoped database adapter (PostgreSQL/Prisma/Drizzle) keyed by `workspaceKey` / `user.userId`.

### 4. URL Intake, Strict Grounding & Application Workflow
- **URL Safety & Anti-Bot Handling:** Server-side URL fetches validate public `http`/`https` destinations (`isSafeExternalUrl` blocks loopback, metadata, and RFC1918 private IPs) and surface clear `urlNotice` banners whenever LinkedIn, Facebook, or external portals block automated requests (`HTTP 401/403/429/999`, login walls, or thin HTML).
- **Strict Grounding Proof & Diff Summary:** `/packets` maps every tailored section (`Summary`, `Experience`, `Projects`, `Technical Skills`, `Education`) back to verified resume items and clickable GitHub repositories, excludes unverified missing skills, strips placeholder `— Company` suffixes, and preserves ongoing/expected/uncompleted degree dates verbatim.
- **1-Click PDF + Gmail Draft, Status & Interview Prep:** Generates single-column text-selectable `<Name>_<Company>_<Role>_Resume.pdf` exports, creates `multipart/mixed` Gmail drafts ready for human review (with automatic PDF download + clipboard + compose fallback when OAuth isn't connected), tracks status (`Draft Ready`, `Gmail Drafted`, `Applied`, `Follow-Up Due`) with persisted follow-up notes, and provides grounded **Role Talking Points & Likely Interview Questions**.

### 5. Automated Job Radar, Eligibility Matcher & 3-Tab Application Tracker (`/radar` & `/packets`)
- **Default Master Resume & Eligibility Rules:** Save a Default Master Resume (`.pdf`, `.md`, `.tex`, `.txt`) + GitHub profile (e.g., `niloydiu` or any user), target keywords, minimum eligibility threshold (default `75%`), preferred work modes (`Remote`, `Hybrid`, `On-site`), and excluded keywords.
- **Scan Eligible Jobs (`POST /api/radar/scan`):** Fetches public feeds (**Remotive**, **Arbeitnow**, **Himalayas**, **Greenhouse**, **Lever**, **Ashby**) plus queued JDs/URLs and scores roles strictly against verified experience (`Gemini 4 Hydrogen` with deterministic fallback).
- **Human-Confirmed Auto-Drafting (Cap `<= 5` per scan):** Automatically builds tailored ATS PDFs, cover notes, and screening answers for top matches. Direct-email roles create **Gmail Drafts with the PDF attached** (`Gmail Draft Ready`, never auto-sent) when Gmail OAuth is connected; portal roles mark `Portal Action Ready` with 1-click copy kits and direct links (never bypassing CAPTCHAs or Terms of Service).
- **3-Tab Tracker & High-Match Alerts:** Filter instantly across **Applied** (date, match score, follow-up tracking, tailored resume snapshot), **Eligible Queue** (why it matched, missing keywords, 1-click **Generate Kit & Apply**, **Mark Applied**, **Skip**), and **Filtered** (transparent threshold/exclusion reasons), paired with a header **Alerts** bell (`>= 80%`) and summary digest draft generator.
