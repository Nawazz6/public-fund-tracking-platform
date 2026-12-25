import { createContext } from 'react';
import type {
  RecordAuditFindingParams,
  RequestFundReleaseParams,
  WalletSigningState,
  WalletTxResult,
} from './types';

export interface WalletContextValue {
  hasProvider: boolean;
  address: string | null;
  chainId: number | null;
  isConnected: boolean;
  isConnecting: boolean;
  isCorrectNetwork: boolean;
  signingState: WalletSigningState;
  signingActionLabel: string | null;
  error: string | null;
  clearError: () => void;
  connect: () => Promise<string | null>;
  disconnect: () => void;
  switchToHardhatNetwork: () => Promise<boolean>;
  requestFundRelease: (params: RequestFundReleaseParams) => Promise<WalletTxResult>;
  recordAuditFinding: (params: RecordAuditFindingParams) => Promise<WalletTxResult>;
}

export const WalletContext = createContext<WalletContextValue | null>(null);
