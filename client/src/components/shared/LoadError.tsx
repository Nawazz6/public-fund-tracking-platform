import { AlertCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface LoadErrorProps {
  message: string;
  onRetry: () => void;
  action?: ReactNode;
}

export function LoadError({ message, onRetry, action }: LoadErrorProps) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <AlertCircle className="size-6 text-danger" aria-hidden="true" />
      <p className="text-sm text-danger">{message}</p>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
        {action}
      </div>
    </div>
  );
}
