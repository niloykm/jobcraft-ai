# JobCraft ATS — Design System & Engineering Standards

White-label-ready design system adapted from `~/.gemini/GEMINI.md` for a commercial job-post intake, candidate grounding, ATS alignment audit, and application-packet studio.

## 1. Domain Classification
- **Domain:** Job-post parsing (pasted descriptions, LinkedIn/Facebook/web URLs), candidate resume + GitHub grounding, ATS keyword alignment, and application packet studio.
- **Canonical Routes:**
  - `/` — Step 1: Job Post Intake, Metadata Detection, Live ATS Preview & Grounded Match Breakdown
  - `/radar` — Filter-First Job Radar, Modular Search Providers (`Google Jobs`, `LinkedIn Jobs`, Public & ATS Boards), Eligibility Matcher, and 4-Tab Application Tracker (`Matches`, `Saved`, `Applied`, `Filtered`)
  - `/candidate` — Step 2: Candidate & GitHub Grounding (`/profile` redirects cleanly to `/candidate`)
  - `/packets` — Step 3: ATS Alignment & Application Packet Studio (5-Stage Pipeline: `Ready`, `Drafted`, `Applied`, `Follow-Up Due`, `Interview` + Custom Portal Q&A + Integrated Application Tracker)
- **Posture:** Calm commercial SaaS workbench — neutral slate-paper surfaces, crisp borders, high-contrast cobalt-ink primary actions (customizable via `NEXT_PUBLIC_BRAND_ACCENT`, which automatically derives `--accent-primary`, `--accent-hover`, and `--accent-soft`), and `tabular-nums` alignment metrics.

## 2. 60-30-10 Color Palette (WCAG AA >= 4.5:1)
- **60% Dominant Surfaces:**
  - `--bg-canvas`: `#F8F9FA` (slate-paper canvas)
  - `--bg-surface`: `#FFFFFF` (cards, parsed intake panels, packet previews)
- **30% Structural Surfaces & Borders:**
  - `--bg-subtle`: `#EEF1F4` (segmented tab wells, secondary blocks)
  - `--border-subtle`: `#DCE1E7`
  - `--border-strong`: `#B8C2CE`
  - `--text-primary`: `#111827`
  - `--text-secondary`: `#374151`
  - `--text-muted`: `#4B5563`
- **10% Single Primary Accent + Semantic Tokens:**
  - `--accent-primary`: `#1D4ED8` (default cobalt-ink; overridable via `NEXT_PUBLIC_BRAND_ACCENT`)
  - `--accent-hover`: `#1E40AF` (derived automatically or overridden via `NEXT_PUBLIC_BRAND_ACCENT_HOVER`)
  - `--accent-soft`: `#EFF6FF` (derived automatically from `--accent-primary`)
  - `--success`: `#15803D` / `--success-bg`: `#ECFDF5`
  - `--warning`: `#92400E` / `--warning-bg`: `#FFFBEB`
  - `--danger`: `#B91C1C` / `--danger-bg`: `#FEF2F2`

## 3. Typography, Spacing, Shell & Motion
- **Font Pairing:** `Plus Jakarta Sans` (UI, headings, prose) + `JetBrains Mono` (skills tags, Markdown/LaTeX previews, `tabular-nums` metrics).
- **Spacing:** Strict 4px/8px grid (`4, 8, 12, 16, 24, 32px`), consistent `8px` and `12px` border radii, `lucide-react` icons.
- **Navigation & Utility Status:** Top navigation stays strictly clean (`Job Intake`, `Job Radar`, `Candidate`, `Packets`). High-Match Alerts (`NotificationBell` for `>= 80%` radar matches), backend readiness, and **Sign in (Google OAuth & Email OTP)** (`AccountMenu` + `AuthModal`) appear cleanly in the utility cluster, paired with a 3-step workflow progress rail (`1. Job Post Intake` -> `2. Candidate & GitHub Grounding` -> `3. ATS Alignment & Application Packet`).
- **Motion Stack:** `<MotionConfig reducedMotion="user">` + `@media (prefers-reduced-motion: reduce)`, `app/template.tsx` keyed by `usePathname()`, `ScrollProgress` (`useScroll` + `useSpring`), `Reveal` (`viewport={{ once: true, amount: "some" }}`), single-row `SegmentedTabs` (`layoutId`, `stiffness: 400, damping: 31`), packet status switcher (`layoutId`), `<AnimatePresence mode="wait">` content panels, and smooth `240ms` `Accordion` disclosures.

## 4. Anti-Slop Rules & Verification
- Zero purple/blue mesh gradients, glowing neon borders, floating blobs, emojis in headings/buttons, `"Lorem ipsum"`, or fabricated resume facts.
- Browser verification mandatory at `1440x900` and `390x844` with zero console/hydration errors and zero horizontal overflow (`scrollWidth <= clientWidth`).
