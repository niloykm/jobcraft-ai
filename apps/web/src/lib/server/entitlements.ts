import {
  createDefaultEntitlementProvider,
  normalizeHeaderReader,
  resolveBrandConfig,
  type EntitlementDecision,
  type EntitlementFeature,
  type EntitlementMode,
  type EntitlementProvider,
} from '@jobcraft/shared';
import { NextResponse } from 'next/server';

/**
 * Resolves the active entitlement gating mode.
 * - `open` (default): all endpoints remain accessible for standalone / local evaluation.
 * - `header_gate`: requires upstream auth/billing proxy headers (`x-tenant-user-id` / `x-user-id`,
 *   plus optional `x-entitlement-features`) before allowing gated mutations.
 */
export function getEntitlementMode(): EntitlementMode {
  return process.env.ENTITLEMENT_MODE?.trim() === 'header_gate'
    ? 'header_gate'
    : 'open';
}

/**
 * Buyer extension point: replace `createDefaultEntitlementProvider(...)` with your own
 * `EntitlementProvider` backed by Clerk/Auth0/NextAuth sessions and Stripe/Paddle/internal
 * subscription entitlements.
 */
export function getEntitlementProvider(): EntitlementProvider {
  const brand = resolveBrandConfig(process.env);
  return createDefaultEntitlementProvider({
    mode: getEntitlementMode(),
    upgradeUrl:
      process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
}

export async function checkEntitlement(
  req: Request,
  feature: EntitlementFeature
): Promise<EntitlementDecision> {
  const provider = getEntitlementProvider();
  const user = await provider.resolveUser(normalizeHeaderReader(req.headers));
  return provider.checkFeature(feature, user);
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
