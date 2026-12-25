import { Route, Routes } from 'react-router-dom';
import { AppShell } from '@/layouts/AppShell';
import { PublicLayout } from '@/layouts/PublicLayout';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { PublicLandingPage } from '@/pages/PublicLandingPage';
import {
  AuditorQueuePage,
  DashboardPage,
  EscalationsPage,
  FundReviewPage,
  FundSubmitPage,
  InvestigationPage,
  NotificationsPage,
  ProjectCreatePage,
  ProjectListPage,
  ProjectManagePage,
  PublicProjectPage,
  SettingsPage,
  UsersPage,
} from '@/pages/screens';

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<PublicLandingPage />} />
        <Route path="projects/:id" element={<PublicProjectPage />} />
        <Route path="login" element={<LoginPage />} />
      </Route>

      <Route element={<AppShell />}>
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="projects" element={<ProjectListPage />} />
        <Route path="projects/new" element={<ProjectCreatePage />} />
        <Route path="projects/:id/manage" element={<ProjectManagePage />} />
        <Route path="releases/submit" element={<FundSubmitPage />} />
        <Route path="releases/review" element={<FundReviewPage />} />
        <Route path="auditor/queue" element={<AuditorQueuePage />} />
        <Route path="auditor/investigate/:flagId" element={<InvestigationPage />} />
        <Route path="escalations" element={<EscalationsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="admin/users" element={<UsersPage />} />
        <Route path="admin/settings" element={<SettingsPage />} />
      </Route>

      <Route element={<PublicLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
