import type { SignedFindingPayload } from '@/types/investigation';

/**
 * A finding that was signed on the blockchain but not yet saved by the Server. It is kept for
 * this browser tab so a refresh cannot make the Auditor sign the same finding twice.
 */
function storageKey(userId: string, caseId: string): string {
  return `pending-finding:${userId}:${caseId}`;
}

export function readPendingFinding(userId: string, caseId: string): SignedFindingPayload | null {
  try {
    const raw = sessionStorage.getItem(storageKey(userId, caseId));
    return raw ? (JSON.parse(raw) as SignedFindingPayload) : null;
  } catch {
    return null;
  }
}

export function storePendingFinding(
  userId: string,
  caseId: string,
  finding: SignedFindingPayload | null,
): void {
  try {
    if (finding) sessionStorage.setItem(storageKey(userId, caseId), JSON.stringify(finding));
    else sessionStorage.removeItem(storageKey(userId, caseId));
  } catch {
    // Storage can be unavailable; the page still holds the finding in memory.
  }
}
