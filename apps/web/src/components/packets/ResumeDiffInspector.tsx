'use client';

import type {
  ApplicationPacket,
  BulletGroundingRef,
  CandidateProfile,
} from '@jobcraft/shared';
import {
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitCompare,
  Github,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Fragment, useMemo } from 'react';
import { safeHttpHref } from '@/lib/brand';

interface ResumeDiffInspectorProps {
  packet: ApplicationPacket;
  profile: CandidateProfile | null;
  draftMarkdown: string;
  bulletGrounding: BulletGroundingRef[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(text: string, keywords: string[]) {
  const unique = Array.from(
    new Set(
      keywords
        .map((item) => item.trim())
        .filter((item) => item.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (unique.length === 0 || !text) {
    return <>{text}</>;
  }

  const pattern = new RegExp(`(${unique.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);
  const lowerSet = new Set(unique.map((k) => k.toLowerCase()));

  return (
    <>
      {parts.map((part, index) => {
        if (lowerSet.has(part.toLowerCase())) {
          return (
            <mark
              key={`${part}-${index}`}
              className="rounded bg-[var(--accent-soft)] px-1 py-0.5 font-semibold text-[var(--accent-primary)]"
            >
              {part}
            </mark>
          );
        }
        return <Fragment key={`txt-${index}`}>{part}</Fragment>;
      })}
    </>
  );
}

function sourceTypeLabel(sourceType: BulletGroundingRef['sourceType']): string {
  if (sourceType === 'github_repo') return 'GitHub Repo';
  if (sourceType === 'resume_project') return 'Resume Project';
  return 'Work Experience';
}

export function ResumeDiffInspector({
  packet,
  profile,
  draftMarkdown,
  bulletGrounding,
}: ResumeDiffInspectorProps) {
  const highlightKeywords = useMemo(() => {
    const matched = packet.ats.matchedSkills ?? [];
    const prioritized = packet.diffSummary?.prioritizedSkills ?? [];
    return Array.from(new Set([...prioritized, ...matched])).slice(0, 18);
  }, [packet.ats.matchedSkills, packet.diffSummary?.prioritizedSkills]);

  const baseSummary =
    packet.diffSummary?.baseSummaryExcerpt?.trim() ||
    profile?.summary?.trim() ||
    'No base profile summary recorded yet.';
  const tailoredSummary =
    packet.diffSummary?.tailoredSummaryExcerpt?.trim() ||
    packet.tailoredSummary?.trim() ||
    '';

  const hasCustomEdits =
    draftMarkdown.trim().length > 0 &&
    draftMarkdown.trim() !== packet.tailoredMarkdown.trim();

  const excludedSkills =
    packet.diffSummary?.excludedMissingSkills ?? [
      ...(packet.ats.missingRequiredSkills ?? []),
      ...(packet.ats.missingNiceToHaveSkills ?? []),
    ];
  const adjacentSkills = packet.diffSummary?.adjacentSkillsFramed ?? packet.ats.adjacentSkills ?? [];

  return (
    <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2">
          <GitCompare className="h-4 w-4 text-[var(--accent-primary)]" />
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            Tailored Changes &amp; Evidence Map
          </h4>
        </div>
        <div className="tabular-nums flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
          <span>{bulletGrounding.length} verified bullets mapped</span>
          {hasCustomEdits && (
            <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent-primary)]">
              Unsaved Markdown edits active
            </span>
          )}
        </div>
      </div>

      {/* Summary Before / After */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Base Profile Summary
          </p>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {baseSummary}
          </p>
        </div>

        <div className="space-y-1.5 rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Tailored Role Summary
            </p>
            <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]">
              Matched Skills Highlighted
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-primary)]">
            {renderHighlightedText(tailoredSummary, highlightKeywords)}
          </p>
        </div>
      </div>

      {/* Matched vs Excluded Skills */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <p className="tabular-nums text-xs font-semibold text-[var(--text-primary)]">
            Verified Matched Skills ({highlightKeywords.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {highlightKeywords.map((skill) => (
              <span
                key={`matched-${skill}`}
                className="inline-flex items-center gap-1 rounded border border-[var(--success)]/30 bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--success)]"
              >
                <CheckCircle2 className="h-3 w-3" />
                <span>{skill}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <p className="tabular-nums text-xs font-semibold text-[var(--text-primary)]">
            Excluded (Unverified) &amp; Adjacent Framed ({excludedSkills.length + adjacentSkills.length})
          </p>
          {excludedSkills.length === 0 && adjacentSkills.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No unverified missing skills required exclusion.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {excludedSkills.map((skill) => (
                <span
                  key={`excluded-${skill}`}
                  className="rounded border border-[var(--warning)]/30 bg-[var(--warning-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--warning)]"
                >
                  Excluded: {skill}
                </span>
              ))}
              {adjacentSkills.map((skill) => (
                <span
                  key={`adjacent-${skill}`}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                >
                  Adjacent: {skill}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bullet-Level Grounding Map */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[var(--success)]" />
            <h5 className="text-xs font-semibold text-[var(--text-primary)]">
              Bullet-Level Evidence Verification
            </h5>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            Every rewritten bullet traces directly to your resume or GitHub repositories
          </span>
        </div>

        {bulletGrounding.length === 0 ? (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-muted)]">
            Generate or refresh this packet from a grounded candidate profile to inspect bullet-level source references.
          </div>
        ) : (
          <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
            {bulletGrounding.map((ref) => {
              const safeHref = safeHttpHref(ref.url);
              const bulletKeywords =
                ref.matchedSkills.length > 0 ? ref.matchedSkills : highlightKeywords;

              return (
                <div
                  key={ref.id}
                  className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                        {ref.section}
                      </span>
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {ref.heading}
                      </span>
                      {ref.prioritized && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]">
                          <Sparkles className="h-2.5 w-2.5" />
                          <span>Prioritized</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        {ref.sourceType === 'github_repo' ? (
                          <Github className="h-3 w-3 text-[var(--text-primary)]" />
                        ) : (
                          <FolderGit2 className="h-3 w-3 text-[var(--accent-primary)]" />
                        )}
                        <span>
                          {sourceTypeLabel(ref.sourceType)}: {ref.sourceLabel}
                        </span>
                      </span>
                      {safeHref && (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-primary)] hover:underline"
                        >
                          <span>Repo</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                    • {renderHighlightedText(ref.bullet, bulletKeywords)}
                  </p>

                  {ref.matchedSkills.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {ref.matchedSkills.map((skill) => (
                        <span
                          key={`${ref.id}-${skill}`}
                          className="rounded border border-[var(--accent-primary)]/20 bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
