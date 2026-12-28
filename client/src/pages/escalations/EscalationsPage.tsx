import { PageHeader } from '@/components/shared/PageHeader';
import { EscalationList } from '@/pages/escalations/EscalationList';

export function EscalationsPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Escalations"
        description="Concerns formally sent to the Auditor, newest first. Escalations are permanent."
      />
      <EscalationList />
    </div>
  );
}
