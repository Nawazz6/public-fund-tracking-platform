import { NavLink } from 'react-router-dom';
import { Logo } from '@/components/shared/Logo';
import { useAuth } from '@/hooks/useAuth';
import { NAVIGATION } from '@/lib/navigation';
import { ROLE_LABELS } from '@/lib/roles';
import { cn } from '@/lib/utils';

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  if (!user) return null;

  const items = NAVIGATION[user.role];

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-14 shrink-0 items-center border-b px-5">
        <NavLink to="/" onClick={onNavigate} aria-label="Public Fund Tracker home">
          <Logo />
        </NavLink>
      </div>

      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="flex flex-col gap-0.5">
          {items.map(({ label, to, icon: Icon }) => (
            <li key={`${to}-${label}`}>
              <NavLink
                to={to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'group flex h-9 items-center gap-2.5 rounded-md border border-transparent px-3 text-sm font-medium',
                    'transition-[color,background-color,border-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isActive
                      ? 'border-border bg-card text-foreground shadow-subtle'
                      : 'text-subtle hover:bg-foreground/5 hover:text-foreground',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={cn('size-4 shrink-0', isActive ? 'text-accent' : 'text-muted-foreground')}
                      aria-hidden="true"
                    />
                    {label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex shrink-0 flex-col gap-0.5 border-t p-4">
        <p className="truncate text-xs font-medium text-foreground">{user.full_name}</p>
        <p className="truncate text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</p>
      </div>
    </div>
  );
}
