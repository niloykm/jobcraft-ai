export type EntitlementFeature =
  | 'job_intake'
  | 'profile_ingest'
  | 'packet_generate'
  | 'packet_export_pdf'
  | 'packet_export_latex'
  | 'gmail_draft'
  | 'ai_generation'
  | 'radar_scan'
  | 'portal_qa'
  | 'followup_draft';

export type EntitlementMode = 'open' | 'auth_required' | 'header_gate';

export interface UsageEvent {
  feature: EntitlementFeature;
  workspaceKey: string;
  userId?: string;
  tenantId?: string;
  plan?: string;
  units?: number;
  metadata?: Record<string, string | number | boolean | undefined>;
  timestamp?: string;
}

export interface UsageSummary {
  workspaceKey: string;
  totalEvents: number;
  countsByFeature: Partial<Record<EntitlementFeature, number>>;
  lastRecordedAt?: string;
}

export interface QuotaConfig {
  freePacketLimit?: number;
  freeRadarScanLimit?: number;
}

export interface EntitlementUserContext {
  userId?: string;
  tenantId?: string;
  plan?: string;
  email?: string;
  name?: string;
  provider?: 'google' | 'email_otp' | 'header';
  roles?: string[];
  features?: string[];
}

export interface EntitlementDecision {
  allowed: boolean;
  feature: EntitlementFeature;
  code?: 'AUTH_REQUIRED' | 'ENTITLEMENT_REQUIRED';
  reason?: string;
  upgradeUrl?: string;
  remainingQuota?: number;
}

export type HeaderReader = (name: string) => string | undefined;

/**
 * Modular integration contract for buyers adding authentication, tenant isolation,
 * seat management, or subscription paywalls on top of JobCraft ATS.
 */
export interface EntitlementProvider {
  resolveUser(headers: HeaderReader): Promise<EntitlementUserContext | null>;
  checkFeature(
    feature: EntitlementFeature,
    user: EntitlementUserContext | null
  ): Promise<EntitlementDecision>;
}

const FEATURE_LABELS: Record<EntitlementFeature, string> = {
  job_intake: 'job intake',
  profile_ingest: 'candidate grounding',
  packet_generate: 'application packet generation',
  packet_export_pdf: 'ATS PDF export',
  packet_export_latex: 'LaTeX export',
  gmail_draft: 'Gmail draft sync',
  ai_generation: 'AI-assisted tailoring',
  radar_scan: 'job radar scanning',
  portal_qa: 'portal screening Q&A',
  followup_draft: 'follow-up Gmail drafts',
};

function parsePositiveLimit(raw?: string): number | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Resolves optional free-tier quota limits for buying companies integrating
 * metered plans via ENTITLEMENT_FREE_PACKET_LIMIT and ENTITLEMENT_FREE_RADAR_LIMIT.
 */
export function resolveQuotaConfig(
  env: Record<string, string | undefined> = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env ?? {}
): QuotaConfig {
  return {
    freePacketLimit: parsePositiveLimit(env.ENTITLEMENT_FREE_PACKET_LIMIT),
    freeRadarScanLimit: parsePositiveLimit(env.ENTITLEMENT_FREE_RADAR_LIMIT),
  };
}

export function normalizeHeaderReader(
  source:
    | Headers
    | Record<string, string | string[] | undefined>
    | HeaderReader
): HeaderReader {
  if (typeof source === 'function') return source;
  if (typeof Headers !== 'undefined' && source instanceof Headers) {
    return (name: string) => source.get(name) ?? undefined;
  }
  const record = source as Record<string, string | string[] | undefined>;
  const lowered = new Map<string, string>();
  for (const [k, v] of Object.entries(record)) {
    const val = Array.isArray(v) ? v[0] : v;
    if (typeof val === 'string') lowered.set(k.toLowerCase(), val);
  }
  return (name: string) => lowered.get(name.toLowerCase());
}

/**
 * Creates the built-in entitlement provider.
 *
 * - `mode: 'open'` (default): allows all features without requiring upstream auth/billing headers.
 * - `mode: 'auth_required'`: requires a signed-in user (Google, Email OTP, or header context).
 * - `mode: 'header_gate'`: expects an upstream reverse proxy, API gateway, or Next.js middleware
 *   to inject `x-tenant-user-id` (or `x-user-id`) and optional `x-entitlement-plan` / `x-entitlement-features`,
 *   or an authenticated user session.
 */
