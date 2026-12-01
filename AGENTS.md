# JobCraft ATS — Engineering & Architecture Memory

This monorepo houses **JobCraft ATS** (`jobcraft-ai`), a white-label Next.js + NestJS + TypeScript application that converts raw job postings and verified candidate experience (resume + public GitHub repositories) into ATS-aligned application packets, portal screening answers, Gmail drafts with attached PDFs, and Job Radar match feeds.

---

## 1. Repository Layout

- `packages/shared` (`@jobcraft/shared`): Domain types, ATS match & grounding proof (`ats.ts`, `packet.ts`), centralized AI model routing (`config.ts`), entitlement & quota billing adapter (`entitlements.ts`), repository interface (`repository.ts`), Job Radar matching/caching (`radar.ts`), modular Google/LinkedIn/ATS job search provider adapters & deduplication (`radar-providers.ts`), OAuth/OTP env validation (`auth-env.ts`), and Gmail MIME/PDF helpers (`gmail.ts`).
- `apps/web` (`@jobcraft/web`): Next.js App Router frontend + deployable API route handlers (`src/app/api/**`), server runtime (`src/lib/server/**`), white-label brand config (`src/lib/brand.ts`), client PDF builder (`src/lib/pdf.ts`), and studio views (`/`, `/candidate`, `/packets`, `/radar`).
- `apps/api` (`@jobcraft/api`): Standalone NestJS backend service mirroring all API controllers, DTO validation, storage adapter (`StorageService`), and auth/session handling for split web+API hosting.
- `prisma/schema.example.prisma`: Multi-tenant PostgreSQL + Prisma database blueprint for swapping the default JSON/file workspace store to managed SQL.
- `scripts/`: End-to-end verification tests (`verify-auth.test.ts`, `verify-upgrade.test.ts`) executed directly via `tsx --test`.

---

## 2. Core Architectural Invariants

1. **Workspace Repository Boundary (`WorkspaceRepository`)**:
   - All per-workspace reads/writes (candidate profiles, parsed jobs, application packets, Gmail tokens, Radar state, usage events) and global auth state (OAuth state tokens, OTP challenges, OTP rate limits) flow through `WorkspaceRepository` (`apps/web/src/lib/server/store.ts` & `apps/api/src/storage/storage.service.ts`).
   - Route handlers and NestJS controllers never read or mutate storage files directly.
2. **Centralized AI Model Routing (`resolveModelRoutingConfig`)**:
   - Default lightweight extraction, Radar scoring, and Portal Q&A model: `gemini-4-hydrogen` (`GEMINI_EXTRACTION_MODEL`, `GEMINI_RADAR_MODEL`, `GEMINI_QUESTION_MODEL`).
   - Default deep tailored resume & packet generation model: `gemini-4-neon` (`GEMINI_GENERATION_MODEL`).
   - When `GEMINI_API_KEY` is absent or an AI call fails/times out, all endpoints fall back cleanly to verified deterministic grounding without fabricated claims.
3. **Entitlement & Billing Hook (`EntitlementService` + `BillingAdapter`)**:
   - Configured via `ENTITLEMENT_MODE` (`open` | `auth_required` | `header_gate`), `ENTITLEMENT_FREE_PACKET_LIMIT`, and `ENTITLEMENT_FREE_RADAR_LIMIT`.
   - Protected high-cost mutations (`POST /api/applications/generate`, `POST /api/applications/:id/answer-question`, `POST /api/radar/scan`, `POST /api/radar/jobs/:id/kit`) check `checkAllowance` before execution and call `recordUsage` afterward.
4. **Authentication, OAuth & Email OTP Security**:
   - Sessions use HMAC-SHA256 signed `HttpOnly` cookies (`AUTH_SESSION_SECRET`, auto-derived per instance only on non-production localhost).
   - Google OAuth validates single-use `state` tokens (10-minute TTL) and never mixes Sign-In OAuth (`openid email profile`) with explicit Gmail draft consent (`gmail.compose`) unnecessarily unless requested.
   - Email OTP issues 6-digit single-use codes (10-minute TTL, hashed with per-challenge salt, max 5 failed attempts, rate-limited per email) and requires `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM` outside local preview mode.
5. **Bounded Job Radar & Score Caching**:
   - Radar scans compute SHA-256 cache keys combining normalized JD content and candidate profile hash (`computeProfileScoreHash`), reusing cached scores and capping fresh AI calls to at most 5 roles per run (`MAX_NEW_AI_SCORES_PER_SCAN = 5`) to protect serverless latency and quotas.

---

## 3. UI & Design Invariants (`DESIGN.md`)

- Follow the 60-30-10 warm paper (`#FAF9F6`) + slate surface (`#F2F0EB`) + editorial emerald (`#0E7C66`) token system at WCAG AA (`>= 4.5:1`).
- Keep numeric badges, scores, dates, and quotas in `tabular-nums`.
- Honor reduced motion (`<MotionConfig reducedMotion="user">`) and never use `dangerouslySetInnerHTML` for diff highlighting.
- Keep user-facing UI free of internal debug/engine jargon (`Workspace Ready`, `AI-Assisted Match`, `Verified Skill Match`).

---

## 4. Verification Commands

Run from repo root after edits:

```bash
pnpm typecheck
pnpm test:auth
pnpm test:upgrade
pnpm lint
pnpm build
```

Never commit `.env`, `.env.local`, `.vercel/`, or real OAuth/SMTP secrets. Keep `.env.example` strictly blank for all credentials.
