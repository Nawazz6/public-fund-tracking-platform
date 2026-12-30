import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { AuthProvider } from './contexts/AuthProvider';
import { ThemeProvider } from './contexts/ThemeProvider';
import type { Role } from './lib/roles';
import { authService } from './services/authService';
import { projectService } from './services/projectService';
import { publicService } from './services/publicService';
import type { AuthUser } from './types/auth';
import { WalletProvider } from './wallet/WalletContext';

function makeUser(role: Role, overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: '00000000-0000-0000-0000-000000000099',
    email: `${role.toLowerCase()}@publicfunds.gov`,
    full_name: `Demo ${role}`,
    role,
    wallet_address: null,
    is_active: true,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
    ...overrides,
  };
}

function renderAt(path: string, initialUser: AuthUser | null = null) {
  return render(
    <ThemeProvider>
      <AuthProvider initialUser={initialUser}>
        <WalletProvider>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </WalletProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('App routing and authentication guards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    vi.spyOn(publicService, 'overview').mockResolvedValue({
      project_count: 0,
      completed_count: 0,
      overdue_project_count: 0,
      totals: [],
      cities: [],
      regions: [],
      categories: [],
    });
    vi.spyOn(publicService, 'listProjects').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 12,
    });
  });

  it('renders the public landing page with search and sign-in in the top bar', () => {
    renderAt('/');
    expect(
      screen.getByRole('heading', { level: 1, name: /Follow public money/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search projects' })).toBeInTheDocument();
    const signIn = screen.getByRole('link', { name: 'Sign in' });
    expect(screen.getByRole('banner')).toContainElement(signIn);
  });

  it('redirects unauthenticated users from protected routes to /login', () => {
    renderAt('/dashboard', null);
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('validates login inputs and authenticates via authService.login', async () => {
    const govUser = makeUser('GOVERNMENT_ADMIN', {
      email: 'gov@publicfunds.gov',
      full_name: 'Meera Patel',
    });
    const loginSpy = vi.spyOn(authService, 'login').mockResolvedValue({
      access_token: 'mock-jwt-token',
      token_type: 'bearer',
      expires_in: 3600,
      role: 'GOVERNMENT_ADMIN',
      user: govUser,
    });

    renderAt('/login', null);

    // Invalid email triggers client-side Zod error without calling API
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'not-an-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(loginSpy).not.toHaveBeenCalled();

    // Valid credentials sign in and navigate to role dashboard
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'gov@publicfunds.gov' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'GovPass@123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(loginSpy).toHaveBeenCalledWith({
        email: 'gov@publicfunds.gov',
        password: 'GovPass@123',
      });
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Portfolio overview' }),
    ).toBeInTheDocument();
  });

  it('shows role-based navigation for an authenticated Auditor and blocks admin routes', () => {
    renderAt('/dashboard', makeUser('AUDITOR'));
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('link', { name: 'Risk queue' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Audit workload' })).toBeInTheDocument();
  });

  it('renders 403 Unauthorized when a role accesses a restricted route', () => {
    renderAt('/admin/users', makeUser('CONTRACTOR'));
    expect(screen.getByText('403 Forbidden')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Access restricted' }),
    ).toBeInTheDocument();
  });

  it('prevents Platform Admin from accessing project financial routes (PDQ-07)', () => {
    renderAt('/projects', makeUser('PLATFORM_ADMIN'));
    expect(screen.getByText('403 Forbidden')).toBeInTheDocument();
  });

  it('shows government admin navigation on /projects', async () => {
    vi.spyOn(projectService, 'list').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 15,
    });
    renderAt('/projects', makeUser('GOVERNMENT_ADMIN'));
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('link', { name: 'Approvals' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Projects' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect((await screen.findAllByRole('link', { name: 'New project' })).length).toBeGreaterThan(0);
  });

  it('clears the active session when returning to the homepage so Sign in asks for credentials again', async () => {
    vi.spyOn(authService, 'logout').mockResolvedValue(undefined);
    renderAt('/dashboard', makeUser('PLATFORM_ADMIN'));

    // Leave authenticated workspace via the sidebar logo link back to '/'
    fireEvent.click(screen.getByRole('link', { name: 'OpenFlow home' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: /Follow public money/i }),
    ).toBeInTheDocument();

    // Clicking Sign in must show the email/password form instead of jumping back in
    const signInLinks = screen.getAllByRole('link', { name: 'Sign in' });
    fireEvent.click(signInLinks[0]);
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('always prompts for credentials on /login even if a session was previously active', async () => {
    vi.spyOn(authService, 'logout').mockResolvedValue(undefined);
    renderAt('/login', makeUser('PLATFORM_ADMIN'));
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('shows clean breadcrumbs without dead namespace prefixes on admin pages', () => {
    renderAt('/admin/users', makeUser('PLATFORM_ADMIN'));
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByText('Users')).toBeInTheDocument();
    expect(within(breadcrumb).queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('shows a not-found page for unknown routes', () => {
    renderAt('/no-such-page', null);
    expect(screen.getByText('Page not found')).toBeInTheDocument();
  });

  it('switches the theme and persists it', () => {
    renderAt('/', null);
    const toggle = screen.getByRole('switch', { name: 'Dark theme' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('pft-theme')).toBe('dark');
    fireEvent.click(toggle);
    expect(document.documentElement).not.toHaveClass('dark');
  });
});
