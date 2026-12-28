import { Building2, CalendarCheck, ClipboardCheck } from 'lucide-react';
import {
  DashboardFrame,
  MilestoneRow,
  MoneyAndWork,
  ReleaseRow,
  RowList,
  RowText,
  Section,
  StatGrid,
} from '@/pages/dashboard/parts';
import { dashboardService } from '@/services/dashboardService';

export function OfficerDashboard() {
  return (
    <DashboardFrame
      title="Your projects"
      description="Requests to verify and milestones to watch on the projects assigned to you."
      load={dashboardService.officer}
    >
      {(data) => (
        <>
          <StatGrid
            label="Key numbers"
            items={[
              {
                label: 'Requests to verify',
                value: data.pending_verification_count,
                to: '/releases/review',
              },
              { label: 'Active projects', value: data.active_project_count, to: '/projects' },
              { label: 'Due within 14 days', value: data.due_soon_count, to: '#due-soon' },
              {
                label: 'Overdue milestones',
                value: data.overdue_milestone_count,
                to: '#overdue-milestones',
                tone: data.overdue_milestone_count > 0 ? 'warning' : undefined,
              },
            ]}
          />

          <Section
            title="Waiting for your verification"
            description="Longest waiting first."
            link={{ to: '/releases/review', label: 'All verifications' }}
          >
            <RowList
              items={data.pending_verifications}
              empty={{
                icon: ClipboardCheck,
                title: 'Nothing to verify',
                description: 'Contractor requests on your projects appear here.',
              }}
            >
              {(release) => (
                <ReleaseRow
                  release={release}
                  showContractor
                  action={{ to: '/releases/review', label: 'Verify' }}
                />
              )}
            </RowList>
          </Section>

          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Section id="due-soon" title="Due soon" description="Active milestones, next 14 days.">
              <RowList
                items={data.due_soon_milestones}
                empty={{ icon: CalendarCheck, title: 'No milestones due soon' }}
              >
                {(milestone) => <MilestoneRow milestone={milestone} />}
              </RowList>
            </Section>
            <Section
              id="overdue-milestones"
              title="Overdue milestones"
              description="Most days late first."
            >
              <RowList
                items={data.overdue_milestones}
                empty={{ icon: CalendarCheck, title: 'No overdue milestones' }}
              >
                {(milestone) => <MilestoneRow milestone={milestone} />}
              </RowList>
            </Section>
          </div>

          <Section title="Assigned projects" link={{ to: '/projects', label: 'Project list' }}>
            <RowList
              items={data.projects}
              empty={{
                icon: Building2,
                title: 'No projects assigned',
                description: 'A Government Admin assigns projects to you.',
              }}
            >
              {(project) => (
                <>
                  <RowText to={`/projects/${project.id}/manage`} title={project.name}>
                    {project.project_code} · {project.status}
                  </RowText>
                  <div className="w-full sm:w-72">
                    <MoneyAndWork project={project} />
                  </div>
                </>
              )}
            </RowList>
          </Section>
        </>
      )}
    </DashboardFrame>
  );
}
