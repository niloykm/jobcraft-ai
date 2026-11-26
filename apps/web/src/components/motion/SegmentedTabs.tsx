'use client';

import { motion } from 'framer-motion';

export interface TabOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

interface SegmentedTabsProps<T extends string> {
  options: TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  ariaLabel: string;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  ariaLabel,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={`relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap sm:text-sm ${
              active
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 400, damping: 31 }}
                className="absolute inset-0 -z-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
              />
            )}
            <span>{option.label}</span>
            {typeof option.count === 'number' && (
              <span className="tabular-nums rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-secondary)]">
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
