import { Bell, ChevronDown, ChevronRight, LogOut, Wallet } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useRole } from '@/hooks/useRole';
import { buildBreadcrumbs } from '@/lib/breadcrumbs';
import { ROLE_LABELS, WALLET_ROLES } from '@/lib/roles';
import { MobileNav } from './MobileNav';

export function TopNav() {
  const { role } = useRole();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const crumbs = buildBreadcrumbs(pathname);
  const showWallet = WALLET_ROLES.includes(role);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background px-4 lg:px-8">
      <MobileNav />

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center gap-1.5 text-sm">
          {crumbs.map((crumb, index) => {
            const isLast = index === crumbs.length - 1;
            return (
              <li key={crumb.to} className="flex min-w-0 items-center gap-1.5">
                {index > 0 ? <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" /> : null}
                {isLast ? (
                  <span aria-current="page" className="truncate font-medium">
                    {crumb.label}
                  </span>
                ) : (
                  <Link
                    to={crumb.to}
                    className="truncate text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {crumb.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {showWallet ? (
        <span className="hidden h-8 items-center gap-2 rounded-md border px-2.5 text-xs text-muted-foreground sm:inline-flex">
          <Wallet className="size-3.5" aria-hidden="true" />
          Wallet not connected
        </span>
      ) : null}

      <ThemeToggle />

      <Button variant="ghost" size="icon" asChild>
        <Link to="/notifications" aria-label="Notifications">
          <Bell aria-hidden="true" />
        </Link>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" className="gap-1.5">
            <span className="hidden sm:inline">{ROLE_LABELS[role]}</span>
            <span className="sm:hidden">Account</span>
            <ChevronDown className="text-muted-foreground" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Signed in as {ROLE_LABELS[role]}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate('/login')}>
            <LogOut aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
