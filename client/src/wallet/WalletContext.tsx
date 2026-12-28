import { BrowserProvider, getAddress } from 'ethers';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getPublicFundTrackerContract } from './contract';
import { assertNonceCanConfirm } from './nonce-guard';
import {
  EXPECTED_CHAIN_HEX,
  EXPECTED_CHAIN_ID,
  EXPECTED_NETWORK_NAME,
  EXPECTED_RPC_URL,
  type Eip1193Provider,
  type RecordAuditFindingParams,
  type RequestFundReleaseParams,
  type WalletSigningState,
  type WalletTxResult,
} from './types';
import { WalletContext } from './wallet-context';

function parseChainId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = raw.startsWith('0x') ? Number.parseInt(raw, 16) : Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeAddress(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return getAddress(raw);
  } catch {
    return raw;
  }
}

function extractWalletError(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const err = error as {
      code?: number | string;
      shortMessage?: string;
      reason?: string;
      message?: string;
      info?: { error?: { code?: number; message?: string } };
    };
    const code = err.code ?? err.info?.error?.code;
    if (code === 4001 || code === 'ACTION_REJECTED') {
      return 'Request was rejected in MetaMask.';
    }
    if (code === -32002) {
      return 'A MetaMask request is already open. Check your MetaMask extension window.';
    }
    if (typeof err.reason === 'string' && err.reason.trim()) {
      return err.reason;
    }
    if (typeof err.shortMessage === 'string' && err.shortMessage.trim()) {
      return err.shortMessage;
    }
    if (typeof err.message === 'string' && err.message.trim()) {
      return err.message;
    }
  }
  return fallback;
}

