import { Bell, CalendarCheck, Plus, ReceiptText } from 'lucide-react';
import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { NotificationContent } from '@/components/shared/NotificationContent';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { useNotifications } from '@/hooks/useNotifications';
import {
  DashboardFrame,
  MilestoneRow,
  ReleaseRow,
  RowList,
  Section,
  StatGrid,
} from '@/pages/dashboard/parts';
import { dashboardService } from '@/services/dashboardService';
import { notificationService } from '@/services/notificationService';

const NOTIFICATION_COUNT = 5;

function RecentNotifications() {
  const { openNotification } = useNotifications();
  const load = useCallback(() => notificationService.list(), []);
  const { data, error, reload } = useAsyncData(load, 'Notifications could not be loaded.');
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton className="m-5 h-24" />;
  if (data.items.length === 0) {
    return <EmptyState icon={Bell} title="No notifications yet" className="py-10" />;
  }
  return (
    <ul className="divide-y">
      {data.items.slice(0, NOTIFICATION_COUNT).map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => openNotification(item)}
            className="w-full px-5 py-3.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <NotificationContent notification={item} compact />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ContractorDashboard() {
  return (
    <DashboardFrame
      title="Your work"
      description="Your fund requests, and milestones you can request money for."
      load={dashboardService.contractor}
      actions={
        <Button size="sm" asChild>
          <Link to="/releases/submit">
            <Plus aria-hidden="true" />
            Request funds
          </Link>
        </Button>
      }
    >
      {(data) => (
        <>
          <StatGrid
            label="Key numbers"
            items={[
              {
                label: 'Requests in progress',
                value: data.in_progress_count,
                to: '/releases/submit',
              },
              { label: 'Approved requests', value: data.approved_count, to: '/releases/submit' },
              { label: 'Rejected requests', value: data.rejected_count, to: '/releases/submit' },
              {
                label: 'Open milestones',
                value: data.open_milestone_count,
                to: '#open-milestones',
              },
            ]}
          />

          {data.releases_to_fix.length > 0 ? (
            <Section
              title="Rejected, ready to fix"
              description="Correct the problem, then send a new request."
            >
              <ul className="divide-y">
                {data.releases_to_fix.map((release) => (
                  <li key={release.id} className="flex flex-col gap-2 px-5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <ReleaseRow
                        release={release}
                        action={{
                          to: `/releases/submit?projectId=${release.project_id}&milestoneId=${release.milestone_id}`,
                          label: 'New request',
                        }}
                      />
                    </div>
                    {release.rejection_reason ? (
                      <p className="max-w-prose break-words text-sm text-danger">
                        Reason: {release.rejection_reason}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Section
              title="Your latest requests"
              link={{ to: '/releases/submit', label: 'All requests' }}
            >
              <RowList
                items={data.recent_releases}
                empty={{
                  icon: ReceiptText,
                  title: 'No requests yet',
                  description: 'Request funds once you have proof of work to upload.',
                }}
              >
                {(release) => <ReleaseRow release={release} />}
              </RowList>
            </Section>
            <Section
              id="open-milestones"
              title="Open milestones"
              description="In all active projects, earliest due date first."
              link={{ to: '/projects', label: 'Projects' }}
            >
              <RowList
                items={data.open_milestones}
                empty={{ icon: CalendarCheck, title: 'No open milestones' }}
              >
                {(milestone) => <MilestoneRow milestone={milestone} />}
              </RowList>
            </Section>
          </div>

          <Section
            title="Recent notifications"
            link={{ to: '/notifications', label: 'All notifications' }}
          >
            <RecentNotifications />
          </Section>
        </>
      )}
    </DashboardFrame>
  );
}
