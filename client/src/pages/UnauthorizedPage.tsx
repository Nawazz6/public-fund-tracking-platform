import { ShieldOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { DEFAULT_ROLE_ROUTE, ROLE_LABELS } from '@/lib/roles';

export function UnauthorizedPage() {
  const { user } = useAuth();
  const homePath = user ? DEFAULT_ROLE_ROUTE[user.role] : '/';

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
      <div className="flex size-11 items-center justify-center rounded-full bg-danger/10 text-danger">
        <ShieldOff className="size-5" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="font-mono text-xs text-muted-foreground">403 Forbidden</p>
        <h1 className="text-xl font-medium">Access restricted</h1>
        <p className="text-sm text-subtle">
          {user
            ? `Your ${ROLE_LABELS[user.role]} account does not have permission to open this workspace.`
            : 'You do not have permission to access this page.'}
        </p>
      </div>
      <div className="flex items-center gap-2 pt-2">
        <Button asChild size="sm">
          <Link to={homePath}>Return to workspace</Link>
        </Button>
        <Button variant="secondary" asChild size="sm">
          <Link to="/">Public portal</Link>
        </Button>
      </div>
    </div>
  );
}
