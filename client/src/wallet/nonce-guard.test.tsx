import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPublicFundTrackerContract } from '@/wallet/contract';
import { STALE_WALLET_MESSAGE } from '@/wallet/nonce-guard';
import type { Eip1193RequestArguments } from '@/wallet/types';
import { useWallet } from '@/wallet/useWallet';
import { WalletProvider } from '@/wallet/WalletContext';

vi.mock('@/wallet/contract', () => ({ getPublicFundTrackerContract: vi.fn() }));

const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const REQUEST = { projectId: 2, milestoneId: 1, requestedAmount: 500000n, evidenceCids: 'QmTest' };

describe('transaction number check before and after signing', () => {
  const send = vi.fn();
  const wait = vi.fn();

  function setup(walletNonce: number, sentNonce: number, chain: () => Promise<unknown>) {
    window.ethereum = {
      isMetaMask: true,
      request: vi.fn(async ({ method }: Eip1193RequestArguments) => {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [WALLET];
        if (method === 'eth_chainId') return '0x7a69';
        if (method === 'eth_getTransactionCount') return `0x${walletNonce.toString(16)}`;
        return null;
      }),
      on: vi.fn(),
      removeListener: vi.fn(),
    };
    vi.stubGlobal('fetch', vi.fn(chain));
    wait.mockResolvedValue({ status: 1, hash: '0xabc', blockNumber: 8 });
    send.mockResolvedValue({ nonce: sentNonce, wait });
    vi.mocked(getPublicFundTrackerContract).mockReturnValue({
      requestFundRelease: send,
      recordAuditFinding: send,
    } as never);
    return renderHook(() => useWallet(), { wrapper: WalletProvider });
  }

  const chainAt = (nonce: number) => async () => ({
    json: async () => ({ result: `0x${nonce.toString(16)}` }),
  });

  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    delete window.ethereum;
    vi.unstubAllGlobals();
  });

  it('stops before signing when MetaMask is ahead of the blockchain', async () => {
    const { result } = setup(1, 1, chainAt(0));
    await act(async () => {
      await expect(result.current.requestFundRelease(REQUEST)).rejects.toThrow(STALE_WALLET_MESSAGE);
      await expect(
        result.current.recordAuditFinding({
          projectId: 2,
          findingId: 1,
          flagId: 1,
          findingOutcome: 0,
          reportCid: 'QmTest',
        }),
      ).rejects.toThrow(STALE_WALLET_MESSAGE);
    });
    expect(send).not.toHaveBeenCalled();
    expect(result.current.signingState).toBe('idle');
  });

  it('stops waiting when the sent transaction can never confirm', async () => {
    const { result } = setup(0, 1, chainAt(0));
    await act(async () => {
      await expect(result.current.requestFundRelease(REQUEST)).rejects.toThrow(STALE_WALLET_MESSAGE);
    });
    expect(wait).not.toHaveBeenCalled();
    expect(result.current.signingState).toBe('idle');
  });

  it.each([
    ['the numbers match', chainAt(3)],
    ['the blockchain cannot be read directly', async () => Promise.reject(new Error('offline'))],
  ])('submits normally when %s', async (_label, chain) => {
    const { result } = setup(3, 3, chain);
    await act(async () => {
      await expect(result.current.requestFundRelease(REQUEST)).resolves.toEqual({
        txHash: '0xabc',
        blockNumber: 8,
      });
    });
  });
});
