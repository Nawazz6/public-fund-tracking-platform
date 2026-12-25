const SEGMENT_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  projects: 'Projects',
  new: 'New project',
  manage: 'Details',
  admin: 'Admin',
  users: 'Users',
  settings: 'System settings',
  releases: 'Fund releases',
  submit: 'Submit request',
  review: 'Review',
  auditor: 'Auditor',
  queue: 'Risk queue',
  investigate: 'Investigation',
  notifications: 'Notifications',
  escalations: 'Escalations',
};

export interface Crumb {
  label: string;
  to: string;
}

/** Builds breadcrumbs from the path; identifier segments (project or flag ids) are skipped. */
export function buildBreadcrumbs(pathname: string): Crumb[] {
  const segments = pathname.split('/').filter(Boolean);
  const crumbs: Crumb[] = [];
  segments.forEach((segment, index) => {
    const label = SEGMENT_LABELS[segment];
    if (!label) return;
    crumbs.push({ label, to: `/${segments.slice(0, index + 1).join('/')}` });
  });
  return crumbs;
}
