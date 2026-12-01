'use client';

import type { RadarQueueItem } from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import { formatShortTimestamp } from '@/lib/brand';

const SAMPLE_DIRECT_EMAIL_JD = `Role: Full-Stack Product Engineer (Next.js / NestJS)
Company: OrbitStack Labs
Location: Remote (Worldwide)

We are hiring a Full-Stack Engineer to ship customer workflows and reliable backend services.

Requirements:
- Production experience with TypeScript, React, and Next.js App Router
- Backend REST API architecture using Node.js and NestJS
- PostgreSQL and Prisma schema modeling
- Clean Tailwind CSS UI engineering and Git workflows

Nice to have:
- Docker and GitHub Actions CI/CD

How to apply:
Send your tailored CV and portfolio to hiring@orbitstack.dev with role details.`;

interface PasteJobDrawerProps {
  open: boolean;
  onClose: () => void;
  queue: RadarQueueItem[];
  hasProfile: boolean;
  onAddAndScore: (payload: {
    kind: 'jd' | 'url';
    sourceUrl?: string;
    pastedText?: string;
  }) => Promise<void>;
  onRemoveQueueItem: (id: string) => Promise<void>;
}

export function PasteJobDrawer({
  open,
  onClose,
  queue,
  hasProfile,
  onAddAndScore,
  onRemoveQueueItem,
}: PasteJobDrawerProps) {
  const [kind, setKind] = useState<'jd' | 'url'>('jd');
  const [urlValue, setUrlValue] = useState('');
  const [textValue, setTextValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  async function handleSubmit() {
    setLocalError(null);
    if (kind === 'jd' && !textValue.trim()) {
      setLocalError('Paste a job description to score.');
      return;
    }
    if (kind === 'url' && !urlValue.trim()) {
      setLocalError('Enter a job posting URL.');
      return;
    }

    setSubmitting(true);
    try {
      await onAddAndScore({
        kind,
        sourceUrl: kind === 'url' ? urlValue.trim() : undefined,
        pastedText: kind === 'jd' ? textValue.trim() : undefined,
      });
      setUrlValue('');
      setTextValue('');
      onClose();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to add job posting.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Paste Job Post or URL"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Paste Job Post or URL
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Fallback whenever a job board is gated, unconfigured, or rate-limited.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedTabs<'jd' | 'url'>
                  layoutId="paste-drawer-tabs"
                  ariaLabel="Paste job input type"
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: 'jd', label: 'Paste JD' },
                    { value: 'url', label: 'Job URL' },
                  ]}
                />

                {kind === 'jd' && (
                  <button
                    type="button"
                    onClick={() => setTextValue(SAMPLE_DIRECT_EMAIL_JD)}
                    className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                  >
                    Load Sample Role
                  </button>
                )}
              </div>

              {kind === 'jd' ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="drawer-paste-jd"
                    className="block font-semibold text-[var(--text-primary)]"
                  >
                    Job Description
                  </label>
                  <textarea
                    id="drawer-paste-jd"
                    rows={9}
                    value={textValue}
                    onChange={(e) => setTextValue(e.target.value)}
                    placeholder="Paste the full job description from LinkedIn, Google Jobs, or a company careers page..."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="drawer-paste-url"
                    className="block font-semibold text-[var(--text-primary)]"
                  >
                    Public Job URL
                  </label>
                  <input
                    id="drawer-paste-url"
                    type="url"
                    value={urlValue}
                    onChange={(e) => setUrlValue(e.target.value)}
                    placeholder="https://boards.greenhouse.io/... or public careers URL"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Login-walled portals (like LinkedIn) may block direct server fetch; paste the JD text if needed.
                  </p>
                </div>
              )}

              {localError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
                >
                  {localError}
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:text-sm"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>
                  {submitting
                    ? 'Scoring...'
                    : hasProfile
                      ? 'Add & Score Role'
                      : 'Save to Scan Queue'}
                </span>
              </button>

              {queue.length > 0 && (
                <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
                  <p className="tabular-nums text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Queued Items ({queue.length})
                  </p>
                  <div className="space-y-1.5">
                    {queue.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-[var(--text-primary)]">
                            {item.label}
                          </p>
                          <p className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                            {item.kind === 'url' ? 'URL' : 'Pasted JD'} ·{' '}
                            {item.scannedAt
                              ? `Scored ${formatShortTimestamp(item.scannedAt)}`
                              : 'Pending'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onRemoveQueueItem(item.id)}
                          aria-label={`Remove ${item.label}`}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
