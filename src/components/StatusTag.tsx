import type { BatchStatus } from '../lib/types';
import { cn, STATUS_META } from '../lib/utils';

export function StatusTag({
  status,
  short = false,
  className,
}: {
  status: BatchStatus;
  short?: boolean;
  className?: string;
}) {
  const meta = STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 text-[11px] font-semibold tracking-[0.01em] border rounded whitespace-nowrap shrink-0',
        meta.className,
        className
      )}
    >
      {short ? meta.shortLabel : meta.label}
    </span>
  );
}

export function Below75Flag({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded whitespace-nowrap shrink-0">
      {compact ? '<75%' : '<75% PHYSICAL'}
    </span>
  );
}
