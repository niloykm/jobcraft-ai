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
│   │       │   ├── candidate/      # /candidate — Step 2: Candidate & GitHub Grounding (PDF/MD/LaTeX/TXT + GitHub)
│   │       │   ├── profile/        # /profile — Legacy redirect to /candidate
│   │       │   ├── packets/        # /packets — Step 3: ATS Alignment & Application Packet Studio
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
| `ENTITLEMENT_MODE` | `open` | Set to `header_gate` to enforce upstream auth/plan headers |
| `NEXT_PUBLIC_BILLING_UPGRADE_URL` | *(unset)* | Optional upgrade/sign-in link shown when API returns `401`/`402` |
| `BILLING_UPGRADE_URL` | *(unset)* | Server-side upgrade URL returned in `401`/`402` JSON errors |
| `GEMINI_API_KEY` | *(unset)* | Optional Gemini API key; deterministic engine runs when unset |
| `GEMINI_EXTRACTION_MODEL` | `gemini-2.5-flash` | Model used for job intake extraction |
| `GEMINI_GENERATION_MODEL` | `gemini-2.5-pro` | Model used for tailored application packet generation |
| `GITHUB_TOKEN` | *(unset)* | Optional GitHub PAT for higher GitHub REST API rate limits |
| `GOOGLE_CLIENT_ID` / `SECRET` / `REDIRECT_URI` | *(unset)* / `http://localhost:3000/api/gmail/callback` | Google OAuth2 (`gmail.compose`) for 1-click Gmail draft creation with attached PDF resume |
| `GMAIL_CLIENT_ID` / `SECRET` / `REFRESH_TOKEN` | *(unset)* | Optional legacy static OAuth2 credentials for server-side Gmail drafts |
| `NEXT_PUBLIC_API_URL` | *(unset)* | Empty for Next.js `/api/*` routes, or `http://localhost:4000` for NestJS |
| `API_PORT` / `CORS_ORIGIN` | `4000` / `http://localhost:3000` | NestJS port and allowed CORS origin(s) |
| `STORE_FILE_PATH` | `/tmp/jobcraft-ats-store.json` | Optional file store path override for Next.js standalone mode |

## Buyer Handover Guide

### 1. White-Label Rebranding
1. Set `NEXT_PUBLIC_BRAND_*`, `NEXT_PUBLIC_STORAGE_PREFIX`, `NEXT_PUBLIC_SUPPORT_*`, `NEXT_PUBLIC_PRIVACY_URL`, and `NEXT_PUBLIC_TERMS_URL` in your deployment environment (`.env`).
2. Review [packages/shared/src/config.ts](packages/shared/src/config.ts) and [apps/web/src/lib/brand.ts](apps/web/src/lib/brand.ts) for any additional domain fields you want to expose.
3. Optional custom brand color: set `NEXT_PUBLIC_BRAND_ACCENT=#0F766E` (any valid 3/6-digit hex color) or adjust tokens in [apps/web/src/app/globals.css](apps/web/src/app/globals.css) and [DESIGN.md](DESIGN.md).

### 2. Adding Your Own Auth & Paywall
Core intake, grounding, and packet generation run without a paywall out of the box (`ENTITLEMENT_MODE=open`). Every gated mutation already passes through a single modular hook:
- **Next.js API:** [apps/web/src/lib/server/entitlements.ts](apps/web/src/lib/server/entitlements.ts) (`enforceEntitlement(req, feature)`)
- **NestJS API:** [apps/api/src/common/entitlements.ts](apps/api/src/common/entitlements.ts) (`assertApiEntitlement(headers, feature)`)
- **Shared Contract:** [packages/shared/src/entitlements.ts](packages/shared/src/entitlements.ts) (`EntitlementProvider`, `EntitlementFeature`, `EntitlementDecision`)

**Option A — Proxy / Middleware Header Gate (zero code change):**
Set `ENTITLEMENT_MODE=header_gate` and inject trusted headers from your auth/billing middleware (`x-tenant-user-id`, optional `x-entitlement-plan`, and comma-separated `x-entitlement-features` such as `job_intake,profile_ingest,packet_generate` or `*`).

**Option B — Direct SDK Integration (Stripe, Paddle, Clerk, Auth0, Supabase):**
Replace `createDefaultEntitlementProvider(...)` in `getEntitlementProvider()` / `getApiEntitlementProvider()` with your own `EntitlementProvider` implementation. When `checkFeature()` returns `{ allowed: false, code: 'AUTH_REQUIRED' | 'ENTITLEMENT_REQUIRED', reason, upgradeUrl }`, the API returns HTTP `401` or `402` and the frontend automatically renders `<EntitlementNotice>` (`apps/web/src/components/EntitlementNotice.tsx`) with your `upgradeUrl`.

### 3. Replacing Ephemeral JSON Storage for Multi-Tenant SaaS
Currently, standalone Next.js routes persist state to `STORE_FILE_PATH` (`/tmp/jobcraft-ats-store.json`) and NestJS persists to `apps/api/data/store.json` (plus browser `localStorage` cache for single-user continuity). Before multi-tenant production launch:
- Replace [apps/web/src/lib/server/store.ts](apps/web/src/lib/server/store.ts) and [apps/api/src/storage/storage.service.ts](apps/api/src/storage/storage.service.ts) with a tenant-scoped database adapter (PostgreSQL/Prisma/Drizzle) keyed by `user.tenantId` / `user.userId` from `EntitlementProvider.resolveUser()`.

### 4. URL Intake & Strict Grounding Behavior
- **URL Safety & Anti-Bot Handling:** Server-side URL fetches validate public `http`/`https` destinations (`isSafeExternalUrl` blocks loopback, metadata, and RFC1918 private IPs) and surface clear `urlNotice` banners whenever LinkedIn, Facebook, or external portals block automated requests (`HTTP 401/403/429/999`, login walls, or thin HTML).
- **Strict Resume & GitHub Grounding:** All ATS scores, matched/adjacent/missing breakdowns, tailored Markdown/Plain Text/LaTeX/PDF resumes, cover letters, DM pitches, and email drafts rely solely on parsed candidate evidence. Missing job requirements are excluded from candidate claims and reported transparently.
