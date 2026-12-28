import { cn } from '@/lib/utils';
import type { FactorSeverity } from '@/types/aiRisk';

const RADIUS = 42;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const TONES: Record<FactorSeverity, string> = {
  LOW: 'text-muted-foreground',
  MEDIUM: 'text-warning',
  HIGH: 'text-danger',
};

interface RiskScoreRingProps {
  score: number;
  severity: FactorSeverity;
  className?: string;
}

export function RiskScoreRing({ score, severity, className }: RiskScoreRingProps) {
  const filled = Math.min(100, Math.max(0, score)) / 100;
  return (
    <div
      role="img"
      aria-label={`Risk score ${score} out of 100`}
      className={cn('relative size-32 shrink-0', className)}
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={RADIUS} fill="none" strokeWidth="8" className="stroke-muted" />
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - filled)}
          className={TONES[severity]}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span className="text-3xl font-medium leading-none tabular-nums">{score}</span>
        <span className="mt-1 text-xs text-muted-foreground">out of 100</span>
      </div>
    </div>
  );
}
