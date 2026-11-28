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

export const metadata: Metadata = {
  applicationName: brandConfig.productName,
  creator: brandConfig.companyName,
  title: {
    default: `${brandConfig.productName} — Job Intake, ATS Alignment & Application Packets`,
    template: `%s | ${brandConfig.productName}`,
  },
  description: brandConfig.description,
  openGraph: {
    title: `${brandConfig.productName} — Job Intake, ATS Alignment & Application Packets`,
    description: brandConfig.description,
    siteName: brandConfig.productName,
    type: 'website',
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
