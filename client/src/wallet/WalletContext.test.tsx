import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WalletStatusControl } from '@/components/layout/WalletStatusControl';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import type { AuthUser } from '@/types/auth';
import type { Eip1193Provider, Eip1193RequestArguments } from '@/wallet/types';
import { WalletProvider } from '@/wallet/WalletContext';
import { useWallet } from '@/wallet/useWallet';

const CONTRACTOR_WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

const contractorUser: AuthUser = {
  id: '00000000-0000-0000-0000-000000000010',
  email: 'contractor@infra.local',
  full_name: 'Apex Infrastructure Ltd',
  role: 'CONTRACTOR',
  wallet_address: CONTRACTOR_WALLET,
  is_active: true,
  created_at: '2026-12-25T10:00:00Z',
  updated_at: '2026-12-25T10:00:00Z',
};

function createMockEthereum(
  handler: (args: Eip1193RequestArguments) => Promise<unknown>,
): Eip1193Provider {
  return {
    isMetaMask: true,
    request: vi.fn(handler),
    on: vi.fn(),
    removeListener: vi.fn(),
  };
}

function renderWalletControl(user: AuthUser = contractorUser) {
  return render(
    <ThemeProvider>
      <AuthProvider initialUser={user}>
        <WalletProvider>
          <WalletStatusControl />
        </WalletProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

function NetworkSwitchProbe() {
  const { chainId, isCorrectNetwork, switchToHardhatNetwork, error } = useWallet();
  return (
    <div>
      <span data-testid="chain">{chainId ?? 'none'}</span>
      <span data-testid="correct">{String(isCorrectNetwork)}</span>
      {error ? <span role="alert">{error}</span> : null}
      <button type="button" onClick={() => void switchToHardhatNetwork()}>
        Switch network
      </button>
    </div>
  );
}

describe('WalletContext and WalletStatusControl', () => {
  beforeEach(() => {
    delete window.ethereum;
  });

  afterEach(() => {
    delete window.ethereum;
    vi.restoreAllMocks();
  });

  it('shows MetaMask required guidance when window.ethereum is missing', async () => {
    renderWalletControl();
    const button = screen.getByRole('button', { name: /MetaMask required/i });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(/MetaMask was not detected/i);
  });

  it('connects MetaMask on Hardhat Local (31337) and displays truncated address', async () => {
    window.ethereum = createMockEthereum(async ({ method }) => {
      if (method === 'eth_accounts') return [];
      if (method === 'eth_requestAccounts') return [CONTRACTOR_WALLET.toLowerCase()];
      if (method === 'eth_chainId') return '0x7a69';
      return null;
    });

    renderWalletControl();
    fireEvent.click(screen.getByRole('button', { name: /Connect wallet/i }));

    expect(await screen.findByRole('button', { name: /0x7099…79C8/i })).toBeInTheDocument();
  });

  it('handles MetaMask user rejection (4001) gracefully with dismissible alert', async () => {
    window.ethereum = createMockEthereum(async ({ method }) => {
      if (method === 'eth_accounts') return [];
      if (method === 'eth_chainId') return '0x7a69';
      if (method === 'eth_requestAccounts') {
        const err = new Error('User rejected the request.') as Error & { code: number };
        err.code = 4001;
        throw err;
      }
      return null;
    });

    renderWalletControl();
    fireEvent.click(screen.getByRole('button', { name: /Connect wallet/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Request was rejected in MetaMask.');

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss wallet error' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('flags wrong network and switches via wallet_addEthereumChain fallback on 4902', async () => {
    const requestMock = vi.fn(async ({ method }: Eip1193RequestArguments) => {
      if (method === 'eth_accounts') return [CONTRACTOR_WALLET];
      if (method === 'eth_chainId') return '0x1';
      if (method === 'wallet_switchEthereumChain') {
        const err = new Error('Unrecognized chain ID') as Error & { code: number };
        err.code = 4902;
        throw err;
      }
      if (method === 'wallet_addEthereumChain') return null;
      return null;
    });
    window.ethereum = {
      isMetaMask: true,
      request: requestMock,
      on: vi.fn(),
      removeListener: vi.fn(),
    };

    render(
      <ThemeProvider>
        <AuthProvider initialUser={contractorUser}>
          <WalletProvider>
            <WalletStatusControl />
            <NetworkSwitchProbe />
          </WalletProvider>
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByRole('button', { name: /Wrong network/i })).toBeInTheDocument();
    expect(screen.getByTestId('correct')).toHaveTextContent('false');

    fireEvent.click(screen.getByRole('button', { name: 'Switch network' }));

    await waitFor(() => {
      expect(screen.getByTestId('chain')).toHaveTextContent('31337');
      expect(screen.getByTestId('correct')).toHaveTextContent('true');
    });
    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'wallet_addEthereumChain' }),
    );
  });
});