function getInjectedProvider(): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;
  return window.ethereum ?? null;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [provider, setProvider] = useState<Eip1193Provider | null>(() => getInjectedProvider());
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [signingState, setSigningState] = useState<WalletSigningState>('idle');
  const [signingActionLabel, setSigningActionLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const injected = getInjectedProvider();
    setProvider(injected);
    if (!injected) return;

    let cancelled = false;

    const hydrate = async () => {
      try {
        const [accountsRaw, chainRaw] = await Promise.all([
          injected.request({ method: 'eth_accounts' }),
          injected.request({ method: 'eth_chainId' }),
        ]);
        if (cancelled) return;
        const accounts = Array.isArray(accountsRaw) ? accountsRaw : [];
        setAddress(accounts.length > 0 ? normalizeAddress(accounts[0]) : null);
        setChainId(parseChainId(chainRaw));
      } catch {
        // Ignore passive hydration errors until user explicitly clicks Connect.
      }
    };

    void hydrate();

    const handleAccountsChanged = (accountsRaw: unknown) => {
      const accounts = Array.isArray(accountsRaw) ? accountsRaw : [];
      setAddress(accounts.length > 0 ? normalizeAddress(accounts[0]) : null);
      setError(null);
    };

    const handleChainChanged = (chainRaw: unknown) => {
      setChainId(parseChainId(chainRaw));
      setError(null);
    };

    injected.on?.('accountsChanged', handleAccountsChanged);
    injected.on?.('chainChanged', handleChainChanged);

    return () => {
      cancelled = true;
      injected.removeListener?.('accountsChanged', handleAccountsChanged);
      injected.removeListener?.('chainChanged', handleChainChanged);
    };
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const connect = useCallback(async (): Promise<string | null> => {
    const activeProvider = getInjectedProvider();
    setProvider(activeProvider);
    if (!activeProvider) {
      setError('MetaMask was not detected in this browser. Install MetaMask to sign transactions.');
      return null;
    }

    setError(null);
    setIsConnecting(true);
    try {
      const accountsRaw = await activeProvider.request({ method: 'eth_requestAccounts' });
      const chainRaw = await activeProvider.request({ method: 'eth_chainId' });
      const accounts = Array.isArray(accountsRaw) ? accountsRaw : [];
      const nextAddress = accounts.length > 0 ? normalizeAddress(accounts[0]) : null;
      setAddress(nextAddress);
      setChainId(parseChainId(chainRaw));
      if (!nextAddress) {
        setError('No MetaMask account was selected.');
      }
      return nextAddress;
    } catch (err) {
      setError(extractWalletError(err, 'Failed to connect MetaMask wallet.'));
      return null;
    } finally {
      setIsConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setAddress(null);
    setError(null);
  }, []);

  const switchToHardhatNetwork = useCallback(async (): Promise<boolean> => {
    const activeProvider = getInjectedProvider();
    if (!activeProvider) {
      setError('MetaMask was not detected in this browser.');
      return false;
    }

    setError(null);
    try {
      await activeProvider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: EXPECTED_CHAIN_HEX }],
      });
      setChainId(EXPECTED_CHAIN_ID);
      return true;
    } catch (err) {
      const code = (err as { code?: number })?.code;
      if (code === 4902) {
        try {
          await activeProvider.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: EXPECTED_CHAIN_HEX,
                chainName: EXPECTED_NETWORK_NAME,
                rpcUrls: [EXPECTED_RPC_URL],
                nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
              },
            ],
          });
          setChainId(EXPECTED_CHAIN_ID);
          return true;
        } catch (addErr) {
          setError(extractWalletError(addErr, 'Failed to add Hardhat Local network in MetaMask.'));
          return false;
        }
      }
      setError(extractWalletError(err, 'Failed to switch to Hardhat Local network in MetaMask.'));
      return false;
    }
  }, []);

  const ensureReadyForSigning = useCallback(async (): Promise<BrowserProvider> => {
    const activeProvider = getInjectedProvider();
    if (!activeProvider) {
      const msg = 'MetaMask is required to sign this transaction.';
      setError(msg);
      throw new Error(msg);
    }

    if (!address) {
      const connected = await connect();
      if (!connected) {
        throw new Error('Wallet connection is required before signing.');
      }
    }

    const currentChain = parseChainId(await activeProvider.request({ method: 'eth_chainId' }));
    setChainId(currentChain);
    if (currentChain !== EXPECTED_CHAIN_ID) {
      const switched = await switchToHardhatNetwork();
      if (!switched) {
        throw new Error(`Please switch MetaMask to ${EXPECTED_NETWORK_NAME} (Chain ID ${EXPECTED_CHAIN_ID}).`);
      }
    }

    return new BrowserProvider(activeProvider);
  }, [address, connect, switchToHardhatNetwork]);

  const requestFundRelease = useCallback(
    async (params: RequestFundReleaseParams): Promise<WalletTxResult> => {
      setError(null);
      setSigningActionLabel('Sign fund release request');
      setSigningState('awaiting_signature');
      try {
        const browserProvider = await ensureReadyForSigning();
        const signer = await browserProvider.getSigner();
        // MetaMask answers 'pending' with the number it will use for the next transaction
        await assertNonceCanConfirm(signer.address, await signer.getNonce('pending'));
        const contract = getPublicFundTrackerContract(signer);
        const tx = await contract.requestFundRelease(
          BigInt(params.projectId),
          BigInt(params.milestoneId),
          BigInt(params.requestedAmount),
          params.evidenceCids,
        );
        setSigningState('confirming');
        await assertNonceCanConfirm(signer.address, tx.nonce);
        const receipt = await tx.wait(1);
        if (!receipt || receipt.status !== 1) {
          throw new Error('Fund release transaction reverted on-chain.');
        }
        return {
          txHash: receipt.hash,
          blockNumber: receipt.blockNumber,
        };
      } catch (err) {
        const message = extractWalletError(err, 'Failed to submit fund release transaction.');
        setError(message);
        throw new Error(message);
      } finally {
        setSigningState('idle');
        setSigningActionLabel(null);
      }
    },
    [ensureReadyForSigning],
  );

  const recordAuditFinding = useCallback(
    async (params: RecordAuditFindingParams): Promise<WalletTxResult> => {
      setError(null);
      setSigningActionLabel('Sign audit finding');
      setSigningState('awaiting_signature');
      try {
        const browserProvider = await ensureReadyForSigning();
        const signer = await browserProvider.getSigner();
        // MetaMask answers 'pending' with the number it will use for the next transaction
        await assertNonceCanConfirm(signer.address, await signer.getNonce('pending'));
        const contract = getPublicFundTrackerContract(signer);
        const tx = await contract.recordAuditFinding(
          BigInt(params.projectId),
          BigInt(params.findingId),
          BigInt(params.flagId),
          params.findingOutcome,
          params.reportCid,
        );
        setSigningState('confirming');
        await assertNonceCanConfirm(signer.address, tx.nonce);
        const receipt = await tx.wait(1);
        if (!receipt || receipt.status !== 1) {
          throw new Error('Audit finding transaction reverted on-chain.');
        }
        return {
          txHash: receipt.hash,
          blockNumber: receipt.blockNumber,
        };
      } catch (err) {
        const message = extractWalletError(err, 'Failed to submit audit finding transaction.');
        setError(message);
        throw new Error(message);
      } finally {
        setSigningState('idle');
        setSigningActionLabel(null);
      }
    },
    [ensureReadyForSigning],
  );

  const value = useMemo(
    () => ({
      hasProvider: provider !== null,
      address,
      chainId,
      isConnected: Boolean(address),
      isConnecting,
      isCorrectNetwork: chainId === EXPECTED_CHAIN_ID,
      signingState,
      signingActionLabel,
      error,
      clearError,
      connect,
      disconnect,
      switchToHardhatNetwork,
      requestFundRelease,
      recordAuditFinding,
    }),
    [
      provider,
      address,
      chainId,
      isConnecting,
      signingState,
      signingActionLabel,
      error,
      clearError,
      connect,
      disconnect,
      switchToHardhatNetwork,
      requestFundRelease,
      recordAuditFinding,
    ],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}
