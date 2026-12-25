export const ROLES = [
  'platform_admin',
  'government_admin',
  'department_officer',
  'contractor',
  'auditor',
] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'Platform Admin',
  government_admin: 'Government Admin',
  department_officer: 'Department Officer',
  contractor: 'Contractor',
  auditor: 'Auditor',
};

/** Roles that sign blockchain transactions with a browser wallet (see TRD section 13). */
export const WALLET_ROLES: readonly Role[] = ['contractor', 'auditor'];
