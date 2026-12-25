import { LayoutPanelTop } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { EmptyState } from './EmptyState';
import { PageHeader } from './PageHeader';

interface ScreenPlaceholderProps {
  /** Screen identifier from the UI/UX specification screen inventory. */
  screen: string;
  title: string;
  description: string;
  /** Implementation Plan phase in which this screen is connected to the Server. */
  phase: number;
}

/** Route skeleton for a screen that is specified but not yet connected to real data. */
export function ScreenPlaceholder({ screen, title, description, phase }: ScreenPlaceholderProps) {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={title} description={description} />
      <Card>
        <EmptyState
          icon={LayoutPanelTop}
          title="Not connected yet"
          description={`This screen is part of the application shell. Its data and actions connect to the Server in Phase ${phase}.`}
          action={<span className="font-mono text-xs text-muted-foreground">{screen}</span>}
        />
      </Card>
    </div>
  );
}
