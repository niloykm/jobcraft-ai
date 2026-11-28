import type { Metadata } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import type { CSSProperties, ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { MotionProvider } from '@/components/motion/MotionProvider';
import { ScrollProgress } from '@/components/motion/ScrollProgress';
import { brandConfig } from '@/lib/brand';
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
  title: {
    default: `${brandConfig.productName} — Job Intake, ATS Alignment & Application Kit`,
    template: `%s | ${brandConfig.productName}`,
  },
  description: brandConfig.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const htmlStyle = brandConfig.accentColor
    ? ({ '--accent-primary': brandConfig.accentColor } as CSSProperties)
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
