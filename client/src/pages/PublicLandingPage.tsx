import { Building2, FileSearch, Gauge, Landmark } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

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
  return (
    <div className="flex flex-col gap-16 py-16 sm:py-20">
      <section className="flex max-w-2xl flex-col gap-6">
        <h1 className="text-4xl font-medium leading-[1.1] tracking-[-0.02em] sm:text-5xl">
          Follow public infrastructure money from budget to completion
        </h1>
        <p className="max-w-xl text-lg leading-7 text-subtle">
          See how much each project was budgeted, how much has been released and how much of the work is physically
          done.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" asChild>
            <a href="#projects">Browse projects</a>
          </Button>
          <Button size="lg" variant="secondary" asChild>
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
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

      <section id="projects" aria-labelledby="projects-heading" className="flex scroll-mt-6 flex-col gap-4">
        <h2 id="projects-heading" className="text-lg font-medium">
          Projects
        </h2>
        <Card>
          <EmptyState
            icon={Building2}
            title="No projects published yet"
            description="Published infrastructure projects will appear here with their budget, funds released and progress."
          />
        </Card>
      </section>
    </div>
  );
}
