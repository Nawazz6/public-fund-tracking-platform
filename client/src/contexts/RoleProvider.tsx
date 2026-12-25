import { useMemo, useState, type ReactNode } from 'react';
import { ROLES, type Role } from '@/lib/roles';
import { ROLE_STORAGE_KEY, RoleContext } from './role-context';

function readStoredRole(): Role {
  try {
    const stored = localStorage.getItem(ROLE_STORAGE_KEY);
    if (stored && (ROLES as readonly string[]).includes(stored)) return stored as Role;
  } catch {
    // Ignore storage failures.
  }
  return 'government_admin';
}

/**
 * Preview-only role source for the Phase 1 shell. Phase 4 replaces this with the
 * authenticated user's role from the Server (JWT + live database check).
 */
export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<Role>(readStoredRole);

  const value = useMemo(
    () => ({
      role,
      setRole: (next: Role) => {
        setRoleState(next);
        try {
          localStorage.setItem(ROLE_STORAGE_KEY, next);
        } catch {
          // Ignore storage failures.
        }
      },
    }),
    [role],
  );

  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}
