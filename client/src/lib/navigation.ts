import {
  Building2,
  ClipboardCheck,
  Flag,
  LayoutDashboard,
  ReceiptText,
  Settings,
  ShieldAlert,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from './roles';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
}

const dashboard: NavItem = { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard };
const projects: NavItem = { label: 'Projects', to: '/projects', icon: Building2 };

/** Role-based navigation, per UI/UX specification section 12 to 16. */
export const NAVIGATION: Record<Role, NavItem[]> = {
  platform_admin: [
    dashboard,
    { label: 'Users', to: '/admin/users', icon: Users },
    { label: 'System settings', to: '/admin/settings', icon: Settings },
  ],
  government_admin: [
    dashboard,
    projects,
    { label: 'Approvals', to: '/releases/review', icon: ClipboardCheck },
    { label: 'Escalations', to: '/escalations', icon: Flag },
  ],
  department_officer: [
    dashboard,
    projects,
    { label: 'Verifications', to: '/releases/review', icon: ClipboardCheck },
  ],
  contractor: [
    dashboard,
    projects,
    { label: 'Fund requests', to: '/releases/submit', icon: ReceiptText },
  ],
  auditor: [dashboard, { label: 'Risk queue', to: '/auditor/queue', icon: ShieldAlert }, projects],
};
