import type { PublicProject } from '@/types/public';

/** "Panvel, Raigad, Maharashtra", skipping blanks and repeats such as "Pune, Pune". */
export function formatPublicLocation(
  project: Pick<PublicProject, 'city' | 'region_district' | 'state'>,
): string {
  const parts = [project.city, project.region_district, project.state]
    .map((part) => part.trim())
    .filter(Boolean);
  return [...new Set(parts)].join(', ') || 'Location not given';
}
