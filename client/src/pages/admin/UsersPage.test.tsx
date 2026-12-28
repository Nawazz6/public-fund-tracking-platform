import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import { Toaster } from '@/components/ui/toaster';
import { UsersPage } from '@/pages/admin/UsersPage';
import { adminUserService } from '@/services/adminUserService';
import type { AuthUser } from '@/types/auth';

const adminUser: AuthUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'admin@publicfunds.gov',
  full_name: 'Platform Administrator',
  role: 'PLATFORM_ADMIN',
  wallet_address: null,
  is_active: true,
  created_at: '2026-12-25T10:00:00Z',
  updated_at: '2026-12-25T10:00:00Z',
};

const contractorUser: AuthUser = {
  id: '00000000-0000-0000-0000-000000000002',
  email: 'builder@infra.local',
  full_name: 'Apex Infrastructure Ltd',
  role: 'CONTRACTOR',
  wallet_address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  is_active: true,
  created_at: '2026-12-25T11:00:00Z',
  updated_at: '2026-12-25T11:00:00Z',
};

function renderUsersPage() {
  return render(
    <ThemeProvider>
      <AuthProvider initialUser={adminUser}>
        <MemoryRouter initialEntries={['/admin/users']}>
          <UsersPage />
          <Toaster />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('Platform Admin UsersPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('loads and displays user accounts with wallet and status badges', async () => {
    vi.spyOn(adminUserService, 'list').mockResolvedValue({
      items: [adminUser, contractorUser],
      total: 2,
      page: 1,
      page_size: 100,
    });

    renderUsersPage();

    expect(await screen.findByText('Apex Infrastructure Ltd')).toBeInTheDocument();
    expect(screen.getByText('builder@infra.local')).toBeInTheDocument();
    expect(screen.getByText('0x7099…79C8')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
  });

  it('creates a new operational user through the modal form', async () => {
    const newOfficer: AuthUser = {
      id: '00000000-0000-0000-0000-000000000003',
      email: 'priya@gov.local',
      full_name: 'Priya Deshmukh',
      role: 'GOVERNMENT_ADMIN',
      wallet_address: null,
      is_active: true,
      created_at: '2026-12-25T12:00:00Z',
      updated_at: '2026-12-25T12:00:00Z',
    };

    const listSpy = vi
      .spyOn(adminUserService, 'list')
      .mockResolvedValueOnce({ items: [adminUser], total: 1, page: 1, page_size: 100 })
      .mockResolvedValueOnce({ items: [adminUser, newOfficer], total: 2, page: 1, page_size: 100 });
    const createSpy = vi.spyOn(adminUserService, 'create').mockResolvedValue(newOfficer);

    renderUsersPage();
    await screen.findByText('Platform Administrator');

    fireEvent.click(screen.getByRole('button', { name: /New user/i }));
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Priya Deshmukh' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'priya@gov.local' } });
    fireEvent.change(screen.getByLabelText('Initial password'), {
      target: { value: 'StrongPass@123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        full_name: 'Priya Deshmukh',
        email: 'priya@gov.local',
        role: 'GOVERNMENT_ADMIN',
        password: 'StrongPass@123',
        wallet_address: null,
      });
    });

    expect(await screen.findByText(/Created Government Admin account for Priya Deshmukh/i)).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledTimes(2);
  });

  it('confirms and deactivates an active user account', async () => {
    const deactivated: AuthUser = { ...contractorUser, is_active: false };
    vi.spyOn(adminUserService, 'list')
      .mockResolvedValueOnce({ items: [adminUser, contractorUser], total: 2, page: 1, page_size: 100 })
      .mockResolvedValueOnce({ items: [adminUser, deactivated], total: 2, page: 1, page_size: 100 });
    const statusSpy = vi.spyOn(adminUserService, 'setStatus').mockResolvedValue(deactivated);

    renderUsersPage();
    await screen.findByText('Apex Infrastructure Ltd');

    const deactivateButtons = screen.getAllByRole('button', { name: /Deactivate/i });
    const enabledDeactivate = deactivateButtons.find((btn) => !(btn as HTMLButtonElement).disabled);
    expect(enabledDeactivate).toBeDefined();
    fireEvent.click(enabledDeactivate!);

    expect(await screen.findByText(/Deactivate user account\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate account' }));

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith(contractorUser.id, false);
    });
    expect(await screen.findByText(/Deactivated Apex Infrastructure Ltd/i)).toBeInTheDocument();
  });
});
