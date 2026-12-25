import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  RefreshCw,
  Unplug,
  Wallet,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/hooks/useAuth';
import { EXPECTED_CHAIN_ID, EXPECTED_NETWORK_NAME } from '@/wallet/types';
import { useWallet } from '@/wallet/useWallet';

function truncateWallet(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function WalletStatusControl() {
  const { user } = useAuth();
  const {
    hasProvider,
    address,
    chainId,
    isConnected,
    isConnecting,
    isCorrectNetwork,
    error,
    clearError,
    connect,
    disconnect,
    switchToHardhatNetwork,
  } = useWallet();
  const [copied, setCopied] = useState(false);

  const registeredWallet = user?.wallet_address ?? null;
  const walletMatchesProfile =
    !registeredWallet ||
    !address ||
    registeredWallet.toLowerCase() === address.toLowerCase();

  async function handleCopy() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error ? (
        <div
          role="alert"
          className="hidden max-w-xs items-center gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1 text-xs text-danger md:inline-flex"
        >
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss wallet error"
            className="rounded-sm p-0.5 opacity-80 transition-opacity hover:opacity-100"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {!isConnected ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void connect()}
          disabled={isConnecting}
          className="gap-1.5"
        >
          {isConnecting ? (
            <>
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span className="hidden sm:inline">Connecting…</span>
            </>
          ) : (
            <>
              <Wallet className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {hasProvider ? 'Connect wallet' : 'MetaMask required'}
              </span>
            </>
          )}
        </Button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" className="gap-1.5 font-mono text-xs">
              {!isCorrectNetwork || !walletMatchesProfile ? (
                <AlertTriangle className="size-3.5 text-warning" aria-hidden="true" />
              ) : (
                <span className="size-2 rounded-full bg-success" aria-hidden="true" />
              )}
              <span>
                {!isCorrectNetwork ? 'Wrong network' : truncateWallet(address!)}
              </span>
              <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel className="flex flex-col gap-1 font-normal">
              <span className="text-xs text-muted-foreground">Connected MetaMask wallet</span>
              <span className="break-all font-mono text-xs text-foreground">{address}</span>
              <span className="text-xs text-subtle">
                Network:{' '}
                {isCorrectNetwork
                  ? `${EXPECTED_NETWORK_NAME} (${EXPECTED_CHAIN_ID})`
                  : `Chain ID ${chainId ?? 'unknown'} (expected ${EXPECTED_CHAIN_ID})`}
              </span>
            </DropdownMenuLabel>

            {!walletMatchesProfile && registeredWallet ? (
              <>
                <DropdownMenuSeparator />
                <div className="px-2 py-1.5 text-xs text-warning">
                  Active MetaMask account does not match your registered wallet (
                  <span className="font-mono">{truncateWallet(registeredWallet)}</span>). Switch
                  accounts in MetaMask before signing.
                </div>
              </>
            ) : null}

            <DropdownMenuSeparator />

            {!isCorrectNetwork ? (
              <DropdownMenuItem onSelect={() => void switchToHardhatNetwork()}>
                <RefreshCw aria-hidden="true" />
                Switch to {EXPECTED_NETWORK_NAME} ({EXPECTED_CHAIN_ID})
              </DropdownMenuItem>
            ) : null}

            <DropdownMenuItem onSelect={() => void handleCopy()}>
              {copied ? (
                <>
                  <Check className="text-success" aria-hidden="true" />
                  Copied address
                </>
              ) : (
                <>
                  <Copy aria-hidden="true" />
                  Copy address
                </>
              )}
            </DropdownMenuItem>

            <DropdownMenuItem onSelect={disconnect}>
              <Unplug aria-hidden="true" />
              Disconnect
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
