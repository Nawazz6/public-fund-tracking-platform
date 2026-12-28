import { Route, Routes } from 'react-router-dom';
import { Toaster } from '@/components/ui/toaster';
import { AppShell } from '@/layouts/AppShell';
import { PublicLayout } from '@/layouts/PublicLayout';
import { UsersPage } from '@/pages/admin/UsersPage';
import { EscalationCasePage } from '@/pages/auditor/EscalationCasePage';
import { FindingPage } from '@/pages/auditor/FindingPage';
import { InvestigationPage } from '@/pages/auditor/InvestigationPage';
import { RiskQueuePage } from '@/pages/auditor/RiskQueuePage';
import { DashboardPage } from '@/pages/dashboard/DashboardPage';
import { EscalationsPage } from '@/pages/escalations/EscalationsPage';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { ProjectCreatePage } from '@/pages/projects/ProjectCreatePage';
import { ProjectListPage } from '@/pages/projects/ProjectListPage';
import { ProjectManagePage } from '@/pages/projects/ProjectManagePage';
import { PublicLandingPage } from '@/pages/public/PublicLandingPage';
import { PublicProjectPage } from '@/pages/public/PublicProjectPage';
import { FundReleaseReviewPage } from '@/pages/releases/FundReleaseReviewPage';
import { FundReleaseSubmitPage } from '@/pages/releases/FundReleaseSubmitPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';

export default function App() {
  return (
    <>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<PublicLandingPage />} />
          <Route path="projects/:id" element={<PublicProjectPage />} />
          <Route path="login" element={<LoginPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="notifications" element={<NotificationsPage />} />

            <Route
              element={
                <ProtectedRoute
                  allowedRoles={['GOVERNMENT_ADMIN', 'DEPARTMENT_OFFICER', 'CONTRACTOR', 'AUDITOR']}
                />
              }
            >
              <Route path="projects" element={<ProjectListPage />} />
              <Route path="projects/:id/manage" element={<ProjectManagePage />} />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={['GOVERNMENT_ADMIN']} />}>
              <Route path="projects/new" element={<ProjectCreatePage />} />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={['CONTRACTOR']} />}>
              <Route path="releases/submit" element={<FundReleaseSubmitPage />} />
            </Route>

            <Route
              element={<ProtectedRoute allowedRoles={['DEPARTMENT_OFFICER', 'GOVERNMENT_ADMIN']} />}
            >
              <Route path="releases/review" element={<FundReleaseReviewPage />} />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={['GOVERNMENT_ADMIN', 'AUDITOR']} />}>
              <Route path="escalations" element={<EscalationsPage />} />
              <Route path="findings/:findingId" element={<FindingPage />} />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={['AUDITOR']} />}>
              <Route path="auditor/queue" element={<RiskQueuePage />} />
              <Route path="auditor/investigate/:flagId" element={<InvestigationPage />} />
              <Route path="auditor/escalations/:escalationId" element={<EscalationCasePage />} />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={['PLATFORM_ADMIN']} />}>
              <Route path="admin/users" element={<UsersPage />} />
            </Route>
          </Route>
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      <Toaster />
    </>
  );
}
