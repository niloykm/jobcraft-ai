'use client';

import type { CandidateProfile } from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { FileText, Github, Loader2, Save, Upload, X } from 'lucide-react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { parseResumeFile } from '@/lib/api';

export const SAMPLE_RADAR_RESUME = `Priya Nair
priya.nair@devmail.org | Bengaluru, India

## Summary
Full-Stack TypeScript engineer building production web applications, type-safe REST APIs, and accessible interfaces with React, Next.js, NestJS, and PostgreSQL.

## Experience
Senior Full-Stack Engineer — Northstar Ledger | 2022–Present | Remote
- Architected customer onboarding and workflow dashboards in Next.js App Router, React, and TypeScript.
- Designed modular NestJS REST APIs backed by PostgreSQL, Prisma, and Redis caching.
- Standardized Tailwind CSS UI primitives with WCAG AA contrast and keyboard accessibility.

Software Engineer — CloudWeave Systems | 2020–2022 | Bengaluru
- Maintained Node.js microservices, automated integration tests with Vitest, and GitHub Actions CI/CD pipelines.

## Projects
### DispatchBoard | TypeScript, Next.js, PostgreSQL, Tailwind CSS
- Built a multi-tenant operations queue with real-time filtering, audit logs, and role-based exports.

### SchemaGuard | TypeScript, Node.js, REST API, Docker
- Authored OpenAPI contract validators and containerized automated test runners.

## Technical Skills
TypeScript, JavaScript, React, Next.js, Node.js, NestJS, PostgreSQL, Prisma, Tailwind CSS, REST API, Docker, CI/CD, Git, Vitest

## Education
B.Tech in Computer Science | National Institute of Technology | 2016–2020`;

interface MasterResumeDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: CandidateProfile | null;
  onSaveProfile: (payload: {
    resumeText?: string;
    githubUsername?: string;
  }) => Promise<void>;
}

export function MasterResumeDrawer({
  open,
  onClose,
  profile,
  onSaveProfile,
}: MasterResumeDrawerProps) {
  const [githubUsername, setGithubUsername] = useState(
    profile?.githubUsername || ''
  );
  const [resumeText, setResumeText] = useState(profile?.rawResumeText || '');
  const [parsingFile, setParsingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setGithubUsername(profile?.githubUsername || '');
    setResumeText(profile?.rawResumeText || '');
    setLocalError(null);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setLocalError(null);
    setParsingFile(true);
    try {
      const parsed = await parseResumeFile(file);
      setResumeText(parsed.text);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to parse uploaded file.'
      );
    } finally {
      setParsingFile(false);
    }
  }

  async function handleSave(overrideResume?: string) {
    const effectiveResume =
      overrideResume !== undefined ? overrideResume : resumeText;
    if (!effectiveResume.trim() && !githubUsername.trim()) {
      setLocalError('Paste a resume or enter a GitHub username.');
      return;
    }

    setSaving(true);
    setLocalError(null);
    try {
      await onSaveProfile({
        resumeText: effectiveResume.trim() || undefined,
        githubUsername: githubUsername.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to save Master Resume.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Master Resume Profile"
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
                  Default Master Resume
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Verified skills and GitHub repos used to score Job Radar matches.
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
                <span className="font-semibold text-[var(--text-primary)]">
                  {profile
                    ? `${profile.fullName} · ${profile.skills.length} verified skills`
                    : 'No profile saved yet'}
                </span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setResumeText(SAMPLE_RADAR_RESUME);
                    void handleSave(SAMPLE_RADAR_RESUME);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                >
                  <FileText className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>Load Sample Profile</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="drawer-github"
                  className="block font-medium text-[var(--text-primary)]"
                >
                  GitHub Username (optional)
                </label>
                <div className="relative">
                  <Github className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    id="drawer-github"
                    type="text"
                    value={githubUsername}
                    onChange={(e) => setGithubUsername(e.target.value)}
                    placeholder="username or https://github.com/username"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="drawer-resume-text"
                    className="font-medium text-[var(--text-primary)]"
                  >
                    Master Resume Text
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]">
                    {parsingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{parsingFile ? 'Extracting...' : 'Upload PDF / File'}</span>
                    <input
                      type="file"
                      accept=".pdf,.txt,.md,.tex,.latex"
                      disabled={parsingFile}
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
                <textarea
                  id="drawer-resume-text"
                  rows={11}
                  value={resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  placeholder="Paste your resume or upload a .pdf, .md, .tex, or .txt file..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
              </div>

              {localError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
                >
                  {localError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{saving ? 'Saving...' : 'Save Master Resume'}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
