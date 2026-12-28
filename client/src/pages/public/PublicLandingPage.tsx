import { FileSearch, Gauge, Landmark } from 'lucide-react';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAsyncData } from '@/hooks/useAsyncData';
import { PublicOverviewStats } from '@/pages/public/PublicOverviewStats';
import { PublicProjectBrowser } from '@/pages/public/PublicProjectBrowser';
import { publicService } from '@/services/publicService';

const FACTS = [
  {
    icon: Landmark,
    title: 'Budget and releases',
    text: 'Each project shows its total budget and how much has been released so far.',
  },
  {
    icon: Gauge,
    title: 'Progress on site',
    text: 'Physical progress is entered by the assigned engineer and shown next to spending.',
  },
  {
    icon: FileSearch,
    title: 'Audit trail',
    text: 'Approvals and audit findings are anchored on a blockchain ledger, so records cannot be quietly changed.',
  },
];

export function PublicLandingPage() {
  const { hash, key } = useLocation();
  const { data: overview, error, reload } = useAsyncData(
    publicService.overview,
    'Totals could not be loaded.',
  );

  // Links from other pages to "/#projects" need help, because the page is drawn after the click
  useEffect(() => {
    if (hash === '#projects') document.getElementById('projects')?.scrollIntoView?.();
  }, [hash, key]);

  return (
    <div className="flex flex-col gap-12 py-12 sm:py-16">
      <section className="flex max-w-2xl flex-col gap-6">
        <h1 className="text-4xl font-medium leading-[1.1] tracking-[-0.02em] sm:text-5xl">
          Follow public infrastructure money from budget to completion
        </h1>
        <p className="max-w-xl text-lg leading-7 text-subtle">
          See how much each project was budgeted, how much has been released and how much of the work is physically
          done.
        </p>
        <Button size="lg" asChild className="self-start">
          <a href="#projects">Browse projects</a>
        </Button>
      </section>

      <PublicOverviewStats overview={overview} error={error} onRetry={() => void reload()} />

      <section id="projects" aria-labelledby="projects-heading" className="flex scroll-mt-6 flex-col gap-4">
        <h2 id="projects-heading" className="text-lg font-medium">
          Projects
        </h2>
        <PublicProjectBrowser
          regions={overview?.regions ?? []}
          categories={overview?.categories ?? []}
        />
      </section>

      <section aria-labelledby="how-it-works" className="flex flex-col gap-6 border-t pt-10">
        <h2 id="how-it-works" className="text-lg font-medium">
          How records are kept
        </h2>
        <ul className="grid gap-8 sm:grid-cols-3">
          {FACTS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex flex-col gap-2">
              <Icon className="size-5 text-accent" aria-hidden="true" />
              <h3 className="text-sm font-medium">{title}</h3>
              <p className="text-sm text-subtle">{text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
