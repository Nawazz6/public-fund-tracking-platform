import { apiClient } from '@/services/api';
import type {
  FundRelease,
  FundReleaseCreatePayload,
  FundReleaseListParams,
  FundReleaseListResponse,
  FundReleaseRejectPayload,
  FundReleaseVerifyPayload,
} from '@/types/fundRelease';

/**
 * Convert an exact 2-decimal currency string (e.g. "250000" or "250000.50") to
 * minor integer units (x100) as a BigInt without IEEE-754 floating-point drift.
 */
export function decimalStringToMinorUnits(raw: string): bigint {
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid currency amount '${raw}'.`);
  }
  const whole = BigInt(match[1]);
  const fracStr = (match[2] ?? '').padEnd(2, '0');
  const frac = BigInt(fracStr);
  return whole * 100n + frac;
}

/**
 * Build the canonical comma-joined `evidenceCids` string matching the Server's
 * `WalletTransactionVerifier` order-preserving deduplicated document list.
 */
export function buildCanonicalEvidenceCids(
  documents: ReadonlyArray<{ id: string; ipfs_cid: string }>,
): { documentIds: string[]; evidenceCids: string } {
  const seen = new Set<string>();
  const documentIds: string[] = [];
  const cids: string[] = [];
  for (const doc of documents) {
    if (!seen.has(doc.id)) {
      seen.add(doc.id);
      documentIds.push(doc.id);
      cids.push(doc.ipfs_cid);
    }
  }
  return {
    documentIds,
    evidenceCids: cids.join(','),
  };
}

export const fundReleaseService = {
  async list(params?: FundReleaseListParams): Promise<FundReleaseListResponse> {
    const { data } = await apiClient.get<FundReleaseListResponse>('/api/v1/fund-releases', {
      params,
    });
    return data;
  },

  async listByProject(
    projectId: string,
    params?: Omit<FundReleaseListParams, 'project_id'>,
  ): Promise<FundReleaseListResponse> {
    const { data } = await apiClient.get<FundReleaseListResponse>(
      `/api/v1/projects/${projectId}/fund-releases`,
      { params },
    );
    return data;
  },

  async get(releaseId: string): Promise<FundRelease> {
    const { data } = await apiClient.get<FundRelease>(`/api/v1/fund-releases/${releaseId}`);
    return data;
  },

  async submit(payload: FundReleaseCreatePayload): Promise<FundRelease> {
    const { data } = await apiClient.post<FundRelease>('/api/v1/fund-releases', payload);
    return data;
  },

  async startReview(releaseId: string): Promise<FundRelease> {
    const { data } = await apiClient.post<FundRelease>(
      `/api/v1/fund-releases/${releaseId}/start-review`,
    );
    return data;
  },

  async verify(releaseId: string, payload: FundReleaseVerifyPayload): Promise<FundRelease> {
    const { data } = await apiClient.post<FundRelease>(
      `/api/v1/fund-releases/${releaseId}/verify`,
      payload,
    );
    return data;
  },

  async approve(releaseId: string): Promise<FundRelease> {
    const { data } = await apiClient.post<FundRelease>(
      `/api/v1/fund-releases/${releaseId}/approve`,
    );
    return data;
  },

  async reject(releaseId: string, payload: FundReleaseRejectPayload): Promise<FundRelease> {
    const { data } = await apiClient.post<FundRelease>(
      `/api/v1/fund-releases/${releaseId}/reject`,
      payload,
    );
    return data;
  },
};
