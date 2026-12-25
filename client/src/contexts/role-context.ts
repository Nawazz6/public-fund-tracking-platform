import { createContext } from 'react';
import type { Role } from '@/lib/roles';

export interface RoleContextValue {
  role: Role;
  setRole: (role: Role) => void;
}

export const RoleContext = createContext<RoleContextValue | null>(null);
export const ROLE_STORAGE_KEY = 'pft-preview-role';
