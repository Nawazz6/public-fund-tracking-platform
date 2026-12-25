import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import type { Role } from '@/lib/roles';
import { UnauthorizedPage } from '@/pages/UnauthorizedPage';

export interface ProtectedRouteProps {
  allowedRoles?: readonly Role[];
  children?: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { status, isAuthenticated, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-6 py-12" aria-busy="true">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80" />
        <Skeleton className="mt-4 h-40 w-full rounded-xl" />
      </div>
    );
  }

  if (!isAuthenticated || !user || !user.is_active) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <UnauthorizedPage />;
  }

  return children ? <>{children}</> : <Outlet />;
}
