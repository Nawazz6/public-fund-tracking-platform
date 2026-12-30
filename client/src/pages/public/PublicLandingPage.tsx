import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { useAsyncData } from '@/hooks/useAsyncData';
import { cn } from '@/lib/utils';
import { PublicOverviewStats } from '@/pages/public/PublicOverviewStats';
import { PublicProjectBrowser } from '@/pages/public/PublicProjectBrowser';
import { PublicProjectSearch } from '@/pages/public/PublicProjectSearch';
import { publicService } from '@/services/publicService';

const PAYMENT_STEPS = [
  { title: 'Work', text: 'The contractor does the work', dot: 'bg-foreground' },
  { title: 'Request', text: 'They ask for payment with proof', dot: 'bg-chart-money' },
  { title: 'Check', text: 'An officer verifies it', dot: 'bg-amber-500' },
  { title: 'Approve', text: 'The government approves it', dot: 'bg-chart-work' },
];

export function PublicLandingPage() {
  const { hash, key } = useLocation();
  const {
    data: overview,
    error,
    reload,
  } = useAsyncData(publicService.overview, 'Totals could not be loaded.');

  // Links such as "/#projects" need help, because the page is drawn after the click
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash, key]);

  return (
    <div className="flex flex-col pb-16 sm:pb-20">
      <section className="edge-to-edge flex flex-col gap-8 pb-20 pt-10 text-hero-foreground [--edge:rgb(var(--hero))] sm:gap-10 sm:pb-24 sm:pt-14">
        <div className="flex flex-col gap-4">
          <h1 className="text-balance font-sans text-4xl font-medium leading-tight tracking-[-0.01em] sm:text-5xl sm:leading-tight">
            Follow public money from budget to finished work
          </h1>
          <p className="text-pretty text-lg leading-7 sm:text-xl">
            Find a project, see how much money was released, and check how much work is done.
          </p>
        </div>
        <PublicProjectSearch overview={overview} />
      </section>

      <div className="flex flex-col gap-10 sm:gap-12">
        {/* Sits half on the slate opening and half on the cream page */}
        <div className="relative -mt-14">
          <PublicOverviewStats overview={overview} error={error} onRetry={() => void reload()} />
        </div>

        <PublicProjectBrowser
          regions={overview?.regions ?? []}
          categories={overview?.categories ?? []}
        />

        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="flex scroll-mt-8 flex-col gap-5"
        >
          <h2 id="how-it-works-heading" className="text-2xl font-medium leading-8">
            How a payment gets approved
          </h2>
          <Card>
            <ol className="grid px-6 sm:grid-cols-2 sm:py-6 lg:grid-cols-4 lg:divide-x">
              {PAYMENT_STEPS.map(({ title, text, dot }, index) => (
                <li
                  key={title}
                  className="flex flex-col gap-1 border-t py-5 first:border-t-0 sm:border-t-0 sm:py-3 lg:px-6 lg:py-0 lg:first:pl-0 lg:last:pr-0"
                >
                  <p className="flex items-center gap-2 text-sm tracking-wide text-muted-foreground">
                    <span className={cn('size-2 rounded-full', dot)} aria-hidden="true" />
                    STEP {String(index + 1).padStart(2, '0')}
                  </p>
                  <h3 className="mt-1 text-lg font-medium leading-7">{title}</h3>
                  <p className="text-base text-subtle">{text}</p>
                </li>
              ))}
            </ol>
          </Card>
        </section>
      </div>
    </div>
  );
}
