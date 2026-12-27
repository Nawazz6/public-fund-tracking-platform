import type { FundReleaseStatus, OfficerRecommendation } from '@/types/fundRelease';

export type ReleaseBadgeVariant = 'neutral' | 'success' | 'warning' | 'danger' | 'outline';

export function fundReleaseStatusVariant(status: FundReleaseStatus): ReleaseBadgeVariant {
  switch (status) {
    case 'Pending':
      return 'outline';
    case 'Under Review':
      return 'neutral';
    case 'Pending Admin Decision':
      return 'warning';
    case 'Approved':
      return 'success';
    case 'Rejected':
      return 'danger';
  }
}

export function officerRecommendationVariant(
  recommendation: OfficerRecommendation,
): ReleaseBadgeVariant {
  return recommendation === 'Recommended' ? 'success' : 'danger';
}
