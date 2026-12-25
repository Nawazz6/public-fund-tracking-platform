import { render, screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import App from './App';
import { RoleProvider } from './contexts/RoleProvider';
import { ThemeProvider } from './contexts/ThemeProvider';
import { ROLE_STORAGE_KEY } from './contexts/role-context';

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <RoleProvider>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </RoleProvider>
    </ThemeProvider>,
  );
}

describe('App routing', () => {
  it('renders the public landing page with sign-in and browse actions', () => {
    renderAt('/');
    expect(
      screen.getByRole('heading', { level: 1, name: /Follow public infrastructure money/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse projects' })).toHaveAttribute('href', '#projects');
    expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0);
  });

  it('renders the login form', () => {
    renderAt('/login');
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('shows role-based navigation inside the app shell', () => {
    localStorage.setItem(ROLE_STORAGE_KEY, 'auditor');
    renderAt('/dashboard');
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('link', { name: 'Risk queue' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Audit workload' })).toBeInTheDocument();
  });

  it('shows government admin navigation by default', () => {
    renderAt('/projects');
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('link', { name: 'Approvals' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows a not-found page for unknown routes', () => {
    renderAt('/no-such-page');
    expect(screen.getByText('Page not found')).toBeInTheDocument();
  });

  it('switches the theme and persists it', () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('radio', { name: 'Dark theme' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('pft-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('radio', { name: 'Light theme' }));
    expect(document.documentElement).not.toHaveClass('dark');
  });
});
