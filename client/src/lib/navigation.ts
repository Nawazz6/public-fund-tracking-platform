import {
  Building2,
  ClipboardCheck,
  Flag,
  LayoutDashboard,
  ReceiptText,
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
const escalations: NavItem = { label: 'Escalations', to: '/escalations', icon: Flag };
const projects: NavItem = { label: 'Projects', to: '/projects', icon: Building2 };

/** Role-based navigation, per UI/UX specification sections 12 to 16. */
export const NAVIGATION: Record<Role, NavItem[]> = {
  PLATFORM_ADMIN: [dashboard, { label: 'Users', to: '/admin/users', icon: Users }],
  GOVERNMENT_ADMIN: [
    dashboard,
    projects,
    { label: 'Approvals', to: '/releases/review', icon: ClipboardCheck },
    escalations,
  ],
  DEPARTMENT_OFFICER: [
    dashboard,
    projects,
    { label: 'Verifications', to: '/releases/review', icon: ClipboardCheck },
  ],
  CONTRACTOR: [
    dashboard,
    projects,
    { label: 'Fund requests', to: '/releases/submit', icon: ReceiptText },
  ],
  AUDITOR: [
    dashboard,
    { label: 'Risk queue', to: '/auditor/queue', icon: ShieldAlert },
    escalations,
    projects,
  ],
};
