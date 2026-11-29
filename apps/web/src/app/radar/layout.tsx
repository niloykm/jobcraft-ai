import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Job Radar',
};

export default function RadarLayout({ children }: { children: ReactNode }) {
  return children;
}
