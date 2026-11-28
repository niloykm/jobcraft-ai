import { ArrowLeft, Briefcase, FileCheck2, FolderGit2 } from 'lucide-react';
import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <div className="mx-auto my-12 max-w-xl rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8">
      <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
        404 — Route Not Found
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
        This page could not be found
      </h1>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">
        Select one of the core workspace routes below to continue parsing job posts, grounding candidate evidence, or managing application packets.
      </p>

      <div className="mt-6 flex flex-wrap gap-2.5">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
        >
          <Briefcase className="h-3.5 w-3.5" />
          <span>Job Intake</span>
        </Link>
        <Link
          href="/profile"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
        >
          <FolderGit2 className="h-3.5 w-3.5" />
          <span>Candidate Grounding</span>
        </Link>
        <Link
          href="/packets"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
        >
          <FileCheck2 className="h-3.5 w-3.5" />
          <span>Application Studio</span>
        </Link>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-2 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Home</span>
        </Link>
      </div>
    </div>
  );
}
