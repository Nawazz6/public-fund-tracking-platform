import type { Role } from './roles';

export interface Crumb {
  label: string;
  to: string;
}

const STATIC_BREADCRUMBS: Record<string, Crumb[]> = {
  '/dashboard': [{ label: 'Dashboard', to: '/dashboard' }],
  '/projects': [{ label: 'Projects', to: '/projects' }],
  '/projects/new': [
    { label: 'Projects', to: '/projects' },
    { label: 'New project', to: '/projects/new' },
  ],
  '/releases/submit': [{ label: 'Fund requests', to: '/releases/submit' }],
  '/releases/review': [{ label: 'Fund release review', to: '/releases/review' }],
  '/auditor/queue': [{ label: 'Risk queue', to: '/auditor/queue' }],
  '/escalations': [{ label: 'Escalations', to: '/escalations' }],
  '/notifications': [{ label: 'Notifications', to: '/notifications' }],
  '/admin/users': [{ label: 'Users', to: '/admin/users' }],
  '/admin/settings': [{ label: 'System settings', to: '/admin/settings' }],
};

/**
 * Builds breadcrumbs using only navigable routes so every parent crumb links
 * to a real page (no dead namespace prefixes like `/admin` or `/releases`).
 */
export function buildBreadcrumbs(pathname: string, role?: Role): Crumb[] {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const exact = STATIC_BREADCRUMBS[normalized];
  if (exact) return exact;

  if (/^\/projects\/[^/]+\/manage$/.test(normalized)) {
    return [
      { label: 'Projects', to: '/projects' },
      { label: 'Details', to: normalized },
    ];
  }

  if (/^\/auditor\/investigate\/[^/]+$/.test(normalized)) {
    return [
      { label: 'Risk queue', to: '/auditor/queue' },
      { label: 'Investigation', to: normalized },
    ];
  }

  if (/^\/auditor\/escalations\/[^/]+$/.test(normalized)) {
    return [
      { label: 'Risk queue', to: '/auditor/queue?tab=escalations' },
      { label: 'Escalation', to: normalized },
    ];
  }

  if (/^\/findings\/[^/]+$/.test(normalized)) {
    return [
      role === 'AUDITOR'
        ? { label: 'Risk queue', to: '/auditor/queue' }
        : { label: 'Escalations', to: '/escalations' },
      { label: 'Audit finding', to: normalized },
    ];
  }

  return [];
}
