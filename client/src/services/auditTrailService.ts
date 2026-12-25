import { apiClient } from '@/services/api';
import type { AuditTrailParams, AuditTrailResponse } from '@/types/auditTrail';

export const auditTrailService = {
  async getProjectAuditTrail(
    projectId: string,
    params: AuditTrailParams = {},
  ): Promise<AuditTrailResponse> {
    const { data } = await apiClient.get<AuditTrailResponse>(
      `/api/v1/projects/${projectId}/audit-trail`,
      { params },
    );
    return data;
  },
};
