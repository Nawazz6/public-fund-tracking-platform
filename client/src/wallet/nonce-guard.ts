import { EXPECTED_RPC_URL } from './types';

export const STALE_WALLET_MESSAGE =
  'MetaMask remembers transactions from an older local blockchain, so this request can never be confirmed. ' +
  'In MetaMask, open Settings > Developer tools > Delete activity and nonce data, restart the local blockchain, then submit again.';

/**
 * Read the account's next transaction number straight from the local blockchain. MetaMask caches
 * its own answer for a while. Returns null when the blockchain cannot be read directly.
 */
async function getChainNonce(address: string): Promise<number | null> {
  try {
    const response = await fetch(EXPECTED_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getTransactionCount',
        params: [address, 'latest'],
      }),
      signal: AbortSignal.timeout(3000),
    });
    const { result } = (await response.json()) as { result?: string };
    const nonce = Number.parseInt(result ?? '', 16);
    return Number.isNaN(nonce) ? null : nonce;
  } catch {
    return null;
  }
}

/**
 * The local blockchain mines every valid transaction at once, so a number above the next expected
 * one means an earlier transaction is missing and this one would wait forever.
 */
export async function assertNonceCanConfirm(address: string, walletNonce: number): Promise<void> {
  const chainNonce = await getChainNonce(address);
  if (chainNonce !== null && walletNonce > chainNonce) {
    throw new Error(STALE_WALLET_MESSAGE);
  }
}
