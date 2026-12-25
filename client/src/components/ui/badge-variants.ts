import { cva } from 'class-variance-authority';

export const badgeVariants = cva(
  'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium [&_svg]:size-3.5',
  {
    variants: {
      variant: {
        neutral: 'bg-muted text-subtle',
        success: 'bg-success/10 text-success',
        warning: 'bg-warning/10 text-warning',
        danger: 'bg-danger/10 text-danger',
        ai: 'bg-ai/10 text-ai',
        outline: 'border border-input text-subtle',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
);
