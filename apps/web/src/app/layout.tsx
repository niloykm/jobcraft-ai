import type { Metadata } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import type { CSSProperties, ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { MotionProvider } from '@/components/motion/MotionProvider';
import { ScrollProgress } from '@/components/motion/ScrollProgress';
import { brandConfig, brandPalette } from '@/lib/brand';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans-family',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono-family',
  display: 'swap',
});

function resolveMetadataBase(): URL {
  const candidates = [
    process.env.APP_URL?.trim(),
    process.env.NEXT_PUBLIC_APP_URL?.trim(),
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
      : undefined,
    process.env.VERCEL_URL?.trim()
      ? `https://${process.env.VERCEL_URL.trim()}`
      : undefined,
    'https://jobcraft-ats.vercel.app',
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const normalized = raw.includes('://') ? raw : `https://${raw}`;
      return new URL(normalized);
    } catch {
      // try next candidate
    }
  }
  return new URL('https://jobcraft-ats.vercel.app');
}

const DEFAULT_TITLE = `${brandConfig.productName} — Job Intake, ATS Alignment & Application Packets`;

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  applicationName: brandConfig.productName,
  creator: brandConfig.companyName,
  title: {
    default: DEFAULT_TITLE,
    template: `%s | ${brandConfig.productName}`,
  },
  description: brandConfig.description,
  openGraph: {
    url: '/',
    locale: 'en_US',
    title: DEFAULT_TITLE,
    description: brandConfig.description,
    siteName: brandConfig.productName,
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: brandConfig.description,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const htmlStyle = brandPalette
    ? ({
        '--accent-primary': brandPalette.primary,
        '--accent-hover': brandPalette.hover,
        '--accent-soft': brandPalette.soft,
      } as CSSProperties)
    : undefined;

  return (
    <html
      lang="en"
      style={htmlStyle}
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body>
        <MotionProvider>
          <ScrollProgress />
          <AppShell>{children}</AppShell>
        </MotionProvider>
      </body>
    </html>
  );
}
