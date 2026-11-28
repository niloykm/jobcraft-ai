import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Application Packets',
};

export default function PacketsLayout({ children }: { children: ReactNode }) {
  return children;
}