export function createDefaultEntitlementProvider(options?: {
  mode?: EntitlementMode;
  upgradeUrl?: string;
}): EntitlementProvider {
  const mode: EntitlementMode =
    options?.mode === 'header_gate'
      ? 'header_gate'
      : options?.mode === 'auth_required'
        ? 'auth_required'
        : 'open';
  const upgradeUrl = options?.upgradeUrl?.trim() || undefined;

  return {
    async resolveUser(readHeader) {
      const userId =
        readHeader('x-tenant-user-id')?.trim() ||
        readHeader('x-user-id')?.trim();
      const tenantId = readHeader('x-tenant-id')?.trim();
      const plan = readHeader('x-entitlement-plan')?.trim();
      const email = readHeader('x-user-email')?.trim();
      const rolesRaw = readHeader('x-user-roles')?.trim();
      const featuresRaw = readHeader('x-entitlement-features')?.trim();

      if (!userId && !tenantId && !plan && !featuresRaw) {
        return null;
      }

      return {
        userId,
        tenantId,
        plan,
        email,
        roles: rolesRaw
          ? rolesRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
        features: featuresRaw
          ? featuresRaw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      };
    },

    async checkFeature(feature, user) {
      if (mode === 'open') {
        return { allowed: true, feature };
      }

      if (!user?.userId) {
        return {
          allowed: false,
          feature,
          code: 'AUTH_REQUIRED',
          reason: `Sign in to access ${FEATURE_LABELS[feature]}.`,
          upgradeUrl,
        };
      }

      if (mode === 'auth_required') {
        return { allowed: true, feature };
      }

      if (user.features && user.features.length > 0) {
        const hasAll = user.features.includes('*');
        const hasFeature = user.features.includes(feature);
        if (!hasAll && !hasFeature) {
          return {
            allowed: false,
            feature,
            code: 'ENTITLEMENT_REQUIRED',
            reason: `Your current plan${
              user.plan ? ` (${user.plan})` : ''
            } does not include ${FEATURE_LABELS[feature]}.`,
            upgradeUrl,
          };
        }
      }

      return { allowed: true, feature };
    },
  };
}

export interface PaywallHookContext {
  feature: EntitlementFeature;
  user: EntitlementUserContext | null;
  currentPacketCount?: number;
  jobId?: string;
  mode?: EntitlementMode;
  upgradeUrl?: string;
}

export type PaywallHook = (
  context: PaywallHookContext
) => Promise<EntitlementDecision> | EntitlementDecision;

let activePaywallHook: PaywallHook | null = null;

/**
 * Registers a custom paywall/entitlement policy (e.g., Stripe, Paddle, seat quota,
 * or plan tier validation) across both Next.js and NestJS API endpoints.
 */
export function registerPaywallHook(hook: PaywallHook): void {
  activePaywallHook = hook;
}

/**
 * Restores the default built-in paywall hook behavior (primarily for tests/resets).
 */
export function resetPaywallHook(): void {
  activePaywallHook = null;
}

/**
 * Centralized paywall/entitlement extension hook.
 * If a buyer registers a custom hook via `registerPaywallHook()`, it runs here;
 * otherwise, it delegates to `createDefaultEntitlementProvider`.
 */
export async function paywallHook(
  context: PaywallHookContext
): Promise<EntitlementDecision> {
  if (activePaywallHook) {
    return await activePaywallHook(context);
  }
  const provider = createDefaultEntitlementProvider({
    mode: context.mode,
    upgradeUrl: context.upgradeUrl,
  });
  return provider.checkFeature(context.feature, context.user);
}

/**
 * Explicit gate checked before generating an application packet.
 * Buying companies can customize quota, plan, or auth enforcement centrally via `paywallHook`.
 */
export async function canGeneratePacket(
  context: Omit<PaywallHookContext, 'feature'>
): Promise<EntitlementDecision> {
  return paywallHook({
    ...context,
    feature: 'packet_generate',
  });
}

export interface AllowanceCheckContext extends PaywallHookContext {
  usage?: UsageSummary;
  quotas?: QuotaConfig;
}

