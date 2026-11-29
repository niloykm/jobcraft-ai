import {
  canGeneratePacket,
  createDefaultEntitlementProvider,
  normalizeHeaderReader,
  paywallHook,
  resolveBrandConfig,
  type EntitlementDecision,
  type EntitlementFeature,
  type EntitlementMode,
  type EntitlementProvider,
  type EntitlementUserContext,
} from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { resolveRequestSession } from './auth';

/**
 * Resolves the active entitlement gating mode.
 * - `open` (default): all endpoints remain accessible without upstream auth/billing headers.
 * - `auth_required`: requires an authenticated session (Google, Email OTP, or proxy headers).
 * - `header_gate`: requires upstream auth/billing proxy headers (`x-tenant-user-id` / `x-user-id`,
 *   plus optional `x-entitlement-features`) or an authenticated session before allowing gated mutations.
 */
export function getEntitlementMode(): EntitlementMode {
  const raw = process.env.ENTITLEMENT_MODE?.trim();
  if (raw === 'header_gate') return 'header_gate';
  if (raw === 'auth_required') return 'auth_required';
  return 'open';
}

/**
 * Buyer extension point: replace `createDefaultEntitlementProvider(...)` or register
 * a custom policy via `registerPaywallHook()` backed by Stripe/Paddle/Clerk/Auth0/Supabase.
 */
export function getEntitlementProvider(): EntitlementProvider {
  const brand = resolveBrandConfig(process.env);
  return createDefaultEntitlementProvider({
    mode: getEntitlementMode(),
    upgradeUrl:
      process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
}

async function resolveEntitlementUser(
  req: Request
): Promise<EntitlementUserContext | null> {
  const provider = getEntitlementProvider();
  const headerUser = await provider.resolveUser(normalizeHeaderReader(req.headers));
  const session = resolveRequestSession(req);

  if (headerUser) {
    return {
      ...headerUser,
      provider: 'header',
      email: headerUser.email || session.auth.user?.email,
      name: session.auth.user?.name,
    };
  }

  if (session.auth.authenticated && session.auth.user) {
    return {
      userId: session.auth.user.id,
      email: session.auth.user.email,
      name: session.auth.user.name,
      provider: session.auth.user.provider,
    };
  }

  return null;
}

export async function checkEntitlement(
  req: Request,
  feature: EntitlementFeature
): Promise<EntitlementDecision> {
  const brand = resolveBrandConfig(process.env);
  const user = await resolveEntitlementUser(req);
  return paywallHook({
    feature,
    user,
    mode: getEntitlementMode(),
    upgradeUrl: process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
}

function decisionToDeniedResponse(
  decision: EntitlementDecision
): NextResponse | null {
  if (decision.allowed) return null;

  const status = decision.code === 'AUTH_REQUIRED' ? 401 : 402;
  return NextResponse.json(
    {
      code: decision.code ?? 'ENTITLEMENT_REQUIRED',
      feature: decision.feature,
      message:
        decision.reason ||
        'Access to this capability requires an active plan or sign-in.',
      upgradeUrl: decision.upgradeUrl,
    },
    { status }
  );
}

/**
 * Enforces an entitlement decision at the Next.js API boundary.
 * Returns `null` when allowed, or a 401/402 JSON NextResponse when blocked.
 */
export async function enforceEntitlement(
  req: Request,
  feature: EntitlementFeature
): Promise<NextResponse | null> {
  const decision = await checkEntitlement(req, feature);
  return decisionToDeniedResponse(decision);
}

/**
 * Explicit gate checked before generating an application packet.
 * Routes through `canGeneratePacket` -> `paywallHook` so a buyer can
 * plug in billing/quota checks in one central location.
 */
export async function enforcePacketGenerationGate(
  req: Request,
  options?: { currentPacketCount?: number; jobId?: string }
): Promise<NextResponse | null> {
  const brand = resolveBrandConfig(process.env);
  const user = await resolveEntitlementUser(req);
  const decision = await canGeneratePacket({
    user,
    currentPacketCount: options?.currentPacketCount,
    jobId: options?.jobId,
    mode: getEntitlementMode(),
    upgradeUrl: process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
  return decisionToDeniedResponse(decision);
}
