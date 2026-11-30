'use client';

import type {
  AnswerPortalQuestionResponse,
  ApplicationPacket,
  CandidateProfile,
} from '@jobcraft/shared';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { answerPortalQuestion } from '@/lib/api';
import { safeHttpHref } from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';

interface PortalQuestionHelperProps {
  packet: ApplicationPacket;
  profile: CandidateProfile | null;
  onAnswered: (updatedPacket: ApplicationPacket) => void;
  onCopy: (key: string, value: string) => void | Promise<void>;
  copiedKey: string | null;
}

export function PortalQuestionHelper({
  packet,
  profile,
  onAnswered,
  onCopy,
  copiedKey,
}: PortalQuestionHelperProps) {
  const [question, setQuestion] = useState('');
  const [tone, setTone] = useState<'concise' | 'detailed'>('concise');
  const [maxWords, setMaxWords] = useState<number>(120);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entitlementError, setEntitlementError] =
    useState<EntitlementError | null>(null);
  const [latestResponse, setLatestResponse] =
    useState<AnswerPortalQuestionResponse | null>(null);

  const suggestedQuestions = useMemo(() => {
    const primarySkill = packet.ats.matchedSkills[0] || 'Full-Stack Architecture';
    const secondarySkill = packet.ats.matchedSkills[1] || 'REST APIs';
    const gapSkill =
      packet.ats.missingRequiredSkills[0] || packet.ats.adjacentSkills[0];
    const items = [
      `Why are you interested in the ${packet.jobTitle} role at ${packet.company}?`,
      `Describe a production system you built with ${primarySkill} and ${secondarySkill}.`,
      `How do you handle remote collaboration, timezone overlap, and delivery quality?`,
    ];
    if (gapSkill) {
      items.push(
        `What is your experience with ${gapSkill} and how do you ramp up on unfamiliar tools?`
      );
    }
    return items;
  }, [
    packet.jobTitle,
    packet.company,
    packet.ats.matchedSkills,
    packet.ats.missingRequiredSkills,
    packet.ats.adjacentSkills,
  ]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = question.trim();
    if (cleaned.length < 5) {
      setError('Enter an application portal question (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    setError(null);
    setEntitlementError(null);

    try {
      const result = await answerPortalQuestion(packet.id, {
        question: cleaned,
        tone,
        maxWords,
        packet,
        profile: profile ?? undefined,
      });
      setLatestResponse(result);
      if (result.packet) {
        onAnswered(result.packet);
      }
      setQuestion('');
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to draft portal answer right now.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Answer Application Question
            </h3>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Paste custom screening questions from LinkedIn Easy Apply, Greenhouse, Lever, or Bdjobs to generate an answer strictly grounded in your verified projects and experience.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Portal answer detail level"
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={tone === 'concise'}
              onClick={() => {
                setTone('concise');
                setMaxWords(120);
              }}
              className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium transition-colors ${
                tone === 'concise'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Concise
            </button>
            <button
              type="button"
              aria-pressed={tone === 'detailed'}
              onClick={() => {
                setTone('detailed');
                setMaxWords(200);
              }}
              className={`min-h-[30px] rounded-md px-2.5 text-xs font-medium transition-colors ${
                tone === 'detailed'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Detailed
            </button>
          </div>

          <div
            role="group"
            aria-label="Maximum word count"
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5"
          >
            {[80, 120, 200].map((limit) => (
              <button
                key={limit}
                type="button"
                aria-pressed={maxWords === limit}
                onClick={() => setMaxWords(limit)}
                className={`tabular-nums min-h-[30px] rounded-md px-2 font-mono text-[11px] font-medium transition-colors ${
                  maxWords === limit
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                ~{limit}w
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Quick question presets */}
      <div className="flex flex-wrap gap-1.5">
        {suggestedQuestions.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setQuestion(preset)}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-left text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
          >
            {preset}
          </button>
        ))}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        <div className="space-y-1">
          <label
            htmlFor="portal-question-input"
            className="block text-xs font-semibold text-[var(--text-primary)]"
          >
            Screening Question
          </label>
          <textarea
            id="portal-question-input"
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g., Describe a production backend system you architected and how you handled data validation or reliability..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </div>

        {entitlementError && <EntitlementNotice error={entitlementError} />}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--success)]" />
            <span>Grounded in verified profile &amp; GitHub sources · Saved automatically to checklist</span>
          </span>
          <button
            type="submit"
            disabled={submitting || question.trim().length < 5}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{submitting ? 'Drafting Answer...' : 'Draft Grounded Answer'}</span>
          </button>
        </div>
      </form>

      {latestResponse && (
        <div className="space-y-2.5 rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--bg-canvas)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--accent-primary)]">
                {latestResponse.question}
              </span>
              <span className="tabular-nums rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                {latestResponse.wordCount} words
              </span>
              <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent-primary)]">
                {latestResponse.mode === 'gemini' ? 'AI-Assisted' : 'Grounded'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void onCopy('portal-latest', latestResponse.answer)}
              className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            >
              {copiedKey === 'portal-latest' ? (
                <Check className="h-3 w-3 text-[var(--success)]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedKey === 'portal-latest' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <p className="text-sm leading-relaxed text-[var(--text-primary)]">
            {latestResponse.answer}
          </p>

          {latestResponse.evidenceUsed.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Verified Sources:
              </span>
              {latestResponse.evidenceUsed.map((ev, idx) => {
                const href = safeHttpHref(ev.url);
                return (
                  <span
                    key={`${ev.label}-${idx}`}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                  >
                    <span>{ev.label}</span>
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--accent-primary)] hover:underline"
                        aria-label={`Open ${ev.label}`}
                      >
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