/**
 * Pluggable billing/paywall adapter interface for buyers attaching Stripe,
 * Paddle, Clerk, or custom credit metering.
 */
export interface BillingAdapter {
  checkAllowance(
    context: AllowanceCheckContext
  ): Promise<EntitlementDecision> | EntitlementDecision;
  recordUsage?(event: UsageEvent): Promise<void> | void;
}

let activeBillingAdapter: BillingAdapter | null = null;

/**
 * Registers a custom billing/quota adapter across both Next.js and NestJS APIs.
 */
export function registerBillingAdapter(adapter: BillingAdapter): void {
  activeBillingAdapter = adapter;
}

/**
 * Restores default billing adapter behavior (primarily for tests/resets).
 */
export function resetBillingAdapter(): void {
  activeBillingAdapter = null;
}

export interface EntitlementService {
  checkAllowance(context: AllowanceCheckContext): Promise<EntitlementDecision>;
  recordUsage(event: UsageEvent): Promise<UsageEvent>;
}

/**
 * Creates a buyer-extensible EntitlementService supporting auth/header gating,
 * plan quotas, custom `registerBillingAdapter()` overrides, and usage metering.
 */
export function createEntitlementService(options?: {
  quotas?: QuotaConfig;
  onRecordUsage?: (event: UsageEvent) => Promise<void> | void;
}): EntitlementService {
  return {
    async checkAllowance(context) {
      const quotas = context.quotas ?? options?.quotas;
      if (activeBillingAdapter) {
        return await activeBillingAdapter.checkAllowance({ ...context, quotas });
      }

      const decision = await paywallHook(context);
      if (!decision.allowed) return decision;
      if (context.mode === 'open' || !quotas) {
        return decision;
      }

      const plan = context.user?.plan?.trim().toLowerCase();
      const isPaidPlan = Boolean(plan && plan !== 'free' && plan !== 'starter');
      if (isPaidPlan) {
        return decision;
      }

      if (
        context.feature === 'packet_generate' &&
        quotas.freePacketLimit !== undefined
      ) {
        const used =
          context.currentPacketCount ??
          context.usage?.countsByFeature?.packet_generate ??
          0;
        if (used >= quotas.freePacketLimit) {
          return {
            allowed: false,
            feature: context.feature,
            code: 'ENTITLEMENT_REQUIRED',
            reason: `Free plan limit reached (${quotas.freePacketLimit} application packets). Upgrade your plan to generate more.`,
            upgradeUrl: context.upgradeUrl,
            remainingQuota: 0,
          };
        }
        return {
          ...decision,
          remainingQuota: Math.max(0, quotas.freePacketLimit - used),
        };
      }

      if (
        context.feature === 'radar_scan' &&
        quotas.freeRadarScanLimit !== undefined
      ) {
        const used = context.usage?.countsByFeature?.radar_scan ?? 0;
        if (used >= quotas.freeRadarScanLimit) {
          return {
            allowed: false,
            feature: context.feature,
            code: 'ENTITLEMENT_REQUIRED',
            reason: `Free plan limit reached (${quotas.freeRadarScanLimit} radar scans). Upgrade your plan to continue scanning.`,
            upgradeUrl: context.upgradeUrl,
            remainingQuota: 0,
          };
        }
        return {
          ...decision,
          remainingQuota: Math.max(0, quotas.freeRadarScanLimit - used),
        };
      }

      return decision;
    },

    async recordUsage(event) {
      const normalized: UsageEvent = {
        ...event,
        units: event.units ?? 1,
        timestamp: event.timestamp ?? new Date().toISOString(),
      };
      if (activeBillingAdapter?.recordUsage) {
        await activeBillingAdapter.recordUsage(normalized);
      }
      if (options?.onRecordUsage) {
        await options.onRecordUsage(normalized);
      }
      return normalized;
    },
  };
}

const defaultEntitlementService = createEntitlementService();

export async function checkAllowance(
  context: AllowanceCheckContext
): Promise<EntitlementDecision> {
  return defaultEntitlementService.checkAllowance(context);
}

export async function recordUsage(event: UsageEvent): Promise<UsageEvent> {
  return defaultEntitlementService.recordUsage(event);
}
