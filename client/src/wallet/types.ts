export interface Eip1193RequestArguments {
  readonly method: string;
  readonly params?: readonly unknown[] | Record<string, unknown>;
}

export interface Eip1193Provider {
  isMetaMask?: boolean;
  request: (args: Eip1193RequestArguments) => Promise<unknown>;
  on?: (eventName: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (eventName: string, listener: (...args: unknown[]) => void) => void;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export type WalletSigningState = 'idle' | 'awaiting_signature' | 'confirming';

export interface WalletTxResult {
  txHash: string;
  blockNumber: number;
}

export interface RequestFundReleaseParams {
  projectId: bigint | number;
  milestoneId: bigint | number;
  requestedAmount: bigint | number;
  evidenceCids: string;
}

export interface RecordAuditFindingParams {
  projectId: bigint | number;
  findingId: bigint | number;
  flagId: bigint | number;
  findingOutcome: 0 | 1;
  reportCid: string;
}

export const EXPECTED_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 31337);
export const EXPECTED_CHAIN_HEX = `0x${EXPECTED_CHAIN_ID.toString(16)}`;
export const EXPECTED_RPC_URL = import.meta.env.VITE_BLOCKCHAIN_RPC_URL || 'http://127.0.0.1:8545';
export const EXPECTED_NETWORK_NAME = 'Hardhat Local';
