import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

export const AI_DISCLAIMER_TEXT =
  'AI risk flags indicate anomalous patterns and do not establish fraud or corruption.';

/** Mandatory wherever AI risk results are shown (FR-098). */
export function AIDisclaimer({ className }: { className?: string }) {
  return (
    <p
      role="note"
      className={cn(
        'flex items-start gap-2 rounded-md border border-ai/25 bg-ai/10 px-3 py-2 text-sm text-subtle',
        className,
      )}
    >
      <Info className="mt-0.5 size-4 shrink-0 text-ai" aria-hidden="true" />
      <span>{AI_DISCLAIMER_TEXT}</span>
    </p>
  );
}
