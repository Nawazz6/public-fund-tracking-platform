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
    <div className="public-site flex min-h-screen flex-col overflow-x-clip bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-floating"
      >
        Skip to content
      </a>
      <header className="border-b bg-card">
        <div className="mx-auto flex min-h-16 w-full max-w-[1200px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <Link to="/" aria-label="OpenFlow home">
            <Logo />
          </Link>
          <div className="flex items-center gap-3 sm:gap-6">
            <nav aria-label="Public" className="hidden gap-6 text-base sm:flex">
              <Link to="/#projects" className="underline-offset-4 hover:underline">
                Projects
              </Link>
              <Link to="/#how-it-works" className="underline-offset-4 hover:underline">
                How it works
              </Link>
            </nav>
            <ThemeToggle />
            <Button asChild variant="secondary">
              <Link to="/login">Sign in</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 px-4 outline-none sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm sm:px-6 text-muted-foreground">
          <p>Final-year engineering demonstration. All project data shown is synthetic.</p>
        </div>
      </footer>
    </div>
  );
}
