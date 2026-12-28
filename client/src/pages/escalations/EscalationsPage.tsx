import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/shared/PageHeader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EscalationList } from '@/pages/escalations/EscalationList';
import { FindingList } from '@/pages/escalations/FindingList';

export function EscalationsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'findings' ? 'findings' : 'escalations';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Escalations"
        description="Concerns formally sent to the Auditor, and the audit findings on every project."
      />
      <Tabs
        value={tab}
        onValueChange={(next) => setParams(next === 'findings' ? { tab: next } : {}, { replace: true })}
      >
        <TabsList>
          <TabsTrigger value="escalations">Escalations</TabsTrigger>
          <TabsTrigger value="findings">Findings</TabsTrigger>
        </TabsList>
        <TabsContent value="escalations">
          <EscalationList />
        </TabsContent>
        <TabsContent value="findings">
          <FindingList />
        </TabsContent>
      </Tabs>
    </div>
  );
}
