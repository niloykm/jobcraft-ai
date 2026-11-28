'use client';

import { RouteErrorView } from '@/components/RouteErrorView';

export default function CandidateError({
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
      title="Unable to render Candidate Grounding"
      backHref="/"
      backLabel="Go to Job Intake"
    />
  );
}
