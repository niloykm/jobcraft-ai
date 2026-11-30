import { HttpException, HttpStatus } from '@nestjs/common';
import {
  createDefaultEntitlementProvider,
  createEntitlementService,
  normalizeHeaderReader,
  resolveBrandConfig,
  resolveQuotaConfig,
  type EntitlementDecision,
  type EntitlementFeature,
  type EntitlementMode,
  type EntitlementProvider,
  type EntitlementUserContext,
  type UsageEvent,
} from '@jobcraft/shared';
import { readSessionFromHeaders } from '../auth/auth.service';

export function getApiEntitlementMode(): EntitlementMode {
  const raw = process.env.ENTITLEMENT_MODE?.trim();
  if (raw === 'header_gate') return 'header_gate';
  if (raw === 'auth_required') return 'auth_required';
  return 'open';
}

/**
 * Buyer extension point for the NestJS API: swap `createDefaultEntitlementProvider`
 * or call `registerPaywallHook()` backed by your JWT/session + billing entitlement store.
 */
export function getApiEntitlementProvider(): EntitlementProvider {
  const brand = resolveBrandConfig(process.env);
  return createDefaultEntitlementProvider({
    mode: getApiEntitlementMode(),
    upgradeUrl:
      process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
}

async function resolveApiEntitlementContext(
  headers: Record<string, string | string[] | undefined>
): Promise<{
  workspaceKey: string;
  user: EntitlementUserContext | null;
}> {
  const provider = getApiEntitlementProvider();
  const headerUser = await provider.resolveUser(normalizeHeaderReader(headers));
  const session = readSessionFromHeaders(headers);

  if (headerUser) {
    return {
      workspaceKey: session.workspaceKey,
      user: {
        ...headerUser,
        provider: 'header',
        email: headerUser.email || session.user?.email,
        name: session.user?.name,
      },
    };
  }

  if (session.user) {
    return {
      workspaceKey: session.workspaceKey,
      user: {
        userId: session.user.id,
        email: session.user.email,
        name: session.user.name,
        provider: session.user.provider,
      },
    };
  }

  return { workspaceKey: session.workspaceKey, user: null };
}

function throwIfDenied(decision: EntitlementDecision): void {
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

export async function assertApiEntitlement(
  headers: Record<string, string | string[] | undefined>,
  feature: EntitlementFeature
): Promise<void> {
  const brand = resolveBrandConfig(process.env);
  const { user } = await resolveApiEntitlementContext(headers);
  const service = createEntitlementService({
    quotas: resolveQuotaConfig(process.env),
  });
  const decision = await service.checkAllowance({
    feature,
    user,
    mode: getApiEntitlementMode(),
    upgradeUrl: process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
  throwIfDenied(decision);
}

export async function assertCanGeneratePacket(
  headers: Record<string, string | string[] | undefined>,
  options?: { currentPacketCount?: number; jobId?: string }
): Promise<void> {
  const brand = resolveBrandConfig(process.env);
  const { user } = await resolveApiEntitlementContext(headers);
  const service = createEntitlementService({
    quotas: resolveQuotaConfig(process.env),
  });
  const decision = await service.checkAllowance({
    feature: 'packet_generate',
    user,
    currentPacketCount: options?.currentPacketCount,
    jobId: options?.jobId,
    mode: getApiEntitlementMode(),
    upgradeUrl: process.env.BILLING_UPGRADE_URL?.trim() || brand.upgradeUrl,
  });
  throwIfDenied(decision);
}

export async function recordApiEntitlementUsage(
  headers: Record<string, string | string[] | undefined>,
  feature: EntitlementFeature,
  onPersist?: (event: UsageEvent) => void,
  metadata?: Record<string, string | number | boolean | undefined>
): Promise<void> {
  const { workspaceKey, user } = await resolveApiEntitlementContext(headers);
  const service = createEntitlementService({
    quotas: resolveQuotaConfig(process.env),
    onRecordUsage: onPersist,
  });
  await service.recordUsage({
    feature,
    workspaceKey,
    userId: user?.userId,
    tenantId: user?.tenantId,
    plan: user?.plan,
    metadata,
  });
}
