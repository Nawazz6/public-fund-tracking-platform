import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { revealProjects, useProjectFilters } from '@/pages/public/useProjectFilters';
import type { PublicOverview } from '@/types/public';

const SEARCH_DELAY_MS = 300;
const QUICK_CHOICES = 2;

/** The large search box and its one-tap filters, in the opening section of the home page. */
export function PublicProjectSearch({ overview }: { overview: PublicOverview | null }) {
  const { filters, update } = useProjectFilters();
  const { search, category, overdue } = filters;
  const [input, setInput] = useState(search);

  // Follow the address bar (Back, Clear) without disturbing what is being typed
  useEffect(() => {
    setInput((current) => (current.trim() === search ? current : search));
  }, [search]);

  useEffect(() => {
    if (input.trim() === search) return;
    const timer = window.setTimeout(() => update({ search: input.trim() }, true), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [input, search, update]);

  const quickFilters = overview
    ? [
        ...overview.cities.slice(0, QUICK_CHOICES).map((city) => ({
          label: city,
          active: search === city,
          change: { search: search === city ? '' : city },
        })),
        ...overview.categories.slice(0, QUICK_CHOICES).map((name) => ({
          label: name,
          active: category === name,
          change: { category: category === name ? '' : name },
        })),
        ...(overview.overdue_project_count > 0 || overdue
          ? [
              {
                label: 'Overdue milestones',
                active: overdue,
                change: { overdue: overdue ? '' : '1' },
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        className="flex items-center gap-2 rounded-lg border border-transparent bg-card p-2 text-foreground focus-within:ring-2 focus-within:ring-hero-foreground/70 focus-within:ring-offset-2 focus-within:ring-offset-hero dark:border-input"
        onSubmit={(event) => {
          event.preventDefault();
          if (input.trim() !== search) update({ search: input.trim() });
          revealProjects();
        }}
      >
        <Search className="ml-2 size-5 shrink-0 text-subtle sm:ml-3 sm:size-6" aria-hidden="true" />
        <input
          type="search"
          value={input}
          maxLength={100}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Search a project, code or place"
          aria-label="Search projects"
          className="h-11 min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground sm:h-12 sm:px-2 sm:text-lg"
        />
        <Button type="submit" className="h-11 px-4 text-base sm:h-12 sm:px-6">
          Search
        </Button>
      </form>

      {/* Keeps its height while loading, so the page does not jump */}
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
        {quickFilters.length > 0 ? (
          <>
            <span className="text-sm">Quick filters:</span>
            {quickFilters.map(({ label, active, change }) => (
              <button
                key={label}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  update(change);
                  if (!active) revealProjects();
                }}
                className={cn(
                  'relative h-9 rounded-full border px-4 text-sm transition-colors after:absolute after:-inset-y-1 after:inset-x-0',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground',
                  active
                    ? 'border-hero-foreground bg-hero-foreground font-medium text-brand'
                    : 'border-hero-foreground/30 bg-hero-foreground/10 hover:bg-hero-foreground/20',
                )}
              >
                {label}
              </button>
            ))}
          </>
        ) : null}
      </div>
    </div>
  );
}
