import type { ProjectStatus } from '@/types/project';

export function projectStatusVariant(
  status: ProjectStatus,
): 'outline' | 'success' | 'neutral' {
  switch (status) {
    case 'Active':
      return 'success';
    case 'Completed':
      return 'neutral';
    case 'Draft':
    default:
      return 'outline';
  }
}
