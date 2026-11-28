'use client';

import { RouteErrorView } from '@/components/RouteErrorView';

export default function PacketsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteErrorView
      error={error}
      reset={reset}
      title="Unable to render Application Packets"
      backHref="/"
      backLabel="Return to Job Intake"
    />
  );
}
