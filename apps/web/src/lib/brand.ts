import { resolveBrandConfig, type BrandConfig } from '@jobcraft/shared';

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
  NEXT_PUBLIC_BRAND_ACCENT: process.env.NEXT_PUBLIC_BRAND_ACCENT,
  NEXT_PUBLIC_BILLING_UPGRADE_URL: process.env.NEXT_PUBLIC_BILLING_UPGRADE_URL,
});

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
