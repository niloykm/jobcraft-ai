export interface BrandConfig {
  productName: string;
  tagline: string;
  description: string;
  companyName: string;
  logoMonogram: string;
  storagePrefix: string;
  supportEmail?: string;
  supportUrl?: string;
  privacyUrl?: string;
  termsUrl?: string;
  accentColor?: string;
  upgradeUrl?: string;
}

export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  productName: 'JobCraft ATS',
  tagline: 'Intake & Packet Workbench',
  description:
    'Intake pasted job descriptions and hiring posts, audit ATS alignment honestly against verified resume and GitHub evidence, and export application-ready packets.',
  companyName: 'JobCraft',
  logoMonogram: 'JC',
  storagePrefix: 'jobcraft_ats',
};

function pickEnvValue(
  env: Record<string, string | undefined>,
  keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = env[key]?.trim();
    if (val) return val;
  }
  return undefined;
}

function sanitizeStoragePrefix(raw?: string): string {
  if (!raw) return DEFAULT_BRAND_CONFIG.storagePrefix;
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || DEFAULT_BRAND_CONFIG.storagePrefix;
}

function sanitizeHttpUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid configured URL
  }
  return undefined;
}

function sanitizeHexColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)
    ? trimmed
    : undefined;
}

/**
 * Resolves white-label branding configuration from environment variables with safe defaults.
 * Buying companies can override any value via `.env` / deployment variables without modifying source code.
 */
export function resolveBrandConfig(
  env: Record<string, string | undefined> = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env ?? {}
): BrandConfig {
  const productName =
    pickEnvValue(env, ['NEXT_PUBLIC_BRAND_NAME', 'BRAND_NAME']) ??
    DEFAULT_BRAND_CONFIG.productName;

  const companyName =
    pickEnvValue(env, ['NEXT_PUBLIC_BRAND_COMPANY', 'BRAND_COMPANY']) ??
    productName;

  const logoMonogram = (
    pickEnvValue(env, ['NEXT_PUBLIC_BRAND_LOGO_TEXT', 'BRAND_LOGO_TEXT']) ??
    DEFAULT_BRAND_CONFIG.logoMonogram
  ).slice(0, 4);

  return {
    productName,
    tagline:
      pickEnvValue(env, ['NEXT_PUBLIC_BRAND_TAGLINE', 'BRAND_TAGLINE']) ??
      DEFAULT_BRAND_CONFIG.tagline,
    description:
      pickEnvValue(env, ['NEXT_PUBLIC_BRAND_DESCRIPTION', 'BRAND_DESCRIPTION']) ??
      DEFAULT_BRAND_CONFIG.description,
    companyName,
    logoMonogram,
    storagePrefix: sanitizeStoragePrefix(
      pickEnvValue(env, ['NEXT_PUBLIC_STORAGE_PREFIX', 'STORAGE_PREFIX'])
    ),
    supportEmail: pickEnvValue(env, [
      'NEXT_PUBLIC_SUPPORT_EMAIL',
      'SUPPORT_EMAIL',
    ]),
    supportUrl: sanitizeHttpUrl(
      pickEnvValue(env, ['NEXT_PUBLIC_SUPPORT_URL', 'SUPPORT_URL'])
    ),
    privacyUrl: sanitizeHttpUrl(
      pickEnvValue(env, ['NEXT_PUBLIC_PRIVACY_URL', 'PRIVACY_URL'])
    ),
    termsUrl: sanitizeHttpUrl(
      pickEnvValue(env, ['NEXT_PUBLIC_TERMS_URL', 'TERMS_URL'])
    ),
    accentColor: sanitizeHexColor(
      pickEnvValue(env, ['NEXT_PUBLIC_BRAND_ACCENT', 'BRAND_ACCENT'])
    ),
    upgradeUrl: sanitizeHttpUrl(
      pickEnvValue(env, [
        'NEXT_PUBLIC_BILLING_UPGRADE_URL',
        'BILLING_UPGRADE_URL',
      ])
    ),
  };
}

export interface SafeUrlCheckResult {
  safe: boolean;
  reason?: string;
  parsed?: URL;
}

function isBlockedHostnameOrIp(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;

  if (
    lower === 'localhost' ||
    lower === 'ip6-localhost' ||
    lower === '0.0.0.0' ||
    lower === '::' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv6 link-local / unique-local ranges
  if (
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('::ffff:127.') ||
    lower.startsWith('::ffff:10.') ||
    lower.startsWith('::ffff:192.168.') ||
    lower.startsWith('::ffff:169.254.')
  ) {
    return true;
  }

  // IPv4 dotted-quad check
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

/**
 * Validates that an external URL is public http/https and not targeting loopback,
 * link-local metadata, or RFC1918 private network addresses.
 */
export function isSafeExternalUrl(rawUrl: string): SafeUrlCheckResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { safe: false, reason: 'URL is empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      safe: false,
      reason: 'The entered URL is invalid. Paste the job post text below instead.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      safe: false,
      reason:
        'Only http:// and https:// links are supported. Paste the job text directly below.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      safe: false,
      reason: 'URLs containing embedded credentials are not allowed.',
    };
  }

  if (isBlockedHostnameOrIp(parsed.hostname)) {
    return {
      safe: false,
      reason:
        'Local, loopback, and private network URLs cannot be fetched from the server. Paste the job description text directly below.',
    };
  }

  return { safe: true, parsed };
}
