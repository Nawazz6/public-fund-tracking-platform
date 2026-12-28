import { CalendarCheck, ClipboardCheck, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BudgetBar } from '@/components/charts/BudgetBar';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
import { EmptyState } from '@/components/shared/EmptyState';
import { Pagination } from '@/components/shared/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatCurrency } from '@/lib/format';
import { SEVERITY } from '@/pages/auditor/aiRisk';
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
import { projectStatusVariant } from '@/pages/projects/projectStatus';
import { dashboardService } from '@/services/dashboardService';
import type { GovernmentProject } from '@/types/dashboard';

const PAGE_SIZE = 10;

function ProjectTable({ projects }: { projects: GovernmentProject[] }) {
  const [page, setPage] = useState(1);
  if (projects.length === 0) {
    return (
      <EmptyState
        title="No projects yet"
        description="Create the first project to start tracking its budget."
      />
    );
  }
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Project</TableHead>
            <TableHead>Total budget</TableHead>
            <TableHead>Money and work</TableHead>
            <TableHead>Latest AI score</TableHead>
            <TableHead>Overdue</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((project) => (
            <TableRow key={project.id}>
              <TableCell>
                <div className="flex flex-col items-start gap-1">
                  <Link
                    to={`/projects/${project.id}/manage`}
                    className="font-medium transition-colors hover:text-accent"
                  >
                    {project.name}
                  </Link>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                      {project.project_code}
                    </span>
                    <Badge variant={projectStatusVariant(project.status)}>{project.status}</Badge>
                  </span>
                </div>
              </TableCell>
              <TableCell className="whitespace-nowrap font-medium tabular-nums">
                {formatCurrency(project.total_budget, project.currency)}
              </TableCell>
              <TableCell>
                <MoneyAndWork project={project} />
              </TableCell>
              <TableCell className="tabular-nums">
                {project.latest_risk_score ?? (
                  <span className="text-muted-foreground">No flags</span>
                )}
              </TableCell>
              <TableCell className="tabular-nums">
                {project.overdue_milestone_count > 0 ? (
                  <Badge variant="warning">{project.overdue_milestone_count} overdue</Badge>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {projects.length > PAGE_SIZE ? (
        <div className="border-t px-5 py-3">
          <Pagination
            label="Project pages"
            page={page}
            total={projects.length}
            limit={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      ) : null}
    </>
  );
}

export function GovernmentDashboard() {
  return (
    <DashboardFrame
      title="Portfolio overview"
      description="Budgets, approvals waiting for you, and projects that need attention."
      load={dashboardService.government}
      actions={
        <Button size="sm" asChild>
          <Link to="/projects/new">
            <Plus aria-hidden="true" />
            New project
          </Link>
        </Button>
      }
    >
      {(data) => {
        const atRisk = data.projects
          .filter((project) => project.active_flag_count > 0)
          .sort((a, b) => (b.highest_active_score ?? 0) - (a.highest_active_score ?? 0));
        return (
          <>
            <StatGrid
              label="Key numbers"
              items={[
                { label: 'Active projects', value: data.active_project_count, to: '/projects' },
                {
                  label: 'Approvals waiting',
                  value: data.pending_approval_count,
                  to: '/releases/review',
                },
                {
                  label: 'Open AI flags',
                  value: data.active_flag_count,
                  to: '#projects-at-risk',
                  tone: data.active_flag_count > 0 ? 'danger' : undefined,
                },
                {
                  label: 'Overdue milestones',
                  value: data.overdue_milestone_count,
                  to: '#overdue-milestones',
                  tone: data.overdue_milestone_count > 0 ? 'warning' : undefined,
                },
                {
                  label: 'Open escalations',
                  value: data.open_escalation_count,
                  to: '/escalations',
                },
              ]}
            />

            {data.totals.length > 0 ? (
              <Section title="Budget" description="All projects, including drafts.">
                <div className="flex flex-col divide-y">
                  {data.totals.map((total) => (
                    <div key={total.currency} className="flex flex-col gap-4 p-5">
                      <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                        <span className="text-3xl font-medium">
                          {formatCurrency(total.released_amount, total.currency)}
                        </span>
                        <span className="text-sm text-subtle">
                          released of {formatCurrency(total.total_budget, total.currency)}
                        </span>
                      </p>
                      <BudgetBar
                        currency={total.currency}
                        total={total.total_budget}
                        allocated={total.allocated_budget}
                        released={total.released_amount}
                      />
                    </div>
                  ))}
                </div>
              </Section>
            ) : null}

            <div className="grid items-start gap-6 xl:grid-cols-2">
              <Section
                id="approvals"
                title="Waiting for your approval"
                description="Longest waiting first."
                link={{ to: '/releases/review', label: 'All approvals' }}
              >
                <RowList
                  items={data.pending_approvals}
                  empty={{
                    icon: ClipboardCheck,
                    title: 'Nothing to approve',
                    description: 'Requests appear here once an Officer has checked them.',
                  }}
                >
                  {(release) => (
                    <ReleaseRow
                      release={release}
                      showContractor
                      action={{ to: '/releases/review', label: 'Review' }}
                    />
                  )}
                </RowList>
              </Section>

              <Section
                id="projects-at-risk"
                title="Projects at risk"
                description="Projects with an AI flag that is still open."
              >
                {atRisk.length > 0 ? <AIDisclaimer className="mx-5 mt-4" /> : null}
                <RowList
                  items={atRisk}
                  empty={{
                    icon: ShieldCheck,
                    title: 'No open AI flags',
                    description: 'Projects with an unusual pattern appear here.',
                  }}
                >
                  {(project) => {
                    const severity = SEVERITY[project.highest_active_severity ?? 'LOW'];
                    return (
                      <>
                        <RowText to={`/projects/${project.id}/manage`} title={project.name}>
                          {project.active_flag_count} open{' '}
                          {project.active_flag_count === 1 ? 'flag' : 'flags'} · highest score{' '}
                          {project.highest_active_score}
                        </RowText>
                        <Badge variant={severity.variant}>{severity.label} risk</Badge>
                      </>
                    );
                  }}
                </RowList>
              </Section>
            </div>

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

            <Section title="All projects" link={{ to: '/projects', label: 'Project list' }}>
              <ProjectTable projects={data.projects} />
            </Section>
          </>
        );
      }}
    </DashboardFrame>
  );
}
