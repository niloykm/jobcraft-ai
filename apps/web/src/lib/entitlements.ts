import type { EntitlementFeature } from '@jobcraft/shared';

export type EntitlementErrorCode = 'AUTH_REQUIRED' | 'ENTITLEMENT_REQUIRED';

export class EntitlementError extends Error {
  readonly code: EntitlementErrorCode;
  readonly feature?: EntitlementFeature;
  readonly upgradeUrl?: string;

  constructor(
    message: string,
    options: {
      code: EntitlementErrorCode;
      feature?: EntitlementFeature;
      upgradeUrl?: string;
    }
  ) {
    super(message);
    this.name = 'EntitlementError';
    this.code = options.code;
    this.feature = options.feature;
    this.upgradeUrl = options.upgradeUrl;
  }
}

export function isEntitlementError(value: unknown): value is EntitlementError {
  return value instanceof EntitlementError;
}
