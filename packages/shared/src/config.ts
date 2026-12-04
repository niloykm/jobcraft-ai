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
  footerNote?: string;
  accentColor?: string;
  accentHoverColor?: string;
  accentSoftColor?: string;
  upgradeUrl?: string;
}

export interface AccentPalette {
  primary: string;
  hover: string;
  soft: string;
}

export interface ModelRoutingConfig {
  extractionModel: string;
  radarModel: string;
  generationModel: string;
  questionModel: string;
}

/**
 * Resolves model routing tiers from environment variables.
 * - `extractionModel` / `radarModel` / `questionModel`: Gemini 4 Hydrogen (fast intake, scoring & Q&A)
 * - `generationModel`: Gemini 4 Neon (deep application packet synthesis)
 */
export function resolveModelRoutingConfig(
  env: Record<string, string | undefined> = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env ?? {}
): ModelRoutingConfig {
  const extractionModel =
    env.GEMINI_EXTRACTION_MODEL?.trim() || 'gemini-4-hydrogen';
  const radarModel = env.GEMINI_RADAR_MODEL?.trim() || 'gemini-4-hydrogen';
  const generationModel =
    env.GEMINI_GENERATION_MODEL?.trim() || 'gemini-4-neon';
  const questionModel = env.GEMINI_QUESTION_MODEL?.trim() || extractionModel;

  return {
    extractionModel,
    radarModel,
    generationModel,
    questionModel,
  };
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

function expandHexColor(hex: string): [number, number, number] {
  const raw = hex.replace('#', '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => `${c}${c}`)
          .join('')
      : raw;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  return [r, g, b];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

/**
 * Derives a cohesive primary, darkened hover (~14% darker), and subtle soft tint (~92% white mix)
 * from a single white-label accent hex color.
 */
export function deriveAccentPalette(hex: string): AccentPalette {
  const valid = sanitizeHexColor(hex) ?? '#1D4ED8';
  const [r, g, b] = expandHexColor(valid);
  return {
    primary: toHex(r, g, b),
    hover: toHex(r * 0.86, g * 0.86, b * 0.86),
    soft: toHex(r + (255 - r) * 0.92, g + (255 - g) * 0.92, b + (255 - b) * 0.92),
  };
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

  const accentColor = sanitizeHexColor(
    pickEnvValue(env, ['NEXT_PUBLIC_BRAND_ACCENT', 'BRAND_ACCENT'])
  );
  const explicitHover = sanitizeHexColor(
    pickEnvValue(env, ['NEXT_PUBLIC_BRAND_ACCENT_HOVER', 'BRAND_ACCENT_HOVER'])
  );
  const derivedPalette = accentColor ? deriveAccentPalette(accentColor) : undefined;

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
    footerNote: pickEnvValue(env, [
      'NEXT_PUBLIC_BRAND_FOOTER_NOTE',
      'BRAND_FOOTER_NOTE',
    ]),
    accentColor: derivedPalette?.primary ?? accentColor,
    accentHoverColor: explicitHover ?? derivedPalette?.hover,
    accentSoftColor: derivedPalette?.soft,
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

function isBlockedIpv4(a: number, b: number, c: number, d: number): boolean {
  if (
    [a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  ) {
    return true;
  }
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24 & TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking 198.18.0.0/15
  if (a >= 224) return true; // Multicast & reserved 224.0.0.0/4+
  return false;
}

export function isBlockedHostnameOrIp(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;

  if (
    lower === 'localhost' ||
    lower === 'ip6-localhost' ||
    lower === '0.0.0.0' ||
    lower === '::' ||
    lower === '0:0:0:0:0:0:0:0' ||
    lower === '::1' ||
    lower === '0:0:0:0:0:0:0:1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost') ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata'
  ) {
    return true;
  }

  // IPv4-mapped IPv6 in WHATWG URL hex-canonical form (e.g. ::ffff:7f00:1)
  const mappedHexMatch = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHexMatch) {
    const hi = Number.parseInt(mappedHexMatch[1]!, 16);
    const lo = Number.parseInt(mappedHexMatch[2]!, 16);
    if (isBlockedIpv4(hi >> 8, hi & 0xff, lo >> 8, lo & 0xff)) {
      return true;
    }
  }

  // IPv4-mapped IPv6 in dotted-quad form (e.g. ::ffff:127.0.0.1)
  const mappedDottedMatch = lower.match(
    /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
  );
  if (mappedDottedMatch) {
    return isBlockedIpv4(
      Number(mappedDottedMatch[1]),
      Number(mappedDottedMatch[2]),
      Number(mappedDottedMatch[3]),
      Number(mappedDottedMatch[4])
    );
  }

  // IPv6 link-local (fe80::/10), unique-local (fc00::/7), multicast (ff00::/8)
  if (
    /^fe[89ab][0-9a-f]:/i.test(lower) ||
    /^f[cd][0-9a-f]{2}:/i.test(lower) ||
    /^ff[0-9a-f]{2}:/i.test(lower)
  ) {
    return true;
  }

  // IPv4 dotted-quad check
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    return isBlockedIpv4(
      Number(ipv4Match[1]),
      Number(ipv4Match[2]),
      Number(ipv4Match[3]),
      Number(ipv4Match[4])
    );
  }

  return false;
}

/**
 * Prepends https:// when a user pastes a domain/path without an explicit URL scheme.
 */
export function normalizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  const withoutLeadingSlashes = trimmed.replace(/^\/+/, '');
  const hostCandidate = withoutLeadingSlashes.split(/[/?#]/)[0] || '';
  if (
    hostCandidate.includes('.') ||
    hostCandidate.toLowerCase() === 'localhost'
  ) {
    return `https://${withoutLeadingSlashes}`;
  }
  return trimmed;
}

/**
 * Validates that an external URL is public http/https and not targeting loopback,
 * link-local metadata, or RFC1918 private network addresses.
 */
export function isSafeExternalUrl(rawUrl: string): SafeUrlCheckResult {
  const trimmed = normalizeExternalUrl(rawUrl);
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
