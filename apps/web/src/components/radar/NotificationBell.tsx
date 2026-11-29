'use client';

import type { RadarDigestResponse, RadarNotification } from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  FileCheck2,
  Loader2,
  Mail,
  Radar,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTH_UPDATED_EVENT,
  createRadarDigestDraft,
  fetchRadarState,
  markRadarNotificationsRead,
  RADAR_UPDATED_EVENT,
  readCachedRadarNotifications,
  saveActivePacketId,
  WORKSPACE_UPDATED_EVENT,
} from '@/lib/api';
import { formatShortTimestamp, safeHttpHref } from '@/lib/brand';

export function NotificationBell() {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<RadarNotification[]>([]);
  const [markingAll, setMarkingAll] = useState(false);
  const [creatingDigest, setCreatingDigest] = useState(false);
  const [digestResult, setDigestResult] = useState<RadarDigestResponse | null>(null);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [copiedDigest, setCopiedDigest] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const syncCached = () => {
      setNotifications(readCachedRadarNotifications());
    };
    syncCached();

    fetchRadarState()
      .then((state) => {
        setNotifications(state.notifications);
      })
      .catch(() => {
        // keep local cache when offline
      });

    window.addEventListener(RADAR_UPDATED_EVENT, syncCached);
    window.addEventListener(WORKSPACE_UPDATED_EVENT, syncCached);
    window.addEventListener(AUTH_UPDATED_EVENT, syncCached);
    window.addEventListener('storage', syncCached);

    return () => {
      window.removeEventListener(RADAR_UPDATED_EVENT, syncCached);
      window.removeEventListener(WORKSPACE_UPDATED_EVENT, syncCached);
      window.removeEventListener(AUTH_UPDATED_EVENT, syncCached);
      window.removeEventListener('storage', syncCached);
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  async function handleMarkRead(id: string) {
    const updated = await markRadarNotificationsRead([id]);
    setNotifications(updated);
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      const updated = await markRadarNotificationsRead();
      setNotifications(updated);
    } finally {
      setMarkingAll(false);
    }
  }

  async function handleCreateDigest() {
    setCreatingDigest(true);
    setDigestError(null);
    setDigestResult(null);
    try {
      const res = await createRadarDigestDraft();
      setDigestResult(res);
    } catch (err) {
      setDigestError(
        err instanceof Error ? err.message : 'Unable to prepare digest draft.'
      );
    } finally {
      setCreatingDigest(false);
    }
  }

  async function handleCopyDigestText(text: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedDigest(true);
        setTimeout(() => setCopiedDigest(false), 1800);
      }
    } catch {
      // ignore blocked clipboard
    }
  }

  const safeDraftHref = safeHttpHref(digestResult?.gmailDraftUrl);
  const safeComposeHref = safeHttpHref(digestResult?.gmailComposeUrl);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={`Job Alerts${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className="relative inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
      >
        <Bell className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
        <span className="hidden md:inline">Alerts</span>
        {unreadCount > 0 && (
          <span className="tabular-nums inline-flex min-w-[18px] items-center justify-center rounded-full bg-[var(--accent-primary)] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="High-Match Job Alerts"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-x-4 top-16 z-50 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  High-Match Job Alerts (80%+)
                </p>
                <p className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                  {unreadCount} unread · {notifications.length} total
                </p>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={markingAll}
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <CheckCheck className="h-3 w-3 text-[var(--accent-primary)]" />
                  <span>Mark all read</span>
                </button>
              )}
            </div>

            <div className="max-h-80 divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {notifications.length === 0 ? (
                <div className="space-y-2.5 p-5 text-center">
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    No 80%+ matches discovered yet. Run{' '}
                    <strong className="text-[var(--text-primary)]">
                      Scan Eligible Jobs
                    </strong>{' '}
                    to surface high-fit opportunities.
                  </p>
                  <Link
                    href="/radar"
                    onClick={() => setOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                  >
                    <Radar className="h-3.5 w-3.5" />
                    <span>Open Job Radar</span>
                  </Link>
                </div>
              ) : (
                notifications.slice(0, 15).map((item) => {
                  const statusLabel =
                    item.actionStatus === 'gmail_draft_ready'
                      ? 'Gmail Draft Ready'
                      : item.actionStatus === 'portal_action_ready'
                        ? 'Portal Action Ready'
                        : 'Eligible Match';

                  return (
                    <div
                      key={item.id}
                      className={`space-y-1.5 px-4 py-3 ${
                        item.read ? 'bg-[var(--bg-surface)]' : 'bg-[var(--accent-soft)]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="tabular-nums rounded bg-[var(--success-bg)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--success)]">
                              {item.score}%
                            </span>
                            <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                              {statusLabel}
                            </span>
                            {!item.read && (
                              <span
                                aria-label="Unread alert"
                                className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]"
                              />
                            )}
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)]">
                            {item.title}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-secondary)]">
                            {item.company} · {item.sourceLabel}
                          </p>
                        </div>

                        {!item.read && (
                          <button
                            type="button"
                            onClick={() => void handleMarkRead(item.id)}
                            aria-label={`Mark ${item.title} alert read`}
                            className="shrink-0 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="tabular-nums font-mono text-[10px] text-[var(--text-muted)]">
                          {formatShortTimestamp(item.createdAt)}
                        </span>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/radar?job=${encodeURIComponent(item.jobId)}&tab=eligible`}
                            onClick={() => setOpen(false)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:underline"
                          >
                            <Radar className="h-3 w-3" />
                            <span>Review</span>
                          </Link>
                          {item.packetId && (
                            <Link
                              href="/packets"
                              onClick={() => {
                                if (item.packetId) {
                                  saveActivePacketId(item.packetId);
                                }
                                setOpen(false);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                            >
                              <FileCheck2 className="h-3 w-3" />
                              <span>Packet</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 rounded-b-xl">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={creatingDigest}
                  onClick={() => void handleCreateDigest()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                >
                  {creatingDigest ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
                  ) : (
                    <Mail className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  )}
                  <span>
                    {creatingDigest ? 'Preparing...' : 'Create Digest Draft'}
                  </span>
                </button>
                <Link
                  href="/radar"
                  onClick={() => setOpen(false)}
                  className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  View All
                </Link>
              </div>

              {digestError && (
                <p className="text-[11px] text-[var(--danger)]">{digestError}</p>
              )}

              {digestResult && (
                <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[11px]">
                  <p className="font-medium text-[var(--text-primary)]">
                    {digestResult.createdInGmail
                      ? `Saved digest draft (${digestResult.count} role${digestResult.count === 1 ? '' : 's'}) in Gmail — review before sending.`
                      : `Prepared digest (${digestResult.count} role${digestResult.count === 1 ? '' : 's'}) — never auto-sent.`}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {safeDraftHref && (
                      <a
                        href={safeDraftHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[var(--success)] hover:underline"
                      >
                        <span>Open Gmail Draft</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {!digestResult.createdInGmail && safeComposeHref && (
                      <a
                        href={safeComposeHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)] hover:underline"
                      >
                        <span>Open Gmail Compose</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyDigestText(
                          `${digestResult.subject}\n\n${digestResult.body}`
                        )
                      }
                      className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {copiedDigest ? (
                        <Check className="h-3 w-3 text-[var(--success)]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedDigest ? 'Copied' : 'Copy Digest'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
