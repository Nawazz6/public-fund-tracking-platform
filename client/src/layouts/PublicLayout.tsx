import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { Logo } from '@/components/shared/Logo';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { getStoredToken } from '@/services/api';

export function PublicLayout() {
  const { isAuthenticated, logout } = useAuth();
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  const authSnapshotRef = useRef({ isAuthenticated, logout });
  authSnapshotRef.current = { isAuthenticated, logout };

  // Leaving the authenticated workspace for any public route (homepage, browser back,
  // or /login) ends the active session so signing back in always prompts for credentials.
  useEffect(() => {
    if (authSnapshotRef.current.isAuthenticated || getStoredToken()) {
      void authSnapshotRef.current.logout();
    }
  }, [pathname]);

  // A new page starts at the top. Back and forward keep the browser's own position.
  useEffect(() => {
    if (navigationType !== 'POP' && !hash) document.documentElement.scrollTop = 0;
    // Only a page change matters here, not a changed filter
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        <div className="mx-auto flex min-h-14 w-full max-w-[1200px] flex-wrap items-center justify-between gap-x-5 gap-y-2 px-6 py-2">
          <Link to="/" aria-label="Public Fund Tracker home">
            <Logo />
          </Link>
          <div className="flex items-center gap-5">
            <nav aria-label="Public">
              <Link
                to="/#projects"
                className="text-sm font-medium text-subtle transition-colors hover:text-foreground"
              >
                Projects
              </Link>
            </nav>
            <ThemeToggle />
            <Button asChild variant="secondary" size="sm">
              <Link to="/login">Staff sign in</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 px-6 outline-none">
        <Outlet />
      </main>

      <footer className="border-t">
        <div className="mx-auto w-full max-w-[1200px] px-6 py-6 text-xs text-muted-foreground">
          <p>Final-year engineering demonstration. All project data shown is synthetic.</p>
        </div>
      </footer>
    </div>
  );
}
