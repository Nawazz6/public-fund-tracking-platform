import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Logo } from '@/components/shared/Logo';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { getStoredToken } from '@/services/api';

export function PublicLayout() {
  const { isAuthenticated, logout } = useAuth();
  const { pathname } = useLocation();
  const authSnapshotRef = useRef({ isAuthenticated, logout });
  authSnapshotRef.current = { isAuthenticated, logout };

  // Leaving the authenticated workspace for any public route (homepage, browser back,
  // or /login) ends the active session so signing back in always prompts for credentials.
  useEffect(() => {
    if (authSnapshotRef.current.isAuthenticated || getStoredToken()) {
      void authSnapshotRef.current.logout();
    }
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-floating"
      >
        Skip to content
      </a>
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between px-6">
          <Link to="/" aria-label="Public Fund Tracker home">
            <Logo />
          </Link>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Button variant="secondary" size="sm" asChild>
              <Link to="/login">Sign in</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 px-6 outline-none">
        <Outlet />
      </main>

      <footer className="border-t">
        <p className="mx-auto w-full max-w-[1200px] px-6 py-6 text-xs text-muted-foreground">
          Final-year engineering demonstration. All project data shown is synthetic.
        </p>
      </footer>
    </div>
  );
}
