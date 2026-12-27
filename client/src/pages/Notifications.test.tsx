import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { AuthProvider } from '@/contexts/AuthProvider';
import { UNREAD_POLL_INTERVAL_MS } from '@/contexts/NotificationProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import { formatRelativeTime } from '@/lib/format';
import { fundReleaseService } from '@/services/fundReleaseService';
import { notificationService } from '@/services/notificationService';
import type { AuthUser } from '@/types/auth';
import type { AppNotification } from '@/types/notification';
import { WalletProvider } from '@/wallet/WalletContext';

const officer: AuthUser = {
  id: 'user-officer',
  email: 'officer@publicfunds.local',
  full_name: 'Eren Yeager',
  role: 'DEPARTMENT_OFFICER',
  wallet_address: null,
  is_active: true,
  created_at: '2026-12-25T10:00:00Z',
  updated_at: '2026-12-25T10:00:00Z',
};

function makeNotification(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: 'n-1',
    event_type: 'FUND_SUBMITTED',
    title: 'Fund release awaiting verification',
    message: 'INR 150,000.00 was requested for a milestone.',
    link_url: '/releases/review',
    is_read: false,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

/** In-memory stand-in for the Server inbox, so counts and lists always agree. */
let inbox: AppNotification[];

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <AuthProvider initialUser={officer}>
        <WalletProvider>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </WalletProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const unreadTotal = () => inbox.filter((item) => !item.is_read).length;

async function openBell(name: RegExp) {
  fireEvent.keyDown(await screen.findByRole('button', { name }), { key: 'Enter' });
  return screen.findByRole('menu');
}

describe('Notifications', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    inbox = [
      makeNotification(),
      makeNotification({
        id: 'n-2',
        event_type: 'MILESTONE_OVERDUE',
        title: 'Milestone overdue',
        link_url: '/projects/proj-1/manage?tab=milestones',
        is_read: true,
      }),
    ];
    vi.spyOn(notificationService, 'unreadCount').mockImplementation(async () => unreadTotal());
    vi.spyOn(notificationService, 'list').mockImplementation(async (page = 1) => ({
      items: inbox.slice((page - 1) * 20, page * 20),
      total: inbox.length,
      unread_count: unreadTotal(),
      page,
      limit: 20,
    }));
    vi.spyOn(notificationService, 'markRead').mockImplementation(async (id) => {
      inbox = inbox.map((item) => (item.id === id ? { ...item, is_read: true } : item));
      return inbox.find((item) => item.id === id)!;
    });
    vi.spyOn(notificationService, 'markAllRead').mockImplementation(async () => {
      inbox = inbox.map((item) => ({ ...item, is_read: true }));
    });
    vi.spyOn(fundReleaseService, 'list').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 100,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens an alert from the bell, marks it read and goes to its screen', async () => {
    renderAt('/dashboard');
    const menu = await openBell(/^Notifications, 1 unread$/);
    fireEvent.click(await within(menu).findByRole('menuitem', { name: /awaiting verification/ }));

    expect(await screen.findByText('Fund release review')).toBeInTheDocument();
    expect(notificationService.markRead).toHaveBeenCalledWith('n-1');
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('refreshes the unread badge every 30 seconds', async () => {
    vi.useFakeTimers();
    renderAt('/dashboard');
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();

    inbox = [makeNotification({ id: 'n-3' }), ...inbox];
    await act(() => vi.advanceTimersByTimeAsync(UNREAD_POLL_INTERVAL_MS));
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument();
  });

  it('lists read and unread alerts on the page and marks all as read', async () => {
    renderAt('/notifications');
    expect(await screen.findByRole('button', { name: /Unread: .*Fund request/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Milestone overdue.*Overdue/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(screen.queryByText('Unread:')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('never follows a link that leaves the app', async () => {
    inbox = [makeNotification({ link_url: '//evil.example/login' })];
    renderAt('/notifications');
    fireEvent.click(await screen.findByRole('button', { name: /^Unread:/ }));
    await waitFor(() => expect(screen.queryByText('Unread:')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 1, name: 'Notifications' })).toBeInTheDocument();
  });

  it('pages through long lists', async () => {
    inbox = Array.from({ length: 21 }, (_, i) => makeNotification({ id: `n-${i}`, title: `Alert ${i}` }));
    renderAt('/notifications');
    expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Alert 20')).toBeInTheDocument();
    expect(screen.queryByText('Alert 0')).not.toBeInTheDocument();
  });

  it('shows a load failure with a retry, and an empty state', async () => {
    inbox = [];
    vi.mocked(notificationService.list).mockRejectedValueOnce(new Error('Server offline'));
    renderAt('/notifications');
    expect(await screen.findByRole('alert')).toHaveTextContent('Server offline');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('You have no notifications')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('formats relative times', () => {
    const now = Date.parse('2026-12-27T12:00:00Z');
    expect(formatRelativeTime('2026-12-27T11:59:40Z', now)).toBe('Just now');
    expect(formatRelativeTime('2026-12-27T11:15:00Z', now)).toBe('45 min ago');
    expect(formatRelativeTime('2026-12-27T07:00:00Z', now)).toBe('5 hr ago');
    expect(formatRelativeTime('2026-12-20T12:00:00Z', now)).toBe('Dec 20, 2026');
  });
});
