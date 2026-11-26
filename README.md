# JobCraft AI

Full-stack job-post intake (pasted job descriptions, LinkedIn URLs, Facebook URLs), grounded resume/GitHub evidence alignment, and application-ready kit generator built with **Next.js App Router**, **NestJS**, and `@jobcraft/shared`.

## Monorepo Layout

```text
jobcraft-ai/
├── apps/
│   ├── api/                 # NestJS backend API (port 4000)
│   │   ├── src/health/      # GET /api/health
│   │   ├── src/profile/     # GET /api/profile, POST /api/profile/ingest
│   │   ├── src/jobs/        # POST /api/jobs/intake, GET/DELETE /api/jobs
│   │   ├── src/applications/# POST /api/applications/generate, GET/PATCH/DELETE /api/applications
│   │   └── src/storage/     # JSON persistence (apps/api/data/store.json)
│   └── web/                 # Next.js App Router frontend (port 3000)
│       └── src/app/         # Job Intake (/), Candidate Grounding (/profile), Application Studio (/packets)
├── packages/
│   └── shared/              # @jobcraft/shared (types, skill alignment, single-column ATS resume builders)
├── .env.example
├── DESIGN.md
└── pnpm-workspace.yaml
```

## Quick Start

```bash
pnpm install
cp .env.example .env

# Verify strict TypeScript & production builds
pnpm typecheck
pnpm build

# Start API (port 4000) and Web (port 3000)
pnpm dev:api
pnpm dev:web
```

## Dual-Model Gemini Configuration + Deterministic Fallback
- `GEMINI_EXTRACTION_MODEL` (defaults to `gemini-2.5-flash` for fast extraction & ATS scoring — e.g. Gemini 4 Hydrogen / Flash).
- `GEMINI_GENERATION_MODEL` (defaults to `gemini-2.5-pro` for deep tailored resume & application packet generation — e.g. Gemini 4 Neon / Pro).
- When `GEMINI_API_KEY` is omitted or unavailable, both intake extraction and application packet generation seamlessly use the deterministic grounded engine.

## LinkedIn & Facebook URL Handling
When a LinkedIn or Facebook URL is provided, the backend performs a safe metadata fetch (`AbortSignal.timeout(5000)`) without bypassing login walls. Because LinkedIn and Facebook routinely restrict automated scraping (HTTP 401/403/999 or auth walls), `POST /api/jobs/intake` returns an explicit `urlStatus` and `urlNotice` so the UI informs the user clearly and keeps the pasted-text input ready.
