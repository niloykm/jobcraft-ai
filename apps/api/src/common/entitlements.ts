import { HttpException, HttpStatus } from '@nestjs/common';
import {
  createDefaultEntitlementProvider,
  normalizeHeaderReader,
  resolveBrandConfig,
  type EntitlementFeature,
  type EntitlementMode,
  type EntitlementProvider,
} from '@jobcraft/shared';

export function getApiEntitlementMode(): EntitlementMode {
  return process.env.ENTITLEMENT_MODE?.trim() === 'header_gate'
    ? 'header_gate'
    : 'open';
}

/**
 * Buyer extension point for the NestJS API: swap `createDefaultEntitlementProvider`
 * with a provider backed by your JWT/session + billing entitlement store.
 */
export function getApiEntitlementProvider(): EntitlementProvider {
  const brand = resolveBrandConfig(process.env);
  return createDefaultEntitlementProvider({
    mode: getApiEntitlementMode(),
    upgradeUrl:
      process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
}

export async function assertApiEntitlement(
  headers: Record<string, string | string[] | undefined>,
  feature: EntitlementFeature
): Promise<void> {
  const provider = getApiEntitlementProvider();
  const user = await provider.resolveUser(normalizeHeaderReader(headers));
  const decision = await provider.checkFeature(feature, user);
  if (decision.allowed) return;

  const status =
    decision.code === 'AUTH_REQUIRED'
      ? HttpStatus.UNAUTHORIZED
      : HttpStatus.PAYMENT_REQUIRED;

  throw new HttpException(
    {
      code: decision.code ?? 'ENTITLEMENT_REQUIRED',
      feature: decision.feature,
      message:
        decision.reason ||
        'Access to this capability requires an active plan or sign-in.',
      upgradeUrl: decision.upgradeUrl,
    },
    status
  );
}
