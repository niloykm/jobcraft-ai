'use client';

import type { FitTier, TransparentMatchBreakdown } from '@jobcraft/shared';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  ShieldCheck,
} from 'lucide-react';
import { safeHttpHref } from '@/lib/brand';

interface MatchBreakdownCardProps {
  breakdown: TransparentMatchBreakdown;
  fitScore: number;
  compact?: boolean;
}

function getFitBadgeTone(tier: FitTier): string {
  switch (tier) {
    case 'strong':
      return 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]';
    case 'good':
      return 'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]';
    case 'partial':
      return 'border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]';
    default:
      return 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
  }
}

export function MatchBreakdownCard({
  breakdown,
  fitScore,
  compact = false,
}: MatchBreakdownCardProps) {
  const badgeTone = getFitBadgeTone(breakdown.fitTier);

  return (
    <section
      aria-label="Transparent match and gap breakdown"
      className={`space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            Why This Fits &amp; What&apos;s Missing
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`tabular-nums inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${badgeTone}`}
          >
            {breakdown.fitLabel} ({fitScore}%)
          </span>
          {breakdown.verifiedYearsExperience !== undefined && (
            <span className="tabular-nums rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
              ~{breakdown.verifiedYearsExperience} yrs verified
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Why This Fits */}
        <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--success)]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Why This Fits (Verified Evidence)</span>
          </p>

          {breakdown.whyItFits.length > 0 ? (
            <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              {breakdown.whyItFits.map((item, idx) => (
                <li key={`fit-${idx}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Add a resume or GitHub repositories to surface verified skill and project alignment.
            </p>
          )}

          {breakdown.evidenceHighlights.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-2">
              {breakdown.evidenceHighlights.map((ev, idx) => {
                const href = safeHttpHref(ev.url);
                const chipInner = (
                  <>
                    <FolderGit2 className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
                    <span className="break-words font-semibold text-[var(--text-primary)]">
                      {ev.label}
                    </span>
                    <span className="tabular-nums font-mono text-[10px] text-[var(--text-muted)]">
                      ({ev.matchedSkills.slice(0, 2).join(', ')})
                    </span>
                    {href && (
                      <ExternalLink className="h-2.5 w-2.5 shrink-0 text-[var(--accent-primary)]" />
                    )}
                  </>
                );
                return href ? (
                  <a
                    key={`ev-${idx}`}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] hover:border-[var(--accent-primary)]"
                  >
                    {chipInner}
                  </a>
                ) : (
                  <span
                    key={`ev-${idx}`}
                    className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px]"
                  >
                    {chipInner}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* What's Missing */}
        <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning)]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>What&apos;s Missing (Honest Gaps)</span>
          </p>

          {breakdown.whatsMissing.length > 0 ? (
            <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              {breakdown.whatsMissing.map((gap, idx) => (
                <li key={`gap-${idx}`}>{gap}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[var(--success)]">
              All extracted core requirements are verified in your profile with zero detected skill gaps.
            </p>
          )}

          {breakdown.adjacentBridges.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                <GitBranch className="h-3 w-3" />
                <span>Bridge via:</span>
              </span>
              {breakdown.adjacentBridges.slice(0, 4).map((bridge) => (
                <span
                  key={bridge.skill}
                  className="rounded-md border border-[var(--warning)]/25 bg-[var(--warning-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--warning)]"
                >
                  {bridge.skill}
                  {bridge.supportedBy.length > 0
                    ? ` (${bridge.supportedBy.slice(0, 2).join(', ')})`
                    : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
