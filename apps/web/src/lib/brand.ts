import {
  deriveAccentPalette,
  RADAR_EMPLOYMENT_TYPE_LABELS,
  RADAR_SENIORITY_LABELS,
  resolveBrandConfig,
  type AccentPalette,
  type BrandConfig,
  type EmploymentType,
  type IntakePlatform,
  type SeniorityLevel,
  type UrlFetchStatus,
  type WorkMode,
} from '@jobcraft/shared';

/**
 * Explicitly reference each NEXT_PUBLIC_* key so Next.js statically inlines
 * client-side white-label overrides at build time.
 */
export const brandConfig: BrandConfig = resolveBrandConfig({
  NEXT_PUBLIC_BRAND_NAME: process.env.NEXT_PUBLIC_BRAND_NAME,
  NEXT_PUBLIC_BRAND_TAGLINE: process.env.NEXT_PUBLIC_BRAND_TAGLINE,
  NEXT_PUBLIC_BRAND_DESCRIPTION: process.env.NEXT_PUBLIC_BRAND_DESCRIPTION,
  NEXT_PUBLIC_BRAND_COMPANY: process.env.NEXT_PUBLIC_BRAND_COMPANY,
  NEXT_PUBLIC_BRAND_LOGO_TEXT: process.env.NEXT_PUBLIC_BRAND_LOGO_TEXT,
  NEXT_PUBLIC_STORAGE_PREFIX: process.env.NEXT_PUBLIC_STORAGE_PREFIX,
  NEXT_PUBLIC_SUPPORT_EMAIL: process.env.NEXT_PUBLIC_SUPPORT_EMAIL,
  NEXT_PUBLIC_SUPPORT_URL: process.env.NEXT_PUBLIC_SUPPORT_URL,
  NEXT_PUBLIC_PRIVACY_URL: process.env.NEXT_PUBLIC_PRIVACY_URL,
  NEXT_PUBLIC_TERMS_URL: process.env.NEXT_PUBLIC_TERMS_URL,
  NEXT_PUBLIC_BRAND_FOOTER_NOTE: process.env.NEXT_PUBLIC_BRAND_FOOTER_NOTE,
  NEXT_PUBLIC_BRAND_ACCENT: process.env.NEXT_PUBLIC_BRAND_ACCENT,
  NEXT_PUBLIC_BRAND_ACCENT_HOVER: process.env.NEXT_PUBLIC_BRAND_ACCENT_HOVER,
  NEXT_PUBLIC_BILLING_UPGRADE_URL: process.env.NEXT_PUBLIC_BILLING_UPGRADE_URL,
});

/**
 * Cohesive accent palette computed only when NEXT_PUBLIC_BRAND_ACCENT is configured.
 */
export const brandPalette: AccentPalette | undefined = brandConfig.accentColor
  ? (() => {
      const derived = deriveAccentPalette(brandConfig.accentColor);
      return {
        primary: derived.primary,
        hover: brandConfig.accentHoverColor ?? derived.hover,
        soft: brandConfig.accentSoftColor ?? derived.soft,
      };
    })()
  : undefined;

/**
 * Ensures rendered links only permit safe http/https URLs.
 */
export function safeHttpHref(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // ignore malformed URL
  }
  return undefined;
}

export function formatPlatformLabel(platform: IntakePlatform): string {
  switch (platform) {
    case 'linkedin':
      return 'LinkedIn';
    case 'facebook':
      return 'Facebook';
    case 'web':
      return 'Web URL';
    case 'pasted':
      return 'Pasted Text';
  }
}

export function formatWorkModeLabel(mode: WorkMode): string {
  switch (mode) {
    case 'remote':
      return 'Remote';
    case 'hybrid':
      return 'Hybrid';
    case 'onsite':
      return 'On-site';
    case 'unspecified':
      return 'Flexible / Unspecified';
  }
}

export function formatEmploymentTypeLabel(type?: EmploymentType): string | null {
  if (!type || type === 'unspecified') return null;
  return RADAR_EMPLOYMENT_TYPE_LABELS[type];
}

export function formatSeniorityLabel(level?: SeniorityLevel): string | null {
  if (!level || level === 'unspecified') return null;
  return RADAR_SENIORITY_LABELS[level];
}

export function formatUrlStatusTitle(
  platform: IntakePlatform,
  status: UrlFetchStatus
): string {
  const sourceLabel =
    platform === 'linkedin'
      ? 'LinkedIn'
      : platform === 'facebook'
        ? 'Facebook'
        : platform === 'web'
          ? 'This site'
          : 'The source URL';

  switch (status) {
    case 'login_wall':
      return `${sourceLabel} requires sign-in to view this post`;
    case 'blocked':
      return `${sourceLabel} restricted automated fetching`;
    case 'thin_html':
      return `${sourceLabel} did not expose full requirements`;
    case 'timeout':
      return `${sourceLabel} request timed out`;
    case 'invalid_url':
      return 'Invalid or private URL';
    default:
      return 'Automatic fetch unavailable';
  }
}

const SHORT_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatShortTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return SHORT_TIMESTAMP_FORMATTER.format(date);
}
