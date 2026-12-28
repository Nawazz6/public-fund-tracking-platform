export const ROLES = [
  'PLATFORM_ADMIN',
  'GOVERNMENT_ADMIN',
  'DEPARTMENT_OFFICER',
  'CONTRACTOR',
  'AUDITOR',
] as const;

export type Role = (typeof ROLES)[number];

/** Operational roles creatable via the Platform Admin UI (FRD-ADMIN-001 / FRD-ASS-06). */
export const CREATABLE_ROLES: readonly Role[] = [
  'GOVERNMENT_ADMIN',
  'DEPARTMENT_OFFICER',
  'CONTRACTOR',
  'AUDITOR',
];

export const ROLE_LABELS: Record<Role, string> = {
  PLATFORM_ADMIN: 'Platform Admin',
  GOVERNMENT_ADMIN: 'Government Admin',
  DEPARTMENT_OFFICER: 'Department Officer',
  CONTRACTOR: 'Contractor',
  AUDITOR: 'Auditor',
};

/** Every role lands on its own dashboard after sign-in. */
export const HOME_ROUTE = '/dashboard';

/** Roles that sign blockchain transactions with a browser wallet (TRD section 13). */
export const WALLET_ROLES: readonly Role[] = ['CONTRACTOR', 'AUDITOR'];
