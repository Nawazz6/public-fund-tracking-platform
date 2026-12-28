import { CheckCircle2, XCircle } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ROLE_LABELS } from '@/lib/roles';
import { DashboardFrame, Section, StatGrid } from '@/pages/dashboard/parts';
import { dashboardService } from '@/services/dashboardService';
import type { PlatformDashboardData } from '@/types/dashboard';

const SYSTEM_PARTS: {
  key: keyof PlatformDashboardData['system'];
  label: string;
  working: string;
  down: string;
}[] = [
  { key: 'database', label: 'Database', working: 'Connected', down: 'Not connected' },
  {
    key: 'blockchain',
    label: 'Blockchain',
    working: 'Connected',
    down: 'Not connected. Approvals and other signed actions will fail.',
  },
  {
    key: 'ai_model',
    label: 'AI model',
    working: 'Loaded',
    down: 'Not loaded. Risk checks use the fixed rules only.',
  },
];

export function PlatformDashboard() {
  return (
    <DashboardFrame
      title="Platform overview"
      description="User accounts and the state of the system."
      load={dashboardService.platform}
    >
      {(data) => (
        <>
          <StatGrid
            label="Key numbers"
            items={[
              { label: 'Users', value: data.user_count, to: '/admin/users' },
              {
                label: 'Active users',
                value: data.active_user_count,
                to: '/admin/users',
              },
              { label: 'Projects', value: data.project_count },
            ]}
          />
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Section title="Users by role" link={{ to: '/admin/users', label: 'Manage users' }}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Role</TableHead>
                    <TableHead className="text-right">Active</TableHead>
                    <TableHead className="text-right">Inactive</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.roles.map((row) => (
                    <TableRow key={row.role}>
                      <TableCell className="font-medium">{ROLE_LABELS[row.role]}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.active}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {row.inactive}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Section>
            <Section title="System status" description="Checked when this page loaded.">
              <dl className="divide-y">
                {SYSTEM_PARTS.map(({ key, label, working, down }) => {
                  const isWorking = data.system[key];
                  const Icon = isWorking ? CheckCircle2 : XCircle;
                  return (
                    <div key={key} className="flex items-start gap-3 px-5 py-3.5 text-sm">
                      <Icon
                        className={
                          isWorking
                            ? 'mt-0.5 size-4 shrink-0 text-success'
                            : 'mt-0.5 size-4 shrink-0 text-danger'
                        }
                        aria-hidden="true"
                      />
                      <div className="flex flex-col gap-0.5">
                        <dt className="font-medium">{label}</dt>
                        <dd className="text-muted-foreground">{isWorking ? working : down}</dd>
                      </div>
                    </div>
                  );
                })}
              </dl>
            </Section>
          </div>
        </>
      )}
    </DashboardFrame>
  );
}
